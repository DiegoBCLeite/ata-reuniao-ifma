import { useEffect, useRef, useState } from 'preact/hooks';
import { transcreverGroq } from '../ai/groq';
import { ehCancelamento } from '../ai/http';
import { ErroFormato, interpretarRespostaClaude, montarPacoteClaude } from '../ai/pacoteClaude';
import { semFalantes } from '../ai/prompts';
import type { Ausente, Pessoa, Reuniao } from '../domain/types';
import { obterConfig, obterReuniao, salvarParcial, salvarReuniao } from '../storage/db';
import { textoErroIA } from './componentes/ErroIA';
import { MarcarPresencas, marcasIniciais, presencasDeMarcas, type Marca } from './componentes/MarcarPresencas';
import { CONFIRMA_DESCARTE } from './resultadoUtil';
import { navegar } from './router';
import { Progresso } from './componentes/Progresso';

type Fase =
  | { tipo: 'carregando' } | { tipo: 'inexistente' }
  | { tipo: 'rodando'; etapa: string; pct: number }
  | { tipo: 'erro'; erro: unknown }
  | { tipo: 'pronta'; reuniao: Reuniao };

/** Presenças já decididas: na conferência de falantes (Gemini) ou num uso anterior do plano B. */
const presencasConfirmadas = (r: Reuniao) => r.estado === 'conferida' || r.estado === 'redigida';

export function PlanoB({ id }: { id: string }) {
  const [fase, setFase] = useState<Fase>({ tipo: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  const [copiado, setCopiado] = useState(false);
  const [resposta, setResposta] = useState('');
  const [erroResposta, setErroResposta] = useState('');
  const [marcas, setMarcas] = useState<Record<string, Marca>>({});
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);

  useEffect(() => {
    let cancelado = false;
    const controle = new AbortController();
    const mudar = (f: Fase) => { if (!cancelado && vivo.current) setFase(f); };
    const pronta = (r: Reuniao) => { setMarcas(marcasIniciais(r)); mudar({ tipo: 'pronta', reuniao: r }); };
    void (async () => {
      const r = await obterReuniao(id);
      if (!r) return mudar({ tipo: 'inexistente' });
      // transcrição existente (da Groq ou do Gemini, com nomes conferidos) é mantida: não chama a Groq de novo
      if (r.transcricao) return pronta(r);
      mudar({ tipo: 'rodando', etapa: 'Preparando…', pct: 0 });
      try {
        const cfg = await obterConfig();
        const t = await transcreverGroq(r, cfg, (etapa, pct) => mudar({ tipo: 'rodando', etapa, pct }), {
          sinal: controle.signal, aguardarCota: true, aoSalvarParcial: async (p) => { await salvarParcial(id, p); },
        });
        if (cancelado) return;
        const agora = await obterReuniao(id); // relê: não sobrescreve uma transcrição que chegou nesse meio-tempo
        if (!agora) return mudar({ tipo: 'inexistente' });
        if (agora.transcricao) return pronta(agora);
        const salva: Reuniao = { ...agora, transcricao: t, estado: 'transcrita' };
        await salvarReuniao(salva);
        pronta(salva);
      } catch (e) {
        if (cancelado || ehCancelamento(e)) return;
        mudar({ tipo: 'erro', erro: e });
      }
    })();
    return () => { cancelado = true; controle.abort(); };
  }, [id, tentativa]);

  if (fase.tipo === 'carregando') return <p>Carregando…</p>;
  if (fase.tipo === 'inexistente') return <main><h1>Reunião não encontrada</h1><a href="#/">Voltar ao início</a></main>;
  if (fase.tipo === 'erro') {
    const mensagem = fase.erro instanceof Error ? fase.erro.message : String(fase.erro);
    return (
      <main>
        <h1>Transcrever com a Groq</h1>
        <p class="erros" role="alert">{textoErroIA(fase.erro, 'Groq')}</p>
        {mensagem && <p class="dica">{mensagem}</p>}
        <button type="button" class="primario" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button>
        <p><a href="#/config">Abrir configurações</a></p>
      </main>
    );
  }
  if (fase.tipo === 'rodando') {
    return (
      <main>
        <h1>Transcrevendo com a Groq</h1>
        <div class="cartao cartao-progresso"><Progresso pct={fase.pct} rotulo={fase.etapa} /></div>
      </main>
    );
  }

  const reuniao = fase.reuniao;
  const daGroq = reuniao.transcricao?.origem === 'groq';
  const doComputador = reuniao.transcricao?.origem === 'local';
  const manterPresencas = !semFalantes(reuniao.transcricao!) && presencasConfirmadas(reuniao);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(montarPacoteClaude(reuniao));
      setCopiado(true);
    } catch {
      setCopiado(false);
      setErroResposta('Não consegui copiar. Permita o acesso à área de transferência e tente de novo.');
    }
  };
  const presencas = (): { presentes: Pessoa[]; ausentes: Ausente[] } => {
    if (manterPresencas) return { presentes: reuniao.presentes, ausentes: reuniao.ausentes };
    return presencasDeMarcas(reuniao.ficha.convocados, marcas);
  };
  const redigirNoApp = async () => {
    const semConferir = !semFalantes(reuniao.transcricao!) && !presencasConfirmadas(reuniao);
    // vozes do Gemini ainda sem nome: a conferência vem antes da redação
    await salvarReuniao({ ...reuniao, opcaoAta: 'gemini', ...(semConferir ? {} : { ...presencas(), estado: 'conferida' }) });
    navegar(`/reuniao/${id}/${semConferir ? 'processar' : 'resultado'}`);
  };
  const usar = async () => {
    try {
      const rascunho = interpretarRespostaClaude(resposta, reuniao.transcricao);
      if (reuniao.ataHtmlEditada && !window.confirm(CONFIRMA_DESCARTE)) return;
      const { ataHtmlEditada: _descartada, ...resto } = reuniao;
      await salvarReuniao({ ...resto, rascunho, ...presencas(), estado: 'redigida' });
      navegar(`/reuniao/${id}/resultado`);
    } catch (e) {
      setErroResposta(e instanceof ErroFormato ? e.message : 'Não foi possível usar esta resposta.');
    }
  };

  return (
    <main>
      <h1>Construir a ata com outro assistente</h1>
      <section class="cartao">
        <h2>1. Transcrição pronta</h2>
        <p class="ok">{daGroq ? 'A Groq transcreveu o áudio (sem identificar quem fala).'
          : doComputador ? 'A transcrição feita neste computador está pronta (sem identificar quem fala).'
          : manterPresencas ? 'Usando a transcrição já feita pelo Gemini, com os nomes e presenças conferidos.'
            : 'Usando a transcrição já feita pelo Gemini.'}</p>
      </section>
      <section class="cartao">
        <h2>2. Copie o pacote</h2>
        <button type="button" class="primario" onClick={copiar}>Copiar pacote</button>
        {copiado && <p class="ok" role="status">Pacote copiado.</p>}
        <p>
          Abra <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Claude</a>,{' '}
          <a href="https://chatgpt.com" target="_blank" rel="noopener noreferrer">ChatGPT</a> ou{' '}
          <a href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">Gemini</a>, cole o pacote e copie a
          resposta inteira.
        </p>
        <p class="dica">O pacote leva a transcrição completa: evite isso em reuniões com dados sensíveis de estudantes ou servidores.</p>
      </section>
      {!manterPresencas && reuniao.ficha.convocados.length > 0 && (
        <section class="cartao">
          <h2>3. Confira as presenças</h2>
          <p class="dica">A transcrição não identifica quem falou: marque quem esteve presente e o motivo de quem faltou.</p>
          <MarcarPresencas convocados={reuniao.ficha.convocados} marcas={marcas} aoMudar={setMarcas} />
        </section>
      )}
      <section class="cartao">
        <h2>{!manterPresencas && reuniao.ficha.convocados.length > 0 ? '4' : '3'}. Cole a resposta</h2>
        <label>
          Cole aqui a resposta do assistente
          <textarea rows={12} value={resposta} onInput={(e) => { setResposta((e.target as HTMLTextAreaElement).value); setErroResposta(''); }} />
        </label>
        {erroResposta && <p class="erros" role="alert">{erroResposta}</p>}
        <button type="button" class="primario" disabled={!resposta.trim()} onClick={usar}>Usar esta resposta</button>
      </section>
      {!reuniao.rascunho && <p><button type="button" class="secundario" onClick={redigirNoApp}>Prefiro que o app redija com o Gemini</button></p>}
    </main>
  );
}
