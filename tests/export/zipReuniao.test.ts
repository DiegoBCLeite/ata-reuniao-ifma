import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import {
  anexarBlocoAudio, fecharDb, listarGrupos, obterConfig, obterReuniao, obterSegmentosAudio,
  salvarConfig, salvarGrupo, salvarReuniao, CONFIG_PADRAO,
} from '../../src/storage/db';
import {
  exportarGruposEConfig, exportarReuniao, importarGruposEConfig, importarReuniao,
} from '../../src/export/zipReuniao';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const bytes = (b: Blob) => new Promise<Uint8Array>((res) => {
  const fr = new FileReader(); fr.onload = () => res(new Uint8Array(fr.result as ArrayBuffer)); fr.readAsArrayBuffer(b);
});
const blobDe = (n: number) => new Blob([new Uint8Array(n).fill(7)], { type: 'audio/webm' });

beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma'); rq.onsuccess = () => res(); rq.onerror = () => rej(rq.error);
  });
});

async function prepararComAudio() {
  const r = { ...reuniaoExemplo, id: 'r1', duracaoSeg: 1500 };
  await salvarReuniao(r);
  await anexarBlocoAudio('r1', 0, blobDe(100), 0, 0, 30);
  await anexarBlocoAudio('r1', 1, blobDe(50), 0, 0, 60);
  await anexarBlocoAudio('r1', 2, blobDe(80), 1, 900, 960);
  return r;
}

describe('exportar/importar reunião', () => {
  it('zip tem reuniao.json com audioSegmentos e um arquivo por segmento', async () => {
    await prepararComAudio();
    const arq = unzipSync(await bytes(await exportarReuniao('r1')));
    expect(Object.keys(arq).sort()).toEqual(['audio/segmento-0.webm', 'audio/segmento-1.webm', 'reuniao.json']);
    const json = JSON.parse(strFromU8(arq['reuniao.json']));
    expect(json.audioSegmentos).toEqual([
      { segmento: 0, inicioSeg: 0, fimSeg: 60 },
      { segmento: 1, inicioSeg: 900, fimSeg: 960 },
    ]);
    expect(arq['audio/segmento-0.webm'].length).toBe(150);
  });

  it('ida e volta com colisão de id: outro id, mesma reunião e mesmo áudio', async () => {
    const r = await prepararComAudio();
    const zip = await exportarReuniao('r1');
    const nova = await importarReuniao(zip);
    expect(nova.id).not.toBe('r1');
    expect({ ...nova, id: 'r1', atualizadaEm: undefined }).toEqual({ ...r, atualizadaEm: undefined });
    expect((nova as unknown as Record<string, unknown>).audioSegmentos).toBeUndefined();
    expect({ ...(await obterReuniao(nova.id)), atualizadaEm: undefined }).toEqual({ ...nova, atualizadaEm: undefined });
    const segs = await obterSegmentosAudio(nova.id);
    expect(segs.map((s) => [s.inicioSeg, s.blob.size])).toEqual([[0, 150], [900, 80]]);
  });

  it('sem colisão mantém o id', async () => {
    await prepararComAudio();
    const zip = await exportarReuniao('r1');
    await fecharDb();
    await new Promise<void>((res) => { const rq = indexedDB.deleteDatabase('ata-ifma'); rq.onsuccess = () => res(); });
    const nova = await importarReuniao(zip);
    expect(nova.id).toBe('r1');
  });

  it('zip inválido ou sem reuniao.json lança a mensagem', async () => {
    await expect(importarReuniao(new Blob(['lixo']))).rejects.toThrow('Arquivo de reunião inválido.');
    const { zipSync, strToU8 } = await import('fflate');
    const vazio = new Blob([zipSync({ 'x.txt': strToU8('a') })]);
    await expect(importarReuniao(vazio)).rejects.toThrow('Arquivo de reunião inválido.');
    const ruim = new Blob([zipSync({ 'reuniao.json': strToU8('{"a":1}') })]);
    await expect(importarReuniao(ruim)).rejects.toThrow('Arquivo de reunião inválido.');
  });

  it("estado 'gravando' importado vira 'gravada'", async () => {
    await salvarReuniao({ ...reuniaoExemplo, id: 'g', estado: 'gravando' });
    const nova = await importarReuniao(await exportarReuniao('g'));
    expect(nova.estado).toBe('gravada');
  });

  it('exportar reunião inexistente lança erro', async () => {
    await expect(exportarReuniao('nada')).rejects.toThrow();
  });
});

describe('grupos e configurações', () => {
  it('o JSON não contém as chaves e a importação preserva as do aparelho', async () => {
    await salvarConfig({ ...CONFIG_PADRAO, geminiKey: 'SEGREDO-G', groqKey: 'SEGREDO-Q', modeloRedacao: 'm-novo' });
    await salvarGrupo({ id: 'g1', nome: 'Grupo', base: { setor: 'DE' } });
    const blob = await exportarGruposEConfig();
    const texto = new TextDecoder().decode(await bytes(blob));
    expect(texto).not.toContain('geminiKey');
    expect(texto).not.toContain('groqKey');
    expect(texto).not.toContain('SEGREDO');

    await salvarConfig({ ...CONFIG_PADRAO, geminiKey: 'LOCAL-G', modeloRedacao: 'outro' });
    await salvarGrupo({ id: 'g1', nome: 'Antigo', base: {} });
    await importarGruposEConfig(blob);
    const c = await obterConfig();
    expect(c.geminiKey).toBe('LOCAL-G');
    expect(c.groqKey).toBeUndefined();
    expect(c.modeloRedacao).toBe('m-novo');
    expect((await listarGrupos())[0].nome).toBe('Grupo');
  });

  it('JSON inválido lança erro em português', async () => {
    await expect(importarGruposEConfig(new Blob(['{{']))).rejects.toThrow('Arquivo de grupos e configurações inválido.');
  });
});

describe('importação atômica e validação', () => {
  it('falha no 2º segmento: nenhuma reunião nem áudio ficam', async () => {
    await prepararComAudio();
    const zip = await exportarReuniao('r1');
    const db = await import('../../src/storage/db');
    const { vi } = await import('vitest');
    const orig = db.anexarBlocoAudio;
    let n = 0;
    const espia = vi.spyOn(await import('../../src/storage/db'), 'anexarBlocoAudio').mockImplementation(async (...a) => {
      if (++n === 2) throw new Error('quota');
      return orig(...a);
    });
    await expect(importarReuniao(zip)).rejects.toThrow('Não foi possível importar a reunião');
    espia.mockRestore();
    const { listarReunioes, temAudio } = db;
    expect((await listarReunioes()).map((r) => r.id)).toEqual(['r1']);
    // o original segue intacto (2 segmentos) e nenhum id novo ficou listado com áudio
    expect((await obterSegmentosAudio('r1')).length).toBe(2);
    for (const r of await listarReunioes()) expect(await temAudio(r.id)).toBe(r.id === 'r1');
    // a limpeza da importação que falhou não marca nada como excluído (a sincronização apagaria no outro aparelho)
    expect(await db.listarExclusoes()).toEqual([]);
  });

  it.each([
    ['data', (o: any) => { o.ficha.data = 5; }],
    ['motivo', (o: any) => { o.ficha.motivo = undefined; }],
    ['estado', (o: any) => { o.estado = 'xyz'; }],
    ['presentes', (o: any) => { o.presentes = 'a'; }],
    ['convocados', (o: any) => { delete o.ficha.convocados; }],
    ['ausentes', (o: any) => { o.ausentes = null; }],
    ['pauta', (o: any) => { o.ficha.pauta = 'x'; }],
    ['marcacoes', (o: any) => { o.marcacoes = {}; }],
  ])('campo inválido (%s) é recusado', async (_n, muda) => {
    const { zipSync, strToU8 } = await import('fflate');
    const o = JSON.parse(JSON.stringify(reuniaoExemplo));
    muda(o);
    const zip = new Blob([zipSync({ 'reuniao.json': strToU8(JSON.stringify(o)) }) as BlobPart]);
    await expect(importarReuniao(zip)).rejects.toThrow('Arquivo de reunião inválido.');
  });

  it('fimSeg do último segmento vem do bloco real mesmo sem duracaoSeg', async () => {
    await salvarReuniao({ ...reuniaoExemplo, id: 'z', duracaoSeg: undefined as unknown as number });
    await anexarBlocoAudio('z', 0, blobDe(10), 0, 0, 30);
    const arq = unzipSync(await bytes(await exportarReuniao('z')));
    expect(JSON.parse(strFromU8(arq['reuniao.json'])).audioSegmentos[0].fimSeg).toBe(30);
  });
});
