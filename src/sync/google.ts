import { ErroAutenticacao } from './drive';

const ESCOPO = 'https://www.googleapis.com/auth/drive.appdata';
const SCRIPT = 'https://accounts.google.com/gsi/client';
const CHAVE_CONECTADO = 'sync.conectado';
/** Token guardado para o app reaberto dentro da validade (1 h) não precisar de janela. Só dá acesso à pasta oculta do app. */
const CHAVE_TOKEN = 'sync.token';
/** Renova o token um pouco antes de vencer. */
const MARGEM_MS = 60_000;

type RespostaToken = { access_token?: string; expires_in?: number; error?: string; error_description?: string };

let carregando: Promise<void> | undefined;
/** Carrega uma vez o script do Google Identity Services. */
function carregarGis(): Promise<void> {
  if ((window as any).google?.accounts?.oauth2) return Promise.resolve();
  carregando ??= new Promise<void>((res, rej) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => res();
    s.onerror = () => { carregando = undefined; rej(new Error('Não foi possível carregar o login do Google. Verifique a internet.')); };
    document.head.appendChild(s);
  });
  return carregando;
}

export type SessaoGoogle = ReturnType<typeof criarSessaoGoogle>;

/** Login com o Google (token de acesso no navegador, escopo só da pasta oculta do app no Drive). */
export function criarSessaoGoogle(clientId: string, carregar: () => Promise<void> = carregarGis) {
  let token: string | undefined;
  let expiraEm = 0;
  let pendente: Promise<string> | undefined;
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE_TOKEN) ?? 'null') as { clientId: string; token: string; expiraEm: number } | null;
    if (g?.clientId === clientId) { token = g.token; expiraEm = g.expiraEm; }
  } catch { /* guardado inválido: entra de novo */ }

  function pedir(prompt: string): Promise<string> {
    pendente ??= (async () => {
      await carregar();
      const oauth2 = (window as any).google.accounts.oauth2;
      const r = await new Promise<RespostaToken>((res) => {
        const cliente = oauth2.initTokenClient({
          client_id: clientId,
          scope: ESCOPO,
          callback: res,
          error_callback: (e: { type?: string; message?: string }) => res({ error: e?.type ?? 'erro', error_description: e?.message }),
        });
        cliente.requestAccessToken({ prompt });
      });
      if (r.error || !r.access_token) throw new ErroAutenticacao();
      token = r.access_token;
      expiraEm = Date.now() + (r.expires_in ?? 3600) * 1000;
      localStorage.setItem(CHAVE_CONECTADO, '1');
      localStorage.setItem(CHAVE_TOKEN, JSON.stringify({ clientId, token, expiraEm }));
      return token;
    })().finally(() => { pendente = undefined; });
    return pendente;
  }

  return {
    /** Abre a janela do Google: só a partir de um toque do usuário (o navegador bloqueia janelas automáticas). */
    async entrar(): Promise<void> {
      await pedir(localStorage.getItem(CHAVE_CONECTADO) === '1' ? '' : 'consent');
    },
    /** Token válido, sem janela. Vencido: ErroAutenticacao (a tela pede para entrar de novo). */
    async token(): Promise<string> {
      if (token && Date.now() < expiraEm - MARGEM_MS) return token;
      throw new ErroAutenticacao();
    },
    async sair(): Promise<void> {
      const t = token;
      token = undefined;
      expiraEm = 0;
      localStorage.removeItem(CHAVE_CONECTADO);
      localStorage.removeItem(CHAVE_TOKEN);
      if (t && (window as any).google?.accounts?.oauth2) {
        await new Promise<void>((res) => (window as any).google.accounts.oauth2.revoke(t, () => res()));
      }
    },
    conectado(): boolean {
      return localStorage.getItem(CHAVE_CONECTADO) === '1';
    },
  };
}
