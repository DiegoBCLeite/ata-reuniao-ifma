import { useEffect, useRef, useState } from 'preact/hooks';
import { redigirAta } from '../ai/redigir';
import { montarAtaHtml, montarAtaTexto } from '../ata/montarAta';
import type { Config, OpcaoAta, Reuniao } from '../domain/types';
import { copiarParaSuap } from '../export/clipboard';
import { gerarDocx } from '../export/docx';
import { obterConfig, obterReuniao, salvarReuniao } from '../storage/db';
import { EditorAta, type ManipuladorEditor } from './componentes/EditorAta';
import { EscolhaAta, ataPadrao } from './componentes/EscolhaAta';
import { ErroIA, textoErroIA } from './componentes/ErroIA';
import { Progresso, useProgressoEstimado } from './componentes/Progresso';
import { useTocadorTrecho } from './componentes/TocadorTrecho';
import { DadosReuniao, type AlteracaoDados } from './DadosReuniao';
import { NaoRegistradasLista } from './NaoRegistradasLista';
import { navegar, substituir } from './router';
import { CONFIRMA_DESCARTE, htmlParaTexto, moverParaAta, nomeArquivoDocx } from './resultadoUtil';

type Fase =
  | { tipo: 'carregando' } | { tipo: 'inexistente' } | { tipo: 'semTranscricao' } | { tipo: 'semChave' }
  | { tipo: 'escolher'; cfg: Config } | { tipo: 'redigindo' } | { tipo: 'erro'; erro: unknown } | { tipo: 'pronta' };
type Aviso = { tipo: 'ok' | 'erro'; texto: string; detalhe?: string };

const mensagemDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Resultado({ id }: { id: string }) {
  const [fase, setFase] = useState<Fase>({ tipo: 'carregando' });
  const [reuniao, setReuniao] = useState<Reuniao>();
  const [aba, setAba] = useState<'ata' | 'nao'>('ata');
  const [opcaoAta, setOpcaoAta] = useState<OpcaoAta>('gemini');
  const [aviso, setAviso] = useState<Aviso>();
  const [versao, setVersao] = useState(0);
  const [regerando, setRegerando] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const atual = useRef<Reuniao | undefined>(undefined);
  const editor = useRef<ManipuladorEditor | undefined>(undefined);
  const regerandoRef = useRef(false);
  // o Gemini não informa o andamento da redação: estimativa pelo tempo típico
  const pctRedacao = useProgressoEstimado(fase.tipo === 'redigindo' || regerando, 40);
  const vivo = useRef(true);
  const tocar = useTocadorTrecho(id);
  useEffect(() => () => { vivo.current = false; }, []);

  useEffect(() => {
    let cancelado = false;
    const mudar = (f: Fase) => { if (!cancelado && vivo.current) setFase(f); };
    void (async () => {
      const r = await obterReuniao(id);
      if (!r) return mudar({ tipo: 'inexistente' });
      atual.current = r;
      if (r.rascunho) { setReuniao(r); return mudar({ tipo: 'pronta' }); }
      if (!r.transcricao) return mudar({ tipo: 'semTranscricao' });
      // a redação gasta cota: só começa com a escolha do usuário
      if (r.opcaoAta === 'assistente') return substituir(`/reuniao/${id}/planob`);
      const cfg = await obterConfig();
      if (!r.opcaoAta) {
        setOpcaoAta(ataPadrao(cfg));
        return mudar({ tipo: 'escolher', cfg });
      }
      if (!cfg.geminiKey) return mudar({ tipo: 'semChave' });
      mudar({ tipo: 'redigindo' });
      try {
        const rascunho = await redigirAta(r, cfg);
        const salva: Reuniao = { ...r, rascunho, estado: 'redigida' };
        await salvarReuniao(salva);
        if (cancelado || !vivo.current) return;
        atual.current = salva;
        setReuniao(salva);
        mudar({ tipo: 'pronta' });
      } catch (e) {
        mudar({ tipo: 'erro', erro: e });
      }
    })();
    return () => { cancelado = true; };
  }, [id, tentativa]);

  /** Grava a reunião e a mostra na tela; falha ao gravar vira aviso (o texto segue na tela). */
  const aplicar = (r: Reuniao) => {
    atual.current = r;
    setReuniao(r);
    salvarReuniao(r).catch(() => {
      if (vivo.current) setAviso({ tipo: 'erro', texto: 'A edição não foi salva no aparelho — copie o texto da ata por segurança.' });
    });
  };
  /** Reunião mais recente, já com a edição do editor que ainda esperava o debounce. */
  const lerAtual = (): Reuniao => { editor.current?.descarregar(); return atual.current!; };
  /** Pede confirmação quando há edição manual a descartar. */
  const podeDescartar = (r: Reuniao) => !r.ataHtmlEditada || window.confirm(CONFIRMA_DESCARTE);

  const salvarEdicao = (html: string) => {
    if (regerandoRef.current || !atual.current) return;
    aplicar({ ...atual.current, ataHtmlEditada: html });
  };

  const htmlAtual = (): string => {
    const r = lerAtual();
    return r.ataHtmlEditada ?? montarAtaHtml(r, r.rascunho!);
  };
  const textoAtual = (): string => {
    const r = lerAtual();
    return r.ataHtmlEditada ? htmlParaTexto(r.ataHtmlEditada) : montarAtaTexto(r, r.rascunho!);
  };

  const copiarSuap = async () => {
    try {
      const como = await copiarParaSuap(htmlAtual(), textoAtual());
      setAviso(como === 'html'
        ? { tipo: 'ok', texto: 'Ata copiada. Cole no SUAP com Ctrl+V.' }
        : { tipo: 'ok', texto: 'Este navegador copiou só o texto, sem tabelas nem negrito. Use o botão Baixar DOCX se precisar da formatação.' });
    } catch {
      setAviso({ tipo: 'erro', texto: 'Não consegui copiar. Permita o acesso à área de transferência e tente de novo.' });
    }
  };
  const copiarTexto = async () => {
    try {
      await navigator.clipboard.writeText(textoAtual());
      setAviso({ tipo: 'ok', texto: 'Texto copiado.' });
    } catch {
      setAviso({ tipo: 'erro', texto: 'Não consegui copiar. Permita o acesso à área de transferência e tente de novo.' });
    }
  };
  const baixarDocx = async () => {
    try {
      const blob = await gerarDocx(htmlAtual());
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nomeArquivoDocx(atual.current!);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setAviso({ tipo: 'ok', texto: 'Arquivo DOCX gerado.' });
    } catch (e) {
      setAviso({ tipo: 'erro', texto: 'Não consegui gerar o DOCX.', detalhe: mensagemDe(e) });
    }
  };

  const regenerar = async () => {
    const r = lerAtual();
    if (!podeDescartar(r)) return;
    regerandoRef.current = true;
    editor.current?.setEditavel(false);
    setRegerando(true);
    setAviso(undefined);
    try {
      const cfg = await obterConfig();
      const rascunho = await redigirAta(r, cfg);
      // parte da reunião mais recente (nada muda durante a regeração; a edição manual é descartada)
      const { ataHtmlEditada: _descartada, falantesAlterados: _avisado, ...resto } = atual.current ?? r;
      editor.current?.cancelar(); // a limpeza do editor antigo não pode regravar o HTML velho
      aplicar({ ...resto, rascunho, estado: 'redigida' });
      setVersao((v) => v + 1);
    } catch (e) {
      editor.current?.setEditavel(true);
      setAviso({ tipo: 'erro', texto: textoErroIA(e), detalhe: mensagemDe(e) });
    } finally {
      regerandoRef.current = false;
      if (vivo.current) setRegerando(false);
    }
  };

  const aplicarDados = (a: AlteracaoDados) => {
    if (regerandoRef.current) return;
    const r = lerAtual();
    if (!podeDescartar(r)) return;
    const { ataHtmlEditada: _descartada, ...resto } = r;
    aplicar({
      ...resto,
      presentes: a.presentes.filter((p) => p.nome.trim()),
      ausentes: a.ausentes.filter((x) => x.pessoa.nome.trim()),
      ficha: { ...r.ficha, horaInicio: a.horaInicio, horaFim: a.horaFim, ...(a.conselho ? { conselho: a.conselho } : {}) },
    });
    setVersao((v) => v + 1);
  };

  const moverFala = (idx: number) => {
    if (regerandoRef.current) return;
    const r = lerAtual();
    if (!podeDescartar(r)) return;
    aplicar(moverParaAta(r, idx));
    setVersao((v) => v + 1);
  };

  if (fase.tipo === 'carregando') return <p>Carregando…</p>;
  if (fase.tipo === 'inexistente') return <main><h1>Reunião não encontrada</h1><a href="#/">Voltar ao início</a></main>;
  if (fase.tipo === 'semTranscricao') {
    return <main><h1>Resultado</h1><p>Esta reunião ainda não foi processada.</p><a href={`#/reuniao/${id}/processar`}>Processar a reunião</a></main>;
  }
  const irPlanoB = () => navegar(`/reuniao/${id}/planob`);
  if (fase.tipo === 'escolher') {
    const continuar = async () => {
      await salvarReuniao({ ...atual.current!, opcaoAta });
      setTentativa((n) => n + 1);
    };
    return (
      <main>
        <h1>Construir a ata</h1>
        <EscolhaAta cfg={fase.cfg} valor={opcaoAta} aoMudar={setOpcaoAta} />
        <button type="button" class="primario" disabled={opcaoAta === 'gemini' && !fase.cfg.geminiKey}
          onClick={() => void continuar()}>Construir a ata</button>
      </main>
    );
  }
  if (fase.tipo === 'semChave') {
    return <ErroIA titulo="Resultado" semChave textoSemChave="Configure a chave do Gemini para redigir a ata." aoPlanoB={irPlanoB} />;
  }
  if (fase.tipo === 'erro') {
    return <ErroIA titulo="Resultado" erro={fase.erro} aoTentar={() => setTentativa((n) => n + 1)} aoPlanoB={irPlanoB} />;
  }
  if (fase.tipo === 'redigindo' || !reuniao?.rascunho) {
    return (
      <main>
        <h1>Resultado</h1>
        <div class="cartao cartao-progresso" role="status"><Progresso estimado pct={pctRedacao} rotulo="Redigindo a ata…" /></div>
      </main>
    );
  }

  const rascunho = reuniao.rascunho;
  const n = rascunho.naoRegistradas.length;
  return (
    <main>
      <h1>Resultado</h1>
      <div class="abas" role="tablist">
        <button type="button" role="tab" aria-selected={aba === 'ata'} class={aba === 'ata' ? 'primario' : 'secundario'}
          onClick={() => setAba('ata')}>Ata (rascunho)</button>
        <button type="button" role="tab" aria-selected={aba === 'nao'} class={aba === 'nao' ? 'primario' : 'secundario'}
          onClick={() => setAba('nao')}>Falas não registradas ({n})</button>
      </div>
      {aviso && (
        <div class={aviso.tipo === 'ok' ? 'banner banner-verde' : 'banner'} role={aviso.tipo === 'ok' ? 'status' : 'alert'}>
          <p>{aviso.texto}</p>
          {aviso.detalhe && <p class="dica">{aviso.detalhe}</p>}
        </div>
      )}

      {reuniao.falantesAlterados && (
        <div class="banner" role="alert">
          <p>Nomes alterados — regenere a ata.</p>
          <button type="button" class="primario" disabled={regerando} onClick={regenerar}>Regenerar</button>
        </div>
      )}

      {aba === 'ata' ? (
        <section>
          {reuniao.transcricao?.origem === 'gemini' && (
            <p><a href={`#/reuniao/${id}/processar`}>Corrigir falantes</a></p>
          )}
          <DadosReuniao reuniao={reuniao} aoAplicar={aplicarDados} desabilitado={regerando} />
          <div class="acoes">
            <button type="button" class="primario" onClick={copiarSuap}>Copiar para o SUAP</button>
            <button type="button" class="secundario" onClick={baixarDocx}>Baixar DOCX</button>
            <button type="button" class="secundario" onClick={copiarTexto}>Copiar texto</button>
            <button type="button" class="secundario" disabled={regerando} onClick={regenerar}>Regenerar ata</button>
            <button type="button" class="secundario" disabled={regerando} onClick={irPlanoB}>Refazer em outro assistente</button>
          </div>
          {regerando && <div class="cartao cartao-progresso" role="status"><Progresso estimado pct={pctRedacao} rotulo="Redigindo a ata…" /></div>}
          <EditorAta key={versao} html={reuniao.ataHtmlEditada ?? montarAtaHtml(reuniao, rascunho)}
            aoMudar={salvarEdicao} aoPronto={(m) => { editor.current = m; }} />
        </section>
      ) : (
        <NaoRegistradasLista lista={rascunho.naoRegistradas} tocar={tocar} aoMover={moverFala} desabilitado={regerando} />
      )}
    </main>
  );
}
