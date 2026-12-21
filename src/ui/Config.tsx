import { useEffect, useState } from 'preact/hooks';
import { suporteLocal } from '../ai/local/local';
import { MODELOS } from '../ai/local/modelos';
import type { Config as ConfigT, ModeloLocal } from '../domain/types';
import { obterConfig, salvarConfig } from '../storage/db';
import { Campo } from './componentes/Campo';
import { CampoSecreto } from './componentes/CampoSecreto';
import { EscolhaTranscricao } from './componentes/EscolhaTranscricao';
import { SecaoSync } from './componentes/Sincronizacao';
import { TutorialGemini } from './componentes/TutorialGemini';

export function Config() {
  const [cfg, setCfg] = useState<ConfigT | undefined>();
  const [salvo, setSalvo] = useState(false);
  const [suporte, setSuporte] = useState<{ ok: boolean; placa?: string; motivo?: string } | undefined>();
  useEffect(() => { void obterConfig().then(setCfg); }, []);
  useEffect(() => { void suporteLocal().then(setSuporte).catch(() => setSuporte({ ok: false, motivo: 'erro ao consultar a placa de vídeo' })); }, []);
  if (!cfg) return <p>Carregando…</p>;
  const mudar = (p: Partial<ConfigT>) => { setSalvo(false); setCfg({ ...cfg, ...p }); };
  const padrao = (p: Partial<ConfigT['padroes']>) => mudar({ padroes: { ...cfg.padroes, ...p } });
  const sec = cfg.padroes.secretario ?? { nome: '', funcao: '' };

  const salvar = async () => { await salvarConfig(cfg); setSalvo(true); };

  return (
    <main>
      <h1>Configuração</h1>
      <p class="dica">As chaves ficam salvas só neste aparelho.</p>
      <TutorialGemini aberto={!cfg.geminiKey} />
      <CampoSecreto rotulo="Chave do Gemini" valor={cfg.geminiKey ?? ''} aoMudar={(v) => mudar({ geminiKey: v })} />
      <CampoSecreto rotulo="Chave da Groq" valor={cfg.groqKey ?? ''} aoMudar={(v) => mudar({ groqKey: v })} />
      <h2>Transcrição</h2>
      <p class="dica">Estas opções valem só para este aparelho.</p>
      <EscolhaTranscricao rotulo="Transcrição padrão" cfg={cfg} valor={cfg.transcricaoPadrao ?? 'gemini'}
        aoMudar={(o) => mudar({ transcricaoPadrao: o })} />
      {suporte?.ok && (
        <label class="campo"><span>Modelo deste computador</span>
          <select aria-label="Modelo deste computador" value={cfg.modeloLocal ?? 'turbo-leve'}
            onChange={(e) => mudar({ modeloLocal: (e.currentTarget as HTMLSelectElement).value as ModeloLocal })}>
            <option value="turbo-leve">{MODELOS['turbo-leve'].nome} — {MODELOS['turbo-leve'].tamanho}</option>
            <option value="turbo">{MODELOS.turbo.nome} — {MODELOS.turbo.tamanho}, mais preciso</option>
          </select>
        </label>
      )}
      {suporte && (suporte.ok
        ? <p class="dica">Placa de vídeo em uso: {suporte.placa ?? 'não informada pelo navegador'}</p>
        : <p class="dica">Este navegador não permite a transcrição neste computador ({suporte.motivo}).</p>)}
      <h2>Modelos</h2>
      <Campo rotulo="Modelo de transcrição (Gemini)" valor={cfg.modeloTranscricao} aoMudar={(v) => mudar({ modeloTranscricao: v })} />
      <Campo rotulo="Modelo de redação (Gemini)" valor={cfg.modeloRedacao} aoMudar={(v) => mudar({ modeloRedacao: v })} />
      <Campo rotulo="Modelo Whisper (Groq)" valor={cfg.modeloWhisper} aoMudar={(v) => mudar({ modeloWhisper: v })} />
      <h2>Padrões da ficha</h2>
      <Campo rotulo="Setor" valor={cfg.padroes.setor ?? ''} aoMudar={(v) => padrao({ setor: v })} />
      <Campo rotulo="Sigla" valor={cfg.padroes.sigla ?? ''} aoMudar={(v) => padrao({ sigla: v })} />
      <Campo rotulo="Local" valor={cfg.padroes.local ?? ''} aoMudar={(v) => padrao({ local: v })} />
      <Campo rotulo="Secretário(a) - nome" valor={sec.nome} aoMudar={(v) => padrao({ secretario: { ...sec, nome: v } })} />
      <Campo rotulo="Secretário(a) - função" valor={sec.funcao} aoMudar={(v) => padrao({ secretario: { ...sec, funcao: v } })} />
      <button type="button" class="primario" onClick={salvar}>Salvar configuração</button>
      {salvo && <p role="status" class="ok">Configuração salva.</p>}
      <SecaoSync clientId={cfg.googleClientId ?? ''} aoMudarClientId={(v) => mudar({ googleClientId: v.trim() })} aoSalvar={salvar} />
      <p><a href="#/">Voltar</a></p>
    </main>
  );
}
