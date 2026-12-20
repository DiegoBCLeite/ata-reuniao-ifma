import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ obterSegmentosAudio: vi.fn() }));
vi.mock('../../src/storage/db', () => db);

import { modeloBaixado, suporteLocal, transcreverLocal, type WorkerLike } from '../../src/ai/local/local';
import { MODELOS } from '../../src/ai/local/modelos';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Config, Reuniao } from '../../src/domain/types';

const cfg: Config = { modeloTranscricao: 't', modeloRedacao: 'r', modeloWhisper: 'w', padroes: {} };
const r = (extra: Partial<Reuniao> = {}): Reuniao => ({ ...reuniaoExemplo, id: 'r1', transcricaoParcial: undefined, ...extra });
const semSalvar = () => Promise.resolve();

type Chunk = { timestamp: [number, number | null]; text: string };
type Resposta = { chunks?: Chunk[]; erro?: string; falhar?: boolean; antes?: (w: WorkerFalso) => void; nunca?: boolean };

class WorkerFalso implements WorkerLike {
  onmessage: ((e: { data: any }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  recebidos: any[] = [];
  terminate = vi.fn();
  constructor(private respostas: Resposta[]) {}
  postMessage(m: any) {
    this.recebidos.push(m);
    const resp = this.respostas.shift() ?? { chunks: [] };
    setTimeout(() => {
      resp.antes?.(this);
      if (resp.nunca) return;
      if (resp.falhar) this.onerror?.(new ErrorEvent('error', { message: 'device lost' }));
      else if (resp.erro) this.onmessage?.({ data: { tipo: 'erro', id: m.id, mensagem: resp.erro } });
      else this.onmessage?.({ data: { tipo: 'resultado', id: m.id, chunks: resp.chunks } });
    }, 0);
  }
}

const doisTrechos = () => [
  { segmento: 0, inicioSeg: 0, fimSeg: 840, blob: new Blob(['a']) },
  { segmento: 1, inicioSeg: 840, fimSeg: 900, blob: new Blob(['b']) },
];
const decodificar = vi.fn(async () => new Float32Array(16));

let workers: WorkerFalso[];
function deps(...respostas: Resposta[]) {
  workers = [];
  return { decodificar, criarWorker: () => { const w = new WorkerFalso(respostas); workers.push(w); return w; } };
}

beforeEach(() => {
  db.obterSegmentosAudio.mockReset();
  db.obterSegmentosAudio.mockResolvedValue(doisTrechos());
  decodificar.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('transcreverLocal', () => {
  it('um bloco por trecho, tempos somados ao início do trecho, sem falantes', async () => {
    const t = await transcreverLocal(r(), cfg, () => {}, semSalvar, undefined,
      deps({ chunks: [{ timestamp: [1.5, 4], text: ' Bom dia. ' }] }, { chunks: [{ timestamp: [1.5, 4], text: 'Tudo bem.' }] }));
    expect(t.segmentos).toEqual([
      { id: 'l0-0', inicio: 1.5, fim: 4, falanteId: '?', texto: 'Bom dia.' },
      { id: 'l1-0', inicio: 841.5, fim: 844, falanteId: '?', texto: 'Tudo bem.' },
    ]);
    expect(t.falantes).toEqual([{ id: '?', confianca: 'baixa' }]);
    expect(t.origem).toBe('local');
    expect(workers[0].recebidos[0]).toMatchObject({ tipo: 'transcrever', modelo: 'turbo-leve' });
  });

  it('usa o modelo da configuração', async () => {
    await transcreverLocal(r(), { ...cfg, modeloLocal: 'turbo' }, () => {}, semSalvar, undefined, deps());
    expect(workers[0].recebidos[0].modelo).toBe('turbo');
  });

  it('timestamp final nulo usa o início; texto vazio é descartado', async () => {
    db.obterSegmentosAudio.mockResolvedValue(doisTrechos().slice(0, 1));
    const t = await transcreverLocal(r(), cfg, () => {}, semSalvar, undefined,
      deps({ chunks: [{ timestamp: [3, null], text: 'fim' }, { timestamp: [4, 5], text: '  ' }] }));
    expect(t.segmentos).toEqual([{ id: 'l0-0', inicio: 3, fim: 3, falanteId: '?', texto: 'fim' }]);
  });

  it('salva o parcial depois de cada trecho e retoma pulando os prontos', async () => {
    const salvar = vi.fn(semSalvar);
    await transcreverLocal(r(), cfg, () => {}, salvar, undefined,
      deps({ chunks: [{ timestamp: [0, 1], text: 'um' }] }, { chunks: [{ timestamp: [0, 1], text: 'dois' }] }));
    const primeiro = (salvar.mock.calls[0] as unknown[])[0] as any;
    expect(primeiro).toMatchObject({ blocosConcluidos: 1, dados: { motor: 'local' } });
    expect(primeiro.dados.blocos).toHaveLength(1);

    const t = await transcreverLocal(r({ transcricaoParcial: primeiro }), cfg, () => {}, semSalvar, undefined,
      deps({ chunks: [{ timestamp: [0, 1], text: 'dois' }] }));
    expect(workers[0].recebidos).toHaveLength(1);
    expect(t.segmentos.map((s) => s.texto)).toEqual(['um', 'dois']);
  });

  it('parcial de outro motor é ignorado', async () => {
    const parcial = { blocosConcluidos: 1, dados: { blocos: [{ segmento: 0, segmentos: [] }] } };
    await transcreverLocal(r({ transcricaoParcial: parcial }), cfg, () => {}, semSalvar, undefined, deps());
    expect(workers[0].recebidos).toHaveLength(2);
  });

  it('cancelar encerra o Worker e lança AbortError', async () => {
    const ctl = new AbortController();
    const p = transcreverLocal(r(), cfg, () => {}, semSalvar, ctl.signal, deps({ nunca: true, antes: () => ctl.abort() }));
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0].terminate).toHaveBeenCalled();
  });

  it('erro do Worker vira erro legível', async () => {
    await expect(transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, deps({ erro: 'out of memory' })))
      .rejects.toThrow('Falha na transcrição neste computador: out of memory');
  });

  it('Worker que morre (onerror) vira erro legível e é descartado', async () => {
    const d = deps({ falhar: true });
    await expect(transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, d))
      .rejects.toThrow('Falha na transcrição neste computador');
    expect(workers[0].terminate).toHaveBeenCalled();
    await transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, d);
    expect(workers).toHaveLength(2);
  });

  it('Worker que para de responder: erro legível depois do limite e Worker descartado', async () => {
    const d = { ...deps({ nunca: true }), limiteMs: () => 20 };
    await expect(transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, d))
      .rejects.toThrow('Falha na transcrição neste computador: a placa de vídeo parou de responder');
    expect(workers[0].terminate).toHaveBeenCalled();
  });

  it('mensagens de download adiam o limite (download lento não é travamento)', async () => {
    db.obterSegmentosAudio.mockResolvedValue(doisTrechos().slice(0, 1));
    const d = { ...deps({ nunca: true, antes: (w) => {
      let n = 0;
      const t = setInterval(() => {
        if (++n < 10) w.onmessage?.({ data: { tipo: 'download', mb: n, totalMb: 560 } });
        else { clearInterval(t); w.onmessage?.({ data: { tipo: 'resultado', id: w.recebidos[0].id, chunks: [] } }); }
      }, 15);
    } }), limiteMs: () => 60 };
    await expect(transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, d)).resolves.toMatchObject({ origem: 'local' });
  });

  it('reaproveita o mesmo Worker entre reuniões', async () => {
    const d = deps();
    await transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, d);
    await transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, d);
    expect(workers).toHaveLength(1);
  });

  it('progresso do download e dos trechos', async () => {
    const progresso = vi.fn();
    await transcreverLocal(r(), cfg, progresso, semSalvar, undefined,
      deps({ chunks: [], antes: (w) => w.onmessage?.({ data: { tipo: 'download', mb: 100.4, totalMb: 560 } }) }));
    expect(progresso).toHaveBeenCalledWith('Transcrevendo neste computador (trecho 1 de 2)…', 0);
    expect(progresso).toHaveBeenCalledWith('Baixando o modelo (só na primeira vez): 100 de 560 MB…', expect.closeTo((100.4 / 560) * 100, 5));
    expect(progresso).toHaveBeenCalledWith('Transcrevendo neste computador (trecho 2 de 2)…', 50);
  });

  it('sem áudio: erro', async () => {
    db.obterSegmentosAudio.mockResolvedValue([]);
    await expect(transcreverLocal(r(), cfg, () => {}, semSalvar, undefined, deps())).rejects.toThrow('Não há áudio');
  });
});

describe('modeloBaixado', () => {
  const cacheCom = (urls: string[]) => ({ open: vi.fn(async () => ({ match: async (u: string) => (urls.includes(u) ? new Response('x') : undefined) })) });

  it('falso quando falta um arquivo no cache', async () => {
    vi.stubGlobal('caches', cacheCom([MODELOS['turbo-leve'].arquivos[0]]));
    expect(await modeloBaixado('turbo-leve')).toBe(false);
  });
  it('verdadeiro com todos os arquivos', async () => {
    vi.stubGlobal('caches', cacheCom(MODELOS['turbo-leve'].arquivos));
    expect(await modeloBaixado('turbo-leve')).toBe(true);
  });
  it('arquivos apontam para o dtype de cada modelo', () => {
    expect(MODELOS['turbo-leve'].arquivos).toEqual([
      'https://huggingface.co/onnx-community/whisper-large-v3-turbo/resolve/main/onnx/encoder_model_q4f16.onnx',
      'https://huggingface.co/onnx-community/whisper-large-v3-turbo/resolve/main/onnx/decoder_model_merged_q4f16.onnx',
    ]);
    expect(MODELOS.turbo.arquivos[0]).toContain('encoder_model_fp16.onnx');
    expect(MODELOS.turbo.arquivos[1]).toContain('decoder_model_merged_q4.onnx');
  });
});

describe('suporteLocal', () => {
  const gpu = (features: string[]) => ({
    requestAdapter: vi.fn(async () => ({ features: new Set(features), info: { vendor: 'nvidia', architecture: 'ada', description: 'RTX 4050' } })),
  });
  const tela = (pequena: boolean) => vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: pequena })));

  it('sem navigator.gpu: ok false com motivo', async () => {
    tela(false);
    vi.stubGlobal('navigator', { ...navigator, gpu: undefined });
    const s = await suporteLocal();
    expect(s.ok).toBe(false);
    expect(s.motivo).toBeTruthy();
  });
  it('tela pequena: ok false', async () => {
    tela(true);
    vi.stubGlobal('navigator', { ...navigator, gpu: gpu(['shader-f16']) });
    expect((await suporteLocal()).ok).toBe(false);
  });
  it('sem shader-f16: ok false', async () => {
    tela(false);
    vi.stubGlobal('navigator', { ...navigator, gpu: gpu([]) });
    expect((await suporteLocal()).ok).toBe(false);
  });
  it('com placa compatível: ok e nome da placa', async () => {
    tela(false);
    vi.stubGlobal('navigator', { ...navigator, gpu: gpu(['shader-f16']) });
    expect(await suporteLocal()).toEqual({ ok: true, placa: 'nvidia ada RTX 4050' });
  });
});
