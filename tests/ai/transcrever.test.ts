import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ obterSegmentosAudio: vi.fn() }));
vi.mock('../../src/storage/db', () => db);

import { lerTrechos, segundos, transcreverReuniao } from '../../src/ai/transcrever';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Config, Reuniao } from '../../src/domain/types';

const KEY = 'CHAVE-GEMINI';
const cfg: Config = { geminiKey: KEY, modeloTranscricao: 'gemini-transcribe-1', modeloRedacao: 'gemini-flash-latest', modeloWhisper: 'w', padroes: {} };
const r: Reuniao = { ...reuniaoExemplo, id: 'r1', transcricao: undefined, transcricaoParcial: undefined };
const sem = async () => {};

const json = (o: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(o), { status, headers });

/** Resposta da Interactions API com uma palavra por item: [falante, início, fim, texto]. */
function interacao(palavras: Array<[string, number, number, string]>) {
  const texto = palavras.map((p) => p[3]).join(' ');
  const enc = new TextEncoder();
  let pos = 0;
  const annotations = palavras.map(([speaker, ini, fim, t]) => {
    const inicioByte = enc.encode(texto.slice(0, pos)).length;
    pos += t.length;
    const fimByte = enc.encode(texto.slice(0, pos)).length;
    pos += 1;
    return { type: 'word_info', speaker, start_offset: `${ini}s`, end_offset: `${fim}s`, start_index: inicioByte, end_index: fimByte, text: t };
  });
  return { steps: [{ content: [{ type: 'text', text: texto, annotations }] }] };
}

function unificacao(falantes: unknown[]) {
  return { candidates: [{ content: { parts: [{ text: JSON.stringify({ falantes }) }] } }] };
}

/** fetch falso: responde ao envio de arquivo, à transcrição (por bloco) e à unificação. */
function servidor(transcricoes: Array<() => Response>, unif: () => Response) {
  let n = 0;
  return vi.fn(async (url: string) => {
    if (url.endsWith('/upload/v1beta/files')) {
      return new Response('', { status: 200, headers: { 'x-goog-upload-url': `https://up/${n}` } });
    }
    if (url.startsWith('https://up/')) return json({ file: { name: `files/f${n}`, uri: `https://u/f${n}`, state: 'ACTIVE' } });
    if (url.endsWith('/v1beta/interactions')) return transcricoes[n++]();
    if (url.includes(':generateContent')) return unif();
    throw new Error(`URL inesperada: ${url}`);
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  db.obterSegmentosAudio.mockReset();
});

const blocos = (n: number) => Array.from({ length: n }, (_, i) => ({
  segmento: i, inicioSeg: i * 840, fimSeg: (i + 1) * 840, blob: new Blob([`audio${i}`], { type: 'audio/webm' }),
}));

describe('segundos', () => {
  it('aceita número, "1.5s", texto numérico e {seconds, nanos}', () => {
    expect(segundos(2)).toBe(2);
    expect(segundos('1.5s')).toBe(1.5);
    expect(segundos('3')).toBe(3);
    expect(segundos({ seconds: '4', nanos: 500_000_000 })).toBe(4.5);
    expect(segundos(undefined)).toBeUndefined();
    expect(segundos('abc')).toBeUndefined();
  });
});

describe('lerTrechos', () => {
  it('junta palavras seguidas do mesmo falante, soma o início do bloco e preserva acentos e pontuação', () => {
    const resp = interacao([
      ['spk:0', 0.5, 1, 'Bom'], ['spk:0', 1, 1.4, 'dia,'], ['spk:0', 1.5, 2, 'pessoal.'],
      ['spk:1', 2.5, 3, 'Olá,'], ['spk:1', 3, 3.6, 'professora.'],
    ]);
    const segs = lerTrechos(resp, 2, 840, 1680);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ inicio: 840.5, fim: 842, falanteId: 'b2:spk:0', texto: 'Bom dia, pessoal.' });
    expect(segs[1]).toMatchObject({ inicio: 842.5, fim: 843.6, falanteId: 'b2:spk:1', texto: 'Olá, professora.' });
    expect(new Set(segs.map((s) => s.id)).size).toBe(2);
  });

  it('pausa longa do mesmo falante abre um segmento novo', () => {
    const segs = lerTrechos(interacao([['spk:0', 0, 1, 'Primeiro.'], ['spk:0', 10, 11, 'Depois.']]), 0, 0, 840);
    expect(segs.map((s) => s.texto)).toEqual(['Primeiro.', 'Depois.']);
  });

  it('sem marcações, devolve o texto inteiro como um segmento do bloco', () => {
    const resp = { steps: [{ content: [{ type: 'text', text: 'Fala sem marcação.' }] }] };
    expect(lerTrechos(resp, 1, 840, 1680)).toEqual([
      { id: 'b1-0', inicio: 840, fim: 1680, falanteId: 'b1:?', texto: 'Fala sem marcação.' },
    ]);
  });

  it('marcações por trecho (sem tempos) recebem tempos proporcionais dentro do bloco', () => {
    const resp = { steps: [{ content: [{ type: 'text', text: 'A. B.', annotations: [
      { type: 'word_info', speaker: 'spk:0', text: 'A.' },
      { type: 'word_info', speaker: 'spk:1', text: 'B.' },
    ] }] }] };
    const segs = lerTrechos(resp, 0, 0, 100);
    expect(segs.map((s) => [s.falanteId, s.inicio, s.fim, s.texto])).toEqual([['b0:spk:0', 0, 50, 'A.'], ['b0:spk:1', 50, 100, 'B.']]);
  });
});

describe('transcreverReuniao', () => {
  it('transcreve cada bloco com diarização em pt-BR e une os falantes entre blocos', async () => {
    db.obterSegmentosAudio.mockResolvedValue(blocos(2));
    fetchMock = servidor(
      [
        () => json(interacao([['spk:0', 1, 2, 'Eu'], ['spk:0', 2, 3, 'sou'], ['spk:0', 3, 4, 'Helena.'], ['spk:1', 5, 6, 'Oi.']])),
        () => json(interacao([['spk:0', 1, 2, 'Concordo.'], ['spk:1', 3, 4, 'Encerrando.']])),
      ],
      () => json(unificacao([
        { rotulos: ['b0:spk:0', 'b1:spk:1'], nomeSugerido: 'Helena Costa Barros', confianca: 'alta' },
        { rotulos: ['b0:spk:1'], nomeSugerido: '', confianca: 'baixa' },
      ])),
    );
    vi.stubGlobal('fetch', fetchMock);
    const prog = vi.fn();
    const salvar = vi.fn(async () => {});

    const t = await transcreverReuniao(r, cfg, prog, salvar, undefined, { esperar: sem });

    const chamadas = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/v1beta/interactions'));
    expect(chamadas).toHaveLength(2);
    const [url, init] = chamadas[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(init.headers['x-goog-api-key']).toBe(KEY);
    const corpo = JSON.parse(init.body);
    expect(corpo.model).toBe('gemini-transcribe-1');
    expect(corpo.input).toEqual([{ type: 'audio', uri: 'https://u/f0', mime_type: 'audio/webm' }]);
    expect(corpo.generation_config.transcription_config).toEqual({
      language_codes: ['pt-BR'],
      mode: { type: 'verbatim', diarization_mode: 'speaker', timestamp_granularities: ['word'] },
    });

    expect(t.origem).toBe('gemini');
    expect(t.falantes).toEqual([
      { id: 'F1', nomeSugerido: 'Helena Costa Barros', confianca: 'alta' },
      { id: 'F2', confianca: 'baixa' },
      { id: 'F3', confianca: 'baixa' },
    ]);
    expect(t.segmentos.map((s) => [s.falanteId, s.inicio, s.texto])).toEqual([
      ['F1', 1, 'Eu sou Helena.'],
      ['F2', 5, 'Oi.'],
      ['F3', 841, 'Concordo.'],
      ['F1', 843, 'Encerrando.'],
    ]);

    const unif = fetchMock.mock.calls.find(([u]) => String(u).includes(':generateContent'))!;
    expect(unif[0]).toContain('/models/gemini-flash-latest:generateContent');
    const textoUnif = JSON.stringify(JSON.parse(unif[1].body));
    expect(textoUnif).toContain('[b0:spk:0]');
    expect(textoUnif).toContain('Helena Costa Barros');

    expect(salvar).toHaveBeenCalledTimes(2);
    expect(salvar).toHaveBeenLastCalledWith(expect.objectContaining({ blocosConcluidos: 2 }));
    expect(prog).toHaveBeenLastCalledWith(expect.any(String), 100);
  });

  it('retoma do bloco que falhou, sem refazer os já transcritos', async () => {
    db.obterSegmentosAudio.mockResolvedValue(blocos(5));
    const ok = (i: number) => () => json(interacao([['spk:0', 1, 2, `Bloco${i}.`]]));
    const falha = () => json({ error: { message: 'audio inválido' } }, 400);
    fetchMock = servidor([ok(0), ok(1), falha], () => json(unificacao([])));
    vi.stubGlobal('fetch', fetchMock);
    let parcial: Reuniao['transcricaoParcial'];
    const salvar = vi.fn(async (p: Reuniao['transcricaoParcial']) => { parcial = p; });

    await expect(transcreverReuniao(r, cfg, vi.fn(), salvar, undefined, { esperar: sem })).rejects.toThrow('audio inválido');
    expect(parcial?.blocosConcluidos).toBe(2);

    fetchMock = servidor([ok(2), ok(3), ok(4)], () => json(unificacao([])));
    vi.stubGlobal('fetch', fetchMock);
    const t = await transcreverReuniao({ ...r, transcricaoParcial: parcial }, cfg, vi.fn(), salvar, undefined, { esperar: sem });

    const uploads = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/upload/v1beta/files'));
    expect(uploads).toHaveLength(3);
    expect(t.segmentos.map((s) => s.texto)).toEqual(['Bloco0.', 'Bloco1.', 'Bloco2.', 'Bloco3.', 'Bloco4.']);
    // sem mapeamento da unificação, cada rótulo de bloco vira um falante próprio
    expect(t.falantes).toHaveLength(5);
  });

  it('andamento salvo por outro motor (computador) é ignorado: transcreve tudo de novo', async () => {
    db.obterSegmentosAudio.mockResolvedValue(blocos(2));
    const ok = (i: number) => () => json(interacao([['spk:0', 1, 2, `Bloco${i}.`]]));
    fetchMock = servidor([ok(0), ok(1)], () => json(unificacao([])));
    vi.stubGlobal('fetch', fetchMock);
    const doComputador = { blocosConcluidos: 1, dados: { motor: 'local', blocos: [{ segmento: 0, segmentos: [{ id: 'l0-0', inicio: 0, fim: 1, falanteId: '?', texto: 'Whisper' }] }] } };
    const salvar = vi.fn(async () => {});
    const t = await transcreverReuniao({ ...r, transcricaoParcial: doComputador }, cfg, vi.fn(), salvar, undefined, { esperar: sem });
    expect(t.segmentos.map((s) => s.texto)).toEqual(['Bloco0.', 'Bloco1.']);
    expect((salvar.mock.calls[0] as any[])[0].dados.motor).toBe('gemini');
  });

  it('sem chave do Gemini: erro claro, sem chamar a API', async () => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(transcreverReuniao(r, { ...cfg, geminiKey: '' }, vi.fn(), vi.fn())).rejects.toThrow('Configure a chave do Gemini');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sem áudio gravado: erro claro', async () => {
    db.obterSegmentosAudio.mockResolvedValue([]);
    await expect(transcreverReuniao(r, cfg, vi.fn(), vi.fn())).rejects.toThrow('Não há áudio gravado');
  });
});
