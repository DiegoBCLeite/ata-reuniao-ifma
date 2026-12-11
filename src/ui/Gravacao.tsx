import { useEffect, useRef, useState } from 'preact/hooks';
import type { Reuniao } from '../domain/types';
import { Gravador, listarMicrofones, type EventoGravador } from '../recording/recorder';
import { obterReuniao, proximaPosicaoAudio, salvarReuniao } from '../storage/db';
import { FaixaAviso } from './componentes/FaixaAviso';
import { navegar } from './router';

const p2 = (n: number) => String(n).padStart(2, '0');
const horaAgora = () => { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const fmt = (s: number) => `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
const ehIos = () => /iPhone|iPad/.test(navigator.userAgent);

export function Gravacao({ id }: { id: string }) {
  const [reuniao, setReuniao] = useState<Reuniao | undefined>();
  const [microfones, setMicrofones] = useState<{ deviceId: string; label: string }[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [fase, setFase] = useState<'pronta' | 'gravando' | 'pausada'>('pronta');
  const [evento, setEvento] = useState<EventoGravador | undefined>();
  const [nivel, setNivel] = useState(0);
  const [seg, setSeg] = useState(0);
  const [confirmando, setConfirmando] = useState(false);
  const [falha, setFalha] = useState('');
  const gravador = useRef<Gravador | undefined>(undefined);
  const atual = useRef<Reuniao | undefined>(undefined);

  useEffect(() => {
    void obterReuniao(id).then((r) => { atual.current = r; setReuniao(r); });
    void listarMicrofones().then(setMicrofones).catch(() => setMicrofones([]));
  }, [id]);

  useEffect(() => {
    const t = setInterval(() => { if (gravador.current) setSeg(gravador.current.duracaoSeg); }, 500);
    return () => clearInterval(t);
  }, []);

  /** A UI é dona do registro da reunião: atualiza em memória e persiste. */
  const gravar = async (mudancas: Partial<Reuniao>) => {
    if (!atual.current) return;
    atual.current = { ...atual.current, ...mudancas };
    setReuniao(atual.current);
    await salvarReuniao(atual.current);
  };

  const iniciar = async () => {
    if (!atual.current) return;
    setFalha('');
    try {
      const g = new Gravador({
        reuniaoId: id,
        deviceId: deviceId || undefined,
        posicaoInicial: await proximaPosicaoAudio(id),
        aoNivel: setNivel,
        aoEvento: (e) => {
          setEvento(e);
          if (e === 'microfone_desconectado') {
            setFase('pausada');
            void gravar({ estado: 'pausada', duracaoSeg: gravador.current?.duracaoSeg ?? 0 });
          }
        },
      });
      gravador.current = g;
      await g.iniciar();
      const f = atual.current.ficha;
      await gravar({ estado: 'gravando', ficha: { ...f, horaInicio: f.horaInicio ?? horaAgora() } });
      setFase('gravando');
    } catch {
      setFalha('Não foi possível acessar o microfone. Verifique a permissão e tente de novo.');
    }
  };

  const pausar = async () => {
    gravador.current?.pausar();
    setFase('pausada');
    await gravar({ estado: 'pausada', duracaoSeg: gravador.current?.duracaoSeg ?? 0 });
  };

  const retomar = async () => {
    try {
      await gravador.current?.retomar(deviceId || undefined);
      setEvento(undefined);
      setFalha('');
      setFase('gravando');
      await gravar({ estado: 'gravando' });
    } catch {
      setFalha('Não foi possível retomar. Escolha outro microfone e tente de novo.');
    }
  };

  const marcar = async () => {
    if (!atual.current || !gravador.current) return;
    await gravar({ marcacoes: [...atual.current.marcacoes, gravador.current.duracaoSeg] });
  };

  const encerrar = async () => {
    setConfirmando(false);
    if (!atual.current || !gravador.current) return;
    try {
      const { duracaoSeg } = await gravador.current.encerrar();
      await gravar({
        estado: 'gravada', duracaoSeg,
        ficha: { ...atual.current.ficha, horaFim: horaAgora() },
      });
      navegar(`/reuniao/${id}/processar`);
    } catch {
      setEvento('erro');
    }
  };

  if (!reuniao) return <p>Carregando…</p>;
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

      <label class="campo"><span>Microfone</span>
        <select aria-label="Microfone" value={deviceId} onChange={(e) => setDeviceId((e.currentTarget as HTMLSelectElement).value)}>
          <option value="">Microfone padrão</option>
          {microfones.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label}</option>)}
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
          <div class="cronometro" aria-label="Cronômetro">{fmt(seg)}</div>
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
          {reuniao.marcacoes.length > 0 && <p class="dica">{reuniao.marcacoes.length} momento(s) marcado(s)</p>}
        </>
      )}

      {confirmando && (
        <div class="confirmacao" role="alertdialog" aria-label="Confirmar encerramento">
          <p>Encerrar a reunião? Não será possível continuar esta gravação depois.</p>
          <button type="button" class="perigo" onClick={encerrar}>Sim, encerrar</button>
          <button type="button" class="secundario" onClick={() => setConfirmando(false)}>Continuar gravando</button>
        </div>
      )}
    </main>
  );
}
