import { useEffect, useState } from 'preact/hooks';
import type { Reuniao } from '../domain/types';
import { reunioesInterrompidas } from '../recording/recovery';
import { salvarReuniao } from '../storage/db';
import { FilaTranscricoes } from './componentes/FilaTranscricoes';
import { AvisosSync, StatusSync } from './componentes/Sincronizacao';
import { navegar } from './router';
import { obterSessao, sessoesAtivas } from './sessaoGravacao';

export function Home() {
  const [interrompidas, setInterrompidas] = useState<Reuniao[]>([]);
  useEffect(() => { void reunioesInterrompidas().then(setInterrompidas); }, []);

  const processar = async (r: Reuniao) => {
    await salvarReuniao({ ...r, estado: 'gravada' });
    navegar(`/reuniao/${r.id}/processar`);
  };

  return (
    <main>
      <h1>Ata de reunião</h1>
      <AvisosSync />
      {sessoesAtivas().map((rid) => (
        <section class="banner banner-verde" role="status" key={rid}>
          <strong>Gravação em andamento</strong>
          <button type="button" class="primario" onClick={() => navegar(`/reuniao/${rid}/gravar`)}>Voltar para a gravação</button>
        </section>
      ))}
      {interrompidas.filter((r) => !obterSessao(r.id)).length > 0 && (
        <section class="banner" role="alert">
          <strong>Há uma gravação interrompida</strong>
          {interrompidas.filter((r) => !obterSessao(r.id)).map((r) => (
            <div key={r.id} class="banner-item">
              <span>{r.ficha.motivo || 'Reunião sem motivo'}</span>
              <button type="button" class="primario" onClick={() => navegar(`/reuniao/${r.id}/gravar`)}>
                Continuar gravando
              </button>
              <button type="button" class="secundario" onClick={() => processar(r)}>
                Processar o que foi gravado
              </button>
            </div>
          ))}
        </section>
      )}
      <FilaTranscricoes />
      {sessoesAtivas().length > 0 && (
        <p class="dica">Encerre a gravação em andamento antes de começar uma nova reunião.</p>
      )}
      <button type="button" class="primario grande" disabled={sessoesAtivas().length > 0}
        onClick={() => navegar('/nova')}>Nova reunião</button>
      <nav class="menu">
        <a href="#/historico">Histórico</a>
        <a href="#/grupos">Grupos</a>
        <a href="#/config">Configuração</a>
      </nav>
      <StatusSync />
    </main>
  );
}
