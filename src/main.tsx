import { render } from 'preact';
import { iniciarFila } from './fila/fila';
import { iniciarSincronizacao } from './sync/agendador';
import { App } from './ui/App';
import './ui/estilo.css';

render(<App />, document.getElementById('app')!);
iniciarSincronizacao();
iniciarFila();
