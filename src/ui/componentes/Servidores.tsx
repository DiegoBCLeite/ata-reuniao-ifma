import { useState } from 'preact/hooks';
import type { Pessoa } from '../../domain/types';
import { SERVIDORES, filtrarServidores, funcaoDoServidor, pessoaDoServidor, type Servidor } from '../../domain/servidores';

const GRUPOS: { rotulo: string; categoria: Servidor['categoria'] }[] = [
  { rotulo: 'Docentes', categoria: 'docente' },
  { rotulo: 'Técnicos administrativos (TAE)', categoria: 'tae' },
];

const mesmoNome = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Lista suspensa para escolher um servidor; preenche nome, função e matrícula. */
export function EscolherServidor({ rotulo, aoEscolher }: { rotulo: string; aoEscolher(p: Pessoa): void }) {
  return (
    <label class="campo"><span>{rotulo}</span>
      <select value="" onChange={(e) => {
        const s = SERVIDORES.find((x) => x.matricula === (e.currentTarget as HTMLSelectElement).value);
        if (s) aoEscolher(pessoaDoServidor(s));
      }}>
        <option value="">Escolha um servidor do campus…</option>
        {GRUPOS.map((g) => (
          <optgroup key={g.categoria} label={g.rotulo}>
            {SERVIDORES.filter((s) => s.categoria === g.categoria).map((s) => (
              <option key={s.matricula} value={s.matricula}>{s.nome} — {funcaoDoServidor(s)}</option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/** Painel com busca e caixas de marcar: marcar acrescenta o servidor aos convocados, desmarcar o retira. */
export function SelecaoServidores({ lista, aoMudar }: { lista: Pessoa[]; aoMudar(l: Pessoa[]): void }) {
  const [busca, setBusca] = useState('');
  const marcado = (s: Servidor) => lista.some((p) => mesmoNome(p.nome, s.nome));
  const alternar = (s: Servidor) => {
    if (marcado(s)) { aoMudar(lista.filter((p) => !mesmoNome(p.nome, s.nome))); return; }
    const vazia = lista.findIndex((p) => !p.nome.trim() && !p.funcao.trim());
    const nova = pessoaDoServidor(s);
    aoMudar(vazia >= 0 ? lista.map((p, i) => (i === vazia ? nova : p)) : [...lista, nova]);
  };
  const filtrados = filtrarServidores(busca);
  return (
    <details class="selecao-servidores">
      <summary>Selecionar servidores do campus</summary>
      <label class="campo"><span>Buscar servidor</span>
        <input type="search" placeholder="Nome, cargo, área ou matrícula" value={busca}
          onInput={(e) => setBusca((e.currentTarget as HTMLInputElement).value)} />
      </label>
      {GRUPOS.map((g) => {
        const itens = filtrados.filter((s) => s.categoria === g.categoria);
        if (!itens.length) return null;
        return (
          <div key={g.categoria} class="grupo-servidores">
            <p class="grupo-servidores-titulo">{g.rotulo} <span class="dica">({itens.filter(marcado).length} de {itens.length} marcados)</span></p>
            {itens.map((s) => (
              <label key={s.matricula} class="marcar servidor">
                <input type="checkbox" checked={marcado(s)} onChange={() => alternar(s)} />
                <span>{s.nome}<small>{funcaoDoServidor(s)}</small></span>
              </label>
            ))}
          </div>
        );
      })}
      {!filtrados.length && <p class="dica">Nenhum servidor encontrado.</p>}
    </details>
  );
}
