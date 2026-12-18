import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aoMudarDados, anexarBlocoAudio, apagarEstadoSync, excluirAudio, excluirGrupo, excluirReuniao, fecharDb,
  gravarSegmentoAudio, listarExclusoes, obterConfig, obterEstadosSync, obterReuniao, obterSegmentosAudio,
  registrarExclusoes, salvarConfig, salvarEstadoSync, salvarGrupo, salvarReuniao, segmentosDeAudio, listarGrupos,
} from '../../src/storage/db';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Reuniao } from '../../src/domain/types';

const r = (id: string, extra: Partial<Reuniao> = {}): Reuniao => ({ ...reuniaoExemplo, id, ...extra });

beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  });
});

describe('versões e eventos', () => {
  it('salvarReuniao carimba atualizadaEm e avisa o ouvinte', async () => {
    const ouvinte = vi.fn();
    const parar = aoMudarDados(ouvinte);
    const antes = Date.now();
    await salvarReuniao(r('a'));
    expect((await obterReuniao('a'))!.atualizadaEm).toBeGreaterThanOrEqual(antes);
    expect(ouvinte).toHaveBeenCalledTimes(1);
    parar();
    await salvarReuniao(r('a'));
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });

  it('com remota: mantém o atualizadaEm recebido e não avisa', async () => {
    const ouvinte = vi.fn();
    const parar = aoMudarDados(ouvinte);
    await salvarReuniao(r('a', { atualizadaEm: 123 }), { remota: true });
    expect((await obterReuniao('a'))!.atualizadaEm).toBe(123);
    expect(ouvinte).not.toHaveBeenCalled();
    parar();
  });

  it('salvarGrupo carimba atualizadoEm', async () => {
    await salvarGrupo({ id: 'g', nome: 'G', base: {} });
    expect((await listarGrupos())[0].atualizadoEm).toBeGreaterThan(0);
    await salvarGrupo({ id: 'h', nome: 'H', base: {}, atualizadoEm: 7 }, { remota: true });
    expect((await listarGrupos()).find((g) => g.id === 'h')!.atualizadoEm).toBe(7);
  });

  it('salvarConfig só muda padroesAtualizadosEm quando padrões ou modelos mudam', async () => {
    await salvarConfig({ ...(await obterConfig()), padroes: { setor: 'DE' } });
    const v1 = (await obterConfig()).padroesAtualizadosEm;
    expect(v1).toBeGreaterThan(0);
    await new Promise((res) => setTimeout(res, 5));
    await salvarConfig({ ...(await obterConfig()), geminiKey: 'k' });
    expect((await obterConfig()).padroesAtualizadosEm).toBe(v1);
    await salvarConfig({ ...(await obterConfig()), modeloRedacao: 'outro' });
    expect((await obterConfig()).padroesAtualizadosEm).toBeGreaterThan(v1!);
  });
});

describe('exclusões', () => {
  it('excluir reunião, áudio e grupo registra a exclusão; remota não registra', async () => {
    await salvarReuniao(r('r1'));
    await excluirReuniao('r1');
    await excluirAudio('r2');
    await excluirGrupo('g1');
    await excluirReuniao('r3', { remota: true });
    const ex = await listarExclusoes();
    expect(ex.map((e) => `${e.tipo}:${e.id}`).sort()).toEqual(['audio:r2', 'grupo:g1', 'reuniao:r1']);
    expect(ex.every((e) => e.em > 0)).toBe(true);
  });

  it('registrarExclusoes guarda exclusões vindas do outro aparelho', async () => {
    await registrarExclusoes([{ tipo: 'reuniao', id: 'x', em: 5 }]);
    expect(await listarExclusoes()).toEqual([{ tipo: 'reuniao', id: 'x', em: 5 }]);
  });
});

describe('estado de sincronização', () => {
  it('salva, lista e apaga por chave', async () => {
    await salvarEstadoSync({ chave: 'reuniao-a.json', versao: 10, arquivoId: 'f1' });
    expect((await obterEstadosSync()).get('reuniao-a.json')).toEqual({ chave: 'reuniao-a.json', versao: 10, arquivoId: 'f1' });
    await apagarEstadoSync('reuniao-a.json');
    expect((await obterEstadosSync()).size).toBe(0);
  });
});

describe('segmentos de áudio', () => {
  it('gravarSegmentoAudio cria um segmento legível por obterSegmentosAudio', async () => {
    await anexarBlocoAudio('a', 0, new Blob([new Uint8Array([1])]), 0, 0, 840);
    await gravarSegmentoAudio('a', 1, 840, 1000, new Uint8Array([2, 3]).buffer);
    const segs = await obterSegmentosAudio('a');
    expect(segs.map((s) => [s.segmento, s.inicioSeg, s.fimSeg, s.blob.size])).toEqual([[0, 0, 840, 1], [1, 840, 1000, 2]]);
    expect(await segmentosDeAudio('a')).toEqual([
      { segmento: 0, inicioSeg: 0, fimSeg: 840 },
      { segmento: 1, inicioSeg: 840, fimSeg: 1000 },
    ]);
  });
});

describe('atualização do banco', () => {
  it('banco da versão 1 com dados abre na versão 2 sem perder reuniões', async () => {
    const v1 = await openDB('ata-ifma', 1, {
      upgrade(d) {
        d.createObjectStore('reunioes', { keyPath: 'id' });
        d.createObjectStore('blocosAudio', { keyPath: ['reuniaoId', 'indice'] });
        d.createObjectStore('grupos', { keyPath: 'id' });
        d.createObjectStore('config');
      },
    });
    await v1.put('reunioes', r('antiga'));
    v1.close();
    expect((await obterReuniao('antiga'))?.id).toBe('antiga');
    expect(await listarExclusoes()).toEqual([]);
  });
});
