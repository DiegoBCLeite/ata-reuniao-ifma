import { describe, it, expect, vi } from 'vitest';
import { fetchComRetry, ErroCota } from '../../src/ai/http';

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
    expect(esperar.mock.calls.map((c) => c[0])).toEqual([2000, 4000]);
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

  it('5xx persistente lança Error com o status', async () => {
    const { esperar } = setup([resp(503), resp(503), resp(503), resp(503)]);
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
