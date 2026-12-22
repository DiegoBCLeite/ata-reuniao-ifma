import type { Config, OpcaoAta } from '../../domain/types';

/** Sem a chave do Gemini, a única opção que funciona é a de copiar e colar. */
export const ataPadrao = (cfg: Config): OpcaoAta => (cfg.geminiKey ? 'gemini' : 'assistente');

export function EscolhaAta({ cfg, valor, aoMudar }: { cfg: Config; valor: OpcaoAta; aoMudar(o: OpcaoAta): void }) {
  const opcoes: [OpcaoAta, string, string][] = [
    ['gemini', 'Pelo app — redação automática', 'Usa a cota gratuita da sua chave do Gemini.'],
    ['assistente', 'Por outro assistente — copiar e colar', 'Claude, ChatGPT ou Gemini no navegador. Não usa a cota da sua chave.'],
  ];
  return (
    <fieldset>
      <legend>Como construir a ata</legend>
      {opcoes.map(([o, rotulo, dica]) => (
        <label class="marcar" key={o}>
          <input type="radio" name="opcao-ata" value={o} checked={valor === o} onChange={() => aoMudar(o)} />
          <span>{rotulo}<br /><small class="dica">{dica}</small></span>
        </label>
      ))}
      {valor === 'gemini' && !cfg.geminiKey && <p class="dica">Configure a chave do Gemini em Configuração.</p>}
    </fieldset>
  );
}
