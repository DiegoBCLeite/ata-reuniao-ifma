// Fila de transcrição em segundo plano: uma reunião por vez, na ordem de entrada, guardada só neste
// aparelho (store `fila`). Continua enquanto o usuário navega ou grava outra reunião, e retoma do
// último trecho salvo quando o app é reaberto.
import { ErroHttp, ehCancelamento, tipoDeErro, type Provedor } from '../ai/http';
import { motorDe as motorPadrao, type Motor } from '../ai/motores';
import type { ItemFila, OpcaoTranscricao, Reuniao } from '../domain/types';
import {
  listarFila, obterConfig, obterItemFila, obterReuniao, removerItemFila, salvarItemFila, salvarReuniao,
} from '../storage/db';
import { textoErroIA } from '../ui/componentes/ErroIA';

export type VistaItem = ItemFila & { titulo: string; etapa?: string; pct?: number };
type Deps = { motorDe: (o: OpcaoTranscricao) => Motor; agora: () => number };

const PADRAO: Deps = { motorDe: motorPadrao, agora: () => Date.now() };
let deps: Deps = PADRAO;
let ativa = false;
let execucao: Promise<void> | undefined;
let deNovo = false;
let andamento: { reuniaoId: string; etapa: string; pct: number; ctl: AbortController } | undefined;

// ---- avisos para as telas ----
const ouvintes = new Set<(itens: VistaItem[]) => void>();
let base: VistaItem[] = [];

function emitir() {
  const itens = base.map((i) => (andamento?.reuniaoId === i.reuniaoId ? { ...i, etapa: andamento.etapa, pct: andamento.pct } : i));
  for (const fn of [...ouvintes]) {
    try { fn(itens); } catch { /* um ouvinte com erro não para a fila */ }
  }
}
async function recarregar() {
  const itens = await listarFila();
  base = await Promise.all(itens.map(async (i) => {
    const r = await obterReuniao(i.reuniaoId);
    return { ...i, titulo: r?.ficha?.motivo || 'Reunião sem motivo' };
  }));
  emitir();
}

/** Chama `fn` já com a fila atual e a cada mudança (inclusive o progresso). Devolve a função que cancela. */
export function aoMudarFila(fn: (itens: VistaItem[]) => void): () => void {
  ouvintes.add(fn);
  void recarregar().catch(() => {});
  return () => { ouvintes.delete(fn); };
}

// ---- operações ----
const semErro = ({ erro: _e, ...i }: ItemFila): ItemFila => i;

export async function enfileirar(reuniaoId: string, opcao: OpcaoTranscricao): Promise<void> {
  const r = await obterReuniao(reuniaoId);
  if (!r || r.transcricao) return;
  const existente = await obterItemFila(reuniaoId);
  if (existente?.estado === 'transcrevendo') return;
  if (existente && (existente.estado === 'na-fila' || existente.estado === 'erro')) return trocarOpcao(reuniaoId, opcao);
  await salvarItemFila({ reuniaoId, opcao, entrouEm: deps.agora(), estado: 'na-fila' });
  await mudou();
}

/** Só para itens na fila ou com erro. Descarta o andamento parcial da opção anterior (nunca uma transcrição pronta). */
export async function trocarOpcao(reuniaoId: string, opcao: OpcaoTranscricao): Promise<void> {
  const item = await obterItemFila(reuniaoId);
  if (!item || (item.estado !== 'na-fila' && item.estado !== 'erro')) return;
  if (item.opcao !== opcao) {
    const r = await obterReuniao(reuniaoId);
    if (r?.transcricaoParcial) await salvarReuniao({ ...r, transcricaoParcial: undefined });
  }
  await salvarItemFila({ ...semErro(item), opcao, estado: 'na-fila' });
  await mudou();
}

export async function tentarDeNovo(reuniaoId: string): Promise<void> {
  const item = await obterItemFila(reuniaoId);
  if (item?.estado !== 'erro') return;
  await salvarItemFila({ ...semErro(item), estado: 'na-fila' });
  await mudou();
}

/** Tira da fila; se estiver transcrevendo, interrompe (o andamento parcial fica salvo na reunião). */
export async function cancelar(reuniaoId: string): Promise<void> {
  await removerItemFila(reuniaoId);
  if (andamento?.reuniaoId === reuniaoId) andamento.ctl.abort();
  await recarregar();
}

/** Some com um item pronto ou já transcrito no outro aparelho. */
export async function dispensar(reuniaoId: string): Promise<void> {
  const item = await obterItemFila(reuniaoId);
  if (item?.estado !== 'pronta' && item?.estado !== 'ja-transcrita') return;
  await removerItemFila(reuniaoId);
  await recarregar();
}

// ---- executor ----
async function mudou() {
  await recarregar();
  acordar();
}

function comTrava(fn: () => Promise<void>): Promise<void> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? locks.request('ata-fila', fn) : fn();
}

function acordar() {
  if (!ativa) return;
  if (execucao) { deNovo = true; return; }
  execucao = (async () => {
    try {
      do {
        deNovo = false;
        await comTrava(laco);
      } while (deNovo && ativa);
    } catch {
      /* falha de armazenamento: tenta de novo na próxima mudança */
    } finally {
      execucao = undefined;
    }
  })();
}

async function laco() {
  // quem tem a trava é o único executor: um item "transcrevendo" aqui é de uma execução interrompida
  for (const i of await listarFila()) {
    if (i.estado === 'transcrevendo') await salvarItemFila({ ...i, estado: 'na-fila' });
  }
  while (ativa) {
    const proximo = (await listarFila()).find((i) => i.estado === 'na-fila');
    if (!proximo) break;
    await processar(proximo);
  }
  await recarregar();
}

const PROVEDOR: Record<OpcaoTranscricao, Provedor | undefined> = { gemini: 'Gemini', groq: 'Groq', local: undefined };
function mensagemDeErro(e: unknown, opcao: OpcaoTranscricao): string {
  const provedor = PROVEDOR[opcao];
  // erros "de dentro" (sem chave, sem áudio, falha do Whisper) já trazem um texto para o usuário
  if (!provedor || (tipoDeErro(e) === 'outro' && e instanceof Error && !(e instanceof ErroHttp))) {
    return e instanceof Error ? e.message : String(e);
  }
  return textoErroIA(e, provedor);
}

async function marcar(item: ItemFila, estado: ItemFila['estado'], erro?: string) {
  // cancelado no meio: o item já saiu da fila e não volta
  if (!(await obterItemFila(item.reuniaoId))) return;
  await salvarItemFila({ ...semErro(item), estado, ...(erro ? { erro } : {}) });
}

async function processar(item: ItemFila) {
  const id = item.reuniaoId;
  const r = await obterReuniao(id);
  if (!r) { await removerItemFila(id); return; }
  if (r.transcricao) { await marcar(item, 'ja-transcrita'); return; }
  await salvarItemFila({ ...semErro(item), estado: 'transcrevendo' });
  const ctl = new AbortController();
  andamento = { reuniaoId: id, etapa: 'Preparando…', pct: 0, ctl };
  await recarregar();
  let jaTranscrita = false;
  const progresso = (etapa: string, pct: number) => {
    if (andamento?.ctl !== ctl) return;
    andamento.etapa = etapa;
    andamento.pct = pct;
    emitir();
  };
  const aoSalvarParcial = async (p: Reuniao['transcricaoParcial']) => {
    const relida = await obterReuniao(id);
    if (!relida || relida.transcricao || !(await obterItemFila(id))) {
      jaTranscrita = !!relida?.transcricao;
      ctl.abort();
      throw new DOMException('Transcrição interrompida.', 'AbortError');
    }
    await salvarReuniao({ ...relida, transcricaoParcial: p });
  };
  try {
    const cfg = await obterConfig();
    const t = await deps.motorDe(item.opcao)(r, cfg, progresso, aoSalvarParcial, ctl.signal);
    const relida = await obterReuniao(id);
    if (!relida) { await removerItemFila(id); return; }
    if (!(await obterItemFila(id))) return;
    if (relida.transcricao) { await marcar(item, 'ja-transcrita'); return; }
    if (relida.estado !== 'gravada') {
      await marcar(item, 'erro', 'A reunião mudou enquanto a transcrição rodava. Tente de novo.');
      return;
    }
    await salvarReuniao({ ...relida, transcricao: t, estado: 'transcrita' });
    await marcar(item, 'pronta');
  } catch (e) {
    if (jaTranscrita) await marcar(item, 'ja-transcrita');
    else if (ehCancelamento(e) || ctl.signal.aborted) await marcar(item, 'na-fila'); // pararFila: volta na próxima vez
    else await marcar(item, 'erro', mensagemDeErro(e, item.opcao));
  } finally {
    if (andamento?.ctl === ctl) andamento = undefined;
  }
}

/** Começa a executar a fila (ao abrir o app). */
export function iniciarFila(d?: Partial<Deps>): void {
  deps = { ...PADRAO, ...d };
  ativa = true;
  acordar();
}

/** Para o executor (testes). O item em andamento volta para a fila. */
export function pararFila(): void {
  ativa = false;
  andamento?.ctl.abort();
}

/** Espera a execução atual terminar (testes). */
export function aguardarFila(): Promise<void> {
  return execucao ?? Promise.resolve();
}
