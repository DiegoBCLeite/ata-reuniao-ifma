import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Config, EstadoSyncItem, Exclusao, Grupo, ItemFila, Reuniao } from '../domain/types';

export const CONFIG_PADRAO: Config = {
  modeloTranscricao: 'gemini-transcribe-1',
  modeloRedacao: 'gemini-flash-latest',
  modeloWhisper: 'whisper-large-v3-turbo',
  padroes: {},
};

// Guardado como ArrayBuffer (e não Blob) para ser clonável em qualquer implementação de IndexedDB.
// Cada MediaRecorder grava um WebM independente (cabeçalho e timestamps próprios): por isso os blocos
// pertencem a um segmento, e segmentos nunca devem ser concatenados entre si.
type BlocoAudio = {
  reuniaoId: string; indice: number; segmento: number;
  inicioSegmentoSeg: number; fimSeg: number; dados: ArrayBuffer;
};

interface AtaDB extends DBSchema {
  reunioes: { key: string; value: Reuniao };
  blocosAudio: { key: [string, number]; value: BlocoAudio };
  grupos: { key: string; value: Grupo };
  config: { key: string; value: Config };
  sync: { key: string; value: EstadoSyncItem };
  exclusoes: { key: [string, string]; value: Exclusao };
  fila: { key: string; value: ItemFila };
}

let conexao: Promise<IDBPDatabase<AtaDB>> | undefined;

function db(): Promise<IDBPDatabase<AtaDB>> {
  if (conexao) return conexao;
  const esquecer = () => { if (conexao === p) conexao = undefined; };
  const p = openDB<AtaDB>('ata-ifma', 3, {
    upgrade(d, velha) {
      if (velha < 1) {
        d.createObjectStore('reunioes', { keyPath: 'id' });
        d.createObjectStore('blocosAudio', { keyPath: ['reuniaoId', 'indice'] });
        d.createObjectStore('grupos', { keyPath: 'id' });
        d.createObjectStore('config');
      }
      if (velha < 2) {
        d.createObjectStore('sync', { keyPath: 'chave' });
        d.createObjectStore('exclusoes', { keyPath: ['tipo', 'id'] });
      }
      if (velha < 3) d.createObjectStore('fila', { keyPath: 'reuniaoId' });
    },
    // outra aba quer abrir uma versão nova: fecha esta conexão para não travar a atualização
    blocking() { esquecer(); void p.then((d) => d.close()).catch(() => {}); },
    // o navegador fechou a conexão de forma anormal: a próxima chamada reabre
    terminated() { esquecer(); },
  });
  conexao = p;
  // abertura que falhou não fica em cache: a próxima chamada tenta de novo
  p.then((d) => d.addEventListener('close', esquecer), esquecer);
  return p;
}

/** Fecha a conexão em cache (usado em testes para isolar o estado). */
export async function fecharDb(): Promise<void> {
  if (!conexao) return;
  const c = conexao;
  conexao = undefined;
  (await c).close();
}

const faixaDaReuniao = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);

export type OpcoesGravacao = { /** Dado vindo do outro aparelho: mantém o carimbo e não dispara a sincronização. */ remota?: boolean };

const ouvintes = new Set<() => void>();
/** Avisa depois de toda gravação local (não remota). Devolve a função que cancela o aviso. */
export function aoMudarDados(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => { ouvintes.delete(fn); };
}
function mudou(opts?: OpcoesGravacao) {
  if (opts?.remota) return;
  for (const fn of [...ouvintes]) {
    try { fn(); } catch { /* um ouvinte com erro não impede a gravação */ }
  }
}
async function registrarExclusao(tipo: Exclusao['tipo'], id: string, opts?: OpcoesGravacao) {
  if (opts?.remota) return;
  await (await db()).put('exclusoes', { tipo, id, em: Date.now() });
}

const emGravacao = (r?: Reuniao) => r?.estado === 'gravando' || r?.estado === 'pausada';
function semMarcas(r: Reuniao): Reuniao {
  const { origemRemota: _o, sobrescreveuRemota: _s, ...resto } = r;
  return resto;
}

export async function salvarReuniao(r: Reuniao, opts?: OpcoesGravacao): Promise<void> {
  const tx = (await db()).transaction('reunioes', 'readwrite');
  const atual = await tx.store.get(r.id);
  let nova: Reuniao;
  if (opts?.remota) {
    nova = { ...semMarcas(r), origemRemota: true };
  } else {
    // a tela carregou uma versão anterior à que veio do outro aparelho: guarda a marca para a sincronização
    const sobrescreve = atual?.sobrescreveuRemota || (atual?.origemRemota && r.atualizadaEm !== atual.atualizadaEm);
    nova = { ...semMarcas(r), atualizadaEm: Date.now(), ...(sobrescreve ? { sobrescreveuRemota: true } : {}) };
  }
  await Promise.all([tx.store.put(nova), tx.done]);
  mudou(opts);
}

/**
 * Grava a versão vinda do outro aparelho só se a local ainda for a que a sincronização leu
 * (mesmo atualizadaEm, ou ausente) e não estiver gravando. Devolve false se algo mudou no meio.
 */
export async function salvarReuniaoRemotaSeIgual(r: Reuniao, esperado: { existe: boolean; atualizadaEm?: number }): Promise<boolean> {
  const tx = (await db()).transaction('reunioes', 'readwrite');
  const atual = await tx.store.get(r.id);
  const igual = atual ? esperado.existe && atual.atualizadaEm === esperado.atualizadaEm && !emGravacao(atual) : !esperado.existe;
  if (igual) await tx.store.put({ ...semMarcas(r), origemRemota: true });
  await tx.done;
  return igual;
}

/** Depois de enviar a versão indicada, tira a marca de sobrescrita (se ninguém salvou de novo no meio). */
export async function marcarReuniaoEnviada(id: string, versao: number | undefined): Promise<void> {
  const tx = (await db()).transaction('reunioes', 'readwrite');
  const atual = await tx.store.get(id);
  if (atual && atual.atualizadaEm === versao && atual.sobrescreveuRemota) await tx.store.put(semMarcas(atual));
  await tx.done;
}
export async function obterReuniao(id: string): Promise<Reuniao | undefined> {
  return (await db()).get('reunioes', id);
}
export async function listarReunioes(): Promise<Reuniao[]> {
  const todas = await (await db()).getAll('reunioes');
  return todas.sort((a, b) => b.criadaEm - a.criadaEm);
}
export async function excluirReuniao(id: string, opts?: OpcoesGravacao): Promise<void> {
  const tx = (await db()).transaction(['reunioes', 'blocosAudio'], 'readwrite');
  await Promise.all([
    tx.objectStore('reunioes').delete(id),
    tx.objectStore('blocosAudio').delete(faixaDaReuniao(id)),
    tx.done,
  ]);
  await registrarExclusao('reuniao', id, opts);
  mudou(opts);
}

/** Falha (ConstraintError) se o índice já existe, em vez de sobrescrever áudio. */
export async function anexarBlocoAudio(
  reuniaoId: string, indice: number, blob: Blob,
  segmento: number, inicioSegmentoSeg: number, fimSeg: number,
): Promise<void> {
  const dados = await blob.arrayBuffer();
  await (await db()).add('blocosAudio', { reuniaoId, indice, segmento, inicioSegmentoSeg, fimSeg, dados });
}
async function blocosDe(reuniaoId: string): Promise<BlocoAudio[]> {
  return (await db()).getAll('blocosAudio', faixaDaReuniao(reuniaoId));
}
/** Um Blob audio/webm por segmento (blocos em ordem de índice), ordenados por segmento. */
export async function obterSegmentosAudio(
  reuniaoId: string,
): Promise<{ segmento: number; inicioSeg: number; fimSeg: number; blob: Blob }[]> {
  const porSegmento = new Map<number, BlocoAudio[]>();
  for (const b of await blocosDe(reuniaoId)) {
    const lista = porSegmento.get(b.segmento) ?? [];
    lista.push(b);
    porSegmento.set(b.segmento, lista);
  }
  return [...porSegmento.entries()]
    .sort(([x], [y]) => x - y)
    .map(([segmento, blocos]) => ({
      segmento,
      inicioSeg: blocos[0].inicioSegmentoSeg,
      fimSeg: Math.max(...blocos.map((b) => b.fimSeg)),
      blob: new Blob(blocos.map((b) => b.dados), { type: 'audio/webm' }),
    }));
}
/** Próximo índice livre, próximo número de segmento e o instante (s) em que ele começaria. */
export async function proximaPosicaoAudio(
  reuniaoId: string,
): Promise<{ indice: number; segmento: number; inicioSeg: number }> {
  const blocos = await blocosDe(reuniaoId);
  if (blocos.length === 0) return { indice: 0, segmento: 0, inicioSeg: 0 };
  return {
    indice: Math.max(...blocos.map((b) => b.indice)) + 1,
    segmento: Math.max(...blocos.map((b) => b.segmento)) + 1,
    inicioSeg: Math.max(...blocos.map((b) => b.fimSeg)),
  };
}
/** Verificação barata (sem carregar o áudio). */
export async function temAudio(reuniaoId: string): Promise<boolean> {
  return (await (await db()).count('blocosAudio', faixaDaReuniao(reuniaoId))) > 0;
}
export async function excluirAudio(reuniaoId: string, opts?: OpcoesGravacao): Promise<void> {
  await (await db()).delete('blocosAudio', faixaDaReuniao(reuniaoId));
  await registrarExclusao('audio', reuniaoId, opts);
  mudou(opts);
}
/** Segmentos gravados (sem carregar o áudio). */
export async function segmentosDeAudio(reuniaoId: string): Promise<{ segmento: number; inicioSeg: number; fimSeg: number }[]> {
  const porSegmento = new Map<number, { segmento: number; inicioSeg: number; fimSeg: number }>();
  for (const b of await blocosDe(reuniaoId)) {
    const atual = porSegmento.get(b.segmento);
    porSegmento.set(b.segmento, { segmento: b.segmento, inicioSeg: b.inicioSegmentoSeg, fimSeg: Math.max(atual?.fimSeg ?? 0, b.fimSeg) });
  }
  return [...porSegmento.values()].sort((x, y) => x.segmento - y.segmento);
}
/** Grava um segmento inteiro (vindo do outro aparelho) como um bloco, no próximo índice livre. */
export async function gravarSegmentoAudio(reuniaoId: string, segmento: number, inicioSeg: number, fimSeg: number, dados: ArrayBuffer): Promise<void> {
  const { indice } = await proximaPosicaoAudio(reuniaoId);
  await (await db()).add('blocosAudio', { reuniaoId, indice, segmento, inicioSegmentoSeg: inicioSeg, fimSeg, dados });
}
export async function tamanhoAudio(reuniaoId: string): Promise<number> {
  return (await blocosDe(reuniaoId)).reduce((soma, b) => soma + b.dados.byteLength, 0);
}

export async function salvarGrupo(g: Grupo, opts?: OpcoesGravacao): Promise<void> {
  await (await db()).put('grupos', opts?.remota ? g : { ...g, atualizadoEm: Date.now() });
  mudou(opts);
}
export async function listarGrupos(): Promise<Grupo[]> {
  return (await db()).getAll('grupos');
}
export async function excluirGrupo(id: string, opts?: OpcoesGravacao): Promise<void> {
  await (await db()).delete('grupos', id);
  await registrarExclusao('grupo', id, opts);
  mudou(opts);
}

export async function obterConfig(): Promise<Config> {
  const salva = await (await db()).get('config', 'config');
  return { ...CONFIG_PADRAO, ...salva };
}
const sincronizavel = (c: Config) => JSON.stringify([c.padroes, c.modeloTranscricao, c.modeloRedacao, c.modeloWhisper]);
export async function salvarConfig(c: Config, opts?: OpcoesGravacao): Promise<void> {
  let nova = c;
  if (!opts?.remota) {
    const anterior = await obterConfig();
    const alterou = sincronizavel(anterior) !== sincronizavel(c);
    nova = { ...c, padroesAtualizadosEm: alterou ? Date.now() : anterior.padroesAtualizadosEm };
  }
  await (await db()).put('config', nova, 'config');
  mudou(opts);
}

export async function listarExclusoes(): Promise<Exclusao[]> {
  return (await db()).getAll('exclusoes');
}
export async function removerExclusao(tipo: Exclusao['tipo'], id: string): Promise<void> {
  await (await db()).delete('exclusoes', [tipo, id]);
}
export async function registrarExclusoes(lista: Exclusao[]): Promise<void> {
  const tx = (await db()).transaction('exclusoes', 'readwrite');
  await Promise.all([...lista.map((e) => tx.store.put(e)), tx.done]);
}
export async function obterEstadosSync(): Promise<Map<string, EstadoSyncItem>> {
  return new Map((await (await db()).getAll('sync')).map((e) => [e.chave, e]));
}
export async function salvarEstadoSync(e: EstadoSyncItem): Promise<void> {
  await (await db()).put('sync', e);
}
export async function apagarEstadoSync(chave: string): Promise<void> {
  await (await db()).delete('sync', chave);
}

/**
 * Grava só o andamento da transcrição: não carimba atualizadaEm nem dispara a sincronização
 * (o campo nunca vai para o outro aparelho). Recusa se a reunião sumiu ou já tem transcrição.
 */
export async function salvarParcial(id: string, p: Reuniao['transcricaoParcial']): Promise<'ok' | 'transcrita' | 'inexistente'> {
  const tx = (await db()).transaction('reunioes', 'readwrite');
  const atual = await tx.store.get(id);
  let res: 'ok' | 'transcrita' | 'inexistente' = 'ok';
  if (!atual) res = 'inexistente';
  else if (atual.transcricao) res = 'transcrita';
  else await tx.store.put({ ...atual, transcricaoParcial: p });
  await tx.done;
  return res;
}

// Fila de transcrição: só deste aparelho, não dispara a sincronização (não chama mudou()).
export async function listarFila(): Promise<ItemFila[]> {
  return (await (await db()).getAll('fila')).sort((a, b) => a.entrouEm - b.entrouEm);
}
export async function obterItemFila(reuniaoId: string): Promise<ItemFila | undefined> {
  return (await db()).get('fila', reuniaoId);
}
export async function salvarItemFila(i: ItemFila): Promise<void> {
  await (await db()).put('fila', i);
}
export async function removerItemFila(reuniaoId: string): Promise<void> {
  await (await db()).delete('fila', reuniaoId);
}
