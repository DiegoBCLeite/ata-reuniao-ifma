import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { reunioesInterrompidas } from '../../src/recording/recovery';
import { anexarBlocoAudio, fecharDb, salvarReuniao } from '../../src/storage/db';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Reuniao } from '../../src/domain/types';

const r = (id: string, estado: Reuniao['estado'], criadaEm = 1): Reuniao => ({ ...reuniaoExemplo, id, estado, criadaEm });

beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res(); rq.onerror = () => rej(rq.error);
  });
});

describe('reunioesInterrompidas', () => {
  it('devolve a reunião gravando com 2 blocos salvos', async () => {
    await salvarReuniao(r('a', 'gravando'));
    await anexarBlocoAudio('a', 0, new Blob([new Uint8Array(3)]), 0, 0, 0);
    await anexarBlocoAudio('a', 1, new Blob([new Uint8Array(3)]), 0, 0, 0);
    const res = await reunioesInterrompidas();
    expect(res.map((x) => x.id)).toEqual(['a']);
  });

  it('inclui pausada com áudio; ignora sem áudio e outros estados', async () => {
    await salvarReuniao(r('pausada', 'pausada', 2));
    await salvarReuniao(r('vazia', 'gravando', 3));
    await salvarReuniao(r('pronta', 'redigida', 4));
    await salvarReuniao(r('ficha', 'ficha', 5));
    for (const id of ['pausada', 'pronta', 'ficha']) await anexarBlocoAudio(id, 0, new Blob([new Uint8Array(2)]), 0, 0, 0);
    const res = await reunioesInterrompidas();
    expect(res.map((x) => x.id)).toEqual(['pausada']);
  });
});
