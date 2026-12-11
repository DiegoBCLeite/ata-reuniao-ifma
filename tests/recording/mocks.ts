import { vi } from 'vitest';

export class FakeTrack extends EventTarget {
  readyState: 'live' | 'ended' = 'live';
  stop = vi.fn(() => { this.readyState = 'ended'; });
  /** Simula o microfone USB sendo desconectado. */
  desconectar() { this.readyState = 'ended'; this.dispatchEvent(new Event('ended')); }
}

export class FakeStream {
  track = new FakeTrack();
  getTracks() { return [this.track]; }
  getAudioTracks() { return [this.track]; }
}

export class FakeMediaRecorder extends EventTarget {
  static instancias: FakeMediaRecorder[] = [];
  static suportados = new Set(['audio/webm;codecs=opus', 'audio/webm']);
  static isTypeSupported = (t: string) => FakeMediaRecorder.suportados.has(t);
  state: 'inactive' | 'recording' = 'inactive';
  startArgs: unknown[] = [];
  /** Dados "gravados" desde o último bloco entregue; entregues no stop() (flush). */
  pendente = 1;
  constructor(public stream: FakeStream, public opts: MediaRecorderOptions) {
    super();
    FakeMediaRecorder.instancias.push(this);
  }
  start(...args: unknown[]) { this.startArgs = args; this.state = 'recording'; }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    if (this.pendente > 0) this.emitirBloco(new Uint8Array(this.pendente));
    queueMicrotask(() => this.dispatchEvent(new Event('stop')));
  }
  /** Entrega um bloco como o timeslice de 30 s faria. */
  emitirBloco(bytes: Uint8Array) {
    const e = new Event('dataavailable') as Event & { data: Blob };
    e.data = new Blob([bytes as BlobPart]);
    this.dispatchEvent(e);
  }
  static ultima() { return FakeMediaRecorder.instancias[FakeMediaRecorder.instancias.length - 1]; }
}

export class FakeWakeLockSentinel extends EventTarget {
  released = false;
  release = vi.fn(async () => { this.released = true; this.dispatchEvent(new Event('release')); });
}

export interface Ambiente {
  getUserMedia: ReturnType<typeof vi.fn>;
  wakeLockRequest: ReturnType<typeof vi.fn>;
  sentinelas: FakeWakeLockSentinel[];
  streams: FakeStream[];
  definirVisibilidade(v: 'visible' | 'hidden'): void;
  limpar(): void;
}

export function instalarMocks(opts: { wakeLock?: boolean } = {}): Ambiente {
  FakeMediaRecorder.instancias = [];
  const streams: FakeStream[] = [];
  const sentinelas: FakeWakeLockSentinel[] = [];
  const getUserMedia = vi.fn(async () => { const s = new FakeStream(); streams.push(s); return s; });
  const wakeLockRequest = vi.fn(async () => { const s = new FakeWakeLockSentinel(); sentinelas.push(s); return s; });
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia, enumerateDevices: vi.fn(async () => []) },
  });
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: opts.wakeLock === false ? undefined : { request: wakeLockRequest },
  });
  const definirVisibilidade = (v: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: v });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  return {
    getUserMedia, wakeLockRequest, sentinelas, streams, definirVisibilidade,
    limpar() { vi.unstubAllGlobals(); },
  };
}
