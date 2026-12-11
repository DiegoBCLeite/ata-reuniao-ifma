import type { Config, Reuniao, Transcricao } from '../domain/types';

/** STUB: a estratégia depende do teste com áudio real (Tarefa 6). */
export async function transcreverReuniao(
  _reuniao: Reuniao,
  _cfg: Config,
  _progresso: (etapa: string, pct: number) => void,
  _aoSalvarParcial: (parcial: Reuniao['transcricaoParcial']) => Promise<void>,
  _sinal?: AbortSignal,
): Promise<Transcricao> {
  throw new Error('Transcrição ainda não implementada (aguardando o teste de estratégia).');
}
