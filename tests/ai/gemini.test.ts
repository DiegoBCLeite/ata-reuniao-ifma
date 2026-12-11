import { describe, it, expect, vi, beforeEach } from 'vitest';
import { enviarArquivoGemini, gerarConteudo } from '../../src/ai/gemini';

const KEY = 'CHAVE-SECRETA-123';
const json = (o: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(o), { status, headers });

let fetchMock: ReturnType<typeof vi.fn>;
const esperar = vi.fn(async (_ms: number) => {});
beforeEach(() => {
  esperar.mockClear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

describe('enviarArquivoGemini', () => {
  it('start -> upload -> PROCESSING -> ACTIVE', async () => {
    const blob = new Blob([new Uint8Array(100)], { type: 'audio/webm' });
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 200, headers: { 'x-goog-upload-url': 'https://up.example/abc' } }))
      .mockResolvedValueOnce(json({ file: { name: 'files/f1', uri: 'https://u/f1', state: 'PROCESSING' } }))
      .mockResolvedValueOnce(json({ name: 'files/f1', uri: 'https://u/f1', state: 'PROCESSING' }))
      .mockResolvedValueOnce(json({ name: 'files/f1', uri: 'https://u/f1', state: 'ACTIVE' }));
    const r = await enviarArquivoGemini(blob, 'audio/webm', KEY, { esperar });
    expect(r).toEqual({ uri: 'https://u/f1', name: 'files/f1' });
    expect(fetchMock).toHaveBeenCalledTimes(4);

    const [u1, i1] = fetchMock.mock.calls[0];
    expect(u1).toBe('https://generativelanguage.googleapis.com/upload/v1beta/files');
    expect(i1.method).toBe('POST');
    expect(i1.headers['x-goog-api-key']).toBe(KEY);
    expect(i1.headers['X-Goog-Upload-Protocol']).toBe('resumable');
    expect(i1.headers['X-Goog-Upload-Command']).toBe('start');
    expect(i1.headers['X-Goog-Upload-Header-Content-Length']).toBe('100');
    expect(i1.headers['X-Goog-Upload-Header-Content-Type']).toBe('audio/webm');
    expect(JSON.parse(i1.body)).toEqual({ file: { display_name: 'reuniao' } });

    const [u2, i2] = fetchMock.mock.calls[1];
    expect(u2).toBe('https://up.example/abc');
    expect(i2.headers['X-Goog-Upload-Offset']).toBe('0');
    expect(i2.headers['X-Goog-Upload-Command']).toBe('upload, finalize');
    expect(i2.headers['Content-Length']).toBeUndefined();
    expect(i2.body).toBe(blob);

    const [u3, i3] = fetchMock.mock.calls[2];
    expect(u3).toBe('https://generativelanguage.googleapis.com/v1beta/files/f1');
    expect(i3.headers['x-goog-api-key']).toBe(KEY);
    expect(esperar).toHaveBeenCalledWith(2000);
    for (const [u] of fetchMock.mock.calls) expect(String(u)).not.toContain(KEY);
  });

  it('FAILED lança erro em pt-BR', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { headers: { 'x-goog-upload-url': 'https://up.example/abc' } }))
      .mockResolvedValueOnce(json({ file: { name: 'files/f1', uri: 'u', state: 'PROCESSING' } }))
      .mockResolvedValueOnce(json({ name: 'files/f1', uri: 'u', state: 'FAILED' }));
    await expect(enviarArquivoGemini(new Blob(['a']), 'audio/webm', KEY, { esperar })).rejects.toThrow(
      'O Gemini não conseguiu processar o áudio.',
    );
  });

  it('erro HTTP no upload não vaza a chave', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'API key not valid' } }, 403));
    const p = enviarArquivoGemini(new Blob(['a']), 'audio/webm', KEY, { esperar });
    await expect(p).rejects.toThrow(/403/);
    await p.catch((e) => expect(String(e.message)).not.toContain(KEY));
  });
});

describe('gerarConteudo', () => {
  it('retorna o JSON parseado', async () => {
    fetchMock.mockResolvedValueOnce(json({ candidates: [1] }));
    const r = await gerarConteudo('gemini-x', { contents: [] }, KEY);
    expect(r).toEqual({ candidates: [1] });
    const [u, i] = fetchMock.mock.calls[0];
    expect(u).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent');
    expect(i.headers['x-goog-api-key']).toBe(KEY);
    expect(i.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(i.body)).toEqual({ contents: [] });
  });

  it('erro: status e mensagem da API, sem a chave', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'Modelo inválido' } }, 400));
    const p = gerarConteudo('x', {}, KEY);
    await expect(p).rejects.toThrow(/400.*Modelo inválido/);
    await p.catch((e) => expect(String(e.message)).not.toContain(KEY));
  });
});
