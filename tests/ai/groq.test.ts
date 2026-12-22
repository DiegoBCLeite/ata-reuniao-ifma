import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ obterSegmentosAudio: vi.fn() }));
vi.mock('../../src/storage/db', () => db);

import { transcreverGroq } from '../../src/ai/groq';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Config } from '../../src/domain/types';

const cfg: Config = { groqKey: 'GSK-SECRETA', modeloTranscricao: 't', modeloRedacao: 'r', modeloWhisper: 'whisper-large-v3-turbo', padroes: {} };
const r = { ...reuniaoExemplo, id: 'r1' };
const sem = () => Promise.resolve();

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  db.obterSegmentosAudio.mockReset();
});

const resp = (segments: unknown[]) => new Response(JSON.stringify({ segments }), { status: 200 });
const tres = () => [
  { segmento: 0, inicioSeg: 0, blob: new Blob(['a']) },
  { segmento: 1, inicioSeg: 840, blob: new Blob(['b']) },
  { segmento: 2, inicioSeg: 1680, blob: new Blob(['c']) },
];

describe('transcreverGroq', () => {
  it('uma requisição por segmento, com tempos somados ao início de cada um', async () => {
    db.obterSegmentosAudio.mockResolvedValue(tres());
    fetchMock.mockImplementation(async () => resp([{ start: 1, end: 4, text: ' Olá ' }, { start: 5, end: 9, text: 'Tudo bem' }]));
    const prog = vi.fn();
    const t = await transcreverGroq(r, cfg, prog, { esperar: sem });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer GSK-SECRETA');
    const form = init.body as FormData;
    expect(form.get('model')).toBe('whisper-large-v3-turbo');
    expect(form.get('language')).toBe('pt');
    expect(form.get('response_format')).toBe('verbose_json');
    expect((form.get('file') as File).name).toBe('trecho-0.webm');
    expect(((fetchMock.mock.calls[2][1].body as FormData).get('file') as File).name).toBe('trecho-2.webm');

    expect(t.origem).toBe('groq');
    expect(t.falantes).toEqual([{ id: '?', confianca: 'baixa' }]);
    expect(t.segmentos).toHaveLength(6);
    expect(t.segmentos.map((s) => s.inicio)).toEqual([1, 5, 841, 845, 1681, 1685]);
    expect(t.segmentos[1].fim).toBe(9);
    expect(t.segmentos[2].fim).toBe(844);
    expect(t.segmentos[0].texto).toBe('Olá');
    expect(t.segmentos.every((s) => s.falanteId === '?')).toBe(true);
    expect(new Set(t.segmentos.map((s) => s.id)).size).toBe(6);
    expect(prog).toHaveBeenLastCalledWith(expect.any(String), 100);
  });

  it('sem chave da Groq: erro claro', async () => {
    await expect(transcreverGroq(r, { ...cfg, groqKey: '' }, vi.fn())).rejects.toThrow('Configure a chave da Groq');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('trecho acima de 24 MB: erro', async () => {
    db.obterSegmentosAudio.mockResolvedValue([{ segmento: 0, inicioSeg: 0, blob: { size: 25 * 1024 * 1024 } as Blob }]);
    await expect(transcreverGroq(r, cfg, vi.fn())).rejects.toThrow('Trecho de áudio grande demais para a Groq.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('resposta de erro traz status e mensagem da API, sem a chave', async () => {
    db.obterSegmentosAudio.mockResolvedValue(tres().slice(0, 1));
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), { status: 401 }));
    const e = await transcreverGroq(r, cfg, vi.fn(), { esperar: sem }).then(() => new Error("não falhou"), (x) => x as Error);
    expect(e.message).toContain('401');
    expect(e.message).toContain('Invalid API Key');
    expect(e.message).not.toContain('GSK-SECRETA');
  });

  it('sem áudio gravado: erro', async () => {
    db.obterSegmentosAudio.mockResolvedValue([]);
    await expect(transcreverGroq(r, cfg, vi.fn())).rejects.toThrow('Não há áudio');
  });
});

describe('transcreverGroq - revisão final', () => {
  it('resposta com text mas sem segments vira um segmento do trecho inteiro', async () => {
    db.obterSegmentosAudio.mockResolvedValue([{ segmento: 1, inicioSeg: 840, fimSeg: 1000, blob: new Blob(['b']) }]);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: ' Tudo certo. ' }), { status: 200 }));
    const t = await transcreverGroq(r, cfg, vi.fn(), { esperar: sem });
    expect(t.segmentos).toEqual([{ id: 'g1-0', inicio: 840, fim: 1000, falanteId: '?', texto: 'Tudo certo.' }]);
  });

  it('erros citam a Groq e a chamada pode ser cancelada', async () => {
    db.obterSegmentosAudio.mockResolvedValue(tres().slice(0, 1));
    fetchMock.mockResolvedValue(new Response('x', { status: 429 }));
    await expect(transcreverGroq(r, cfg, vi.fn(), { esperar: sem })).rejects.toThrow('Cota da Groq');
    const c = new AbortController(); c.abort();
    await expect(transcreverGroq(r, cfg, vi.fn(), { esperar: sem, sinal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('transcreverGroq - cota por hora', () => {
  it('salva cada trecho, espera a cota voltar e refaz só o trecho que faltou', async () => {
    db.obterSegmentosAudio.mockResolvedValue(tres());
    fetchMock
      .mockResolvedValueOnce(resp([{ start: 0, end: 1, text: 'um' }]))
      .mockResolvedValueOnce(resp([{ start: 0, end: 1, text: 'dois' }]))
      .mockResolvedValueOnce(new Response('x', { status: 429, headers: { 'Retry-After': '1500' } }))
      .mockResolvedValueOnce(resp([{ start: 0, end: 1, text: 'três' }]));
    const esperar = vi.fn(sem);
    const salvar = vi.fn(async (_p: unknown) => {});
    const prog = vi.fn();
    const t = await transcreverGroq(r, cfg, prog, { esperar, aoSalvarParcial: salvar, aguardarCota: true });
    expect(t.segmentos.map((s) => s.texto)).toEqual(['um', 'dois', 'três']);
    expect(esperar).toHaveBeenCalledWith(1_502_000);
    expect(prog.mock.calls.some(([e]) => /continua sozinho por volta das/.test(e))).toBe(true);
    expect(salvar).toHaveBeenCalledTimes(3);
  });

  it('retoma do andamento salvo sem gastar a cota de novo', async () => {
    db.obterSegmentosAudio.mockResolvedValue(tres());
    const pronto = (segmento: number) => ({ segmento, segmentos: [{ id: `g${segmento}`, inicio: segmento * 840, fim: 1, falanteId: '?', texto: `t${segmento}` }] });
    fetchMock.mockResolvedValue(resp([{ start: 0, end: 1, text: 'novo' }]));
    const t = await transcreverGroq({ ...r, transcricaoParcial: { blocosConcluidos: 2, dados: { motor: 'groq', blocos: [pronto(0), pronto(1)] } } }, cfg, vi.fn(), { esperar: sem });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(t.segmentos.map((s) => s.texto)).toEqual(['t0', 't1', 'novo']);
  });
});
