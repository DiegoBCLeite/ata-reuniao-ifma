import { obterSegmentosAudio } from '../storage/db';
import type { Config, Falante, Reuniao, Segmento, Transcricao } from '../domain/types';
import { criarInteracao, enviarArquivoGemini, gerarConteudo } from './gemini';
import { ErroCota, type OpcoesRetry } from './http';
import { formatarTempo, instrucoesUnificacao } from './prompts';

/** Pausa (s) a partir da qual a fala do mesmo falante vira um segmento novo. */
const PAUSA_NOVO_SEGMENTO = 2;
/** Duração máxima (s) de um segmento: falas longas são divididas para a conferência. */
const DURACAO_MAX_SEGMENTO = 60;
/** A transcrição de um bloco de 14 min pode demorar mais que o tempo padrão de uma chamada. */
const TIMEOUT_TRANSCRICAO_MS = 5 * 60 * 1000;

const ERRO_FORMATO = 'A resposta do Gemini veio em formato inesperado.';

type Confianca = Falante['confianca'];
type BlocoTranscrito = { segmento: number; segmentos: Segmento[] };
type Parcial = { blocos: BlocoTranscrito[] };

export type OpcoesTranscricao = Pick<OpcoesRetry, 'esperar'> & { intervaloMs?: number };

/** Converte um deslocamento de tempo da API ("1.5s", número ou {seconds, nanos}) em segundos. */
export function segundos(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') {
    const n = Number(v.trim().replace(/s$/, ''));
    return v.trim() !== '' && Number.isFinite(n) ? n : undefined;
  }
  if (v && typeof v === 'object') {
    const o = v as { seconds?: unknown; nanos?: unknown };
    const s = Number(o.seconds ?? 0);
    const ns = Number(o.nanos ?? 0);
    return Number.isFinite(s) && Number.isFinite(ns) ? s + ns / 1e9 : undefined;
  }
  return undefined;
}

type Palavra = { falante: string; inicio?: number; fim?: number; ini?: number; fimByte?: number; texto: string };

/** Lê a resposta da Interactions API e devolve os segmentos do bloco, com tempos absolutos da reunião. */
export function lerTrechos(resp: unknown, bloco: number, inicioBloco: number, fimBloco: number): Segmento[] {
  const conteudos = ((resp as any)?.steps ?? []).flatMap((s: any) => s?.content ?? []);
  const texto: string = conteudos.map((c: any) => (typeof c?.text === 'string' ? c.text : '')).join('\n').trim();
  const rotulo = (spk: unknown) => `b${bloco}:${typeof spk === 'string' && spk ? spk : '?'}`;
  const segmentos: Segmento[] = [];
  const novo = (inicio: number, fim: number, falanteId: string, t: string) => {
    const limpo = t.replace(/\s+/g, ' ').trim();
    if (limpo) segmentos.push({ id: `b${bloco}-${segmentos.length}`, inicio, fim, falanteId, texto: limpo });
  };

  for (const c of conteudos) {
    const bytes = new TextEncoder().encode(typeof c?.text === 'string' ? c.text : '');
    const fatia = (a?: number, b?: number) =>
      a !== undefined && b !== undefined && b > a && b <= bytes.length ? new TextDecoder().decode(bytes.slice(a, b)) : undefined;
    const palavras: Palavra[] = (c?.annotations ?? [])
      .filter((a: any) => a?.type === 'word_info')
      .map((a: any) => ({
        falante: rotulo(a.speaker),
        inicio: segundos(a.start_offset),
        fim: segundos(a.end_offset),
        ini: typeof a.start_index === 'number' ? a.start_index : undefined,
        fimByte: typeof a.end_index === 'number' ? a.end_index : undefined,
        texto: String(a.text ?? ''),
      }));
    if (palavras.length === 0) continue;

    if (palavras.every((p) => p.inicio === undefined)) {
      // marcações por trecho, sem tempos: distribui a duração do bloco em partes iguais
      const passo = (fimBloco - inicioBloco) / palavras.length;
      palavras.forEach((p, i) => novo(inicioBloco + i * passo, inicioBloco + (i + 1) * passo, p.falante, p.texto));
      continue;
    }

    let grupo: Palavra[] = [];
    const fechar = () => {
      if (grupo.length === 0) return;
      const primeiro = grupo[0];
      const ultimo = grupo[grupo.length - 1];
      const t = fatia(primeiro.ini, ultimo.fimByte) ?? grupo.map((p) => p.texto).join(' ');
      const ini = primeiro.inicio ?? 0;
      novo(inicioBloco + ini, inicioBloco + (ultimo.fim ?? ultimo.inicio ?? ini), primeiro.falante, t);
      grupo = [];
    };
    for (const p of palavras) {
      const anterior = grupo[grupo.length - 1];
      if (anterior) {
        const pausa = (p.inicio ?? 0) - (anterior.fim ?? anterior.inicio ?? 0);
        const duracao = (p.fim ?? p.inicio ?? 0) - (grupo[0].inicio ?? 0);
        if (p.falante !== anterior.falante || pausa > PAUSA_NOVO_SEGMENTO || duracao > DURACAO_MAX_SEGMENTO) fechar();
      }
      grupo.push(p);
    }
    fechar();
  }

  if (segmentos.length === 0 && texto) novo(inicioBloco, fimBloco, rotulo(undefined), texto);
  return segmentos;
}

type Grupo = { rotulos: string[]; nomeSugerido: string; confianca: Confianca };

const schemaUnificacao = {
  type: 'OBJECT',
  properties: {
    falantes: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          rotulos: { type: 'ARRAY', items: { type: 'STRING' } },
          nomeSugerido: { type: 'STRING' },
          confianca: { type: 'STRING', enum: ['alta', 'media', 'baixa'] },
          evidencia: { type: 'STRING' },
        },
        required: ['rotulos', 'nomeSugerido', 'confianca'],
      },
    },
  },
  required: ['falantes'],
};

function lerGrupos(resp: unknown): Grupo[] {
  const texto = (resp as any)?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof texto !== 'string') throw new Error(ERRO_FORMATO);
  let obj: any;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Error(ERRO_FORMATO);
  }
  if (!obj || !Array.isArray(obj.falantes)) throw new Error(ERRO_FORMATO);
  return obj.falantes.map((f: any) => ({
    rotulos: Array.isArray(f?.rotulos) ? f.rotulos.map(String) : [],
    nomeSugerido: typeof f?.nomeSugerido === 'string' ? f.nomeSugerido.trim() : '',
    confianca: ['alta', 'media', 'baixa'].includes(f?.confianca) ? f.confianca : 'baixa',
  }));
}

/** Pede ao Gemini (modelo de redação) que agrupe os rótulos de voz dos blocos e sugira os nomes. */
async function unificarFalantes(r: Reuniao, cfg: Config, segmentos: Segmento[], sinal?: AbortSignal,
  opts: OpcoesTranscricao = {}): Promise<Transcricao> {
  const linhas = segmentos.map((s) => `[${formatarTempo(s.inicio)}] [${s.falanteId}] ${s.texto}`).join('\n');
  const corpo = {
    systemInstruction: { parts: [{ text: instrucoesUnificacao(r.ficha) }] },
    contents: [{ role: 'user', parts: [{ text: `TRANSCRIÇÃO\n\n${linhas}` }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schemaUnificacao },
  };
  let grupos: Grupo[] = [];
  try {
    grupos = lerGrupos(await gerarConteudo(cfg.modeloRedacao, corpo, cfg.geminiKey!, { sinal, esperar: opts.esperar }));
  } catch (e) {
    // sem cota só para sugerir nomes: o texto já está pronto, e os nomes são dados na conferência
    if (!(e instanceof ErroCota)) throw e;
  }

  // rótulos em ordem de primeira fala; cada um vai para o primeiro grupo que o cita, ou para um grupo próprio
  const rotulos = [...new Set(segmentos.map((s) => s.falanteId))];
  const existentes = new Set(rotulos);
  const grupoDe = new Map<string, Grupo>();
  for (const g of grupos) {
    for (const rot of g.rotulos) if (existentes.has(rot) && !grupoDe.has(rot)) grupoDe.set(rot, g);
  }
  const idDoGrupo = new Map<Grupo, string>();
  const falantes: Falante[] = [];
  const idDe = new Map<string, string>();
  for (const rot of rotulos) {
    const g = grupoDe.get(rot) ?? { rotulos: [rot], nomeSugerido: '', confianca: 'baixa' as Confianca };
    let id = idDoGrupo.get(g);
    if (!id) {
      id = `F${falantes.length + 1}`;
      idDoGrupo.set(g, id);
      falantes.push(g.nomeSugerido ? { id, nomeSugerido: g.nomeSugerido, confianca: g.confianca } : { id, confianca: g.confianca });
    }
    idDe.set(rot, id);
  }
  return {
    segmentos: segmentos.map((s) => ({ ...s, falanteId: idDe.get(s.falanteId)! })),
    falantes,
    origem: 'gemini',
  };
}

function parcialValido(p: Reuniao['transcricaoParcial']): BlocoTranscrito[] {
  const dados = p?.dados as (Parcial & { motor?: string }) | undefined;
  // andamento de outro motor (ex.: o Whisper no computador, sem falantes) não serve aqui
  if (!dados || !Array.isArray(dados.blocos) || (dados.motor !== undefined && dados.motor !== 'gemini')) return [];
  return dados.blocos.filter((b) => typeof b?.segmento === 'number' && Array.isArray(b.segmentos));
}

/**
 * Transcreve a reunião com o `gemini-transcribe-1`, um bloco de áudio (≤ 14 min) por vez, com separação de vozes.
 * Cada bloco pronto é salvo (`aoSalvarParcial`) para retomar depois de uma falha. No fim, o Gemini une as vozes
 * entre os blocos e sugere os nomes.
 */
export async function transcreverReuniao(
  reuniao: Reuniao,
  cfg: Config,
  progresso: (etapa: string, pct: number) => void,
  aoSalvarParcial: (parcial: Reuniao['transcricaoParcial']) => Promise<void>,
  sinal?: AbortSignal,
  opts: OpcoesTranscricao = {},
): Promise<Transcricao> {
  if (!cfg.geminiKey) throw new Error('Configure a chave do Gemini');
  const key = cfg.geminiKey;
  const trechos = await obterSegmentosAudio(reuniao.id);
  if (trechos.length === 0) throw new Error('Não há áudio gravado nesta reunião.');

  const prontos = new Map(parcialValido(reuniao.transcricaoParcial).map((b) => [b.segmento, b]));
  const total = trechos.length;
  for (let i = 0; i < total; i++) {
    const { segmento, inicioSeg, fimSeg, blob } = trechos[i];
    if (prontos.has(segmento)) continue;
    const etapa = total > 1 ? ` (trecho ${i + 1} de ${total})` : '';
    progresso(`Enviando o áudio ao Gemini${etapa}…`, (i / total) * 90);
    const mime = (blob.type || 'audio/webm').split(';')[0];
    const arquivo = await enviarArquivoGemini(blob, mime, key, { sinal, esperar: opts.esperar, intervaloMs: opts.intervaloMs });
    progresso(`Transcrevendo${etapa}…`, ((i + 0.5) / total) * 90);
    const resp = await criarInteracao({
      model: cfg.modeloTranscricao,
      input: [{ type: 'audio', uri: arquivo.uri, mime_type: mime }],
      generation_config: {
        transcription_config: {
          language_codes: ['pt-BR'],
          mode: { type: 'verbatim', diarization_mode: 'speaker', timestamp_granularities: ['word'] },
        },
      },
    }, key, { sinal, esperar: opts.esperar, timeoutMs: TIMEOUT_TRANSCRICAO_MS });
    prontos.set(segmento, { segmento, segmentos: lerTrechos(resp, segmento, inicioSeg, fimSeg) });
    const blocos = [...prontos.values()].sort((a, b) => a.segmento - b.segmento);
    await aoSalvarParcial({ blocosConcluidos: blocos.length, dados: { motor: 'gemini', blocos } });
  }

  const segmentos = trechos
    .flatMap((t) => prontos.get(t.segmento)?.segmentos ?? [])
    .sort((a, b) => a.inicio - b.inicio);
  if (segmentos.length === 0) throw new Error('O Gemini não encontrou fala no áudio gravado.');

  progresso('Identificando quem falou…', 92);
  const transcricao = await unificarFalantes(reuniao, cfg, segmentos, sinal, opts);
  progresso('Transcrição concluída.', 100);
  return transcricao;
}
