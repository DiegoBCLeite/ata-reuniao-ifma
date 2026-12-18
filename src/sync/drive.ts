import { ErroHttp, fetchComRetry, type OpcoesRetry } from '../ai/http';

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const CAMPOS = 'id,name,size,appProperties';

export type ArquivoDrive = { id: string; nome: string; versao: number; tamanho: number; props: Record<string, string> };

/** O Google recusou o token (vencido ou revogado): é preciso entrar de novo. */
export class ErroAutenticacao extends Error {
  constructor(mensagem = 'Entre de novo com o Google.') {
    super(mensagem);
    this.name = 'ErroAutenticacao';
  }
}

type ArquivoApi = { id: string; name: string; size?: string; appProperties?: Record<string, string> };
const paraArquivo = (f: ArquivoApi): ArquivoDrive => ({
  id: f.id,
  nome: f.name,
  versao: Number(f.appProperties?.versao) || 0,
  tamanho: Number(f.size) || 0,
  props: f.appProperties ?? {},
});

export type Drive = ReturnType<typeof criarDrive>;

/** Cliente REST do Google Drive v3, restrito à pasta oculta do app (`appDataFolder`). */
export function criarDrive(obterToken: () => Promise<string>, opts: OpcoesRetry = {}) {
  async function chamar(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await obterToken();
    const r = await fetchComRetry(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } },
      { ...opts, provedor: 'Google Drive' });
    if (r.status === 401) throw new ErroAutenticacao();
    return r;
  }
  async function exigirOk(r: Response, contexto: string): Promise<Response> {
    if (r.ok) return r;
    let detalhe = '';
    try { detalhe = String((await r.json())?.error?.message ?? ''); } catch { /* corpo não é JSON */ }
    throw new ErroHttp('Google Drive', r.status, `${contexto} (erro ${r.status})${detalhe ? `: ${detalhe}` : ''}`);
  }

  return {
    async listar(): Promise<ArquivoDrive[]> {
      const todos: ArquivoDrive[] = [];
      let pagina: string | undefined;
      do {
        const u = new URL(API);
        u.searchParams.set('spaces', 'appDataFolder');
        u.searchParams.set('q', 'trashed=false');
        u.searchParams.set('pageSize', '1000');
        u.searchParams.set('fields', `nextPageToken,files(${CAMPOS})`);
        if (pagina) u.searchParams.set('pageToken', pagina);
        const r = await exigirOk(await chamar(u.toString()), 'Falha ao listar os arquivos do Drive');
        const j = (await r.json()) as { files?: ArquivoApi[]; nextPageToken?: string };
        todos.push(...(j.files ?? []).map(paraArquivo));
        pagina = j.nextPageToken;
      } while (pagina);
      return todos;
    },

    async baixarTexto(id: string): Promise<string> {
      return (await exigirOk(await chamar(`${API}/${id}?alt=media`), 'Falha ao baixar do Drive')).text();
    },

    async baixarBinario(id: string): Promise<ArrayBuffer> {
      return (await exigirOk(await chamar(`${API}/${id}?alt=media`), 'Falha ao baixar do Drive')).arrayBuffer();
    },

    async enviar(nome: string, conteudo: Blob | string, mime: string, versao: number, id?: string,
      props: Record<string, string> = {}): Promise<ArquivoDrive> {
      const meta: Record<string, unknown> = { name: nome, appProperties: { versao: String(versao), ...props } };
      if (!id) meta.parents = ['appDataFolder'];
      const limite = `ata-ifma-${Math.random().toString(36).slice(2)}`;
      const corpo = new Blob([
        `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
        `--${limite}\r\nContent-Type: ${mime}\r\n\r\n`,
        conteudo,
        `\r\n--${limite}--`,
      ]);
      const u = new URL(id ? `${UPLOAD}/${id}` : UPLOAD);
      u.searchParams.set('uploadType', 'multipart');
      u.searchParams.set('fields', CAMPOS);
      const r = await exigirOk(await chamar(u.toString(), {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${limite}` },
        body: corpo,
      }), 'Falha ao enviar ao Drive');
      return paraArquivo((await r.json()) as ArquivoApi);
    },

    async apagar(id: string): Promise<void> {
      const r = await chamar(`${API}/${id}`, { method: 'DELETE' });
      if (r.status === 404) return;
      await exigirOk(r, 'Falha ao apagar do Drive');
    },
  };
}
