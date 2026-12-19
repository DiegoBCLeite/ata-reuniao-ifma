import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aoMudarDados, fecharDb, listarFila, obterItemFila, obterReuniao, removerItemFila, salvarItemFila, salvarParcial, salvarReuniao,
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

  it('salvarParcial grava só o andamento: não carimba atualizadaEm nem dispara a sincronização', async () => {
    await salvarReuniao({ ...reuniaoExemplo, id: 'r', transcricao: undefined, transcricaoParcial: undefined });
    const antes = (await obterReuniao('r'))!.atualizadaEm;
    const ouvinte = vi.fn();
    const parar = aoMudarDados(ouvinte);
    await new Promise((res) => setTimeout(res, 5));
    expect(await salvarParcial('r', { blocosConcluidos: 1, dados: {} })).toBe('ok');
    parar();
    const depois = (await obterReuniao('r'))!;
    expect(depois.transcricaoParcial).toEqual({ blocosConcluidos: 1, dados: {} });
    expect(depois.atualizadaEm).toBe(antes);
    expect(ouvinte).not.toHaveBeenCalled();
  });

  it('salvarParcial recusa reunião já transcrita ou inexistente', async () => {
    const t = { segmentos: [], falantes: [], origem: 'gemini' as const };
    await salvarReuniao({ ...reuniaoExemplo, id: 'r', transcricao: t, transcricaoParcial: undefined });
    expect(await salvarParcial('r', { blocosConcluidos: 1, dados: {} })).toBe('transcrita');
    expect((await obterReuniao('r'))!.transcricaoParcial).toBeUndefined();
    expect(await salvarParcial('nada', { blocosConcluidos: 1, dados: {} })).toBe('inexistente');
  });
});
