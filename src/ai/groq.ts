import { obterSegmentosAudio } from '../storage/db';
import { ErroCota, ErroHttp, esperarOuCancelar, fetchComRetry, type OpcoesRetry } from './http';
import type { Config, Falante, Reuniao, Segmento, Transcricao } from '../domain/types';

const URL_GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
const LIMITE_BYTES = 24 * 1024 * 1024;

async function erroDaResposta(resp: Response): Promise<ErroHttp> {
  let detalhe = '';
  try {
    const corpo = await resp.json();
    detalhe = String(corpo?.error?.message ?? '');
  } catch {
    /* corpo não é JSON */
  }
  return new ErroHttp('Groq', resp.status, `A Groq respondeu com erro ${resp.status}${detalhe ? `: ${detalhe}` : '.'}`);
}

/** A cota gratuita é contada por hora (30 min de áudio em dez/2026): vale esperar até pouco mais que isso. */
const ESPERA_MAX_MS = 65 * 60_000;
type BlocoGroq = { segmento: number; segmentos: Segmento[] };

function parcialValido(p: Reuniao['transcricaoParcial']): BlocoGroq[] {
  const d = p?.dados as { motor?: string; blocos?: BlocoGroq[] } | undefined;
  return d?.motor === 'groq' && Array.isArray(d.blocos) ? d.blocos : [];
}

export type OpcoesGroq = OpcoesRetry & {
  /** Salva cada trecho pronto, para não gastar a cota de novo ao retomar. */
  aoSalvarParcial?: (p: Reuniao['transcricaoParcial']) => Promise<void>;
  /** Quando a cota por hora acabar, espera ela voltar e continua. */
  aguardarCota?: boolean;
};

/** Transcreve com o Whisper da Groq, uma requisição por segmento de áudio. Sem identificação de falantes. */
export async function transcreverGroq(
  r: Reuniao, cfg: Config, progresso: (etapa: string, pct: number) => void, opts?: OpcoesGroq,
): Promise<Transcricao> {
  if (!cfg.groqKey) throw new Error('Configure a chave da Groq');
  const trechos = await obterSegmentosAudio(r.id);
  if (trechos.length === 0) throw new Error('Não há áudio gravado nesta reunião.');
  if (trechos.some((t) => t.blob.size > LIMITE_BYTES)) throw new Error('Trecho de áudio grande demais para a Groq.');

  const prontos = new Map(parcialValido(r.transcricaoParcial).map((b) => [b.segmento, b]));
  for (let i = 0; i < trechos.length; i++) {
    const { segmento, inicioSeg, fimSeg, blob } = trechos[i];
    if (prontos.has(segmento)) continue;
    progresso(`Transcrevendo com a Groq (trecho ${i + 1} de ${trechos.length})…`, (i / trechos.length) * 100);
    const form = new FormData();
    form.append('file', blob, `trecho-${segmento}.webm`);
    form.append('model', cfg.modeloWhisper);
    form.append('language', 'pt');
    form.append('response_format', 'verbose_json');
    let resp: Response;
    try {
      resp = await fetchComRetry(URL_GROQ, { method: 'POST', headers: { Authorization: `Bearer ${cfg.groqKey}` }, body: form },
        { ...opts, provedor: 'Groq' });
    } catch (e) {
      const ms = e instanceof ErroCota && !e.limite.dia ? e.limite.esperaMs : undefined;
      if (!opts?.aguardarCota || ms === undefined || ms > ESPERA_MAX_MS) throw e;
      const volta = new Date(Date.now() + ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      progresso(`Cota por hora da Groq atingida: continua sozinho por volta das ${volta}. Deixe o app aberto.`, (i / trechos.length) * 100);
      await esperarOuCancelar((opts.esperar ?? ((t) => new Promise<void>((ok) => setTimeout(ok, t))))(ms + 2000), opts.sinal);
      i--; // o mesmo trecho, de novo
      continue;
    }
    if (!resp.ok) throw await erroDaResposta(resp);
    const dados = (await resp.json()) as { text?: string; segments?: Array<{ start?: number; end?: number; text?: string }> };
    // sem segments (só o texto inteiro): um segmento cobrindo o trecho todo, para não perder a fala
    const lista = dados.segments?.length ? dados.segments : [{ start: 0, end: fimSeg - inicioSeg, text: dados.text }];
    const segmentos: Segmento[] = [];
    lista.forEach((s, k) => {
      const texto = String(s.text ?? '').trim();
      if (!texto) return;
      segmentos.push({
        id: `g${segmento}-${k}`,
        inicio: inicioSeg + (Number(s.start) || 0),
        fim: inicioSeg + (Number(s.end) || 0),
        falanteId: '?',
        texto,
      });
    });
    prontos.set(segmento, { segmento, segmentos });
    const blocos = [...prontos.values()].sort((a, b) => a.segmento - b.segmento);
    await opts?.aoSalvarParcial?.({ blocosConcluidos: blocos.length, dados: { motor: 'groq', blocos } });
  }
  progresso('Transcrição concluída.', 100);
  const segmentos = trechos.flatMap((t) => prontos.get(t.segmento)?.segmentos ?? []).sort((a, b) => a.inicio - b.inicio);
  const falantes: Falante[] = [{ id: '?', confianca: 'baixa' }];
  return { segmentos, falantes, origem: 'groq' };
}
