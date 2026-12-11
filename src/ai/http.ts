export class ErroCota extends Error {
  constructor(mensagem = 'Cota do Gemini esgotada ou limite de requisições atingido.') {
    super(mensagem);
    this.name = 'ErroCota';
  }
}

export type OpcoesRetry = {
  /** Número de novas tentativas depois da primeira chamada (padrão 3). */
  tentativas?: number;
  /** Espera base em ms; a espera da tentativa n é baseMs * 2^n (padrão 2000). */
  baseMs?: number;
  /** Espera injetável (testes). */
  esperar?: (ms: number) => Promise<void>;
};

const esperarPadrao = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function retryAfterMs(r: Response): number | undefined {
  const v = r.headers.get('Retry-After');
  if (!v) return undefined;
  const s = Number(v);
  return Number.isFinite(s) && s >= 0 ? s * 1000 : undefined;
}

/** fetch com retentativas em 429, 5xx e erro de rede. Outros 4xx voltam sem repetir. */
export async function fetchComRetry(url: string, init?: RequestInit, opts: OpcoesRetry = {}): Promise<Response> {
  const tentativas = opts.tentativas ?? 3;
  const baseMs = opts.baseMs ?? 2000;
  const esperar = opts.esperar ?? esperarPadrao;

  for (let n = 0; ; n++) {
    let resposta: Response | undefined;
    let erroRede: unknown;
    try {
      resposta = await fetch(url, init);
    } catch (e) {
      erroRede = e;
    }

    if (resposta && resposta.status !== 429 && resposta.status < 500) return resposta;

    if (n >= tentativas) {
      if (!resposta) throw erroRede;
      if (resposta.status === 429) throw new ErroCota();
      throw new Error(`O servidor do Gemini respondeu com erro ${resposta.status}.`);
    }
    const espera = (resposta && retryAfterMs(resposta)) ?? baseMs * 2 ** n;
    await esperar(espera);
  }
}
