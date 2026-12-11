import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONFIG_PADRAO, anexarBlocoAudio, excluirAudio, excluirGrupo, excluirReuniao, fecharDb,
  listarGrupos, listarReunioes, obterAudio, obterConfig, obterReuniao, salvarConfig,
  salvarGrupo, salvarReuniao, tamanhoAudio,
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
    expect(await obterReuniao('a')).toEqual(r);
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
    await anexarBlocoAudio('a', 0, new Blob(['xx']));
    await excluirReuniao('a');
    expect(await obterReuniao('a')).toBeUndefined();
    expect(await tamanhoAudio('a')).toBe(0);
    expect(await obterAudio('a')).toBeUndefined();
  });
});

describe('áudio', () => {
  it('concatena blocos na ordem, tipo audio/webm', async () => {
    await anexarBlocoAudio('a', 2, new Blob([new Uint8Array([5, 6])]));
    await anexarBlocoAudio('a', 0, new Blob([new Uint8Array([1])]));
    await anexarBlocoAudio('a', 1, new Blob([new Uint8Array([2, 3, 4])]));
    const audio = await obterAudio('a');
    expect(audio!.type).toBe('audio/webm');
    expect(audio!.size).toBe(6);
    expect(await tamanhoAudio('a')).toBe(6);
    expect([...(await lerBlob(audio!))]).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('não mistura blocos de reuniões diferentes', async () => {
    await anexarBlocoAudio('a', 0, new Blob(['aa']));
    await anexarBlocoAudio('b', 0, new Blob(['bbbb']));
    expect(await tamanhoAudio('a')).toBe(2);
  });
  it('excluirAudio mantém a reunião', async () => {
    await salvarReuniao(reuniao('a', 1));
    await anexarBlocoAudio('a', 0, new Blob(['xx']));
    await excluirAudio('a');
    expect(await obterAudio('a')).toBeUndefined();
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
    expect(await obterConfig()).toEqual({ ...CONFIG_PADRAO, geminiKey: 'k', modeloRedacao: 'outro' });
  });
});
