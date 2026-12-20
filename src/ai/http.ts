export type Provedor = 'Gemini' | 'Groq' | 'Google Drive';
/** "o Gemini", "a Groq": para concordar as mensagens. */
export const artigo = (p: Provedor) => (p === 'Groq' ? 'a' : 'o');
const de = (p: Provedor) => `${p === 'Groq' ? 'da' : 'do'} ${p}`;
const com = (p: Provedor) => `com ${artigo(p)} ${p}`;

export class ErroCota extends Error {
  constructor(public readonly provedor: Provedor = 'Gemini',
    mensagem = `Cota ${de(provedor)} esgotada ou limite de requisições atingido.`) {
    super(mensagem);
    this.name = 'ErroCota';
  }
}

/** Resposta HTTP de erro do provedor (o status decide o texto mostrado ao usuário). */
export class ErroHttp extends Error {
  constructor(public readonly provedor: Provedor, public readonly status: number, mensagem: string) {
    super(mensagem);
    this.name = 'ErroHttp';
  }
}

/** Rede fora do ar ou tempo esgotado, depois de todas as tentativas. */
export class ErroConexao extends Error {
  constructor(public readonly provedor: Provedor, causa: unknown) {
    const detalhe = causa instanceof Error ? causa.message : String(causa);
    super(`Sem conexão ${com(provedor)}${detalhe ? ` (${detalhe})` : ''}.`);
    this.name = 'ErroConexao';
  }
}

export type TipoErro = 'cota' | 'chave' | 'conexao' | 'cancelado' | 'outro';

export function tipoDeErro(e: unknown): TipoErro {
  if (e instanceof ErroCota) return 'cota';
  if (e instanceof ErroHttp && (e.status === 401 || e.status === 403)) return 'chave';
  if (e instanceof ErroHttp && e.status === 400 && /api[ _-]?key/i.test(e.message)) return 'chave';
  if (e instanceof ErroConexao) return 'conexao';
  if (e instanceof Error && e.name === 'AbortError') return 'cancelado';
  return 'outro';
}

export const ehCancelamento = (e: unknown) => tipoDeErro(e) === 'cancelado';

export type OpcoesRetry = {
  /** Número de novas tentativas depois da primeira chamada (padrão 3). */
  tentativas?: number;
  /** Espera base em ms; a espera da tentativa n é baseMs * 2^n (padrão 2000). */
  baseMs?: number;
  /** Espera injetável (testes). */
  esperar?: (ms: number) => Promise<void>;
  /** Cancela a chamada (e as retentativas). Cancelamento não é repetido. */
  sinal?: AbortSignal;
  /** Tempo máximo de cada tentativa (padrão 120 s); estourar conta como erro de rede. */
  timeoutMs?: number;
  /** Nome usado nas mensagens de erro (padrão 'Gemini'). */
  provedor?: Provedor;
};

const RETRY_AFTER_MAX_MS = 60_000;
const TIMEOUT_PADRAO_MS = 120_000;
const esperarPadrao = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function retryAfterMs(r: Response): number | undefined {
  const v = r.headers.get('Retry-After');
  if (!v) return undefined;
  const s = Number(v);
  return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, RETRY_AFTER_MAX_MS) : undefined;
}

function erroCancelado(sinal: AbortSignal): Error {
  const motivo = sinal.reason;
  if (motivo instanceof Error && motivo.name === 'AbortError') return motivo;
  return new DOMException('Operação cancelada.', 'AbortError');
}

/** Sinal da tentativa: o do chamador combinado com o tempo máximo. */
function sinalDaTentativa(sinal: AbortSignal | undefined, timeoutMs: number): { sinal: AbortSignal; limpar(): void } {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(new DOMException('Tempo esgotado.', 'TimeoutError')), timeoutMs);
  const repassar = () => c.abort(sinal?.reason);
  sinal?.addEventListener('abort', repassar, { once: true });
  return { sinal: c.signal, limpar: () => { clearTimeout(t); sinal?.removeEventListener('abort', repassar); } };
}

/** A espera entre tentativas termina na hora se o chamador cancelar. */
function esperarOuCancelar(espera: Promise<void>, sinal?: AbortSignal): Promise<void> {
  if (!sinal) return espera;
  return new Promise<void>((res, rej) => {
    const cancelar = () => rej(erroCancelado(sinal));
    if (sinal.aborted) return cancelar();
    sinal.addEventListener('abort', cancelar, { once: true });
    espera.then(res, rej).finally(() => sinal.removeEventListener('abort', cancelar));
  });
}

/** fetch com retentativas em 429, 5xx e erro de rede/tempo esgotado. Outros 4xx voltam sem repetir. */
export async function fetchComRetry(url: string, init?: RequestInit, opts: OpcoesRetry = {}): Promise<Response> {
  // servidor sobrecarregado (5xx) costuma durar minutos: insiste mais (≈ 2 min no total) que na cota
  const tentativasCota = opts.tentativas ?? 3;
  const tentativasServidor = opts.tentativas ?? 6;
  const baseMs = opts.baseMs ?? 2000;
  const esperar = opts.esperar ?? esperarPadrao;
  const provedor = opts.provedor ?? 'Gemini';
  const { sinal } = opts;

  for (let n = 0; ; n++) {
    if (sinal?.aborted) throw erroCancelado(sinal);
    let resposta: Response | undefined;
    let erroRede: unknown;
    const tentativa = sinalDaTentativa(sinal, opts.timeoutMs ?? TIMEOUT_PADRAO_MS);
    try {
      resposta = await fetch(url, { ...init, signal: tentativa.sinal });
    } catch (e) {
      if (sinal?.aborted) throw erroCancelado(sinal);
      erroRede = e;
    } finally {
      tentativa.limpar();
    }

    if (resposta && resposta.status !== 429 && resposta.status < 500) return resposta;

    const limite = resposta && resposta.status >= 500 ? tentativasServidor : tentativasCota;
    if (n >= limite) {
      if (!resposta) throw new ErroConexao(provedor, erroRede);
      if (resposta.status === 429) throw new ErroCota(provedor);
      throw new ErroHttp(provedor, resposta.status,
        `O servidor ${de(provedor)} está sobrecarregado no momento (erro ${resposta.status}). Espere alguns minutos e toque em Tentar de novo.`);
    }
    const espera = (resposta && retryAfterMs(resposta)) ?? Math.min(baseMs * 2 ** n, RETRY_AFTER_MAX_MS);
    await esperarOuCancelar(esperar(espera), sinal);
  }
}
