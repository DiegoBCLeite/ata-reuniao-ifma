import { obterSegmentosAudio } from '../../storage/db';
import { MODELOS } from './modelos';
import type { Config, Falante, ModeloLocal, Reuniao, Segmento, Transcricao } from '../../domain/types';

export type WorkerLike = {
  postMessage(m: unknown, t?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: any }) => void) | null;
  onerror: ((e: unknown) => void) | null;
};
export type DepsLocal = {
  criarWorker: () => WorkerLike; decodificar: (b: Blob) => Promise<Float32Array>;
  /** Quanto esperar o Worker sem nenhuma mensagem antes de considerar que travou. */
  limiteMs: (duracaoSeg: number) => number;
};

type Chunk = { timestamp: [number, number | null]; text: string };
type BlocoLocal = { segmento: number; segmentos: Segmento[] };
type ParcialLocal = { motor: 'local'; blocos: BlocoLocal[] };

const TAXA = 16000;

const criarWorkerPadrao = (): WorkerLike =>
  new Worker(new URL('./whisperWorker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

/** Áudio mono a 16 kHz (média dos canais). */
async function decodificarPadrao(b: Blob): Promise<Float32Array> {
  const bytes = await b.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, TAXA);
  const audio = await ctx.decodeAudioData(bytes);
  // decodeAudioData já reamostra para a taxa do contexto
  // cópia: o buffer é transferido para o Worker, e o do AudioBuffer pode não ser transferível
  if (audio.numberOfChannels === 1) return new Float32Array(audio.getChannelData(0));
  const saida = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const canal = audio.getChannelData(c);
    for (let i = 0; i < canal.length; i++) saida[i] += canal[i] / audio.numberOfChannels;
  }
  return saida;
}

// Um Worker só (o modelo carregado fica na memória da placa entre reuniões).
let atual: { w: WorkerLike; criar: () => WorkerLike } | undefined;
function worker(criar: () => WorkerLike): WorkerLike {
  if (!atual || atual.criar !== criar) {
    atual?.w.terminate();
    atual = { w: criar(), criar };
  }
  return atual.w;
}
function descartar(w: WorkerLike) {
  w.onmessage = null;
  w.onerror = null;
  w.terminate();
  if (atual?.w === w) atual = undefined;
}

const erroLocal = (msg: string) => new Error(`Falha na transcrição neste computador: ${msg}`);
let proximoId = 1;

// travamento: 3 vezes a duração do trecho mais 5 min para carregar o modelo (o download renova o prazo a cada mensagem)
const limitePadrao = (duracaoSeg: number) => (3 * duracaoSeg + 300) * 1000;

function pedir(w: WorkerLike, modelo: ModeloLocal, audio: Float32Array, progresso: (etapa: string, pct: number) => void,
  sinal: AbortSignal | undefined, limiteMs: number): Promise<Chunk[]> {
  const id = proximoId++;
  return new Promise((resolve, reject) => {
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const armar = () => {
      clearTimeout(relogio);
      relogio = setTimeout(() => {
        limpar();
        descartar(w);
        reject(erroLocal('a placa de vídeo parou de responder. Tente de novo ou troque a opção.'));
      }, limiteMs);
    };
    const limpar = () => { clearTimeout(relogio); sinal?.removeEventListener('abort', aoAbortar); w.onmessage = null; w.onerror = null; };
    function aoAbortar() { limpar(); descartar(w); reject(new DOMException('Transcrição cancelada.', 'AbortError')); }
    if (sinal?.aborted) { aoAbortar(); return; }
    sinal?.addEventListener('abort', aoAbortar, { once: true });
    w.onmessage = ({ data }) => {
      armar();
      if (data?.tipo === 'download') {
        progresso(`Baixando o modelo (só na primeira vez): ${Math.round(data.mb)} de ${Math.round(data.totalMb)} MB…`, data.totalMb ? Math.min(100, (data.mb / data.totalMb) * 100) : 0);
      } else if (data?.tipo === 'resultado' && data.id === id) {
        limpar();
        resolve(data.chunks ?? []);
      } else if (data?.tipo === 'erro') {
        limpar();
        descartar(w);
        reject(erroLocal(String(data.mensagem)));
      }
    };
    w.onerror = (e) => {
      limpar();
      descartar(w);
      const msg = (e as { message?: string })?.message;
      reject(erroLocal(msg || 'a thread do Whisper parou (memória da placa de vídeo insuficiente?).'));
    };
    armar();
    w.postMessage({ tipo: 'transcrever', id, modelo, audio }, [audio.buffer]);
  });
}

function parcialValido(p: Reuniao['transcricaoParcial']): BlocoLocal[] {
  const d = p?.dados as Partial<ParcialLocal> | undefined;
  return d?.motor === 'local' && Array.isArray(d.blocos) ? d.blocos : [];
}

/**
 * Transcreve com o Whisper no navegador, um trecho gravado por vez, salvando cada trecho pronto
 * (`aoSalvarParcial`) para retomar depois. Sem identificação de falantes.
 */
export async function transcreverLocal(
  r: Reuniao, cfg: Config, progresso: (etapa: string, pct: number) => void,
  aoSalvarParcial: (p: Reuniao['transcricaoParcial']) => Promise<void>, sinal?: AbortSignal, deps?: Partial<DepsLocal>,
): Promise<Transcricao> {
  const criar = deps?.criarWorker ?? criarWorkerPadrao;
  const decodificar = deps?.decodificar ?? decodificarPadrao;
  const limite = deps?.limiteMs ?? limitePadrao;
  const modelo: ModeloLocal = cfg.modeloLocal ?? 'turbo-leve';
  const trechos = await obterSegmentosAudio(r.id);
  if (trechos.length === 0) throw new Error('Não há áudio gravado nesta reunião.');

  const prontos = new Map(parcialValido(r.transcricaoParcial).map((b) => [b.segmento, b]));
  const blocos: BlocoLocal[] = trechos.filter((t) => prontos.has(t.segmento)).map((t) => prontos.get(t.segmento)!);
  for (let i = 0; i < trechos.length; i++) {
    const { segmento, inicioSeg, blob } = trechos[i];
    if (prontos.has(segmento)) continue;
    if (sinal?.aborted) throw new DOMException('Transcrição cancelada.', 'AbortError');
    progresso(`Transcrevendo neste computador (trecho ${i + 1} de ${trechos.length})…`, (i / trechos.length) * 100);
    const audio = await decodificar(blob);
    const chunks = await pedir(worker(criar), modelo, audio, progresso, sinal, limite(audio.length / TAXA));
    const segmentos: Segmento[] = [];
    chunks.forEach((c, k) => {
      const texto = String(c.text ?? '').trim();
      if (!texto) return;
      const ini = Number(c.timestamp?.[0]) || 0;
      const fim = c.timestamp?.[1] == null ? ini : Number(c.timestamp[1]) || ini;
      segmentos.push({ id: `l${segmento}-${k}`, inicio: inicioSeg + ini, fim: inicioSeg + fim, falanteId: '?', texto });
    });
    blocos.push({ segmento, segmentos });
    await aoSalvarParcial({ blocosConcluidos: blocos.length, dados: { motor: 'local', blocos: [...blocos] } satisfies ParcialLocal });
  }
  progresso('Transcrição concluída.', 100);
  const segmentos = blocos.flatMap((b) => b.segmentos).sort((a, b) => a.inicio - b.inicio);
  const falantes: Falante[] = [{ id: '?', confianca: 'baixa' }];
  return { segmentos, falantes, origem: 'local' };
}

/** Se este navegador pode transcrever aqui: WebGPU com shader-f16, fora de telas pequenas. */
export async function suporteLocal(): Promise<{ ok: boolean; placa?: string; motivo?: string }> {
  if (typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches) {
    return { ok: false, motivo: 'tela pequena' };
  }
  const gpu = (globalThis.navigator as { gpu?: { requestAdapter(o?: unknown): Promise<any> } } | undefined)?.gpu;
  if (!gpu) return { ok: false, motivo: 'sem WebGPU' };
  let adaptador: any;
  try {
    adaptador = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  } catch {
    adaptador = null;
  }
  if (!adaptador) return { ok: false, motivo: 'nenhuma placa de vídeo disponível' };
  const info = adaptador.info ?? {};
  const placa = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || undefined;
  if (!adaptador.features?.has?.('shader-f16')) return { ok: false, placa, motivo: 'a placa de vídeo não aceita shader-f16' };
  return { ok: true, placa };
}

/** Todos os arquivos do modelo estão no cache do navegador? */
export async function modeloBaixado(m: ModeloLocal): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open('transformers-cache');
    for (const u of MODELOS[m].arquivos) if (!(await cache.match(u))) return false;
    return true;
  } catch {
    return false;
  }
}
