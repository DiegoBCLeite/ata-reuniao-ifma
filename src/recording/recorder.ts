import { anexarBlocoAudio } from '../storage/db';
import { iniciarMedidor } from './nivel';
import { TelaAcesa } from './telaAcesa';

export { listarMicrofones } from './microfones';

export type EventoGravador = 'microfone_desconectado' | 'wakelock_perdido' | 'erro';
export type EstadoGravador = 'parado' | 'gravando' | 'pausada' | 'encerrado';

export interface OpcoesGravador {
  reuniaoId: string;
  deviceId?: string;
  /** Índice do próximo bloco (ao retomar uma reunião após recarregar a página). */
  indiceInicial?: number;
  aoNivel(n: number): void;
  aoEvento(e: EventoGravador): void;
}

const TIMESLICE_MS = 30_000;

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
  private acumuladoMs = 0;
  private inicioSegmento = 0;
  private stream?: MediaStream;
  private recorder?: MediaRecorder;
  private paradaDoRecorder: Promise<void> = Promise.resolve();
  private pararMedidor?: () => void;
  private fila: Promise<void> = Promise.resolve();
  private readonly tela = new TelaAcesa();
  private readonly aoVisibilidade = () => this.tratarVisibilidade();

  constructor(private readonly opts: OpcoesGravador) {
    this.deviceId = opts.deviceId;
    this.proximoIndice = opts.indiceInicial ?? 0;
  }

  get estado(): EstadoGravador { return this._estado; }

  get duracaoSeg(): number {
    const ativo = this._estado === 'gravando' ? Date.now() - this.inicioSegmento : 0;
    return Math.floor((this.acumuladoMs + ativo) / 1000);
  }

  async iniciar(): Promise<void> {
    if (this._estado !== 'parado') throw new Error('Gravador já iniciado');
    await this.abrir();
  }

  pausar(): void {
    if (this._estado !== 'gravando') return;
    this.acumuladoMs += Date.now() - this.inicioSegmento;
    this._estado = 'pausada';
    this.fecharCaptura();
    void this.tela.liberar();
  }

  async retomar(deviceId?: string): Promise<void> {
    if (this._estado !== 'pausada') throw new Error('Gravador não está pausado');
    if (deviceId) this.deviceId = deviceId;
    await this.paradaDoRecorder; // garante que o recorder anterior já entregou o último bloco
    await this.abrir();
  }

  async encerrar(): Promise<{ duracaoSeg: number }> {
    if (this._estado === 'gravando') this.pausar();
    document.removeEventListener('visibilitychange', this.aoVisibilidade);
    await this.tela.liberar();
    await this.paradaDoRecorder;
    await this.fila;
    this._estado = 'encerrado';
    return { duracaoSeg: this.duracaoSeg };
  }

  private async abrir(): Promise<void> {
    const anterior = this._estado;
    try {
      const audio: MediaTrackConstraints = {
        ...(this.deviceId ? { deviceId: { exact: this.deviceId } } : {}),
        channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio });
      let recorder: MediaRecorder;
      try {
        const mimeType = escolherMimeType();
        recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
      } catch (e) {
        stream.getTracks().forEach((t) => t.stop());
        throw e;
      }
      this.stream = stream;
      this.recorder = recorder;
      recorder.addEventListener('dataavailable', (e) => this.guardarBloco((e as BlobEvent).data));
      this.paradaDoRecorder = new Promise<void>((res) => recorder.addEventListener('stop', () => res(), { once: true }));
      stream.getAudioTracks().forEach((t) => t.addEventListener('ended', () => this.microfoneDesconectado(stream)));
      recorder.start(TIMESLICE_MS);
      this.inicioSegmento = Date.now();
      this._estado = 'gravando';
      this.pararMedidor = iniciarMedidor(stream, this.opts.aoNivel);
      document.addEventListener('visibilitychange', this.aoVisibilidade);
      await this.tela.adquirir();
    } catch (e) {
      this._estado = anterior;
      this.opts.aoEvento('erro');
      throw e;
    }
  }

  private guardarBloco(dados: Blob): void {
    if (!dados || dados.size === 0) return;
    const indice = this.proximoIndice++;
    this.fila = this.fila.then(() => anexarBlocoAudio(this.opts.reuniaoId, indice, dados)).catch(() => {
      this.opts.aoEvento('erro');
    });
  }

  /** Para o recorder (descarrega o último bloco), solta o microfone e o medidor. */
  private fecharCaptura(): void {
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
