import { useEffect, useRef, useState } from 'preact/hooks';
import { transcreverReuniao } from '../ai/transcrever';
import type { Reuniao, Transcricao } from '../domain/types';
import { obterConfig, obterReuniao, salvarReuniao } from '../storage/db';
import { ConferenciaFalantes } from './ConferenciaFalantes';
import { ErroIA } from './componentes/ErroIA';
import { navegar } from './router';

type Fase =
  | { tipo: 'carregando' } | { tipo: 'inexistente' } | { tipo: 'semChave' }
  | { tipo: 'rodando'; etapa: string; pct: number }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'conferir'; reuniao: Reuniao; transcricao: Transcricao };

export function Processamento({ id }: { id: string }) {
  const [fase, setFase] = useState<Fase>({ tipo: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);

  useEffect(() => {
    let cancelado = false;
    const mudar = (f: Fase) => { if (!cancelado && vivo.current) setFase(f); };
    void (async () => {
      const r = await obterReuniao(id);
      if (!r) return mudar({ tipo: 'inexistente' });
      if (r.transcricao) return mudar({ tipo: 'conferir', reuniao: r, transcricao: r.transcricao });
      const cfg = await obterConfig();
      if (!cfg.geminiKey) return mudar({ tipo: 'semChave' });
      mudar({ tipo: 'rodando', etapa: 'Preparando…', pct: 0 });
      try {
        let atual = r;
        const t = await transcreverReuniao(
          r, cfg,
          (etapa, pct) => mudar({ tipo: 'rodando', etapa, pct }),
          async (parcial) => { atual = { ...atual, transcricaoParcial: parcial }; await salvarReuniao(atual); },
        );
        const salva: Reuniao = { ...atual, transcricao: t, estado: 'transcrita' };
        await salvarReuniao(salva);
        mudar({ tipo: 'conferir', reuniao: salva, transcricao: t });
      } catch (e) {
        mudar({ tipo: 'erro', mensagem: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => { cancelado = true; };
  }, [id, tentativa]);

  if (fase.tipo === 'carregando') return <p>Carregando…</p>;
  if (fase.tipo === 'inexistente') return <main><h1>Reunião não encontrada</h1><a href="#/">Voltar ao início</a></main>;
  if (fase.tipo === 'conferir') return <ConferenciaFalantes reuniao={fase.reuniao} transcricao={fase.transcricao} />;

  const irPlanoB = () => navegar(`/reuniao/${id}/planob`);
  if (fase.tipo === 'semChave') {
    return <ErroIA titulo="Processamento" semChave textoSemChave="Configure a chave do Gemini para transcrever a reunião." aoPlanoB={irPlanoB} />;
  }
  if (fase.tipo === 'erro') {
    return <ErroIA titulo="Processamento" mensagem={fase.mensagem} aoTentar={() => setTentativa((n) => n + 1)} aoPlanoB={irPlanoB} />;
  }
  return (
    <main>
      <h1>Processando a reunião</h1>
      <p>{fase.etapa}</p>
      <div class="nivel" role="progressbar" aria-label="Progresso" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fase.pct)}>
        <div class="nivel-barra" style={{ width: `${Math.round(fase.pct)}%` }} />
      </div>
    </main>
  );
}
