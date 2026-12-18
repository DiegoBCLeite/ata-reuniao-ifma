import { transcreverGroq } from './groq';
import { transcreverLocal } from './local/local';
import { transcreverReuniao } from './transcrever';
import type { Config, OpcaoTranscricao, Reuniao, Transcricao } from '../domain/types';

/** Mesma assinatura para as três opções de transcrição. */
export type Motor = (
  r: Reuniao, cfg: Config, progresso: (etapa: string, pct: number) => void,
  aoSalvarParcial: (p: Reuniao['transcricaoParcial']) => Promise<void>, sinal: AbortSignal,
) => Promise<Transcricao>;

export const NOME_OPCAO: Record<OpcaoTranscricao, string> = { gemini: 'Gemini', groq: 'Groq', local: 'Neste computador' };

export function motorDe(o: OpcaoTranscricao): Motor {
  switch (o) {
    case 'gemini': return (r, cfg, progresso, salvar, sinal) => transcreverReuniao(r, cfg, progresso, salvar, sinal);
    // a Groq não retoma por trecho: é rápida o bastante para refazer
    case 'groq': return (r, cfg, progresso, _salvar, sinal) => transcreverGroq(r, cfg, progresso, { sinal });
    case 'local': return (r, cfg, progresso, salvar, sinal) => transcreverLocal(r, cfg, progresso, salvar, sinal);
  }
}
