import { useState } from 'preact/hooks';
import type { Ausente, DadosConselho, Pessoa, Reuniao } from '../domain/types';
import { conselhoVazio, ehConselho, limparConselho } from '../ata/conselho';
import { ListaResultado, ListaSemRecurso } from './componentes/Conselho';

export type AlteracaoDados = { presentes: Pessoa[]; ausentes: Ausente[]; horaInicio?: string; horaFim?: string; conselho?: DadosConselho };
const val = (e: Event) => (e.currentTarget as HTMLInputElement).value;

/** Só grava os quadros na ficha (como correção) se o usuário mudou o que veio da transcrição. */
function quadrosAlterados(r: Reuniao, c: DadosConselho): { conselho?: DadosConselho } {
  const limpo = limparConselho(c)!;
  const base = r.ficha.conselho ?? limparConselho(r.rascunho?.conselho ?? conselhoVazio());
  return JSON.stringify(limpo) === JSON.stringify(base) ? {} : { conselho: limpo };
}

/** Seção recolhível para corrigir horários, presentes e ausentes. Só altera a reunião ao aplicar. */
export function DadosReuniao({ reuniao, aoAplicar, desabilitado }: {
  reuniao: Reuniao; aoAplicar(a: AlteracaoDados): void; desabilitado?: boolean;
}) {
  const [presentes, setPresentes] = useState<Pessoa[]>(reuniao.presentes);
  const [ausentes, setAusentes] = useState<Ausente[]>(reuniao.ausentes);
  const [horaInicio, setHoraInicio] = useState(reuniao.ficha.horaInicio ?? '');
  const [horaFim, setHoraFim] = useState(reuniao.ficha.horaFim ?? '');
  const conselhoAtivo = ehConselho(reuniao.ficha);
  const [conselho, setConselho] = useState<DadosConselho>(reuniao.ficha.conselho ?? reuniao.rascunho?.conselho ?? conselhoVazio());

  const mudouPresente = (i: number, p: Partial<Pessoa>) => setPresentes(presentes.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const mudouAusente = (i: number, a: Partial<Ausente> & { nome?: string }) =>
    setAusentes(ausentes.map((x, j) => {
      if (j !== i) return x;
      const { nome, ...resto } = a;
      return { ...x, ...resto, pessoa: nome === undefined ? x.pessoa : { ...x.pessoa, nome } };
    }));

  return (
    <details class="dados-reuniao">
      <summary>Dados da reunião</summary>
      <p class="dica">Corrija horários, presentes e ausentes{conselhoAtivo ? ' e os quadros do conselho' : ''}. Ao aplicar, o texto da ata é refeito.</p>
      <div class="linha">
        <label class="campo"><span>Horário inicial</span>
          <input type="time" value={horaInicio} onInput={(e) => setHoraInicio(val(e))} /></label>
        <label class="campo"><span>Horário final</span>
          <input type="time" value={horaFim} onInput={(e) => setHoraFim(val(e))} /></label>
      </div>

      <fieldset>
        <legend>Presentes</legend>
        {presentes.map((p, i) => (
          <div class="linha" key={i}>
            <input aria-label={`Presente ${i + 1} - nome`} placeholder="Nome" value={p.nome} onInput={(e) => mudouPresente(i, { nome: val(e) })} />
            <input aria-label={`Presente ${i + 1} - função`} placeholder="Função" value={p.funcao} onInput={(e) => mudouPresente(i, { funcao: val(e) })} />
            <button type="button" class="secundario" aria-label={`Remover presente ${i + 1}`}
              onClick={() => setPresentes(presentes.filter((_, j) => j !== i))}>Remover</button>
          </div>
        ))}
        <button type="button" class="secundario" onClick={() => setPresentes([...presentes, { nome: '', funcao: '' }])}>Adicionar presente</button>
      </fieldset>

      <fieldset>
        <legend>Ausentes</legend>
        {ausentes.map((a, i) => (
          <div class="linha" key={i}>
            <input aria-label={`Ausente ${i + 1} - nome`} placeholder="Nome" value={a.pessoa.nome} onInput={(e) => mudouAusente(i, { nome: val(e) })} />
            <input aria-label={`Ausente ${i + 1} - motivo`} placeholder="Motivo" value={a.motivo} onInput={(e) => mudouAusente(i, { motivo: val(e) })} />
            <button type="button" class="secundario" aria-label={`Remover ausente ${i + 1}`}
              onClick={() => setAusentes(ausentes.filter((_, j) => j !== i))}>Remover</button>
          </div>
        ))}
        <button type="button" class="secundario"
          onClick={() => setAusentes([...ausentes, { pessoa: { nome: '', funcao: '' }, motivo: 'Ausente' }])}>Adicionar ausente</button>
      </fieldset>

      {conselhoAtivo && (
        <>
          <ListaSemRecurso lista={conselho.semRecurso} aoMudar={(l) => setConselho({ ...conselho, semRecurso: l })} />
          <ListaResultado lista={conselho.resultado} aoMudar={(l) => setConselho({ ...conselho, resultado: l })} />
        </>
      )}

      <button type="button" class="primario" disabled={desabilitado}
        title={desabilitado ? 'Aguarde a ata ser regenerada.' : undefined} onClick={() => aoAplicar({
        presentes, ausentes, horaInicio: horaInicio || undefined, horaFim: horaFim || undefined,
        ...(conselhoAtivo ? quadrosAlterados(reuniao, conselho) : {}),
      })}>Aplicar alterações</button>
    </details>
  );
}
