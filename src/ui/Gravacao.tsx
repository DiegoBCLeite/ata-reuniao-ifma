import { useEffect, useRef, useState } from 'preact/hooks';
import type { EstadoReuniao, Reuniao } from '../domain/types';
import { Gravador, listarMicrofones, type EventoGravador } from '../recording/recorder';
import type { ListaMicrofones } from '../recording/microfones';
import { obterReuniao, proximaPosicaoAudio, salvarReuniao } from '../storage/db';
import { FaixaAviso } from './componentes/FaixaAviso';
import { navegar } from './router';
import {
  consumirRetomada, encerrarSessao, gravandoEmOutraAba, obterSessao, registrarSessao, sessoesAtivas, type Sessao,
} from './sessaoGravacao';

const p2 = (n: number) => String(n).padStart(2, '0');
const horaAgora = () => { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const fmt = (s: number) => `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
const ehIos = () => /iPhone|iPad/.test(navigator.userAgent);
const JA_GRAVADA: EstadoReuniao[] = ['gravada', 'transcrita', 'conferida', 'redigida'];

export function Gravacao({ id }: { id: string }) {
  const [reuniao, setReuniao] = useState<Reuniao | undefined>();
  const [carregado, setCarregado] = useState(false);
  const [microfones, setMicrofones] = useState<ListaMicrofones>({ microfones: [] });
  const [deviceId, setDeviceId] = useState('');
  const [fase, setFase] = useState<'pronta' | 'gravando' | 'pausada'>('pronta');
  const [evento, setEvento] = useState<EventoGravador | undefined>();
  const [nivel, setNivel] = useState(0);
  const [seg, setSeg] = useState(0);
  const [confirmando, setConfirmando] = useState(false);
  const [falha, setFalha] = useState('');
  const [retomada, setRetomada] = useState(false);
  const sessao = useRef<Sessao | undefined>(undefined);
  const atual = useRef<Reuniao | undefined>(undefined);
  const iniciando = useRef(false);

  /** A UI é dona do registro da reunião: atualiza em memória e persiste. */
  const gravar = async (mudancas: Partial<Reuniao>) => {
    if (!atual.current) return;
    atual.current = { ...atual.current, ...mudancas };
    setReuniao(atual.current);
    await salvarReuniao(atual.current);
  };

  const ouvir = (s: Sessao) => {
    s.ouvintes = {
      aoNivel: setNivel,
      aoEvento: (e) => {
        setEvento(e);
        if (e === 'microfone_desconectado') {
          setFase('pausada');
          void gravar({ estado: 'pausada', duracaoSeg: s.gravador.duracaoSeg }).catch(() => {});
        }
        if (e === 'microfone_reconectado') {
          setFase('gravando');
          void gravar({ estado: 'gravando' }).catch(() => {});
        }
      },
    };
  };

  useEffect(() => {
    let cancelado = false;
    void obterReuniao(id).then((r) => {
      if (cancelado) return;
      atual.current = r;
      setReuniao(r);
      setCarregado(true);
      if (!r) return;
      if (JA_GRAVADA.includes(r.estado)) { navegar(`/reuniao/${id}/processar`); return; }
      const s = obterSessao(id);
      if (s) { // reata a gravação que continuou viva fora desta tela
        sessao.current = s;
        ouvir(s);
        setNivel(s.ultimoNivel);
        setEvento(s.ultimoEvento);
        setFase(s.gravador.estado === 'pausada' ? 'pausada' : 'gravando');
        if (s.gravador.estado === 'pausada' && r.estado !== 'pausada') void gravar({ estado: 'pausada' }).catch(() => {});
      } else if (consumirRetomada(id)) { // a página foi recarregada no meio da gravação
        void iniciar().then(() => { if (sessao.current) setRetomada(true); });
      }
    });
    void listarMicrofones().then(setMicrofones).catch(() => setMicrofones({ microfones: [] }));
    return () => {
      cancelado = true;
      if (sessao.current) sessao.current.ouvintes = null; // só desvincula: a gravação continua
      sessao.current = undefined;
    };
  }, [id]);

  useEffect(() => {
    const t = setInterval(() => { if (sessao.current) setSeg(sessao.current.gravador.duracaoSeg); }, 500);
    return () => clearInterval(t);
  }, []);

  const iniciar = async () => {
    if (!atual.current || iniciando.current || sessao.current) return;
    if (sessoesAtivas().some((outra) => outra !== id)) { // um microfone, uma gravação por vez
      setFalha('Já há outra reunião sendo gravada. Volte a ela pelo início e encerre-a antes de começar esta.');
      return;
    }
    iniciando.current = true;
    setFalha('');
    const fora = await gravandoEmOutraAba();
    if (fora.length > 0) { // duas abas gravando a mesma reunião misturariam os áudios
      setFalha('Já há uma gravação em andamento em outra aba ou janela do navegador. Volte a ela para continuar.');
      iniciando.current = false;
      return;
    }
    let s: Sessao | undefined;
    try {
      const posicaoInicial = await proximaPosicaoAudio(id);
      s = registrarSessao(id, (cb) => new Gravador({
        reuniaoId: id, deviceId: deviceId || undefined, posicaoInicial, aoNivel: cb.aoNivel, aoEvento: cb.aoEvento,
      }));
      await s.gravador.iniciar();
    } catch {
      encerrarSessao(id);
      setFalha('Não foi possível acessar o microfone. Verifique a permissão e tente de novo.');
      iniciando.current = false;
      return;
    }
    sessao.current = s;
    ouvir(s);
    setFase('gravando'); // a partir daqui a gravação existe, aconteça o que acontecer com o salvamento
    try {
      const f = atual.current.ficha;
      await gravar({ estado: 'gravando', ficha: { ...f, horaInicio: f.horaInicio ?? horaAgora() } });
    } catch {
      setFalha('Não foi possível salvar o estado da reunião; a gravação continua.');
    }
    iniciando.current = false;
  };

  const pausar = async () => {
    sessao.current?.gravador.pausar();
    setFase('pausada');
    await gravar({ estado: 'pausada', duracaoSeg: sessao.current?.gravador.duracaoSeg ?? 0 });
  };

  const retomar = async () => {
    try {
      await sessao.current?.gravador.retomar(deviceId || undefined);
      if (sessao.current) sessao.current.ultimoEvento = undefined;
      setEvento(undefined);
      setFalha('');
      setFase('gravando');
      await gravar({ estado: 'gravando' });
    } catch {
      setFalha('Não foi possível retomar. Escolha outro microfone e tente de novo.');
    }
  };

  const marcar = async () => {
    if (!atual.current || !sessao.current) return;
    await gravar({ marcacoes: [...atual.current.marcacoes, sessao.current.gravador.duracaoSeg] });
  };

  /**
   * Encerra e salva como gravada, sem gastar nenhuma cota: a transcrição só começa depois da escolha do usuário.
   * `depois`: volta ao início, pronto para a próxima; a reunião fica lá, à espera da escolha.
   */
  const encerrar = async (depois = false) => {
    setConfirmando(false);
    if (!atual.current || !sessao.current) return;
    try {
      const { duracaoSeg } = await sessao.current.gravador.encerrar();
      encerrarSessao(id);
      await gravar({
        estado: 'gravada', duracaoSeg,
        ficha: { ...atual.current.ficha, horaFim: horaAgora() },
      });
    } catch {
      setEvento('erro');
      return;
    }
    navegar(depois ? '/' : `/reuniao/${id}/processar`);
  };

  if (!carregado) return <p>Carregando…</p>;
  if (!reuniao) return <main><h1>Reunião não encontrada</h1><a href="#/">Voltar ao início</a></main>;
  if (JA_GRAVADA.includes(reuniao.estado) && fase === 'pronta') return <p>Redirecionando…</p>;
  const continuando = !!reuniao.ficha.horaInicio;

  return (
    <main class="gravacao">
      <FaixaAviso evento={evento} />
      <h1>Gravação</h1>
      <p class="dica">{reuniao.ficha.motivo}</p>
      {ehIos() && (
        <p class="aviso">Gravações longas não são garantidas neste aparelho. Prefira o Chrome no Android ou no notebook.</p>
      )}
      {falha && <p class="erros" role="alert">{falha}</p>}
      {retomada && <p class="ok" role="status">A página foi recarregada e a gravação continuou sozinha, na mesma reunião.</p>}

      <label class="campo"><span>Microfone</span>
        <select aria-label="Microfone" value={deviceId} onChange={(e) => setDeviceId((e.currentTarget as HTMLSelectElement).value)}>
          <option value="">{microfones.padrao ? `Padrão do sistema: ${microfones.padrao}` : 'Padrão do sistema'}</option>
          {microfones.microfones.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label}</option>)}
        </select>
      </label>

      {fase === 'pronta' && (
        <>
          <p class="lembrete">
            Avise os participantes de que a reunião será gravada e peça que cada um diga seu nome e função ao começar.
          </p>
          <button type="button" class="primario grande" onClick={iniciar}>
            {continuando ? 'Continuar gravando' : 'Entendi, iniciar'}
          </button>
        </>
      )}

      {fase !== 'pronta' && (
        <>
          <div class="cronometro" data-fase={fase} aria-label="Cronômetro">{fmt(seg)}</div>
          <p class="estado-gravacao" data-fase={fase} aria-live="polite">{fase === 'gravando' ? 'Gravando' : 'Pausada'}</p>
          <div class="nivel" role="progressbar" aria-label="Nível do áudio" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.round(nivel * 100)}>
            <div class="nivel-barra" style={{ width: `${Math.min(100, Math.round(nivel * 100))}%` }} />
          </div>
          <div class="controles">
            {fase === 'gravando'
              ? <button type="button" class="secundario grande" onClick={pausar}>Pausar</button>
              : <button type="button" class="primario grande" onClick={retomar}>Retomar</button>}
            <button type="button" class="secundario grande" onClick={marcar}>Marcar momento</button>
            <button type="button" class="perigo grande" onClick={() => setConfirmando(true)}>Encerrar</button>
          </div>
          <p class="dica">
            Você pode abrir outras páginas do app, trocar de aba ou usar outros programas: a gravação continua. Só não feche
            esta aba nem o navegador.
          </p>
          {reuniao.marcacoes.length > 0 && <p class="dica">{reuniao.marcacoes.length} momento(s) marcado(s)</p>}
        </>
      )}

      {confirmando && (
        <div class="confirmacao" role="alertdialog" aria-label="Confirmar encerramento">
          <p>Encerrar a reunião? Não será possível continuar esta gravação depois.</p>
          <p class="dica">O áudio fica salvo. Em seguida você escolhe como transcrever e como construir a ata.</p>
          <button type="button" class="perigo" onClick={() => encerrar()}>Encerrar e escolher agora</button>
          <button type="button" class="primario" onClick={() => encerrar(true)}>Encerrar e escolher depois</button>
          <button type="button" class="secundario" onClick={() => setConfirmando(false)}>Continuar gravando</button>
        </div>
      )}
    </main>
  );
}
