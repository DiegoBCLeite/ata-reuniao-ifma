import { useEffect, useState } from 'preact/hooks';
import {
  aoMudarEstado, dispensarAviso, entrarComGoogle, recuperarVersao, sairDoGoogle, sincronizarAgora, type EstadoSync,
} from '../../sync/agendador';
import type { Aviso } from '../../sync/motor';
import { Campo } from './Campo';

const dois = (n: number) => String(n).padStart(2, '0');
const hora = (ms: number) => { const d = new Date(ms); return `${dois(d.getHours())}:${dois(d.getMinutes())}`; };
const dataHora = (ms: number) => {
  const d = new Date(ms);
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${hora(ms)}`;
};

function useSync(): [EstadoSync, Aviso[]] {
  const [estado, setEstado] = useState<EstadoSync>({ tipo: 'desligada' });
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  useEffect(() => aoMudarEstado((e, a) => { setEstado(e); setAvisos(a); }), []);
  return [estado, avisos];
}

function textoEstado(e: EstadoSync): string {
  switch (e.tipo) {
    case 'desligada': return '';
    case 'sincronizando': return 'Sincronizando…';
    case 'ok': return `Sincronizado às ${hora(e.ultima)}`;
    case 'pendente': return 'Sem internet — sincroniza depois';
    case 'reentrar': return 'Entre de novo com o Google';
    case 'erro': return 'Erro na sincronização';
  }
}

/** Linha discreta do início com o estado da sincronização. */
export function StatusSync() {
  const [estado] = useSync();
  const texto = textoEstado(estado);
  if (!texto) return null;
  const alerta = estado.tipo === 'reentrar' || estado.tipo === 'erro';
  return (
    <p class={alerta ? 'erros' : 'dica'}>
      <a href="#/config">{texto}</a>
      {estado.tipo === 'reentrar' && (
        <> <button type="button" class="secundario" onClick={() => void entrarComGoogle().catch(() => {})}>Entrar de novo</button></>
      )}
    </p>
  );
}

/** Avisos de conflito (a mesma reunião alterada nos dois aparelhos). */
export function AvisosSync() {
  const [, avisos] = useSync();
  const [erro, setErro] = useState('');
  const recuperar = async (a: Aviso) => {
    setErro('');
    try {
      await recuperarVersao(a);
      // a cópia aparece no Histórico como "(versão recuperada)"
      location.hash = '#/historico';
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  };
  if (avisos.length === 0) return null;
  return (
    <section class="banner" role="status">
      {avisos.map((a) => (
        <div key={a.reuniaoId} class="banner-item">
          <span>A reunião "{a.titulo}" foi alterada nos dois aparelhos; ficou a versão {a.ficou} ({dataHora(a.em)}).</span>
          {a.copiaId && <button type="button" class="secundario" onClick={() => void recuperar(a)}>Recuperar a outra versão</button>}
          <button type="button" class="secundario" onClick={() => dispensarAviso(a.reuniaoId)}>Ok</button>
        </div>
      ))}
      {erro && <p class="erros" role="alert">{erro}</p>}
    </section>
  );
}

/** Seção "Sincronização entre aparelhos" das Configurações. */
export function SecaoSync({ clientId, aoMudarClientId, aoSalvar }: {
  clientId: string;
  aoMudarClientId(v: string): void;
  /** Salva a configuração (o login lê o ID do cliente salvo). */
  aoSalvar(): Promise<void>;
}) {
  const [estado] = useSync();
  const [erro, setErro] = useState('');
  const conectado = estado.tipo !== 'desligada' && estado.tipo !== 'reentrar';
  const entrar = async () => {
    setErro('');
    try {
      await aoSalvar();
      await entrarComGoogle();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  };
  const ultima = estado.tipo === 'ok' ? estado.ultima
    : (estado.tipo === 'pendente' || estado.tipo === 'erro') ? estado.ultima : undefined;

  return (
    <section>
      <h2>Sincronização entre aparelhos</h2>
      <p class="dica">Os dados ficam numa pasta oculta do seu Google Drive. As chaves de API não vão junto.</p>
      <Campo rotulo="ID do cliente Google" valor={clientId} aoMudar={aoMudarClientId} />
      {!clientId.trim() && <p class="dica">Preencha o ID do cliente Google</p>}
      {conectado ? (
        <div>
          <p class="ok">Conectado</p>
          <button type="button" class="primario" onClick={() => void sincronizarAgora()}>Sincronizar agora</button>
          <button type="button" class="secundario" onClick={() => void sairDoGoogle()}>Sair</button>
        </div>
      ) : (
        <button type="button" class="primario" disabled={!clientId.trim()} onClick={entrar}>Entrar com Google</button>
      )}
      {estado.tipo === 'sincronizando' && <p class="dica">{estado.texto}</p>}
      {estado.tipo === 'reentrar' && <p class="erros">O Google pediu para entrar de novo.</p>}
      {estado.tipo === 'erro' && <p class="erros">{estado.mensagem}</p>}
      {estado.tipo === 'pendente' && <p class="dica">Sem internet — sincroniza depois.</p>}
      {ultima && <p class="dica">Última sincronização: {dataHora(ultima)}</p>}
      {erro && <p class="erros" role="alert">{erro}</p>}
    </section>
  );
}
