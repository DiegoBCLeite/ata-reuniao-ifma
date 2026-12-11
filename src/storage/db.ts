import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Config, Grupo, Reuniao } from '../domain/types';

export const CONFIG_PADRAO: Config = {
  modeloTranscricao: 'gemini-transcribe-1',
  modeloRedacao: 'gemini-flash-latest',
  modeloWhisper: 'whisper-large-v3-turbo',
  padroes: {},
};

// Guardado como ArrayBuffer (e não Blob) para ser clonável em qualquer implementação de IndexedDB.
type BlocoAudio = { reuniaoId: string; indice: number; dados: ArrayBuffer };

interface AtaDB extends DBSchema {
  reunioes: { key: string; value: Reuniao };
  blocosAudio: { key: [string, number]; value: BlocoAudio };
  grupos: { key: string; value: Grupo };
  config: { key: string; value: Config };
}

let conexao: Promise<IDBPDatabase<AtaDB>> | undefined;

function db() {
  conexao ??= openDB<AtaDB>('ata-ifma', 1, {
    upgrade(d) {
      d.createObjectStore('reunioes', { keyPath: 'id' });
      d.createObjectStore('blocosAudio', { keyPath: ['reuniaoId', 'indice'] });
      d.createObjectStore('grupos', { keyPath: 'id' });
      d.createObjectStore('config');
    },
  });
  return conexao;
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

export async function anexarBlocoAudio(reuniaoId: string, indice: number, blob: Blob): Promise<void> {
  const dados = await blob.arrayBuffer();
  await (await db()).put('blocosAudio', { reuniaoId, indice, dados });
}
async function blocosDe(reuniaoId: string): Promise<BlocoAudio[]> {
  return (await db()).getAll('blocosAudio', faixaDaReuniao(reuniaoId));
}
export async function obterAudio(reuniaoId: string): Promise<Blob | undefined> {
  const blocos = await blocosDe(reuniaoId);
  if (blocos.length === 0) return undefined;
  return new Blob(blocos.map((b) => b.dados), { type: 'audio/webm' });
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
