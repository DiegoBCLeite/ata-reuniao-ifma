import { obterSegmentosAudio } from '../storage/db';
import { fetchComRetry, type OpcoesRetry } from './http';
import type { Config, Falante, Reuniao, Segmento, Transcricao } from '../domain/types';

const URL_GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
const LIMITE_BYTES = 24 * 1024 * 1024;

async function mensagemDeErro(resp: Response): Promise<string> {
  let detalhe = '';
  try {
    const corpo = await resp.json();
    detalhe = String(corpo?.error?.message ?? '');
  } catch {
    /* corpo não é JSON */
  }
  return `A Groq respondeu com erro ${resp.status}${detalhe ? `: ${detalhe}` : '.'}`;
}

/** Transcreve com o Whisper da Groq, uma requisição por segmento de áudio. Sem identificação de falantes. */
export async function transcreverGroq(
  r: Reuniao, cfg: Config, progresso: (etapa: string, pct: number) => void, opts?: OpcoesRetry,
): Promise<Transcricao> {
  if (!cfg.groqKey) throw new Error('Configure a chave da Groq');
  const trechos = await obterSegmentosAudio(r.id);
  if (trechos.length === 0) throw new Error('Não há áudio gravado nesta reunião.');
  if (trechos.some((t) => t.blob.size > LIMITE_BYTES)) throw new Error('Trecho de áudio grande demais para a Groq.');

  const segmentos: Segmento[] = [];
  for (let i = 0; i < trechos.length; i++) {
    const { segmento, inicioSeg, blob } = trechos[i];
    progresso(`Transcrevendo com a Groq (trecho ${i + 1} de ${trechos.length})…`, (i / trechos.length) * 100);
    const form = new FormData();
    form.append('file', blob, `trecho-${segmento}.webm`);
    form.append('model', cfg.modeloWhisper);
    form.append('language', 'pt');
    form.append('response_format', 'verbose_json');
    const resp = await fetchComRetry(URL_GROQ, { method: 'POST', headers: { Authorization: `Bearer ${cfg.groqKey}` }, body: form }, opts);
    if (!resp.ok) throw new Error(await mensagemDeErro(resp));
    const dados = (await resp.json()) as { segments?: Array<{ start?: number; end?: number; text?: string }> };
    (dados.segments ?? []).forEach((s, k) => {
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
  }
  progresso('Transcrição concluída.', 100);
  segmentos.sort((a, b) => a.inicio - b.inicio);
  const falantes: Falante[] = [{ id: '?', confianca: 'baixa' }];
  return { segmentos, falantes, origem: 'groq' };
}
