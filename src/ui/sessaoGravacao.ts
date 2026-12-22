import type { EventoGravador, Gravador } from '../recording/recorder';

export interface Ouvintes { aoNivel(n: number): void; aoEvento(e: EventoGravador): void }

export interface Sessao {
  reuniaoId: string;
  gravador: Gravador;
  /** Ouvintes da tela atual; null quando a tela de gravação não está montada. */
  ouvintes: Ouvintes | null;
  ultimoEvento?: EventoGravador;
  ultimoNivel: number;
  /** Solta a trava que avisa as outras abas. */
  soltar?: () => void;
}

const sessoes = new Map<string, Sessao>();

export function obterSessao(reuniaoId: string): Sessao | undefined {
  return sessoes.get(reuniaoId);
}

export function sessoesAtivas(): string[] {
  return [...sessoes.keys()];
}

/** Cria o Gravador via `criar` (que recebe os callbacks a repassar) e o guarda na sessão. */
export function registrarSessao(reuniaoId: string, criar: (cb: Ouvintes) => Gravador): Sessao {
  const sessao = { reuniaoId, ouvintes: null, ultimoNivel: 0 } as unknown as Sessao;
  sessao.gravador = criar({
    aoNivel: (n) => { sessao.ultimoNivel = n; sessao.ouvintes?.aoNivel(n); },
    aoEvento: (e) => { sessao.ultimoEvento = e; sessao.ouvintes?.aoEvento(e); },
  });
  sessoes.set(reuniaoId, sessao);
  sessao.soltar = travar(reuniaoId);
  proteger();
  return sessao;
}

export function encerrarSessao(reuniaoId: string): void {
  sessoes.get(reuniaoId)?.soltar?.();
  sessoes.delete(reuniaoId);
  if (sessoes.size === 0) desproteger();
}

// ---- outras abas: a trava existe enquanto a gravação existir e some sozinha se a aba fechar ----
const TRAVA = 'ata-gravacao:';
const locks = () => (navigator as Navigator & { locks?: LockManager }).locks;

function travar(id: string): () => void {
  let soltar = () => {};
  const ate = new Promise<void>((ok) => { soltar = ok; });
  void locks()?.request(TRAVA + id, () => ate).catch(() => {});
  return soltar;
}

/** Reuniões sendo gravadas agora em outra aba ou janela deste navegador. */
export async function gravandoEmOutraAba(): Promise<string[]> {
  try {
    const { held = [] } = (await locks()?.query()) ?? {};
    return held.map((l) => l.name ?? '').filter((n) => n.startsWith(TRAVA)).map((n) => n.slice(TRAVA.length))
      .filter((id) => !sessoes.has(id));
  } catch {
    return [];
  }
}

// ---- fechar ou recarregar a página: o navegador pergunta antes e, se recarregar, a gravação volta sozinha ----
const CHAVE = 'ata.gravando';
/** Depois disso, a página não foi recarregada no meio da reunião: o usuário decide pelo aviso do início. */
const VALIDADE_MS = 2 * 60_000;
let batida: ReturnType<typeof setInterval> | undefined;
let retomada: string | undefined;

const confirmarSaida = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };

function marcarVida() {
  const viva = [...sessoes.values()].find((s) => s.gravador.estado === 'gravando' || s.gravador.religando);
  try {
    if (viva) sessionStorage.setItem(CHAVE, JSON.stringify({ id: viva.reuniaoId, em: Date.now() }));
    else sessionStorage.removeItem(CHAVE);
  } catch { /* sem sessionStorage: só não retoma sozinho */ }
}

function proteger() {
  if (batida) return;
  window.addEventListener('beforeunload', confirmarSaida);
  window.addEventListener('pagehide', marcarVida);
  batida = setInterval(marcarVida, 2000);
}

function desproteger() {
  clearInterval(batida);
  batida = undefined;
  window.removeEventListener('beforeunload', confirmarSaida);
  window.removeEventListener('pagehide', marcarVida);
  try { sessionStorage.removeItem(CHAVE); } catch { /* ignora */ }
}

/**
 * Ao abrir o app: se esta aba estava gravando há instantes (página recarregada) e o microfone segue permitido,
 * devolve a reunião cuja gravação deve continuar. Uma gravação pausada pelo usuário nunca recomeça sozinha.
 */
export async function gravacaoParaRetomar(agora = Date.now()): Promise<string | undefined> {
  try {
    const salvo = JSON.parse(sessionStorage.getItem(CHAVE) ?? 'null') as { id: string; em: number } | null;
    sessionStorage.removeItem(CHAVE);
    if (!salvo || agora - salvo.em > VALIDADE_MS) return undefined;
    const permissao = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    if (permissao.state !== 'granted' || (await gravandoEmOutraAba()).length > 0) return undefined;
    retomada = salvo.id;
    return salvo.id;
  } catch {
    return undefined;
  }
}

/** A tela de gravação consome o pedido de retomada uma única vez. */
export function consumirRetomada(id: string): boolean {
  if (retomada !== id) return false;
  retomada = undefined;
  return true;
}
