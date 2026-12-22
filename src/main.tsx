import { render } from 'preact';
import { iniciarFila } from './fila/fila';
import { iniciarSincronizacao } from './sync/agendador';
import { App } from './ui/App';
import { navegar } from './ui/router';
import { gravacaoParaRetomar } from './ui/sessaoGravacao';
import './ui/estilo.css';

// a página foi recarregada no meio de uma gravação: volta para ela antes de mostrar o resto
void gravacaoParaRetomar().then((id) => {
  if (id) navegar(`/reuniao/${id}/gravar`);
  render(<App />, document.getElementById('app')!);
});
iniciarSincronizacao();
iniciarFila();
