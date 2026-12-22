import { useEffect, useState } from 'preact/hooks';
import { obterSessao, sessoesAtivas } from '../sessaoGravacao';
import { TEXTO_EVENTO } from './FaixaAviso';

const p2 = (n: number) => String(n).padStart(2, '0');
const fmt = (s: number) => `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
/** Só o que exige ação aparece fora da tela de gravação. */
const GRAVES = ['microfone_desconectado', 'microfone_mudo', 'armazenamento_falhou', 'erro'];

/** Em qualquer página: mostra que a gravação continua (ou que precisa de atenção) e leva de volta a ela. */
export function BarraGravacao({ caminho }: { caminho: string }) {
  const [, atualizar] = useState(0);
  useEffect(() => {
    const t = setInterval(() => atualizar((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = sessoesAtivas().map(obterSessao)[0];
  if (!s || caminho === `/reuniao/${s.reuniaoId}/gravar`) return null;
  const gravando = s.gravador.estado === 'gravando';
  const grave = s.ultimoEvento && GRAVES.includes(s.ultimoEvento) ? s.ultimoEvento : undefined;
  return (
    <div class="barra-gravacao" data-alerta={!gravando || !!grave}>
      <span class={gravando ? 'ponto ponto-gravando' : 'ponto'} aria-hidden="true" />
      <strong>{gravando ? 'Gravando' : 'Gravação pausada'}</strong>
      <span class="barra-tempo">{fmt(s.gravador.duracaoSeg)}</span>
      <a href={`#/reuniao/${s.reuniaoId}/gravar`}>Voltar para a gravação</a>
      {grave && <p role="alert">{TEXTO_EVENTO[grave]}</p>}
    </div>
  );
}
