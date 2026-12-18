import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONFIG_PADRAO, anexarBlocoAudio, excluirAudio, excluirGrupo, excluirReuniao, fecharDb,
  listarGrupos, listarReunioes, obterSegmentosAudio, obterConfig, obterReuniao, salvarConfig,
  salvarGrupo, salvarReuniao, tamanhoAudio, proximaPosicaoAudio, temAudio,
} from '../../src/storage/db';
import type { Ficha, Reuniao } from '../../src/domain/types';

const pessoa = { nome: 'Fulano', funcao: 'Chefe' };
const ficha: Ficha = {
  setor: 'DE', sigla: 'DE', identificacao: { tipo: 'ata', numero: '1/2026' },
  modalidade: 'presencial', local: 'Sala', data: '2026-12-11', motivo: 'm',
  presidente: pessoa, secretario: pessoa, convocados: [], pauta: [], nomesCitaveis: [],
  opcoes: { incluirAusencias: true, discussaoEncaminhamentosJuntos: false },
};
const reuniao = (id: string, criadaEm: number): Reuniao => ({
  id, criadaEm, estado: 'ficha', ficha, presentes: [], ausentes: [], marcacoes: [], duracaoSeg: 0,
});
const lerBlob = (b: Blob) => new Promise<Uint8Array>((res) => { const fr = new FileReader(); fr.onload = () => res(new Uint8Array(fr.result as ArrayBuffer)); fr.readAsArrayBuffer(b); });

beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  });
});

describe('reuniões', () => {
  it('ida e volta', async () => {
    const r = reuniao('a', 1);
    await salvarReuniao(r);
    expect(await obterReuniao('a')).toEqual({ ...r, atualizadaEm: expect.any(Number) });
    expect(await obterReuniao('x')).toBeUndefined();
  });
  it('listarReunioes: mais recente primeiro', async () => {
    await salvarReuniao(reuniao('a', 1));
    await salvarReuniao(reuniao('c', 3));
    await salvarReuniao(reuniao('b', 2));
    expect((await listarReunioes()).map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });
  it('excluirReuniao remove também os blocos', async () => {
    await salvarReuniao(reuniao('a', 1));
    await anexarBlocoAudio('a', 0, new Blob(['xx']), 0, 0, 0);
    await excluirReuniao('a');
    expect(await obterReuniao('a')).toBeUndefined();
    expect(await tamanhoAudio('a')).toBe(0);
    expect(await obterSegmentosAudio('a')).toEqual([]);
  });
});

describe('áudio', () => {
  it('concatena blocos do segmento na ordem, tipo audio/webm', async () => {
    await anexarBlocoAudio('a', 2, new Blob([new Uint8Array([5, 6])]), 0, 0, 90);
    await anexarBlocoAudio('a', 0, new Blob([new Uint8Array([1])]), 0, 0, 30);
    await anexarBlocoAudio('a', 1, new Blob([new Uint8Array([2, 3, 4])]), 0, 0, 60);
    const segs = await obterSegmentosAudio('a');
    expect(segs).toHaveLength(1);
    expect(segs[0].blob.type).toBe('audio/webm');
    expect(await tamanhoAudio('a')).toBe(6);
    expect([...(await lerBlob(segs[0].blob))]).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('separa segmentos e calcula a próxima posição', async () => {
    expect(await proximaPosicaoAudio('a')).toEqual({ indice: 0, segmento: 0, inicioSeg: 0 });
    expect(await temAudio('a')).toBe(false);
    await anexarBlocoAudio('a', 0, new Blob([new Uint8Array([1])]), 0, 0, 30);
    await anexarBlocoAudio('a', 1, new Blob([new Uint8Array([2])]), 0, 0, 45);
    await anexarBlocoAudio('a', 2, new Blob([new Uint8Array([3])]), 1, 45, 70);
    const segs = await obterSegmentosAudio('a');
    expect(segs.map((s) => [s.segmento, s.inicioSeg, s.blob.size])).toEqual([[0, 0, 2], [1, 45, 1]]);
    expect(segs.map((s) => s.fimSeg)).toEqual([45, 70]);
    expect(await proximaPosicaoAudio('a')).toEqual({ indice: 3, segmento: 2, inicioSeg: 70 });
    expect(await temAudio('a')).toBe(true);
  });
  it('colisão de índice falha em vez de sobrescrever', async () => {
    await anexarBlocoAudio('a', 0, new Blob(['x']), 0, 0, 1);
    await expect(anexarBlocoAudio('a', 0, new Blob(['y']), 0, 0, 1)).rejects.toBeDefined();
    expect(await tamanhoAudio('a')).toBe(1);
  });
  it('não mistura blocos de reuniões diferentes', async () => {
    await anexarBlocoAudio('a', 0, new Blob(['aa']), 0, 0, 0);
    await anexarBlocoAudio('b', 0, new Blob(['bbbb']), 0, 0, 0);
    expect(await tamanhoAudio('a')).toBe(2);
  });
  it('excluirAudio mantém a reunião', async () => {
    await salvarReuniao(reuniao('a', 1));
    await anexarBlocoAudio('a', 0, new Blob(['xx']), 0, 0, 0);
    await excluirAudio('a');
    expect(await obterSegmentosAudio('a')).toEqual([]);
    expect(await tamanhoAudio('a')).toBe(0);
    expect(await obterReuniao('a')).toBeDefined();
  });
});

describe('grupos e config', () => {
  it('grupos: salvar, listar, excluir', async () => {
    await salvarGrupo({ id: 'g', nome: 'CODIR', base: { setor: 'DE' } });
    expect(await listarGrupos()).toHaveLength(1);
    await excluirGrupo('g');
    expect(await listarGrupos()).toEqual([]);
  });
  it('obterConfig sem nada salvo devolve os padrões', async () => {
    expect(await obterConfig()).toEqual(CONFIG_PADRAO);
    expect(CONFIG_PADRAO).toEqual({
      modeloTranscricao: 'gemini-transcribe-1', modeloRedacao: 'gemini-flash-latest',
      modeloWhisper: 'whisper-large-v3-turbo', padroes: {},
    });
  });
  it('config salva é mesclada sobre os padrões', async () => {
    await salvarConfig({ ...CONFIG_PADRAO, geminiKey: 'k', modeloRedacao: 'outro' });
    expect(await obterConfig()).toEqual({ ...CONFIG_PADRAO, geminiKey: 'k', modeloRedacao: 'outro', padroesAtualizadosEm: expect.any(Number) });
  });
});
