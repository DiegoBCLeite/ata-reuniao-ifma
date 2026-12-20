import { useEffect, useState } from 'preact/hooks';
import type { Grupo } from '../domain/types';
import { excluirGrupo, listarGrupos } from '../storage/db';

export function Grupos() {
  const [grupos, setGrupos] = useState<Grupo[] | undefined>();
  useEffect(() => { void listarGrupos().then(setGrupos); }, []);
  if (!grupos) return <p>Carregando…</p>;
  const excluir = async (g: Grupo) => {
    await excluirGrupo(g.id);
    setGrupos(grupos.filter((x) => x.id !== g.id));
  };
  return (
    <main>
      <h1>Grupos salvos</h1>
      {grupos.length === 0 && <p>Nenhum grupo salvo. Salve um grupo na ficha da reunião.</p>}
      <ul class="lista">
        {grupos.map((g) => (
          <li key={g.id}>
            <strong>{g.nome}</strong>
            <span class="dica">{g.base.convocados?.length ?? 0} convocados{g.base.pauta?.length ? ` · ${g.base.pauta.length} itens de pauta` : ''}{g.base.tipoReuniao === 'conselho-classe' ? ' · Conselho de Classe' : ''}</span>
            <button type="button" class="secundario" aria-label={`Excluir grupo ${g.nome}`} onClick={() => excluir(g)}>
              Excluir
            </button>
          </li>
        ))}
      </ul>
      <p><a href="#/">Voltar</a></p>
    </main>
  );
}
