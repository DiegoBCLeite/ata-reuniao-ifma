import { useEffect, useRef, useState } from 'preact/hooks';
import { NOME_OPCAO } from '../ai/motores';
import { semFalantes } from '../ai/prompts';
import type { Config, ModeloLocal, OpcaoTranscricao, Reuniao } from '../domain/types';
import { aoMudarFila, cancelar, dispensar, enfileirar, tentarDeNovo, trocarOpcao, type VistaItem } from '../fila/fila';
import { obterConfig, obterReuniao } from '../storage/db';
import { ConferenciaFalantes } from './ConferenciaFalantes';
import { PresencasSemFalantes } from './PresencasSemFalantes';
import { EscolhaTranscricao, comConfirmacao, faltaChave } from './componentes/EscolhaTranscricao';
import { navegar } from './router';

type Fase =
  | { tipo: 'carregando' } | { tipo: 'inexistente' }
  | { tipo: 'conferir'; reuniao: Reuniao }
  | { tipo: 'fila'; cfg: Config };

/**
 * Transcrição de uma reunião: escolher a opção e pôr na fila; acompanhar a fila; ao ficar pronta,
 * conferir os falantes (Gemini) ou marcar as presenças (Groq e computador). Sair da tela não cancela nada.
 */
export function Processamento({ id }: { id: string }) {
  const [fase, setFase] = useState<Fase>({ tipo: 'carregando' });
  const [item, setItem] = useState<VistaItem | undefined>();
  const [filaLida, setFilaLida] = useState(false);
  const [opcao, setOpcao] = useState<OpcaoTranscricao>('gemini');
  const [trocando, setTrocando] = useState(false);
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);

  useEffect(() => {
    let ativo = true;
    let parar: (() => void) | undefined;
    const mudar = (f: Fase) => { if (ativo && vivo.current) setFase(f); };
    const abrirConferencia = async () => {
      const r = await obterReuniao(id);
      if (!r) return mudar({ tipo: 'inexistente' });
      if (r.transcricao) mudar({ tipo: 'conferir', reuniao: r });
      return r;
    };
    void (async () => {
      const r = await abrirConferencia();
      if (!r) return;
      if (r.transcricao) { void dispensar(id); return; }
      const cfg = await obterConfig();
      if (!ativo) return;
      setOpcao(cfg.transcricaoPadrao ?? 'gemini');
      mudar({ tipo: 'fila', cfg });
      parar = aoMudarFila((itens) => {
        if (!ativo) return;
        const meu = itens.find((i) => i.reuniaoId === id);
        setItem(meu);
        setFilaLida(true);
        if (meu?.estado === 'pronta' || meu?.estado === 'ja-transcrita') {
          void dispensar(id).then(abrirConferencia);
        }
      });
    })();
    return () => { ativo = false; parar?.(); };
  }, [id]);

  if (fase.tipo === 'carregando') return <p>Carregando…</p>;
  if (fase.tipo === 'inexistente') return <main><h1>Reunião não encontrada</h1><a href="#/">Voltar ao início</a></main>;
  if (fase.tipo === 'conferir') {
    const t = fase.reuniao.transcricao!;
    return semFalantes(t) ? <PresencasSemFalantes reuniao={fase.reuniao} /> : <ConferenciaFalantes reuniao={fase.reuniao} transcricao={t} />;
  }
  if (!filaLida) return <p>Carregando…</p>;

  const { cfg } = fase;
  const irPlanoB = () => navegar(`/reuniao/${id}/planob`);
  type Acao = (id: string, o: OpcaoTranscricao, autorizado?: ModeloLocal) => Promise<void>;
  const transcrever = async (o: OpcaoTranscricao, acao: Acao) => {
    if (await comConfirmacao(o, cfg, (a) => (a ? acao(id, o, a) : acao(id, o)))) setTrocando(false);
  };
  const escolha = (botao: string, acao: Acao) => (
    <>
      <EscolhaTranscricao cfg={cfg} valor={opcao} aoMudar={setOpcao} />
      <button type="button" class="primario" disabled={!!faltaChave(opcao, cfg)} onClick={() => transcrever(opcao, acao)}>{botao}</button>
    </>
  );

  if (!item) {
    return (
      <main>
        <h1>Transcrever a reunião</h1>
        {escolha('Transcrever', enfileirar)}
        <p class="dica">A transcrição roda em segundo plano: você pode sair desta tela ou gravar outra reunião.</p>
        <p><button type="button" class="secundario" onClick={irPlanoB}>Usar plano B</button></p>
      </main>
    );
  }
  if (item.estado === 'erro') {
    return (
      <main>
        <h1>Processamento</h1>
        <p class="erros" role="alert">{item.erro || 'A transcrição falhou.'}</p>
        <p class="dica">Opção usada: {NOME_OPCAO[item.opcao]}</p>
        <div>
          <button type="button" class="primario" onClick={() => void comConfirmacao(item.opcao, cfg, (a) => (a ? tentarDeNovo(id, a) : tentarDeNovo(id)))}>Tentar de novo</button>
          <button type="button" class="secundario" onClick={() => { setOpcao(item.opcao); setTrocando(true); }}>Trocar opção</button>
          <button type="button" class="secundario" onClick={irPlanoB}>Usar plano B</button>
        </div>
        {trocando && <section class="cartao">{escolha('Usar esta opção', trocarOpcao)}</section>}
        <p><a href="#/config">Abrir configurações</a></p>
      </main>
    );
  }
  const pct = Math.round(item.pct ?? 0);
  return (
    <main>
      <h1>Processando a reunião</h1>
      {item.estado === 'na-fila'
        ? <p>Na fila — aguardando as transcrições anteriores.</p>
        : <>
          <p>Transcrevendo com {NOME_OPCAO[item.opcao]}</p>
          <p class="dica">{item.etapa ?? 'Preparando…'}</p>
          <div class="nivel" role="progressbar" aria-label="Progresso" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div class="nivel-barra" style={{ width: `${pct}%` }} />
          </div>
        </>}
      <p class="dica">Você pode sair desta tela: a transcrição continua em segundo plano.</p>
      <button type="button" class="secundario" onClick={() => void cancelar(id)}>Cancelar</button>
    </main>
  );
}
