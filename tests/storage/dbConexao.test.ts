import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

type Callbacks = { terminated?: () => void; blocking?: () => void };
const estado = vi.hoisted(() => ({ falharProxima: false, callbacks: [] as Callbacks[] }));
vi.mock('idb', async (orig) => {
  const m = await orig<typeof import('idb')>();
  return {
    ...m,
    openDB: vi.fn((nome: string, versao: number, cb: Callbacks & Record<string, unknown>) => {
      estado.callbacks.push(cb);
      if (estado.falharProxima) { estado.falharProxima = false; return Promise.reject(new Error('falhou')); }
      return m.openDB(nome, versao, cb as never);
    }),
  };
});

const { openDB } = await import('idb');
const { fecharDb, listarReunioes } = await import('../../src/storage/db');

afterEach(async () => { await fecharDb().catch(() => {}); vi.mocked(openDB).mockClear(); estado.callbacks = []; });

describe('conexão com o IndexedDB', () => {
  it('abertura que falhou não fica em cache: a próxima chamada abre de novo', async () => {
    estado.falharProxima = true;
    await expect(listarReunioes()).rejects.toThrow('falhou');
    await expect(listarReunioes()).resolves.toEqual([]);
    expect(openDB).toHaveBeenCalledTimes(2);
  });

  it('conexão terminada pelo navegador: a próxima chamada reabre', async () => {
    await listarReunioes();
    await listarReunioes();
    expect(openDB).toHaveBeenCalledTimes(1);
    estado.callbacks[0].terminated?.();
    await listarReunioes();
    expect(openDB).toHaveBeenCalledTimes(2);
  });

  it('blocking fecha a conexão e a próxima chamada reabre', async () => {
    await listarReunioes();
    estado.callbacks[0].blocking?.();
    await listarReunioes();
    expect(openDB).toHaveBeenCalledTimes(2);
  });
});
