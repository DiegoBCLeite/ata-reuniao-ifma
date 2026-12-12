import { useEffect, useRef, useState } from 'preact/hooks';
import { transcreverGroq } from '../ai/groq';
import { ehCancelamento } from '../ai/http';
import { ErroFormato, interpretarRespostaClaude, montarPacoteClaude } from '../ai/pacoteClaude';
import type { Ausente, Pessoa, Reuniao } from '../domain/types';
import { obterConfig, obterReuniao, salvarReuniao } from '../storage/db';
import { textoErroIA } from './componentes/ErroIA';
import { CONFIRMA_DESCARTE } from './resultadoUtil';
import { navegar } from './router';

type Fase =
  | { tipo: 'carregando' } | { tipo: 'inexistente' }
  | { tipo: 'rodando'; etapa: string; pct: number }
  | { tipo: 'erro'; erro: unknown }
  | { tipo: 'pronta'; reuniao: Reuniao };

/** Presenças já decididas: na conferência de falantes (Gemini) ou num uso anterior do plano B. */
const presencasConfirmadas = (r: Reuniao) => r.estado === 'conferida' || r.estado === 'redigida';

type Marca = { presente: boolean; motivo: string };

/** Lista de convocados para marcar presença; parte do que já está salvo, se houver. */
function marcasIniciais(r: Reuniao): Record<string, Marca> {
  const marcas: Record<string, Marca> = {};
  for (const c of r.ficha.convocados) {
    const ausente = r.ausentes.find((a) => a.pessoa.nome === c.nome);
    marcas[c.nome] = { presente: !ausente, motivo: ausente?.motivo ?? 'Ausente' };
  }
  return marcas;
}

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
        const t = await transcreverGroq(r, cfg, (etapa, pct) => mudar({ tipo: 'rodando', etapa, pct }), { sinal: controle.signal });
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
        <h1>Plano B</h1>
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
        <h1>Plano B: transcrevendo com a Groq</h1>
        <p>{fase.etapa}</p>
        <div class="nivel" role="progressbar" aria-label="Progresso" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fase.pct)}>
          <div class="nivel-barra" style={{ width: `${Math.round(fase.pct)}%` }} />
        </div>
      </main>
    );
  }

  const reuniao = fase.reuniao;
  const daGroq = reuniao.transcricao?.origem === 'groq';
  const manterPresencas = !daGroq && presencasConfirmadas(reuniao);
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
    const convocados = reuniao.ficha.convocados;
    return {
      presentes: convocados.filter((c) => marcas[c.nome]?.presente ?? true),
      ausentes: convocados.filter((c) => !(marcas[c.nome]?.presente ?? true))
        .map((pessoa) => ({ pessoa, motivo: marcas[pessoa.nome]?.motivo.trim() || 'Ausente' })),
    };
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
  const marcar = (nome: string, m: Partial<Marca>) => setMarcas({ ...marcas, [nome]: { ...marcas[nome], ...m } });

  return (
    <main>
      <h1>Plano B: Groq e Claude</h1>
      <section class="cartao">
        <h2>1. Transcrição pronta</h2>
        <p class="ok">{daGroq ? 'A Groq transcreveu o áudio (sem identificar quem fala).'
          : manterPresencas ? 'Usando a transcrição já feita pelo Gemini, com os nomes e presenças conferidos.'
            : 'Usando a transcrição já feita pelo Gemini.'}</p>
      </section>
      <section class="cartao">
        <h2>2. Copie o pacote</h2>
        <button type="button" class="primario" onClick={copiar}>Copiar pacote</button>
        {copiado && <p class="ok" role="status">Pacote copiado.</p>}
        <p class="dica">Cole no Claude.ai e copie a resposta inteira.</p>
      </section>
      {!manterPresencas && reuniao.ficha.convocados.length > 0 && (
        <section class="cartao">
          <h2>3. Confira as presenças</h2>
          <p class="dica">A transcrição não identifica quem falou: marque quem esteve presente e o motivo de quem faltou.</p>
          {reuniao.ficha.convocados.map((c) => {
            const m = marcas[c.nome] ?? { presente: true, motivo: 'Ausente' };
            return (
              <div class="linha" key={c.nome}>
                <label class="marcar"><input type="checkbox" checked={m.presente}
                  onChange={(e) => marcar(c.nome, { presente: (e.currentTarget as HTMLInputElement).checked })} />
                  {c.nome} — presente</label>
                {!m.presente && (
                  <input aria-label={`Motivo da ausência de ${c.nome}`} value={m.motivo}
                    onInput={(e) => marcar(c.nome, { motivo: (e.currentTarget as HTMLInputElement).value })} />
                )}
              </div>
            );
          })}
        </section>
      )}
      <section class="cartao">
        <h2>{!manterPresencas && reuniao.ficha.convocados.length > 0 ? '4' : '3'}. Cole a resposta</h2>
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
