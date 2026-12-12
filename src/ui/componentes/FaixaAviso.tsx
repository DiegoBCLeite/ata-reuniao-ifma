import type { EventoGravador } from '../../recording/recorder';

export const TEXTO_EVENTO: Record<EventoGravador, string> = {
  microfone_desconectado: 'O microfone foi desconectado. Escolha outro microfone e toque em Retomar.',
  wakelock_perdido: 'O app saiu da tela. Mantenha-o aberto e com a tela ligada para não perder a gravação.',
  armazenamento_falhou: 'Não foi possível salvar o áudio no aparelho (espaço cheio?). Não feche o app; libere espaço — o áudio está guardado na memória e será salvo assim que possível.',
  erro: 'Erro na gravação. O que já foi gravado está salvo.',
};

export function FaixaAviso({ evento }: { evento?: EventoGravador }) {
  if (!evento) return null;
  return <div class="faixa-aviso" role="alert">{TEXTO_EVENTO[evento]}</div>;
}
