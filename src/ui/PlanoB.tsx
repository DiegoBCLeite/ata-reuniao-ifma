import { useEffect, useRef, useState } from 'preact/hooks';
import { transcreverGroq } from '../ai/groq';
import { ErroFormato, interpretarRespostaClaude, montarPacoteClaude } from '../ai/pacoteClaude';
import type { Reuniao } from '../domain/types';
import { obterConfig, obterReuniao, salvarReuniao } from '../storage/db';
import { navegar } from './router';

type Fase =
  | { tipo: 'carregando' } | { tipo: 'inexistente' }
  | { tipo: 'rodando'; etapa: string; pct: number }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'pronta'; reuniao: Reuniao };

export function PlanoB({ id }: { id: string }) {
  const [fase, setFase] = useState<Fase>({ tipo: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  const [copiado, setCopiado] = useState(false);
  const [resposta, setResposta] = useState('');
  const [erroResposta, setErroResposta] = useState('');
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);

  useEffect(() => {
    let cancelado = false;
    const mudar = (f: Fase) => { if (!cancelado && vivo.current) setFase(f); };
    void (async () => {
      const r = await obterReuniao(id);
      if (!r) return mudar({ tipo: 'inexistente' });
      if (r.transcricao?.origem === 'groq') return mudar({ tipo: 'pronta', reuniao: r });
      mudar({ tipo: 'rodando', etapa: 'Preparando…', pct: 0 });
      try {
        const cfg = await obterConfig();
        const t = await transcreverGroq(r, cfg, (etapa, pct) => mudar({ tipo: 'rodando', etapa, pct }));
        const salva: Reuniao = { ...r, transcricao: t, estado: 'transcrita' };
        await salvarReuniao(salva);
        mudar({ tipo: 'pronta', reuniao: salva });
      } catch (e) {
        mudar({ tipo: 'erro', mensagem: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => { cancelado = true; };
  }, [id, tentativa]);

  if (fase.tipo === 'carregando') return <p>Carregando…</p>;
  if (fase.tipo === 'inexistente') return <main><h1>Reunião não encontrada</h1><a href="#/">Voltar ao início</a></main>;
  if (fase.tipo === 'erro') {
    return (
      <main>
        <h1>Plano B</h1>
        <p class="erros" role="alert">{fase.mensagem}</p>
        <button type="button" class="primario" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button>
        <p><a href="#/config">Abrir configurações</a></p>
      </main>
    );
  }
  if (fase.tipo === 'rodando') {
    return (
      <main>
        <h1>Plano B: transcrevendo com a Groq</h1>
        <p>{fase.etapa}</p>
        <div class="nivel" role="progressbar" aria-label="Progresso" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fase.pct)}>
          <div class="nivel-barra" style={{ width: `${Math.round(fase.pct)}%` }} />
        </div>
      </main>
    );
  }

  const reuniao = fase.reuniao;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(montarPacoteClaude(reuniao));
      setCopiado(true);
    } catch {
      setCopiado(false);
      setErroResposta('Não consegui copiar. Permita o acesso à área de transferência e tente de novo.');
    }
  };
  const usar = async () => {
    try {
      const rascunho = interpretarRespostaClaude(resposta, reuniao.transcricao);
      await salvarReuniao({ ...reuniao, rascunho, presentes: reuniao.ficha.convocados, ausentes: [], estado: 'redigida' });
      navegar(`/reuniao/${id}/resultado`);
    } catch (e) {
      setErroResposta(e instanceof ErroFormato ? e.message : 'Não foi possível usar esta resposta.');
    }
  };

  return (
    <main>
      <h1>Plano B: Groq e Claude</h1>
      <section class="cartao">
        <h2>1. Transcrição pronta</h2>
        <p class="ok">A Groq transcreveu o áudio (sem identificar quem fala).</p>
      </section>
      <section class="cartao">
        <h2>2. Copie o pacote</h2>
        <button type="button" class="primario" onClick={copiar}>Copiar pacote</button>
        {copiado && <p class="ok" role="status">Pacote copiado.</p>}
        <p class="dica">Cole no Claude.ai e copie a resposta inteira.</p>
      </section>
      <section class="cartao">
        <h2>3. Cole a resposta</h2>
        <label>
          Cole aqui a resposta do Claude
          <textarea rows={12} value={resposta} onInput={(e) => { setResposta((e.target as HTMLTextAreaElement).value); setErroResposta(''); }} />
        </label>
        {erroResposta && <p class="erros" role="alert">{erroResposta}</p>}
        <button type="button" class="primario" disabled={!resposta.trim()} onClick={usar}>Usar esta resposta</button>
      </section>
    </main>
  );
}
