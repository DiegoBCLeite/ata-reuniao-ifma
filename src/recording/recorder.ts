import { anexarBlocoAudio } from '../storage/db';
import { iniciarMedidor } from './nivel';
import { TelaAcesa } from './telaAcesa';

export { listarMicrofones } from './microfones';

export type EventoGravador = 'microfone_desconectado' | 'wakelock_perdido' | 'armazenamento_falhou' | 'erro';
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
const TIMESLICE_MS = 30_000;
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
  private readonly tela = new TelaAcesa();
  private readonly aoVisibilidade = () => this.tratarVisibilidade();

  constructor(private readonly opts: OpcoesGravador) {
    this.deviceId = opts.deviceId;
    this.proximoIndice = opts.posicaoInicial?.indice ?? 0;
    this.proximoSegmento = opts.posicaoInicial?.segmento ?? 0;
    this.acumuladoMs = (opts.posicaoInicial?.inicioSeg ?? 0) * 1000;
  }

  get estado(): EstadoGravador { return this._estado; }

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
    if (this._estado !== 'gravando') return;
    this.acumuladoMs += Date.now() - this.inicioSegmento;
    this._estado = 'pausada';
    this.fecharCaptura();
    void this.tela.liberar();
  }

  retomar(deviceId?: string): Promise<void> {
    if (this.abrindoP) return this.abrindoP;
    if (this._estado !== 'pausada' || this.encerrando) return Promise.reject(new Error('Gravador não está pausado'));
    if (deviceId) this.deviceId = deviceId;
    return this.abrirUnico();
  }

  async encerrar(): Promise<{ duracaoSeg: number }> {
    this.encerrando = true;
    if (this.abrindoP) await this.abrindoP.catch(() => {});
    if (this._estado === 'gravando') this.pausar();
    document.removeEventListener('visibilitychange', this.aoVisibilidade);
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
      aberto.getAudioTracks().forEach((t) => t.addEventListener('ended', () => this.microfoneDesconectado(aberto)));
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
      this.timerRotacao = setInterval(() => this.verificarRotacao(), 1000);
      this.pararMedidor = iniciarMedidor(stream, this.opts.aoNivel);
      document.addEventListener('visibilitychange', this.aoVisibilidade);
      await this.tela.adquirir();
    } catch (e) {
      if (stream && this.stream !== stream) stream.getTracks().forEach((t) => t.stop());
      this._estado = anterior;
      this.opts.aoEvento('erro');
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
    return { recorder, parada };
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
    try { antigo.stop(); } catch { /* já parado */ }
  }

  private guardarBloco(dados: Blob, segmento: number, inicioSegmentoSeg: number): void {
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
    this.pausar();
    this.opts.aoEvento('microfone_desconectado');
  }

  private tratarVisibilidade(): void {
    if (this._estado !== 'gravando') return;
    if (document.visibilityState === 'hidden') this.opts.aoEvento('wakelock_perdido');
    else void this.tela.adquirir();
  }
}
