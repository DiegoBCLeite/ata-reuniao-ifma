import { aoMudarDados, obterConfig } from '../storage/db';
import { criarDrive, ErroAutenticacao, type Drive } from './drive';
import { criarSessaoGoogle, type SessaoGoogle } from './google';
import { recuperarCopiaConflito, sincronizar, type Aviso, type Resultado } from './motor';

export type EstadoSync =
  | { tipo: 'desligada' }
  | { tipo: 'sincronizando'; texto: string }
  | { tipo: 'ok'; ultima: number }
  | { tipo: 'pendente'; ultima?: number }
  | { tipo: 'reentrar' }
  | { tipo: 'erro'; mensagem: string; ultima?: number };

type Deps = {
  obterSessao: () => Promise<SessaoGoogle | undefined>;
  motor: (drive: Drive, progresso: (texto: string) => void) => Promise<Resultado>;
  recuperar: (drive: Drive, copiaId: string) => Promise<{ id: string }>;
  esperaMs: number;
  agora: () => number;
};

const CHAVE_ULTIMA = 'sync.ultima';
const CHAVE_AVISOS = 'sync.avisos';

let sessoes = new Map<string, SessaoGoogle>();
/** Sessão do Google para o ID do cliente salvo em Configurações (sem ID, não há sincronização). */
export async function sessaoPadrao(): Promise<SessaoGoogle | undefined> {
  const { googleClientId } = await obterConfig();
  const id = googleClientId?.trim();
  if (!id) return undefined;
  let s = sessoes.get(id);
  if (!s) sessoes.set(id, (s = criarSessaoGoogle(id)));
  return s;
}

const PADRAO: Deps = {
  obterSessao: sessaoPadrao, motor: sincronizar, recuperar: recuperarCopiaConflito, esperaMs: 5000, agora: () => Date.now(),
};
let deps: Deps = PADRAO;
let estado: EstadoSync = { tipo: 'desligada' };
const ouvintes = new Set<(e: EstadoSync, avisos: Aviso[]) => void>();
let execucao: Promise<void> | undefined;
let deNovo = false;
let espera: ReturnType<typeof setTimeout> | undefined;
let desligar: Array<() => void> = [];

const ultima = (): number | undefined => {
  const v = Number(localStorage.getItem(CHAVE_ULTIMA));
  return v > 0 ? v : undefined;
};
function lerAvisos(): Aviso[] {
  try { return JSON.parse(localStorage.getItem(CHAVE_AVISOS) ?? '[]'); } catch { return []; }
}
function emitir(e: EstadoSync = estado) {
  estado = e;
  const avisos = lerAvisos();
  for (const fn of [...ouvintes]) fn(estado, avisos);
}

/** Recebe o estado atual na hora e a cada mudança. Devolve o cancelamento. */
export function aoMudarEstado(fn: (e: EstadoSync, avisos: Aviso[]) => void): () => void {
  ouvintes.add(fn);
  fn(estado, lerAvisos());
  return () => { ouvintes.delete(fn); };
}

export function dispensarAviso(reuniaoId: string): void {
  localStorage.setItem(CHAVE_AVISOS, JSON.stringify(lerAvisos().filter((a) => a.reuniaoId !== reuniaoId)));
  emitir();
}

async function rodada(): Promise<void> {
  const sessao = await deps.obterSessao();
  if (!sessao || !sessao.conectado()) return emitir({ tipo: 'desligada' });
  if (!navigator.onLine) return emitir({ tipo: 'pendente', ultima: ultima() });
  emitir({ tipo: 'sincronizando', texto: 'Sincronizando…' });
  try {
    const drive = criarDrive(() => sessao.token());
    const { avisos, erros = [], pendente } = await deps.motor(drive, (texto) => emitir({ tipo: 'sincronizando', texto }));
    if (avisos.length) {
      const novos = new Set(avisos.map((a) => a.reuniaoId));
      localStorage.setItem(CHAVE_AVISOS, JSON.stringify([...lerAvisos().filter((a) => !novos.has(a.reuniaoId)), ...avisos]));
    }
    const agora = deps.agora();
    localStorage.setItem(CHAVE_ULTIMA, String(agora));
    // algo mudou aqui durante a rodada: outra rodada depois da espera
    if (pendente) agendar();
    if (erros.length) return emitir({ tipo: 'erro', mensagem: `Parte não sincronizou — ${erros.join('; ')}`, ultima: agora });
    emitir({ tipo: 'ok', ultima: agora });
  } catch (e) {
    if (e instanceof ErroAutenticacao) return emitir({ tipo: 'reentrar' });
    emitir({ tipo: 'erro', mensagem: e instanceof Error ? e.message : String(e), ultima: ultima() });
  }
}

/** Uma aba ou janela por vez (duas abas criariam arquivos repetidos no Drive). */
function comTrava(fn: () => Promise<void>): Promise<void> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? locks.request('ata-sync', fn) : fn();
}

/** Sincroniza já. Se uma rodada estiver em andamento, roda outra logo depois dela (nunca duas ao mesmo tempo). */
export function sincronizarAgora(): Promise<void> {
  if (execucao) {
    deNovo = true;
    return execucao;
  }
  execucao = (async () => {
    try {
      do {
        deNovo = false;
        await comTrava(rodada);
      } while (deNovo);
    } finally {
      execucao = undefined;
    }
  })();
  return execucao;
}

function agendar() {
  if (espera) clearTimeout(espera);
  espera = setTimeout(() => { espera = undefined; void sincronizarAgora(); }, deps.esperaMs);
}

/** Liga os gatilhos: ao abrir, ao voltar a internet ou o foco, e alguns segundos depois de salvar. */
export function iniciarSincronizacao(d: Partial<Deps> = {}): void {
  pararSincronizacao();
  deps = { ...PADRAO, ...d };
  const aoVoltar = () => { if (document.visibilityState === 'visible') void sincronizarAgora(); };
  const aoConectar = () => { void sincronizarAgora(); };
  document.addEventListener('visibilitychange', aoVoltar);
  window.addEventListener('online', aoConectar);
  desligar = [
    aoMudarDados(agendar),
    () => document.removeEventListener('visibilitychange', aoVoltar),
    () => window.removeEventListener('online', aoConectar),
  ];
  const inicial = setTimeout(() => void sincronizarAgora(), 0);
  desligar.push(() => clearTimeout(inicial));
}

/** Desliga os gatilhos (testes e troca de configuração). */
export function pararSincronizacao(): void {
  for (const fn of desligar) fn();
  desligar = [];
  if (espera) clearTimeout(espera);
  espera = undefined;
  deps = PADRAO;
  estado = { tipo: 'desligada' };
  sessoes = new Map();
}

/** Entra com o Google (tela de consentimento) e sincroniza em seguida. */
export async function entrarComGoogle(): Promise<void> {
  const sessao = await deps.obterSessao();
  if (!sessao) throw new Error('Preencha o ID do cliente Google em Configurações.');
  await sessao.entrar();
  await sincronizarAgora();
}

/** Sai da conta do Google neste aparelho. Os dados locais ficam. */
export async function sairDoGoogle(): Promise<void> {
  const sessao = await deps.obterSessao();
  await sessao?.sair();
  emitir({ tipo: 'desligada' });
}

/** Salva aqui, como reunião nova, a versão que perdeu num conflito. Devolve o id da reunião nova. */
export async function recuperarVersao(aviso: Aviso): Promise<string> {
  const sessao = await deps.obterSessao();
  if (!sessao || !aviso.copiaId) throw new Error('A cópia desta versão não está disponível.');
  const nova = await deps.recuperar(criarDrive(() => sessao.token()), aviso.copiaId);
  dispensarAviso(aviso.reuniaoId);
  return nova.id;
}
