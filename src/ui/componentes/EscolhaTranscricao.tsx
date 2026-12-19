import { useEffect, useState } from 'preact/hooks';
import { modeloBaixado, suporteLocal } from '../../ai/local/local';
import { MODELOS } from '../../ai/local/modelos';
import type { Config, ModeloLocal, OpcaoTranscricao } from '../../domain/types';

const ROTULO: Record<OpcaoTranscricao, string> = {
  gemini: 'Gemini — identifica quem fala',
  groq: 'Groq — rápido, não identifica quem fala',
  local: 'Neste computador — grátis, não identifica quem fala',
};

/** Texto de orientação quando falta a chave da opção; undefined se a opção pode ser usada. */
export function faltaChave(o: OpcaoTranscricao, cfg: Config): string | undefined {
  if (o === 'gemini' && !cfg.geminiKey) return 'Configure a chave do Gemini em Configuração.';
  if (o === 'groq' && !cfg.groqKey) return 'Configure a chave da Groq em Configuração.';
  return undefined;
}

export function EscolhaTranscricao({ cfg, valor, aoMudar, rotulo = 'Como transcrever' }: {
  cfg: Config; valor: OpcaoTranscricao; aoMudar(o: OpcaoTranscricao): void; rotulo?: string;
}) {
  const [comLocal, setComLocal] = useState(false);
  useEffect(() => {
    let vivo = true;
    void suporteLocal().then((s) => {
      if (!vivo) return;
      setComLocal(s.ok);
      if (!s.ok && valor === 'local') aoMudar('gemini');
    }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  const opcoes: OpcaoTranscricao[] = comLocal ? ['gemini', 'groq', 'local'] : ['gemini', 'groq'];
  const dica = faltaChave(valor, cfg);
  return (
    <fieldset>
      <legend>{rotulo}</legend>
      {opcoes.map((o) => (
        <label class="marcar" key={o}>
          <input type="radio" name="opcao-transcricao" value={o} checked={valor === o} onChange={() => aoMudar(o)} />
          {ROTULO[o]}
        </label>
      ))}
      {dica && <p class="dica">{dica}</p>}
    </fieldset>
  );
}

/**
 * Para "Neste computador" sem o modelo no cache, pede confirmação mostrando o tamanho do download.
 * `autorizado`: o modelo cujo download o usuário acabou de aceitar (a fila só baixa com essa autorização).
 */
export async function confirmarDownload(opcao: OpcaoTranscricao, cfg: Config): Promise<{ ok: boolean; autorizado?: ModeloLocal }> {
  if (opcao !== 'local') return { ok: true };
  const m = cfg.modeloLocal ?? 'turbo-leve';
  if (await modeloBaixado(m)) return { ok: true };
  const { nome, tamanho } = MODELOS[m];
  const ok = window.confirm(`A transcrição neste computador vai baixar o modelo ${nome} (${tamanho}) uma única vez. Continuar?`);
  return ok ? { ok, autorizado: m } : { ok };
}

/** Pede a confirmação do download (se preciso) e chama a ação da fila com a autorização, se houver. */
export async function comConfirmacao(opcao: OpcaoTranscricao, cfg: Config, acao: (autorizado?: ModeloLocal) => Promise<void>): Promise<boolean> {
  const c = await confirmarDownload(opcao, cfg);
  if (!c.ok) return false;
  await (c.autorizado ? acao(c.autorizado) : acao());
  return true;
}
