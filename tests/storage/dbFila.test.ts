import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aoMudarDados, fecharDb, listarFila, obterItemFila, obterReuniao, removerItemFila, salvarItemFila,
} from '../../src/storage/db';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { ItemFila } from '../../src/domain/types';

const item = (reuniaoId: string, entrouEm: number): ItemFila => ({ reuniaoId, opcao: 'local', entrouEm, estado: 'na-fila' });

beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  });
});

describe('fila de transcrição no armazenamento', () => {
  it('salva, lista em ordem de entrada e remove', async () => {
    await salvarItemFila(item('b', 20));
    await salvarItemFila(item('a', 10));
    expect((await listarFila()).map((i) => i.reuniaoId)).toEqual(['a', 'b']);
    expect(await obterItemFila('b')).toEqual(item('b', 20));
    await removerItemFila('a');
    expect((await listarFila()).map((i) => i.reuniaoId)).toEqual(['b']);
    expect(await obterItemFila('a')).toBeUndefined();
  });

  it('banco v2 existente ganha a fila sem perder reuniões', async () => {
    const v2 = await openDB('ata-ifma', 2, {
      upgrade(d) {
        d.createObjectStore('reunioes', { keyPath: 'id' });
        d.createObjectStore('blocosAudio', { keyPath: ['reuniaoId', 'indice'] });
        d.createObjectStore('grupos', { keyPath: 'id' });
        d.createObjectStore('config');
        d.createObjectStore('sync', { keyPath: 'chave' });
        d.createObjectStore('exclusoes', { keyPath: ['tipo', 'id'] });
      },
    });
    await v2.put('reunioes', { ...reuniaoExemplo, id: 'velha' });
    v2.close();
    expect((await obterReuniao('velha'))?.id).toBe('velha');
    expect(await listarFila()).toEqual([]);
  });

  it('gravar na fila não dispara aoMudarDados', async () => {
    const ouvinte = vi.fn();
    const parar = aoMudarDados(ouvinte);
    await salvarItemFila(item('a', 1));
    await removerItemFila('a');
    parar();
    expect(ouvinte).not.toHaveBeenCalled();
  });
});
