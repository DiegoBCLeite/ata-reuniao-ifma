import { conferirCitacoes } from './citacoes';
import { gerarConteudo } from './gemini';
import type { OpcoesRetry } from './http';
import { instrucoesRedacao, formatarTranscricao, semFalantes } from './prompts';
import type { Config, NaoRegistrada, Rascunho, Reuniao, Transcricao } from '../domain/types';
import { ehConselho, normalizarConselho } from '../ata/conselho';

const ERRO_FORMATO = 'A resposta do Gemini veio em formato inesperado.';

const MOTIVOS = ['pedido_nao_registrar', 'fora_da_pauta', 'fora_da_pauta_duvida'];

const responseSchema = {
  type: 'OBJECT',
  properties: {
    discussao: { type: 'STRING' },
    encaminhamentos: { type: 'ARRAY', items: { type: 'STRING' } },
    naoRegistradas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          inicio: { type: 'NUMBER' },
          fim: { type: 'NUMBER' },
          falante: { type: 'STRING' },
          motivo: { type: 'STRING', enum: MOTIVOS },
          resumo: { type: 'STRING' },
          trechoOriginal: { type: 'STRING' },
        },
        required: ['inicio', 'fim', 'falante', 'motivo', 'resumo', 'trechoOriginal'],
      },
    },
  },
  required: ['discussao', 'encaminhamentos', 'naoRegistradas'],
};

/** Conselho de Classe: os quadros vêm da transcrição. */
const schemaConselho = {
  type: 'OBJECT',
  properties: {
    semRecurso: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          estudante: { type: 'STRING' },
          situacao: { type: 'STRING', enum: ['sem-recurso', 'sem-prova-final'] },
          disciplinas: { type: 'STRING' },
        },
        required: ['estudante', 'situacao', 'disciplinas'],
      },
    },
    resultado: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { estudante: { type: 'STRING' }, disciplinas: { type: 'STRING' } },
        required: ['estudante', 'disciplinas'],
      },
    },
  },
  required: ['semRecurso', 'resultado'],
};

export function schemaRedacao(conselho: boolean) {
  if (!conselho) return responseSchema;
  return {
    ...responseSchema,
    properties: { ...responseSchema.properties, conselho: schemaConselho },
    required: [...responseSchema.required, 'conselho'],
  };
}

/** minúsculas, sem acentos nem pontuação, espaços colapsados. */
export function normalizar(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Prefixa "[conferir] " no resumo das falas cujo trecho literal não aparece na transcrição. */
export function marcarConferir(lista: NaoRegistrada[], t: Transcricao): NaoRegistrada[] {
  const base = normalizar([...t.segmentos].sort((a, b) => a.inicio - b.inicio).map((s) => s.texto).join(' '));
  return lista.map((n) => {
    const trecho = normalizar(n.trechoOriginal);
    return trecho && base.includes(trecho) ? n : { ...n, resumo: `[conferir] ${n.resumo}` };
  });
}

function lerRascunho(resp: unknown): Rascunho {
  const texto = (resp as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> })
    ?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof texto !== 'string') throw new Error(ERRO_FORMATO);
  let obj: any;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Error(ERRO_FORMATO);
  }
  if (!obj || typeof obj.discussao !== 'string' || !Array.isArray(obj.encaminhamentos) || !Array.isArray(obj.naoRegistradas)) {
    throw new Error(ERRO_FORMATO);
  }
  const naoRegistradas: NaoRegistrada[] = obj.naoRegistradas.map((n: any) => ({
    inicio: Number(n?.inicio) || 0,
    fim: Number(n?.fim) || 0,
    falante: String(n?.falante ?? ''),
    motivo: MOTIVOS.includes(n?.motivo) ? n.motivo : 'fora_da_pauta_duvida',
    resumo: String(n?.resumo ?? ''),
    trechoOriginal: String(n?.trechoOriginal ?? ''),
  }));
  const rascunho: Rascunho = { discussao: obj.discussao, encaminhamentos: obj.encaminhamentos.map(String), naoRegistradas };
  if (obj.conselho && typeof obj.conselho === 'object') rascunho.conselho = normalizarConselho(obj.conselho);
  return rascunho;
}

export async function redigirAta(r: Reuniao, cfg: Config, opts?: OpcoesRetry): Promise<Rascunho> {
  if (!cfg.geminiKey) throw new Error('Configure a chave do Gemini');
  if (!r.transcricao) throw new Error('A reunião ainda não tem transcrição.');
  const transcricao = formatarTranscricao(r.transcricao);
  const corpo = {
    systemInstruction: { parts: [{ text: instrucoesRedacao(r.ficha, semFalantes(r.transcricao) ? { semFalantes: true, presentes: r.presentes } : undefined) }] },
    contents: [{ role: 'user', parts: [{ text: `TRANSCRIÇÃO DA REUNIÃO\n\n${transcricao}` }] }],
    generationConfig: { temperature: 0.3, responseMimeType: 'application/json', responseSchema: schemaRedacao(ehConselho(r.ficha)) },
  };
  const rascunho = lerRascunho(await gerarConteudo(cfg.modeloRedacao, corpo, cfg.geminiKey, opts));

  rascunho.discussao = conferirCitacoes(rascunho.discussao, r.transcricao);
  rascunho.naoRegistradas = marcarConferir(rascunho.naoRegistradas, r.transcricao);
  return rascunho;
}
