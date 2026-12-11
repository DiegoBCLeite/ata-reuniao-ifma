import { Config } from './Config';
import { Ficha } from './Ficha';
import { Gravacao } from './Gravacao';
import { Grupos } from './Grupos';
import { Home } from './Home';
import { PlanoB } from './PlanoB';
import { Processamento } from './Processamento';
import { Resultado } from './Resultado';
import { useCaminho } from './router';

const EmConstrucao = ({ titulo }: { titulo: string }) => (
  <main><h1>{titulo} — em construção</h1><a href="#/">Voltar</a></main>
);

export function App() {
  const caminho = useCaminho();
  const reuniao = caminho.match(/^\/reuniao\/([^/]+)\/(gravar|processar|planob|resultado)$/);
  if (caminho === '/config') return <Config />;
  if (caminho === '/grupos') return <Grupos />;
  if (caminho === '/nova') return <Ficha />;
  if (caminho === '/historico') return <EmConstrucao titulo="Histórico" />;
  if (reuniao?.[2] === 'gravar') return <Gravacao id={reuniao[1]} />;
  if (reuniao?.[2] === 'processar') return <Processamento id={reuniao[1]} />;
  if (reuniao?.[2] === 'planob') return <PlanoB id={reuniao[1]} />;
  if (reuniao?.[2] === 'resultado') return <Resultado id={reuniao[1]} />;
  return <Home />;
}
