import type { EstudanteSemRecurso, ResultadoEstudante } from '../../domain/types';
import { encaminhamentoPadrao, listaDisciplinas } from '../../ata/conselho';

const val = (e: Event) => (e.currentTarget as HTMLInputElement).value;

/** Estudantes reprovados sem recurso ou sem prova final (slide "Alunos sem recurso"). */
export function ListaSemRecurso({ lista, aoMudar }: { lista: EstudanteSemRecurso[]; aoMudar(l: EstudanteSemRecurso[]): void }) {
  const alterar = (i: number, p: Partial<EstudanteSemRecurso>) => aoMudar(lista.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <fieldset>
      <legend>Estudantes sem recurso ou sem prova final</legend>
      {lista.map((s, i) => (
        <div class="linha-pessoa" key={i}>
          <input aria-label={`Sem recurso ${i + 1} - estudante`} placeholder="Estudante" value={s.estudante}
            onInput={(e) => alterar(i, { estudante: val(e) })} />
          <select aria-label={`Sem recurso ${i + 1} - situação`} value={s.situacao}
            onChange={(e) => alterar(i, { situacao: (e.currentTarget as HTMLSelectElement).value as EstudanteSemRecurso['situacao'] })}>
            <option value="sem-recurso">Sem recurso apresentado</option>
            <option value="sem-prova-final">Sem prova final (reprovado por falta)</option>
          </select>
          <input aria-label={`Sem recurso ${i + 1} - disciplinas`} placeholder="Disciplinas (separe com ;)" value={s.disciplinas}
            onInput={(e) => alterar(i, { disciplinas: val(e) })} />
          <button type="button" class="secundario" aria-label={`Remover estudante sem recurso ${i + 1}`}
            onClick={() => aoMudar(lista.filter((_, j) => j !== i))}>Remover</button>
        </div>
      ))}
      <button type="button" class="secundario"
        onClick={() => aoMudar([...lista, { estudante: '', situacao: 'sem-recurso', disciplinas: '' }])}>
        Adicionar estudante sem recurso
      </button>
    </fieldset>
  );
}

/** Quadro de resultado final: disciplinas em que cada estudante permanece reprovado após as votações. */
export function ListaResultado({ lista, aoMudar }: { lista: ResultadoEstudante[]; aoMudar(l: ResultadoEstudante[]): void }) {
  const alterar = (i: number, p: Partial<ResultadoEstudante>) => aoMudar(lista.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <fieldset>
      <legend>Resultado final da deliberação</legend>
      <p class="dica">Preenchido pela IA a partir da transcrição. Corrija as disciplinas em que o estudante continua reprovado depois das votações, se preciso. O total e o encaminhamento são calculados (até 3: segue para a série seguinte; mais de 3: retido); escreva outro encaminhamento só se precisar.</p>
      {lista.map((r, i) => {
        const total = listaDisciplinas(r.disciplinas).length;
        return (
          <div class="linha-pessoa" key={i}>
            <input aria-label={`Resultado ${i + 1} - estudante`} placeholder="Estudante" value={r.estudante}
              onInput={(e) => alterar(i, { estudante: val(e) })} />
            <input aria-label={`Resultado ${i + 1} - disciplinas reprovadas`} placeholder="Disciplinas reprovadas (separe com ;)"
              value={r.disciplinas} onInput={(e) => alterar(i, { disciplinas: val(e) })} />
            <input aria-label={`Resultado ${i + 1} - encaminhamento`} placeholder={`${total} – ${encaminhamentoPadrao(total)}`}
              value={r.encaminhamento ?? ''} onInput={(e) => alterar(i, { encaminhamento: val(e) || undefined })} />
            <button type="button" class="secundario" aria-label={`Remover resultado ${i + 1}`}
              onClick={() => aoMudar(lista.filter((_, j) => j !== i))}>Remover</button>
          </div>
        );
      })}
      <button type="button" class="secundario" onClick={() => aoMudar([...lista, { estudante: '', disciplinas: '' }])}>
        Adicionar estudante ao resultado
      </button>
    </fieldset>
  );
}
