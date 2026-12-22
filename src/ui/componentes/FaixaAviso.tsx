import type { EventoGravador } from '../../recording/recorder';

export const TEXTO_EVENTO: Record<EventoGravador, string> = {
  microfone_desconectado: 'O microfone foi desconectado. O app está tentando religar sozinho; se preferir, escolha outro microfone e toque em Retomar.',
  microfone_reconectado: 'O microfone voltou e a gravação continua. Confira se o nível do áudio se mexe quando alguém fala.',
  microfone_mudo: 'O microfone está sem som (uma ligação ou outro aplicativo pode estar usando). Feche o outro aplicativo para a gravação voltar a captar.',
  wakelock_perdido: 'O app saiu da tela enquanto gravava. No computador a gravação continua; no celular, mantenha a tela ligada, porque o sistema pode interromper o microfone.',
  armazenamento_falhou: 'Não foi possível salvar o áudio no aparelho (espaço cheio?). Não feche o app; libere espaço — o áudio está guardado na memória e será salvo assim que possível.',
  erro: 'Erro na gravação. O que já foi gravado está salvo.',
};

export function FaixaAviso({ evento }: { evento?: EventoGravador }) {
  if (!evento) return null;
  return <div class="faixa-aviso" role="alert">{TEXTO_EVENTO[evento]}</div>;
}
