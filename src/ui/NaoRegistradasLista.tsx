import type { NaoRegistrada } from '../domain/types';
import { BotaoTrecho } from './componentes/TocadorTrecho';
import { rotuloMotivo, tempo } from './resultadoUtil';

export function NaoRegistradasLista({ lista, tocar, aoMover, desabilitado }: {
  lista: NaoRegistrada[];
  desabilitado?: boolean;
  tocar(inicio: number, fim: number): Promise<void>;
  aoMover(idx: number): void;
}) {
  if (!lista.length) return <p class="dica">Nenhuma fala ficou de fora da ata.</p>;
  return (
    <div>
      <p class="dica">Estas falas não entraram na ata. Ouça o trecho e, se quiser, mova para a Discussão.</p>
      {lista.map((n, i) => (
        <article class="cartao" key={`${n.inicio}-${i}`}>
          <h2>
            <span class="tempo">{tempo(n.inicio, n.fim)}</span> · {n.falante}{' '}
            <span class={`selo selo-motivo-${n.motivo}`}>{rotuloMotivo(n.motivo)}</span>
          </h2>
          <p>{n.resumo}</p>
          <blockquote class="trecho">“{n.trechoOriginal}”</blockquote>
          <BotaoTrecho inicio={n.inicio} fim={n.fim} tocar={tocar} />
          <button type="button" class="primario" disabled={desabilitado} onClick={() => aoMover(i)}>Mover para a ata</button>
        </article>
      ))}
    </div>
  );
}
