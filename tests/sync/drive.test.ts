import { beforeEach, describe, expect, it, vi } from 'vitest';
import { criarDrive, ErroAutenticacao } from '../../src/sync/drive';

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const sem = async () => {};
let fetchMock: ReturnType<typeof vi.fn>;
const drive = () => criarDrive(async () => 'TOKEN', { esperar: sem });

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

async function lerCorpo(b: Blob): Promise<string> {
  return b.text();
}

describe('criarDrive', () => {
  it('listar junta as páginas e lê versão e props', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ files: [{ id: '1', name: 'a.json', size: '10', appProperties: { versao: '5', inicio: '0' } }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(json({ files: [{ id: '2', name: 'b.json' }] }));
    const lista = await drive().listar();
    expect(lista).toEqual([
      { id: '1', nome: 'a.json', versao: 5, tamanho: 10, props: { versao: '5', inicio: '0' } },
      { id: '2', nome: 'b.json', versao: 0, tamanho: 0, props: {} },
    ]);
    const [u1, i1] = fetchMock.mock.calls[0];
    const url1 = new URL(u1);
    expect(url1.origin + url1.pathname).toBe('https://www.googleapis.com/drive/v3/files');
    expect(url1.searchParams.get('spaces')).toBe('appDataFolder');
    expect(i1.headers.Authorization).toBe('Bearer TOKEN');
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('pageToken')).toBe('p2');
  });

  it('enviar sem id cria o arquivo na pasta do app (multipart)', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'n1', name: 'reuniao-a.json', size: '2', appProperties: { versao: '123' } }));
    const a = await drive().enviar('reuniao-a.json', '{}', 'application/json', 123);
    expect(a).toEqual({ id: 'n1', nome: 'reuniao-a.json', versao: 123, tamanho: 2, props: { versao: '123' } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(new URL(url).origin + new URL(url).pathname).toBe('https://www.googleapis.com/upload/drive/v3/files');
    expect(new URL(url).searchParams.get('uploadType')).toBe('multipart');
    expect(init.method).toBe('POST');
    const corpo = await lerCorpo(init.body);
    expect(corpo).toContain('"parents":["appDataFolder"]');
    expect(corpo).toContain('"appProperties":{"versao":"123"}');
    expect(corpo).toContain('"name":"reuniao-a.json"');
  });

  it('enviar com id atualiza (PATCH) sem parents e com props extras', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'x', name: 'audio-a-0.webm', appProperties: { versao: '9', inicio: '0', fim: '9' } }));
    await drive().enviar('audio-a-0.webm', new Blob(['zz']), 'audio/webm', 9, 'x', { inicio: '0', fim: '9' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(new URL(url).pathname).toBe('/upload/drive/v3/files/x');
    expect(init.method).toBe('PATCH');
    const corpo = await lerCorpo(init.body);
    expect(corpo).not.toContain('parents');
    expect(corpo).toContain('"appProperties":{"versao":"9","inicio":"0","fim":"9"}');
  });

  it('baixarTexto e baixarBinario usam alt=media', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"a":1}')).mockResolvedValueOnce(new Response(new Uint8Array([1, 2])));
    expect(await drive().baixarTexto('f1')).toBe('{"a":1}');
    expect(new Uint8Array(await drive().baixarBinario('f2'))).toEqual(new Uint8Array([1, 2]));
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('alt')).toBe('media');
  });

  it('401 vira ErroAutenticacao', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'Invalid Credentials' } }, 401));
    await expect(drive().listar()).rejects.toBeInstanceOf(ErroAutenticacao);
  });

  it('apagar: 404 conta como sucesso; outro erro lança', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(json({}, 404)).mockResolvedValueOnce(json({}, 403));
    await drive().apagar('a');
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
    await drive().apagar('b');
    await expect(drive().apagar('c')).rejects.toThrow();
  });
});
