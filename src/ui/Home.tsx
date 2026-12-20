import { useEffect, useState } from 'preact/hooks';
import type { Reuniao } from '../domain/types';
import { reunioesInterrompidas } from '../recording/recovery';
import { salvarReuniao } from '../storage/db';
import { FilaTranscricoes } from './componentes/FilaTranscricoes';
import { Icone, type NomeIcone } from './componentes/Icone';
import { Marca } from './componentes/Marca';
import { AvisosSync, StatusSync } from './componentes/Sincronizacao';
import { navegar, useCaminho } from './router';
import { obterSessao, sessoesAtivas } from './sessaoGravacao';

export const TOPICOS: { caminho: string; titulo: string; descricao: string; icone: NomeIcone }[] = [
  { caminho: '/historico', titulo: 'Histórico', descricao: 'Reuniões gravadas, transcrições e atas', icone: 'historico' },
  { caminho: '/grupos', titulo: 'Grupos', descricao: 'Convocados salvos para usar na ficha', icone: 'grupos' },
  { caminho: '/config', titulo: 'Configuração', descricao: 'Chaves, transcrição e sincronização', icone: 'config' },
];

/** Coluna principal: nova reunião em destaque, avisos, tópicos e a fila de transcrições. */
export function Home() {
  const caminho = useCaminho();
  const [interrompidas, setInterrompidas] = useState<Reuniao[]>([]);
  // a coluna fica sempre na tela: relê ao navegar para não mostrar aviso velho
  useEffect(() => { void reunioesInterrompidas().then(setInterrompidas); }, [caminho]);

  const processar = async (r: Reuniao) => {
    await salvarReuniao({ ...r, estado: 'gravada' });
    navegar(`/reuniao/${r.id}/processar`);
  };
  const ativas = sessoesAtivas();
  const pendentes = interrompidas.filter((r) => !obterSessao(r.id));

  return (
    <div class="inicio">
      <a href="#/" class="inicio-marca" aria-label="Início — Instituto Federal do Maranhão"><Marca class="marca" /></a>
      <p class="rotulo-mono"><span class="ponto" aria-hidden="true" />Campus São João dos Patos</p>
      <h2 class="inicio-titulo">Ata de reunião</h2>

      <button type="button" class="nova-reuniao" disabled={ativas.length > 0} aria-current={caminho === '/nova' ? 'page' : undefined}
        onClick={() => navegar('/nova')}>
        <span class="nova-icone" aria-hidden="true"><Icone nome="nova" /></span>
        <span class="nova-texto">
          <span class="nova-titulo">Nova reunião</span>
          <span class="nova-descricao">Preencha a ficha, grave e receba o rascunho da ata no padrão do SUAP.</span>
        </span>
        <Icone nome="seta" class="icone nova-seta" />
      </button>
      {ativas.length > 0 && (
        <p class="dica">Encerre a gravação em andamento antes de começar uma nova reunião.</p>
      )}

      <AvisosSync />
      {ativas.map((rid) => (
        <section class="banner banner-verde" role="status" key={rid}>
          <strong><span class="ponto ponto-gravando" aria-hidden="true" />Gravação em andamento</strong>
          <button type="button" class="primario" onClick={() => navegar(`/reuniao/${rid}/gravar`)}>Voltar para a gravação</button>
        </section>
      ))}
      {pendentes.length > 0 && (
        <section class="banner" role="alert">
          <strong>Há uma gravação interrompida</strong>
          {pendentes.map((r) => (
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

      <nav class="topicos" aria-label="Tópicos">
        <p class="rotulo-mono">Tópicos</p>
        {TOPICOS.map((t) => (
          <a key={t.caminho} href={`#${t.caminho}`} class="topico" aria-current={caminho === t.caminho ? 'page' : undefined}>
            <span class="topico-icone" aria-hidden="true"><Icone nome={t.icone} /></span>
            <span class="topico-texto"><strong>{t.titulo}</strong><span>{t.descricao}</span></span>
            <Icone nome="seta" class="icone topico-seta" />
          </a>
        ))}
      </nav>

      <FilaTranscricoes />
      <StatusSync />
    </div>
  );
}
