import { describe, it, expect, vi } from 'vitest';
import { fetchComRetry, ErroCota, ErroConexao, ErroHttp, tipoDeErro } from '../../src/ai/http';

const resp = (status: number, headers: Record<string, string> = {}) =>
  new Response(status === 200 ? '{}' : 'x', { status, headers });

function setup(respostas: Array<Response | Error>) {
  const fetchMock = vi.fn();
  for (const r of respostas) {
    if (r instanceof Error) fetchMock.mockRejectedValueOnce(r);
    else fetchMock.mockResolvedValueOnce(r);
  }
  vi.stubGlobal('fetch', fetchMock);
  const esperar = vi.fn(async (_ms: number) => {});
  return { fetchMock, esperar };
}

describe('fetchComRetry', () => {
  it('429, 429, 200 resolve em 3 chamadas', async () => {
    const { fetchMock, esperar } = setup([resp(429), resp(429), resp(200)]);
    const r = await fetchComRetry('http://x', {}, { esperar });
    expect(r.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(esperar.mock.calls.map((c) => c[0])).toEqual([5000, 20000]);
  });

  it('429 x4 lança ErroCota', async () => {
    const { fetchMock, esperar } = setup([resp(429), resp(429), resp(429), resp(429)]);
    await expect(fetchComRetry('http://x', {}, { esperar })).rejects.toBeInstanceOf(ErroCota);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('mensagem do ErroCota em pt-BR', async () => {
    const { esperar } = setup([resp(429), resp(429), resp(429), resp(429)]);
    await expect(fetchComRetry('http://x', {}, { esperar })).rejects.toThrow(
      'Cota do Gemini esgotada ou limite de requisições atingido.',
    );
  });

  it('respeita Retry-After (segundos)', async () => {
    const { esperar } = setup([resp(429, { 'Retry-After': '7' }), resp(200)]);
    await fetchComRetry('http://x', {}, { esperar });
    expect(esperar).toHaveBeenCalledWith(7000);
  });

  it('400 não é repetido', async () => {
    const { fetchMock, esperar } = setup([resp(400)]);
    const r = await fetchComRetry('http://x', {}, { esperar });
    expect(r.status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(esperar).not.toHaveBeenCalled();
  });

  it('erro de rede e depois 200 resolve', async () => {
    const { fetchMock, esperar } = setup([new TypeError('Failed to fetch'), resp(200)]);
    const r = await fetchComRetry('http://x', {}, { esperar });
    expect(r.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('erro de rede persistente relança o último erro', async () => {
    const { fetchMock, esperar } = setup([1, 2, 3, 4].map(() => new TypeError('Failed to fetch')));
    await expect(fetchComRetry('http://x', {}, { esperar })).rejects.toThrow('Failed to fetch');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('servidor sobrecarregado (503): insiste por cerca de 2 minutos antes de desistir', async () => {
    const { fetchMock, esperar } = setup([resp(503), resp(503), resp(503), resp(503), resp(503), resp(503), resp(200)]);
    await expect(fetchComRetry('http://x', {}, { esperar })).resolves.toBeInstanceOf(Response);
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(esperar.mock.calls.map(([ms]) => ms)).toEqual([2000, 4000, 8000, 16000, 32000, 60000]);
  });

  it('servidor sobrecarregado até o fim: mensagem clara pedindo para esperar', async () => {
    const { esperar } = setup(Array.from({ length: 7 }, () => resp(503)));
    const e = await fetchComRetry('http://x', {}, { esperar }).catch((x) => x);
    expect(e).toBeInstanceOf(ErroHttp);
    expect(e.message).toBe('O servidor do Gemini está sobrecarregado no momento (erro 503). Espere alguns minutos e toque em Tentar de novo.');
  });

  it('cota (429) continua com 3 novas tentativas', async () => {
    const { fetchMock, esperar } = setup([resp(429), resp(429), resp(429), resp(429)]);
    await expect(fetchComRetry('http://x', {}, { esperar })).rejects.toBeInstanceOf(ErroCota);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('5xx persistente lança Error com o status', async () => {
    const { esperar } = setup(Array.from({ length: 7 }, () => resp(503)));
    await expect(fetchComRetry('http://x', {}, { esperar })).rejects.toThrow(/503/);
  });

  it('funciona com fake timers quando esperar não é injetado', async () => {
    vi.useFakeTimers();
    try {
      const { fetchMock } = setup([resp(500), resp(200)]);
      const p = fetchComRetry('http://x', {}, { baseMs: 10 });
      await vi.advanceTimersByTimeAsync(10);
      expect((await p).status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('fetchComRetry - cancelamento, tempo e provedor', () => {
  it('AbortError do chamador não é repetido', async () => {
    const c = new AbortController();
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      c.abort();
      throw init.signal?.reason ?? new DOMException('x', 'AbortError');
    });
    vi.stubGlobal('fetch', fetchMock);
    const e = await fetchComRetry('http://x', {}, { esperar: async () => {}, sinal: c.signal }).catch((x) => x);
    expect(e.name).toBe('AbortError');
    expect(tipoDeErro(e)).toBe('cancelado');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sinal já cancelado nem chama o fetch', async () => {
    const { fetchMock } = setup([resp(200)]);
    const c = new AbortController(); c.abort();
    await expect(fetchComRetry('http://x', {}, { sinal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cancelar durante a espera entre tentativas termina na hora', async () => {
    setup([resp(503), resp(200)]);
    const c = new AbortController();
    const esperar = () => { c.abort(); return new Promise<void>(() => {}); }; // espera que nunca acaba
    await expect(fetchComRetry('http://x', {}, { esperar, sinal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('tempo esgotado conta como erro de rede (repete) e no fim vira ErroConexao', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_res, rej) => {
        init.signal?.addEventListener('abort', () => rej(init.signal!.reason));
      }));
      vi.stubGlobal('fetch', fetchMock);
      const p = fetchComRetry('http://x', {}, { esperar: async () => {}, timeoutMs: 1000, tentativas: 1, provedor: 'Groq' }).catch((x) => x);
      await vi.advanceTimersByTimeAsync(2500);
      const e = await p;
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(e).toBeInstanceOf(ErroConexao);
      expect(e.message).toContain('Groq');
      expect(tipoDeErro(e)).toBe('conexao');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Retry-After é limitado a 60 s', async () => {
    const { esperar } = setup([resp(503, { 'Retry-After': '3600' }), resp(200)]);
    await fetchComRetry('http://x', {}, { esperar });
    expect(esperar).toHaveBeenCalledWith(60000);
  });

  it('429 da cota do dia não insiste', async () => {
    const corpo = JSON.stringify({ error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }, { retryDelay: '30s' }] } });
    const { fetchMock, esperar } = setup([new Response(corpo, { status: 429 })]);
    const e = await fetchComRetry('http://x', {}, { esperar }).catch((x) => x);
    expect(e).toBeInstanceOf(ErroCota);
    expect(e.limite).toEqual({ dia: true, esperaMs: 30000 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('429 por minuto espera o tempo que o Gemini informa no corpo', async () => {
    const corpo = JSON.stringify({ error: { details: [{ violations: [{ quotaId: 'InputTokensPerMinute-FreeTier' }] }, { retryDelay: '41.5s' }] } });
    const { esperar } = setup([new Response(corpo, { status: 429 }), resp(200)]);
    expect((await fetchComRetry('http://x', {}, { esperar })).status).toBe(200);
    expect(esperar).toHaveBeenCalledWith(41500);
  });

  it('429 com espera longa desiste na hora e informa quanto falta', async () => {
    const { fetchMock, esperar } = setup([resp(429, { 'Retry-After': '1800' })]);
    const e = await fetchComRetry('http://x', {}, { esperar }).catch((x) => x);
    expect(e.limite.esperaMs).toBe(1_800_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('mensagens usam o nome do provedor', async () => {
    let s = setup([resp(429), resp(429)]);
    await expect(fetchComRetry('http://x', {}, { esperar: s.esperar, tentativas: 1, provedor: 'Groq' }))
      .rejects.toThrow('Cota da Groq esgotada');
    s = setup([resp(503), resp(503)]);
    const e = await fetchComRetry('http://x', {}, { esperar: s.esperar, tentativas: 1, provedor: 'Groq' }).catch((x) => x);
    expect(e.message).toBe('O servidor da Groq está sobrecarregado no momento (erro 503). Espere alguns minutos e toque em Tentar de novo.');
    expect(e).toBeInstanceOf(ErroHttp);
  });

  it('tipoDeErro distingue cota, chave e outros', () => {
    expect(tipoDeErro(new ErroCota('Groq'))).toBe('cota');
    expect(tipoDeErro(new ErroHttp('Gemini', 403, 'x'))).toBe('chave');
    expect(tipoDeErro(new ErroHttp('Gemini', 401, 'x'))).toBe('chave');
    expect(tipoDeErro(new ErroHttp('Gemini', 400, 'Falha (erro 400): API key not valid. Please pass a valid API key.'))).toBe('chave');
    // 400 sem relação com a chave (áudio ou pedido inválido) não manda o usuário conferir a chave
    expect(tipoDeErro(new ErroHttp('Gemini', 400, 'Falha (erro 400): Invalid argument: audio'))).toBe('outro');
    expect(tipoDeErro(new ErroHttp('Gemini', 503, 'x'))).toBe('outro');
    expect(tipoDeErro(new Error('x'))).toBe('outro');
  });
});
