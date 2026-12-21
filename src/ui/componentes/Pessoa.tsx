import type { Pessoa } from '../../domain/types';
import { EscolherServidor, SelecaoServidores } from './Servidores';

const val = (e: Event) => (e.currentTarget as HTMLInputElement).value;

export function CampoPessoa({ titulo, pessoa, aoMudar }: { titulo: string; pessoa: Pessoa; aoMudar(p: Pessoa): void }) {
  return (
    <fieldset>
      <legend>{titulo}</legend>
      <EscolherServidor rotulo={`${titulo} - escolher servidor`} aoEscolher={(p) => aoMudar({ ...pessoa, ...p })} />
      <label class="campo"><span>{titulo} - nome</span>
        <input value={pessoa.nome} onInput={(e) => aoMudar({ ...pessoa, nome: val(e) })} />
      </label>
      <label class="campo"><span>{titulo} - função</span>
        <input value={pessoa.funcao} onInput={(e) => aoMudar({ ...pessoa, funcao: val(e) })} />
      </label>
    </fieldset>
  );
}

export function ListaConvocados({ lista, aoMudar }: { lista: Pessoa[]; aoMudar(l: Pessoa[]): void }) {
  const alterar = (i: number, p: Partial<Pessoa>) => aoMudar(lista.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <fieldset>
      <legend>Convocados</legend>
      <SelecaoServidores lista={lista} aoMudar={aoMudar} />
      {lista.map((p, i) => (
        <div class="linha-pessoa" key={i}>
          <input aria-label={`Convocado ${i + 1} - nome`} placeholder="Nome" value={p.nome}
            onInput={(e) => alterar(i, { nome: val(e) })} />
          <input aria-label={`Convocado ${i + 1} - função`} placeholder="Função" value={p.funcao}
            onInput={(e) => alterar(i, { funcao: val(e) })} />
          <input aria-label={`Convocado ${i + 1} - SIAPE/Matrícula`} placeholder="SIAPE/Matrícula (opcional)"
            value={p.identificador ?? ''} onInput={(e) => alterar(i, { identificador: val(e) })} />
          <button type="button" class="secundario" aria-label={`Remover convocado ${i + 1}`}
            onClick={() => aoMudar(lista.filter((_, j) => j !== i))}>Remover</button>
        </div>
      ))}
      <button type="button" class="secundario" onClick={() => aoMudar([...lista, { nome: '', funcao: '' }])}>
        Adicionar convocado
      </button>
    </fieldset>
  );
}

export function ListaPauta({ itens, aoMudar }: { itens: string[]; aoMudar(l: string[]): void }) {
  return (
    <fieldset>
      <legend>Pauta</legend>
      {itens.map((t, i) => (
        <div class="linha" key={i}>
          <input aria-label={`Item de pauta ${i + 1}`} value={t}
            onInput={(e) => aoMudar(itens.map((x, j) => (j === i ? val(e) : x)))} />
          <button type="button" class="secundario" aria-label={`Remover item de pauta ${i + 1}`}
            onClick={() => aoMudar(itens.filter((_, j) => j !== i))}>Remover</button>
        </div>
      ))}
      <button type="button" class="secundario" onClick={() => aoMudar([...itens, ''])}>Adicionar item de pauta</button>
    </fieldset>
  );
}
