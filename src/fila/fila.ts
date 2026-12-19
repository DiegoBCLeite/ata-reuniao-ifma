// Fila de transcrição em segundo plano: uma reunião por vez, na ordem de entrada, guardada só neste
// aparelho (store `fila`). Continua enquanto o usuário navega ou grava outra reunião, e retoma do
// último trecho salvo quando o app é reaberto.
import { ErroHttp, ehCancelamento, tipoDeErro, type Provedor } from '../ai/http';
import { modeloBaixado as modeloBaixadoPadrao } from '../ai/local/local';
import { MODELOS } from '../ai/local/modelos';
import { motorDe as motorPadrao, type Motor } from '../ai/motores';
import type { ItemFila, ModeloLocal, OpcaoTranscricao, Reuniao } from '../domain/types';
import {
  listarFila, obterConfig, obterItemFila, obterReuniao, removerItemFila, salvarItemFila, salvarParcial, salvarReuniao,
} from '../storage/db';
import { textoErroIA } from '../ui/componentes/ErroIA';

export type VistaItem = ItemFila & { titulo: string; etapa?: string; pct?: number };
type Deps = { motorDe: (o: OpcaoTranscricao) => Motor; agora: () => number; modeloBaixado: (m: ModeloLocal) => Promise<boolean> };

const PADRAO: Deps = { motorDe: motorPadrao, agora: () => Date.now(), modeloBaixado: modeloBaixadoPadrao };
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
/** Recomeço pedido pelo usuário: sem erro e sem a contagem de retomadas. */
const limpo = ({ erro: _e, retomadas: _r, ...i }: ItemFila): ItemFila => i;
const autorizacao = (m?: ModeloLocal) => (m ? { downloadAutorizado: m } : {});

/** `autorizado`: o usuário acabou de confirmar o download desse modelo do computador. */
export async function enfileirar(reuniaoId: string, opcao: OpcaoTranscricao, autorizado?: ModeloLocal): Promise<void> {
  const r = await obterReuniao(reuniaoId);
  if (!r || r.transcricao) return;
  const existente = await obterItemFila(reuniaoId);
  if (existente?.estado === 'transcrevendo') return;
  if (existente && (existente.estado === 'na-fila' || existente.estado === 'erro')) return trocarOpcao(reuniaoId, opcao, autorizado);
  await salvarItemFila({ reuniaoId, opcao, entrouEm: deps.agora(), estado: 'na-fila', ...autorizacao(autorizado) });
  await mudou();
}

/** Só para itens na fila ou com erro. Descarta o andamento parcial da opção anterior (nunca uma transcrição pronta). */
export async function trocarOpcao(reuniaoId: string, opcao: OpcaoTranscricao, autorizado?: ModeloLocal): Promise<void> {
  const item = await obterItemFila(reuniaoId);
  if (!item || (item.estado !== 'na-fila' && item.estado !== 'erro')) return;
  if (item.opcao !== opcao) {
    const r = await obterReuniao(reuniaoId);
    if (r?.transcricaoParcial) await salvarParcial(reuniaoId, undefined);
  }
  await salvarItemFila({ ...limpo(item), opcao, estado: 'na-fila', ...autorizacao(autorizado) });
  await mudou();
}

export async function tentarDeNovo(reuniaoId: string, autorizado?: ModeloLocal): Promise<void> {
  const item = await obterItemFila(reuniaoId);
  if (item?.estado !== 'erro') return;
  await salvarItemFila({ ...limpo(item), estado: 'na-fila', ...autorizacao(autorizado) });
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
  // duas interrupções seguidas no mesmo trecho (o app fechou ou travou) viram erro, para não entrar em laço
  for (const i of await listarFila()) {
    if (i.estado !== 'transcrevendo') continue;
    const retomadas = (i.retomadas ?? 0) + 1;
    await salvarItemFila(retomadas >= 2
      ? { ...i, retomadas, estado: 'erro', erro: 'A transcrição foi interrompida duas vezes no mesmo trecho (o app fechou ou travou). Toque em Tentar de novo ou troque a opção.' }
      : { ...i, retomadas, estado: 'na-fila' });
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

/** O item guardado ainda é o desta execução (não foi cancelado, nem cancelado e enfileirado de novo)? */
async function itemDaExecucao(item: ItemFila): Promise<ItemFila | undefined> {
  const atual = await obterItemFila(item.reuniaoId);
  return atual && atual.entrouEm === item.entrouEm && atual.opcao === item.opcao ? atual : undefined;
}

async function marcar(item: ItemFila, estado: ItemFila['estado'], erro?: string) {
  const atual = await itemDaExecucao(item);
  if (!atual) return;
  await salvarItemFila({ ...semErro(atual), estado, ...(erro ? { erro } : {}) });
}

async function processar(item: ItemFila) {
  const id = item.reuniaoId;
  const r = await obterReuniao(id);
  if (!r) { await removerItemFila(id); return; }
  if (r.transcricao) { await marcar(item, 'ja-transcrita'); return; }
  const cfg = await obterConfig();
  if (item.opcao === 'local') {
    // nunca baixar o modelo sem o usuário saber (ex.: o navegador apagou o cache, ou o modelo mudou na configuração)
    const m = cfg.modeloLocal ?? 'turbo-leve';
    if (item.downloadAutorizado !== m && !(await deps.modeloBaixado(m))) {
      await marcar(item, 'erro', `O modelo ${MODELOS[m].nome} (${MODELOS[m].tamanho}) não está neste computador. Toque em Tentar de novo para baixar.`);
      return;
    }
  }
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
  const interromper = (): never => { ctl.abort(); throw new DOMException('Transcrição interrompida.', 'AbortError'); };
  const aoSalvarParcial = async (p: Reuniao['transcricaoParcial']) => {
    const atual = await itemDaExecucao(item);
    if (!atual) interromper();
    // só o andamento: sem carimbo nem sincronização (senão a versão daqui "ganharia" da transcrição do outro aparelho)
    const res = await salvarParcial(id, p);
    if (res !== 'ok') { jaTranscrita = res === 'transcrita'; interromper(); }
    if (atual!.retomadas) await salvarItemFila({ ...atual!, retomadas: undefined });
  };
  try {
    const t = await deps.motorDe(item.opcao)(r, cfg, progresso, aoSalvarParcial, ctl.signal);
    const relida = await obterReuniao(id);
    if (!relida) { await removerItemFila(id); return; }
    if (!(await itemDaExecucao(item))) return;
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
