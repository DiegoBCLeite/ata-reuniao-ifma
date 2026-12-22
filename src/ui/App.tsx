import { Config } from './Config';
import { Ficha } from './Ficha';
import { Gravacao } from './Gravacao';
import { Grupos } from './Grupos';
import { Historico } from './Historico';
import { Home, TOPICOS } from './Home';
import { PlanoB } from './PlanoB';
import { Processamento } from './Processamento';
import { Resultado } from './Resultado';
import { BarraGravacao } from './componentes/BarraGravacao';
import { Icone, SimboloIF, type NomeIcone } from './componentes/Icone';
import { navegar, useCaminho } from './router';

const ETAPA: Record<string, string> = {
  gravar: 'Gravação', processar: 'Transcrição', planob: 'Ata em outro assistente', resultado: 'Resultado',
};

function nomeDoCaminho(caminho: string): string {
  if (caminho === '/nova') return 'Nova reunião';
  const t = TOPICOS.find((x) => x.caminho === caminho);
  if (t) return t.titulo;
  const etapa = caminho.match(/^\/reuniao\/[^/]+\/(\w+)$/)?.[1];
  return (etapa && ETAPA[etapa]) || 'Início';
}

function Tela({ caminho }: { caminho: string }) {
  const reuniao = caminho.match(/^\/reuniao\/([^/]+)\/(gravar|processar|planob|resultado)$/);
  if (caminho === '/config') return <Config />;
  if (caminho === '/grupos') return <Grupos />;
  if (caminho === '/nova') return <Ficha />;
  if (caminho === '/historico') return <Historico />;
  if (reuniao?.[2] === 'gravar') return <Gravacao id={reuniao[1]} />;
  if (reuniao?.[2] === 'processar') return <Processamento id={reuniao[1]} />;
  if (reuniao?.[2] === 'planob') return <PlanoB id={reuniao[1]} />;
  if (reuniao?.[2] === 'resultado') return <Resultado id={reuniao[1]} />;
  return <BoasVindas />;
}

/** Painel da direita quando nada foi escolhido: o caminho de uma reunião até a ata. */
function BoasVindas() {
  const passos = [
    ['Ficha', 'Setor, pauta, local e convocados.'],
    ['Gravação', 'O áudio fica guardado no aparelho, mesmo sem internet.'],
    ['Transcrição', 'Quem falou e o que disse, em segundo plano.'],
    ['Ata', 'Rascunho no padrão do SUAP para revisar e copiar.'],
  ];
  return (
    <main class="boas-vindas">
      <p class="rotulo-mono rotulo-pilula"><span class="ponto" aria-hidden="true" />Ata IFMA</p>
      <h1 class="destaque">Grave a reunião.<br />Confira quem falou.<br /><em>Revise a ata.</em></h1>
      <ol class="passos">
        {passos.map(([t, d], i) => (
          <li key={t}><span class="passo-num">{String(i + 1).padStart(2, '0')}</span><strong>{t}</strong><span>{d}</span></li>
        ))}
      </ol>
      <button type="button" class="primario grande-cta" onClick={() => navegar('/nova')}>Começar uma nova reunião</button>
    </main>
  );
}

const TRILHO: { caminho: string; rotulo: string; icone: NomeIcone }[] = [
  { caminho: '/', rotulo: 'Início', icone: 'inicio' },
  { caminho: '/nova', rotulo: 'Nova', icone: 'nova' },
  ...TOPICOS.map((t) => ({ caminho: t.caminho, rotulo: t.titulo === 'Configuração' ? 'Ajustes' : t.titulo, icone: t.icone })),
];

/** Faixa lateral estreita (vira barra inferior no celular). */
function Trilho({ caminho }: { caminho: string }) {
  return (
    <nav class="trilho" aria-label="Navegação">
      <a href="#/" class="trilho-simbolo" aria-label="Início"><SimboloIF class="simbolo" /></a>
      {TRILHO.map((t) => (
        <a key={t.caminho} href={`#${t.caminho}`} class="trilho-item" aria-current={caminho === t.caminho ? 'page' : undefined}>
          <Icone nome={t.icone} />
          <span>{t.rotulo}</span>
        </a>
      ))}
    </nav>
  );
}

export function App() {
  const caminho = useCaminho();
  const naInicio = caminho === '/';
  return (
    <div class={naInicio ? 'casca na-inicio' : 'casca com-painel'}>
      <Trilho caminho={caminho} />
      <aside class="principal" aria-label="Início"><Home /></aside>
      <section class="painel" aria-label={nomeDoCaminho(caminho)}>
        <BarraGravacao caminho={caminho} />
        {!naInicio && (
          <nav class="trilha" aria-label="Você está em">
            <a href="#/" class="trilha-voltar"><Icone nome="voltar" class="icone" />Início</a>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{nomeDoCaminho(caminho)}</span>
          </nav>
        )}
        <div class="painel-conteudo" key={caminho}><Tela caminho={caminho} /></div>
      </section>
    </div>
  );
}
