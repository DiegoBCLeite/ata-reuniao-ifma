import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Config, Grupo, Reuniao } from '../domain/types';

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
}

let conexao: Promise<IDBPDatabase<AtaDB>> | undefined;

function db(): Promise<IDBPDatabase<AtaDB>> {
  if (conexao) return conexao;
  const esquecer = () => { if (conexao === p) conexao = undefined; };
  const p = openDB<AtaDB>('ata-ifma', 1, {
    upgrade(d) {
      d.createObjectStore('reunioes', { keyPath: 'id' });
      d.createObjectStore('blocosAudio', { keyPath: ['reuniaoId', 'indice'] });
      d.createObjectStore('grupos', { keyPath: 'id' });
      d.createObjectStore('config');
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

export async function salvarReuniao(r: Reuniao): Promise<void> {
  await (await db()).put('reunioes', r);
}
export async function obterReuniao(id: string): Promise<Reuniao | undefined> {
  return (await db()).get('reunioes', id);
}
export async function listarReunioes(): Promise<Reuniao[]> {
  const todas = await (await db()).getAll('reunioes');
  return todas.sort((a, b) => b.criadaEm - a.criadaEm);
}
export async function excluirReuniao(id: string): Promise<void> {
  const tx = (await db()).transaction(['reunioes', 'blocosAudio'], 'readwrite');
  await Promise.all([
    tx.objectStore('reunioes').delete(id),
    tx.objectStore('blocosAudio').delete(faixaDaReuniao(id)),
    tx.done,
  ]);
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
export async function excluirAudio(reuniaoId: string): Promise<void> {
  await (await db()).delete('blocosAudio', faixaDaReuniao(reuniaoId));
}
export async function tamanhoAudio(reuniaoId: string): Promise<number> {
  return (await blocosDe(reuniaoId)).reduce((soma, b) => soma + b.dados.byteLength, 0);
}

export async function salvarGrupo(g: Grupo): Promise<void> {
  await (await db()).put('grupos', g);
}
export async function listarGrupos(): Promise<Grupo[]> {
  return (await db()).getAll('grupos');
}
export async function excluirGrupo(id: string): Promise<void> {
  await (await db()).delete('grupos', id);
}

export async function obterConfig(): Promise<Config> {
  const salva = await (await db()).get('config', 'config');
  return { ...CONFIG_PADRAO, ...salva };
}
export async function salvarConfig(c: Config): Promise<void> {
  await (await db()).put('config', c, 'config');
}
