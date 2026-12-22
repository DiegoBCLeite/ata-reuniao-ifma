import { anexarBlocoAudio } from '../storage/db';
import { iniciarMedidor } from './nivel';
import { TelaAcesa } from './telaAcesa';

export { listarMicrofones } from './microfones';

export type EventoGravador = 'microfone_desconectado' | 'microfone_reconectado' | 'microfone_mudo' | 'wakelock_perdido' | 'armazenamento_falhou' | 'erro';
export type EstadoGravador = 'parado' | 'gravando' | 'pausada' | 'encerrado';

export interface OpcoesGravador {
  reuniaoId: string;
  deviceId?: string;
  /** Onde continuar ao retomar uma reunião após recarregar a página (use proximaPosicaoAudio). */
  posicaoInicial?: { indice: number; segmento: number; inicioSeg: number };
  /** Duração máxima de cada segmento de áudio (padrão 840 s); útil para testes. */
  duracaoMaxSegmentoSeg?: number;
  aoNivel(n: number): void;
  aoEvento(e: EventoGravador): void;
}

/** Cada MediaRecorder grava no máximo 14 min: arquivos curtos e autocontidos para a transcrição. */
export const DURACAO_MAX_SEGMENTO_SEG = 840;
/** Blocos curtos: se a página for fechada ou travar, perde-se no máximo este tempo de áudio. */
const TIMESLICE_MS = 5_000;
/** Sem nenhum bloco por este tempo, a captura travou: reabre o microfone. */
const SEM_DADOS_MS = 60_000;
/** Espera entre as tentativas de religar o microfone (a última se repete). */
const RELIGAR_MS = [1000, 2000, 5000, 10_000];
const TENTATIVAS = 3;
const ESPERA_MS = 20;

interface BlocoPendente { indice: number; dados: Blob; segmento: number; inicioSegmentoSeg: number; fimSeg: number }
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Pede ao navegador para não apagar o IndexedDB sob pressão de espaço (melhor esforço). */
function pedirArmazenamentoPersistente(): void {
  try { void navigator.storage?.persist?.()?.catch(() => {}); } catch { /* sem suporte */ }
}

function escolherMimeType(): string | undefined {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return undefined;
}

export class Gravador {
  private _estado: EstadoGravador = 'parado';
  private deviceId?: string;
  private proximoIndice: number;
  private proximoSegmento: number;
  private pendentes: BlocoPendente[] = [];
  private abrindoP?: Promise<void>;
  private encerrando = false;
  private acumuladoMs = 0;
  private inicioSegmento = 0;
  /** Offset total de gravação (ms) em que o segmento corrente começou. */
  private inicioSegmentoTotalMs = 0;
  private timerRotacao?: ReturnType<typeof setInterval>;
  private stream?: MediaStream;
  private recorder?: MediaRecorder;
  private paradaDoRecorder: Promise<void> = Promise.resolve();
  private pararMedidor?: () => void;
  private fila: Promise<void> = Promise.resolve();
  /** Já avisou que há bloco preso na memória (reinicia quando todos forem salvos). */
  private avisouArmazenamento = false;
  /** Religação automática depois de o microfone cair; indefinido quando não está tentando. */
  private religacao?: { tentativa: number; timer?: ReturnType<typeof setTimeout> };
  private ultimoBlocoEm?: number;
  private readonly tela = new TelaAcesa();
  /** A página pode estar fechando: entrega já o áudio que ainda não virou bloco. */
  private readonly aoSair = () => this.entregarBloco();
  private readonly aoVisibilidade = () => this.tratarVisibilidade();

  constructor(private readonly opts: OpcoesGravador) {
    this.deviceId = opts.deviceId;
    this.proximoIndice = opts.posicaoInicial?.indice ?? 0;
    this.proximoSegmento = opts.posicaoInicial?.segmento ?? 0;
    this.acumuladoMs = (opts.posicaoInicial?.inicioSeg ?? 0) * 1000;
  }

  get estado(): EstadoGravador { return this._estado; }

  /** O microfone caiu e o gravador está tentando religar sozinho. */
  get religando(): boolean { return this.religacao !== undefined; }

  get duracaoSeg(): number {
    const ativo = this._estado === 'gravando' ? Date.now() - this.inicioSegmento : 0;
    return Math.floor((this.acumuladoMs + ativo) / 1000);
  }

  iniciar(): Promise<void> {
    if (this.abrindoP) return this.abrindoP;
    if (this._estado !== 'parado' || this.encerrando) return Promise.reject(new Error('Gravador já iniciado'));
    pedirArmazenamentoPersistente();
    return this.abrirUnico();
  }

  pausar(): void {
    this.cancelarReligacao();
    this.interromper();
  }

  private interromper(): void {
    if (this._estado !== 'gravando') return;
    this.acumuladoMs += Date.now() - this.inicioSegmento;
    this._estado = 'pausada';
    this.fecharCaptura();
    void this.tela.liberar();
  }

  retomar(deviceId?: string): Promise<void> {
    if (this.abrindoP) return this.abrindoP;
    if (this._estado !== 'pausada' || this.encerrando) return Promise.reject(new Error('Gravador não está pausado'));
    this.cancelarReligacao();
    if (deviceId) this.deviceId = deviceId;
    return this.abrirUnico();
  }

  async encerrar(): Promise<{ duracaoSeg: number }> {
    this.encerrando = true;
    this.cancelarReligacao();
    if (this.abrindoP) await this.abrindoP.catch(() => {});
    if (this._estado === 'gravando') this.pausar();
    document.removeEventListener('visibilitychange', this.aoVisibilidade);
    window.removeEventListener('pagehide', this.aoSair);
    await this.tela.liberar();
    await this.paradaDoRecorder;
    await this.fila;
    await this.descarregar(); // última chance para blocos que falharam
    this._estado = 'encerrado';
    if (this.pendentes.length > 0) {
      this.opts.aoEvento('erro');
      throw new Error(`${this.pendentes.length} bloco(s) de áudio não puderam ser salvos`);
    }
    return { duracaoSeg: this.duracaoSeg };
  }

  private abrirUnico(): Promise<void> {
    const p = this.abrir().finally(() => { this.abrindoP = undefined; });
    this.abrindoP = p;
    return p;
  }

  private async abrir(): Promise<void> {
    const anterior = this._estado;
    let stream: MediaStream | undefined;
    try {
      const audio: MediaTrackConstraints = {
        ...(this.deviceId ? { deviceId: { exact: this.deviceId } } : {}),
        channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      };
      stream = await navigator.mediaDevices.getUserMedia({ audio });
      if (this.encerrando) { // encerrar chamado enquanto abria: não inicia nada
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const novo = this.criarRecorder(stream, Math.floor(this.acumuladoMs / 1000));
      const aberto = stream;
      aberto.getAudioTracks().forEach((t) => {
        t.addEventListener('ended', () => this.microfoneDesconectado(aberto));
        // outro app ou uma ligação tomou o microfone: o navegador entrega silêncio até devolver
        t.addEventListener('mute', () => this.avisarMudo(aberto, 'microfone_mudo'));
        t.addEventListener('unmute', () => this.avisarMudo(aberto, 'microfone_reconectado'));
      });
      novo.recorder.start(TIMESLICE_MS);
      // só depois de start() ter dado certo é que o estado é atualizado
      this.proximoSegmento++;
      this.stream = stream;
      this.recorder = novo.recorder;
      // encadeia: o recorder de um segmento recém-pausado pode ainda entregar o último bloco
      this.paradaDoRecorder = Promise.all([this.paradaDoRecorder, novo.parada]).then(() => {});
      this.inicioSegmento = Date.now();
      this.inicioSegmentoTotalMs = this.acumuladoMs;
      this._estado = 'gravando';
      this.ultimoBlocoEm = undefined;
      this.timerRotacao = setInterval(() => this.verificar(), 1000);
      this.pararMedidor = iniciarMedidor(stream, this.opts.aoNivel);
      document.addEventListener('visibilitychange', this.aoVisibilidade);
      window.addEventListener('pagehide', this.aoSair);
      await this.tela.adquirir();
    } catch (e) {
      if (stream && this.stream !== stream) stream.getTracks().forEach((t) => t.stop());
      this._estado = anterior;
      if (!this.religacao) this.opts.aoEvento('erro'); // religando: o aviso de microfone já está na tela
      throw e;
    }
  }

  /** Cria (sem iniciar) um MediaRecorder cujos blocos pertencem ao próximo segmento. */
  private criarRecorder(stream: MediaStream, inicioSegmentoSeg: number): { recorder: MediaRecorder; parada: Promise<void> } {
    const mimeType = escolherMimeType();
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
    const segmento = this.proximoSegmento;
    const parada = new Promise<void>((res) => recorder.addEventListener('stop', () => res(), { once: true }));
    recorder.addEventListener('dataavailable', (e) =>
      this.guardarBloco((e as BlobEvent).data, segmento, inicioSegmentoSeg));
    // parou sem ninguém pedir: recomeça num segmento novo
    recorder.addEventListener('stop', () => this.recuperarRecorder(recorder));
    recorder.addEventListener('error', () => this.recuperarRecorder(recorder));
    return { recorder, parada };
  }

  /** A cada segundo: a captura segue viva? Está na hora de trocar de segmento? */
  private verificar(): void {
    if (this._estado !== 'gravando' || this.abrindoP) return;
    if (this.recorder?.state === 'inactive') { this.recuperarRecorder(this.recorder); return; }
    if (this.ultimoBlocoEm !== undefined && Date.now() - this.ultimoBlocoEm > SEM_DADOS_MS) {
      if (this.stream) this.microfoneDesconectado(this.stream);
      return;
    }
    this.verificarRotacao();
  }

  private recuperarRecorder(recorder: MediaRecorder): void {
    if (this._estado !== 'gravando' || recorder !== this.recorder || !this.stream) return;
    if (this.stream.getAudioTracks().every((t) => t.readyState === 'ended')) this.microfoneDesconectado(this.stream);
    else this.rotacionar(this.acumuladoMs + Date.now() - this.inicioSegmento);
  }

  private verificarRotacao(): void {
    if (this._estado !== 'gravando' || this.abrindoP) return;
    const total = this.acumuladoMs + Date.now() - this.inicioSegmento;
    const max = (this.opts.duracaoMaxSegmentoSeg ?? DURACAO_MAX_SEGMENTO_SEG) * 1000;
    if (total - this.inicioSegmentoTotalMs >= max) this.rotacionar(total);
  }

  /** Inicia o novo MediaRecorder no mesmo stream e só então para o antigo (sem lacuna). */
  private rotacionar(totalMs: number): void {
    const stream = this.stream, antigo = this.recorder;
    if (!stream || !antigo) return;
    const antigaParada = this.paradaDoRecorder;
    let novo: { recorder: MediaRecorder; parada: Promise<void> };
    try {
      novo = this.criarRecorder(stream, Math.floor(totalMs / 1000));
      novo.recorder.start(TIMESLICE_MS);
    } catch {
      this.opts.aoEvento('erro'); // o recorder antigo segue gravando; tenta de novo no próximo ciclo
      return;
    }
    this.proximoSegmento++;
    this.recorder = novo.recorder;
    this.paradaDoRecorder = Promise.all([antigaParada, novo.parada]).then(() => {});
    this.inicioSegmentoTotalMs = totalMs;
    try { if (antigo.state !== 'inactive') antigo.stop(); } catch { /* já parado */ }
  }

  private entregarBloco(): void {
    try { if (this.recorder?.state === 'recording') this.recorder.requestData?.(); } catch { /* segue no próximo bloco */ }
  }

  private guardarBloco(dados: Blob, segmento: number, inicioSegmentoSeg: number): void {
    this.ultimoBlocoEm = Date.now();
    if (!dados || dados.size === 0) return;
    this.pendentes.push({ indice: this.proximoIndice++, dados, segmento, inicioSegmentoSeg, fimSeg: this.duracaoSeg });
    this.fila = this.fila.then(() => this.descarregar());
  }

  /** Grava os pendentes em ordem; com falha persistente, para e mantém o resto em memória. */
  private async descarregar(): Promise<void> {
    while (this.pendentes.length > 0) {
      const b = this.pendentes[0];
      let ok = false;
      for (let t = 1; t <= TENTATIVAS && !ok; t++) {
        try {
          await anexarBlocoAudio(this.opts.reuniaoId, b.indice, b.dados, b.segmento, b.inicioSegmentoSeg, b.fimSeg);
          ok = true;
        } catch {
          if (t < TENTATIVAS) await dormir(ESPERA_MS * t);
        }
      }
      if (!ok) {
        // avisa já (não só no Encerrar); o bloco segue na memória e é regravado com os próximos
        if (!this.avisouArmazenamento && !this.encerrando) {
          this.avisouArmazenamento = true;
          this.opts.aoEvento('armazenamento_falhou');
        }
        return;
      }
      this.pendentes.shift();
    }
    this.avisouArmazenamento = false;
  }

  /** Para o recorder (descarrega o último bloco), solta o microfone e o medidor. */
  private fecharCaptura(): void {
    clearInterval(this.timerRotacao);
    this.timerRotacao = undefined;
    this.pararMedidor?.();
    this.pararMedidor = undefined;
    try { if (this.recorder?.state !== 'inactive') this.recorder?.stop(); } catch { /* já parado */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.recorder = undefined;
    this.stream = undefined;
  }

  private microfoneDesconectado(stream: MediaStream): void {
    if (this._estado !== 'gravando' || stream !== this.stream) return;
    this.interromper();
    this.opts.aoEvento('microfone_desconectado');
    this.religacao = { tentativa: 0 };
    this.agendarReligacao();
  }

  private agendarReligacao(): void {
    const r = this.religacao;
    if (!r || this.encerrando) return;
    r.timer = setTimeout(() => void this.religar(), RELIGAR_MS[Math.min(r.tentativa++, RELIGAR_MS.length - 1)]);
  }

  /** Tenta o mesmo microfone e, se ele sumiu, o padrão do sistema: o importante é não parar de gravar. */
  private async religar(): Promise<void> {
    const r = this.religacao;
    const escolhido = this.deviceId;
    for (const deviceId of escolhido ? [escolhido, undefined] : [undefined]) {
      if (this.religacao !== r || this._estado !== 'pausada' || this.encerrando || this.abrindoP) return;
      this.deviceId = deviceId;
      try {
        await this.abrirUnico();
      } catch {
        continue;
      }
      if (this.religacao === r) this.religacao = undefined;
      if ((this._estado as EstadoGravador) === 'gravando') this.opts.aoEvento('microfone_reconectado');
      return;
    }
    if (this.religacao !== r) return;
    this.deviceId = escolhido;
    this.agendarReligacao();
  }

  private cancelarReligacao(): void {
    clearTimeout(this.religacao?.timer);
    this.religacao = undefined;
  }

  private avisarMudo(stream: MediaStream, evento: EventoGravador): void {
    if (this._estado === 'gravando' && stream === this.stream) this.opts.aoEvento(evento);
  }

  private tratarVisibilidade(): void {
    if (this._estado !== 'gravando') return;
    if (document.visibilityState === 'hidden') {
      this.entregarBloco();
      this.opts.aoEvento('wakelock_perdido');
    } else {
      this.verificar();
      void this.tela.adquirir();
    }
  }
}
