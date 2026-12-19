import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aoMudarDados, fecharDb, listarFila, obterConfig, obterItemFila, obterReuniao, salvarConfig, salvarItemFila, salvarReuniao,
} from '../../src/storage/db';
import {
  aguardarFila, aoMudarFila, cancelar, dispensar, enfileirar, iniciarFila, pararFila, tentarDeNovo, trocarOpcao,
  type VistaItem,
} from '../../src/fila/fila';
import type { Motor } from '../../src/ai/motores';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { OpcaoTranscricao, Reuniao, Transcricao } from '../../src/domain/types';

const gravada = (id: string, extra: Partial<Reuniao> = {}): Reuniao =>
  ({ ...reuniaoExemplo, id, estado: 'gravada', transcricao: undefined, rascunho: undefined, transcricaoParcial: undefined,
    ficha: { ...reuniaoExemplo.ficha, motivo: `Reunião ${id}` }, ...extra });
const transcricao = (origem: Transcricao['origem'] = 'local'): Transcricao =>
  ({ segmentos: [{ id: 's', inicio: 0, fim: 1, falanteId: '?', texto: 'oi' }], falantes: [{ id: '?', confianca: 'baixa' }], origem });

/** Motor controlável: cada chamada fica pendente até `liberar` (ou resolve já com `imediato`). */
function motorFalso() {
  const chamadas: { r: Reuniao; sinal: AbortSignal; salvar: (p: Reuniao['transcricaoParcial']) => Promise<void>;
    progresso: (e: string, p: number) => void; resolver: (t: Transcricao) => void; rejeitar: (e: unknown) => void }[] = [];
  const motor: Motor = (r, _cfg, progresso, salvar, sinal) => new Promise((resolver, rejeitar) => {
    chamadas.push({ r, sinal, salvar, progresso, resolver, rejeitar });
    sinal.addEventListener('abort', () => { if (!estado.ignorarAbort) rejeitar(new DOMException('x', 'AbortError')); });
  });
  const opcoes: OpcaoTranscricao[] = [];
  const motorDe = (o: OpcaoTranscricao) => { opcoes.push(o); return motor; };
  const estado = { chamadas, motorDe, opcoes, ignorarAbort: false };
  return estado;
}
const ate = async (cond: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 200; i++) { if (await cond()) return; await new Promise((r) => setTimeout(r, 2)); }
  throw new Error('condição não atingida');
};

let m: ReturnType<typeof motorFalso>;
beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  });
  m = motorFalso();
});
afterEach(async () => { pararFila(); await aguardarFila(); });

describe('fila de transcrição', () => {
  it('transcreve um por vez, na ordem de entrada', async () => {
    await salvarReuniao(gravada('a'));
    await salvarReuniao(gravada('b'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await enfileirar('b', 'groq');
    await ate(() => m.chamadas.length === 1);
    expect(m.chamadas[0].r.id).toBe('a');
    await new Promise((r) => setTimeout(r, 10));
    expect(m.chamadas).toHaveLength(1);
    m.chamadas[0].resolver(transcricao());
    await ate(() => m.chamadas.length === 2);
    expect(m.chamadas[1].r.id).toBe('b');
    expect(m.opcoes).toEqual(['local', 'groq']);
    m.chamadas[1].resolver(transcricao('groq'));
    await ate(async () => (await obterItemFila('b'))?.estado === 'pronta');
    expect((await obterItemFila('a'))?.estado).toBe('pronta');
    expect((await obterReuniao('a'))?.estado).toBe('transcrita');
    expect((await obterReuniao('b'))?.transcricao?.origem).toBe('groq');
  });

  it('continua do trecho salvo ao reabrir', async () => {
    const parcial = { blocosConcluidos: 1, dados: { motor: 'local', blocos: [] } };
    await salvarReuniao(gravada('a', { transcricaoParcial: parcial }));
    await salvarItemFila({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'transcrevendo' });
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await ate(() => m.chamadas.length === 1);
    expect(m.chamadas[0].r.transcricaoParcial).toEqual(parcial);
    expect((await obterItemFila('a'))?.estado).toBe('transcrevendo');
  });

  it('edição da ficha durante a transcrição permanece', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await ate(() => m.chamadas.length === 1);
    const r = (await obterReuniao('a'))!;
    await salvarReuniao({ ...r, ficha: { ...r.ficha, motivo: 'novo' } });
    await m.chamadas[0].salvar({ blocosConcluidos: 1, dados: {} });
    expect((await obterReuniao('a'))!.ficha.motivo).toBe('novo');
    m.chamadas[0].resolver(transcricao());
    await ate(async () => (await obterItemFila('a'))?.estado === 'pronta');
    const final = (await obterReuniao('a'))!;
    expect(final.ficha.motivo).toBe('novo');
    expect(final.transcricao).toBeTruthy();
    expect(final.transcricaoParcial).toEqual({ blocosConcluidos: 1, dados: {} });
  });

  it('transcrição que chegou do outro aparelho: para e não sobrescreve', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await ate(() => m.chamadas.length === 1);
    const r = (await obterReuniao('a'))!;
    await salvarReuniao({ ...r, transcricao: transcricao('gemini'), estado: 'transcrita' }, { remota: true });
    await expect(m.chamadas[0].salvar({ blocosConcluidos: 1, dados: {} })).rejects.toMatchObject({ name: 'AbortError' });
    await ate(async () => (await obterItemFila('a'))?.estado === 'ja-transcrita');
    expect((await obterReuniao('a'))!.transcricao?.origem).toBe('gemini');
    expect((await obterReuniao('a'))!.transcricaoParcial).toBeUndefined();
  });

  it('transcrição que chegou no fim (sem parcial no meio) também não é sobrescrita', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await ate(() => m.chamadas.length === 1);
    const r = (await obterReuniao('a'))!;
    await salvarReuniao({ ...r, transcricao: transcricao('gemini'), estado: 'transcrita' }, { remota: true });
    m.chamadas[0].resolver(transcricao('local'));
    await ate(async () => (await obterItemFila('a'))?.estado === 'ja-transcrita');
    expect((await obterReuniao('a'))!.transcricao?.origem).toBe('gemini');
  });

  it('reunião que mudou de estado no meio vira erro', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await ate(() => m.chamadas.length === 1);
    await salvarReuniao({ ...(await obterReuniao('a'))!, estado: 'gravando' });
    m.chamadas[0].resolver(transcricao());
    await ate(async () => (await obterItemFila('a'))?.estado === 'erro');
    expect((await obterItemFila('a'))?.erro).toBe('A reunião mudou enquanto a transcrição rodava. Tente de novo.');
    expect((await obterReuniao('a'))!.transcricao).toBeUndefined();
  });

  it('erro vira estado erro e a fila segue', async () => {
    await salvarReuniao(gravada('a'));
    await salvarReuniao(gravada('b'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await enfileirar('b', 'local');
    await ate(() => m.chamadas.length === 1);
    m.chamadas[0].rejeitar(new Error('Falha na transcrição neste computador: out of memory'));
    await ate(() => m.chamadas.length === 2);
    m.chamadas[1].resolver(transcricao());
    await ate(async () => (await obterItemFila('b'))?.estado === 'pronta');
    const a = await obterItemFila('a');
    expect(a?.estado).toBe('erro');
    expect(a?.erro).toBe('Falha na transcrição neste computador: out of memory');
  });

  it('erro de cota do Gemini vira texto legível', async () => {
    const { ErroCota } = await import('../../src/ai/http');
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'gemini');
    await ate(() => m.chamadas.length === 1);
    m.chamadas[0].rejeitar(new ErroCota('Gemini'));
    await ate(async () => (await obterItemFila('a'))?.estado === 'erro');
    expect((await obterItemFila('a'))?.erro).toContain('A cota do Gemini acabou');
  });

  it('cancelar aborta o motor em andamento e remove o item', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await ate(() => m.chamadas.length === 1);
    await cancelar('a');
    expect(m.chamadas[0].sinal.aborted).toBe(true);
    await aguardarFila();
    expect(await listarFila()).toEqual([]);
    expect((await obterReuniao('a'))!.estado).toBe('gravada');
  });

  it('trocarOpcao apaga o parcial e volta para a fila com a nova opção', async () => {
    await salvarReuniao(gravada('a', { transcricaoParcial: { blocosConcluidos: 1, dados: { motor: 'local', blocos: [] } } }));
    await salvarItemFila({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'erro', erro: 'x' });
    await trocarOpcao('a', 'groq');
    expect(await obterItemFila('a')).toEqual({ reuniaoId: 'a', opcao: 'groq', entrouEm: 1, estado: 'na-fila' });
    expect((await obterReuniao('a'))!.transcricaoParcial).toBeUndefined();
  });

  it('tentarDeNovo devolve o item com erro para a fila', async () => {
    await salvarReuniao(gravada('a'));
    await salvarItemFila({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'erro', erro: 'x' });
    await tentarDeNovo('a');
    expect(await obterItemFila('a')).toEqual({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'na-fila' });
  });

  it('enfileirar reunião já transcrita (ou inexistente) não faz nada', async () => {
    await salvarReuniao(gravada('a', { transcricao: transcricao(), estado: 'transcrita' }));
    await enfileirar('a', 'local');
    await enfileirar('nao-existe', 'local');
    expect(await listarFila()).toEqual([]);
  });

  it('dispensar remove item pronto', async () => {
    await salvarItemFila({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'pronta' });
    await dispensar('a');
    expect(await listarFila()).toEqual([]);
  });

  it('com navigator.locks, roda sob a trava ata-fila', async () => {
    const nomes: string[] = [];
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request: async (nome: string, fn: () => Promise<void>) => { nomes.push(nome); return fn(); } },
    });
    try {
      await salvarReuniao(gravada('a'));
      iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
      await enfileirar('a', 'local');
      await ate(() => m.chamadas.length === 1);
      expect(nomes).toContain('ata-fila');
      expect(new Set(nomes)).toEqual(new Set(['ata-fila']));
    } finally {
      delete (navigator as any).locks;
    }
  });

it('modelo do computador fora do cache sem autorização: erro pedindo Tentar de novo, sem baixar', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => false });
    await enfileirar('a', 'local');
    await ate(async () => (await obterItemFila('a'))?.estado === 'erro');
    expect(m.chamadas).toHaveLength(0);
    expect((await obterItemFila('a'))?.erro).toBe('O modelo Turbo leve (cerca de 560 MB) não está neste computador. Toque em Tentar de novo para baixar.');
  });

  it('com o download autorizado para aquele modelo, transcreve', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => false });
    await enfileirar('a', 'local', 'turbo-leve');
    await ate(() => m.chamadas.length === 1);
  });

  it('autorização de outro modelo não vale (modelo trocado na configuração)', async () => {
    await salvarReuniao(gravada('a'));
    await salvarConfig({ ...(await obterConfig()), modeloLocal: 'turbo' });
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => false });
    await enfileirar('a', 'local', 'turbo-leve');
    await ate(async () => (await obterItemFila('a'))?.estado === 'erro');
    expect(m.chamadas).toHaveLength(0);
    expect((await obterItemFila('a'))?.erro).toContain('Turbo (cerca de 1,6 GB)');
  });

  it('tentarDeNovo com autorização libera o download', async () => {
    await salvarReuniao(gravada('a'));
    await salvarItemFila({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'erro', erro: 'x' });
    await tentarDeNovo('a', 'turbo-leve');
    expect(await obterItemFila('a')).toEqual({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'na-fila', downloadAutorizado: 'turbo-leve' });
  });

  it('salvar o andamento não dispara a sincronização', async () => {
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await ate(() => m.chamadas.length === 1);
    const ouvinte = vi.fn();
    const parar = aoMudarDados(ouvinte);
    await m.chamadas[0].salvar({ blocosConcluidos: 1, dados: {} });
    parar();
    expect(ouvinte).not.toHaveBeenCalled();
    expect((await obterReuniao('a'))!.transcricaoParcial).toEqual({ blocosConcluidos: 1, dados: {} });
  });

  it('cancelar e enfileirar de novo com outra opção: a execução antiga não mexe no item novo', async () => {
    let t = 0;
    await salvarReuniao(gravada('a'));
    iniciarFila({ motorDe: m.motorDe, agora: () => ++t, modeloBaixado: async () => true });
    m.ignorarAbort = true;
    await enfileirar('a', 'gemini');
    await ate(() => m.chamadas.length === 1);
    await cancelar('a');
    await enfileirar('a', 'local');
    m.chamadas[0].rejeitar(new DOMException('x', 'AbortError'));
    await ate(() => m.chamadas.length === 2);
    expect(m.opcoes).toEqual(['gemini', 'local']);
    expect((await obterItemFila('a'))?.opcao).toBe('local');
    m.ignorarAbort = false;
  });

  it('execução interrompida duas vezes sem avançar vira erro (não entra em laço ao abrir o app)', async () => {
    await salvarReuniao(gravada('a'));
    await salvarItemFila({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'transcrevendo', retomadas: 1 });
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await ate(async () => (await obterItemFila('a'))?.estado === 'erro');
    expect(m.chamadas).toHaveLength(0);
    expect((await obterItemFila('a'))?.erro).toContain('interrompida duas vezes');
  });

  it('a primeira retomada conta, e salvar um trecho zera a contagem', async () => {
    await salvarReuniao(gravada('a'));
    await salvarItemFila({ reuniaoId: 'a', opcao: 'local', entrouEm: 1, estado: 'transcrevendo' });
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await ate(() => m.chamadas.length === 1);
    expect((await obterItemFila('a'))?.retomadas).toBe(1);
    await m.chamadas[0].salvar({ blocosConcluidos: 1, dados: {} });
    expect((await obterItemFila('a'))?.retomadas).toBeUndefined();
  });


  it('aoMudarFila mostra título, etapa e pct do item em andamento', async () => {
    await salvarReuniao(gravada('a'));
    let ultima: VistaItem[] = [];
    const parar = aoMudarFila((v) => { ultima = v; });
    iniciarFila({ motorDe: m.motorDe, modeloBaixado: async () => true });
    await enfileirar('a', 'local');
    await ate(() => m.chamadas.length === 1);
    m.chamadas[0].progresso('Transcrevendo neste computador (trecho 1 de 2)…', 40);
    await ate(() => ultima[0]?.pct === 40);
    expect(ultima[0]).toMatchObject({ reuniaoId: 'a', titulo: 'Reunião a', estado: 'transcrevendo',
      etapa: 'Transcrevendo neste computador (trecho 1 de 2)…', pct: 40 });
    parar();
  });
});
