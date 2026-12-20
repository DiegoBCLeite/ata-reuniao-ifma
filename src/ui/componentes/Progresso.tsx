import { useEffect, useState } from 'preact/hooks';

/**
 * Barra de progresso de 0 a 100%. `estimado` avisa que o número é uma estimativa por tempo
 * (quando o serviço não informa o andamento, como na redação da ata).
 */
export function Progresso({ pct, rotulo, estimado = false, compacto = false }: {
  pct: number; rotulo?: string; estimado?: boolean; compacto?: boolean;
}) {
  const valor = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div class={compacto ? 'progresso progresso-compacto' : 'progresso'}>
      <div class="progresso-topo">
        {rotulo && <span class="progresso-rotulo">{rotulo}</span>}
        <span class="progresso-valor">{estimado && valor < 100 ? `~${valor}%` : `${valor}%`}</span>
      </div>
      <div class="progresso-trilho" role="progressbar" aria-label={rotulo ?? 'Progresso'}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={valor} aria-valuetext={`${valor}%${estimado ? ' (estimativa)' : ''}`}>
        <div class="progresso-barra" style={{ width: `${valor}%` }} />
      </div>
      {estimado && !compacto && <p class="progresso-nota">Estimativa pelo tempo: o serviço não informa o andamento.</p>}
    </div>
  );
}

/**
 * Progresso estimado enquanto `ativo`: sobe rápido no começo e desacelera, sem passar de 95%
 * antes de terminar de fato. `segundos` é o tempo típico da tarefa.
 */
export function useProgressoEstimado(ativo: boolean, segundos = 30): number {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    if (!ativo) { setPct(0); return; }
    const inicio = Date.now();
    const t = setInterval(() => {
      const s = (Date.now() - inicio) / 1000;
      setPct(95 * (1 - Math.exp(-s / (segundos / 2.5))));
    }, 250);
    return () => clearInterval(t);
  }, [ativo, segundos]);
  return pct;
}
