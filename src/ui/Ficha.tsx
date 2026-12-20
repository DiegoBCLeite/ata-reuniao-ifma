import { useEffect, useState } from 'preact/hooks';
import type { Ficha as FichaT, Grupo, Pessoa, Reuniao } from '../domain/types';
import { listarGrupos, obterConfig, salvarGrupo, salvarReuniao } from '../storage/db';
import { AreaTexto, Campo } from './componentes/Campo';
import { CampoPessoa, ListaConvocados, ListaPauta } from './componentes/Pessoa';
import { ListaResultado, ListaSemRecurso } from './componentes/Conselho';
import { PAUTA_CONSELHO, conselhoVazio, ehConselho, limparConselho } from '../ata/conselho';
import { navegar } from './router';

const vazia = (): Pessoa => ({ nome: '', funcao: '' });
const hoje = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function fichaInicial(): FichaT {
  return {
    setor: '', sigla: '', identificacao: { tipo: 'ata', numero: '' }, modalidade: 'presencial', local: '',
    data: hoje(), motivo: '', presidente: vazia(), secretario: vazia(),
    convocados: [vazia(), vazia()], pauta: [''], nomesCitaveis: [],
    opcoes: { incluirAusencias: true, discussaoEncaminhamentosJuntos: false },
  };
}

export function validarFicha(f: FichaT): string[] {
  const erros: string[] = [];
  if (!f.motivo.trim()) erros.push('Informe o motivo da reunião');
  if (f.pauta.filter((p) => p.trim()).length < 1) erros.push('Informe ao menos um item de pauta');
  if (f.convocados.filter((c) => c.nome.trim()).length < 2) erros.push('Informe ao menos dois convocados');
  if (!f.secretario?.nome?.trim()) erros.push('Informe o nome do(a) secretário(a)');
  return erros;
}

export function Ficha() {
  const [f, setF] = useState<FichaT>(fichaInicial());
  const [citaveis, setCitaveis] = useState('');
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [erros, setErros] = useState<string[]>([]);
  const [nomeGrupo, setNomeGrupo] = useState('');
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    void listarGrupos().then(setGrupos);
    void obterConfig().then((c) => {
      const p = c.padroes;
      setF((a) => ({
        ...a,
        setor: a.setor || p.setor || '',
        sigla: a.sigla || p.sigla || '',
        local: a.local || p.local || '',
        secretario: a.secretario.nome || a.secretario.funcao ? a.secretario : (p.secretario ?? a.secretario),
      }));
    });
  }, []);

  const mudar = (p: Partial<FichaT>) => setF((a) => ({ ...a, ...p }));

  const usarGrupo = (id: string) => {
    const g = grupos.find((x) => x.id === id);
    if (!g) return;
    const b = g.base;
    setF((a) => ({
      ...a,
      setor: b.setor ?? a.setor, sigla: b.sigla ?? a.sigla, local: b.local ?? a.local,
      presidente: b.presidente ?? a.presidente, secretario: b.secretario ?? a.secretario,
      convocados: b.convocados ? b.convocados.map((c) => ({ ...c })) : a.convocados,
      modalidade: b.modalidade ?? a.modalidade,
      motivo: b.motivo ?? a.motivo,
      pauta: b.pauta?.length ? [...b.pauta] : a.pauta,
      opcoes: b.opcoes ? { ...b.opcoes } : a.opcoes,
      tipoReuniao: b.tipoReuniao ?? a.tipoReuniao,
      conselho: b.tipoReuniao === 'conselho-classe' && !a.conselho ? conselhoVazio() : a.conselho,
    }));
    if (b.nomesCitaveis?.length) setCitaveis(b.nomesCitaveis.join('\n'));
  };

  const salvarComoGrupo = async () => {
    if (!nomeGrupo.trim()) { setAviso('Dê um nome ao grupo'); return; }
    const g: Grupo = {
      id: crypto.randomUUID(), nome: nomeGrupo.trim(),
      base: {
        setor: f.setor, sigla: f.sigla, local: f.local, presidente: f.presidente, secretario: f.secretario,
        convocados: f.convocados.filter((c) => c.nome.trim()),
        modalidade: f.modalidade, motivo: f.motivo, opcoes: { ...f.opcoes },
        pauta: f.pauta.map((p) => p.trim()).filter(Boolean),
        nomesCitaveis: citaveis.split('\n').map((n) => n.trim()).filter(Boolean),
        tipoReuniao: f.tipoReuniao ?? 'geral',
      },
    };
    await salvarGrupo(g);
    setGrupos([...grupos, g]);
    setNomeGrupo('');
    setAviso(`Grupo "${g.nome}" salvo.`);
  };

  const salvarEIr = async () => {
    const ficha: FichaT = {
      ...f,
      convocados: f.convocados.filter((c) => c.nome.trim()),
      pauta: f.pauta.map((p) => p.trim()).filter(Boolean),
      nomesCitaveis: citaveis.split('\n').map((n) => n.trim()).filter(Boolean),
      conselho: ehConselho(f) ? limparConselho(f.conselho ?? conselhoVazio()) : undefined,
    };
    if (!ficha.conselho) delete ficha.conselho;
    const e = validarFicha(ficha);
    setErros(e);
    if (e.length) return;
    const r: Reuniao = {
      id: crypto.randomUUID(), criadaEm: Date.now(), estado: 'ficha', ficha,
      presentes: [], ausentes: [], marcacoes: [], duracaoSeg: 0,
    };
    await salvarReuniao(r);
    navegar(`/reuniao/${r.id}/gravar`);
  };

  const sel = (e: Event) => (e.currentTarget as HTMLSelectElement).value;

  const mudarTipo = (tipo: NonNullable<FichaT['tipoReuniao']>) => setF((a) => ({
    ...a,
    tipoReuniao: tipo,
    conselho: tipo === 'conselho-classe' ? (a.conselho ?? conselhoVazio()) : a.conselho,
    // pauta ainda vazia: começa pela pauta-modelo do conselho
    pauta: tipo === 'conselho-classe' && !a.pauta.some((p) => p.trim()) ? [...PAUTA_CONSELHO] : a.pauta,
  }));
  const conselho = f.conselho ?? conselhoVazio();
  const chk = (e: Event) => (e.currentTarget as HTMLInputElement).checked;

  return (
    <main>
      <h1>Nova reunião</h1>
      {grupos.length > 0 && (
        <label class="campo"><span>Usar grupo</span>
          <select value="" onChange={(e) => usarGrupo(sel(e))}>
            <option value="">Escolha um grupo…</option>
            {grupos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
        </label>
      )}
      <label class="campo"><span>Modelo de ata</span>
        <select value={f.tipoReuniao ?? 'geral'} onChange={(e) => mudarTipo(sel(e) as NonNullable<FichaT['tipoReuniao']>)}>
          <option value="geral">Reunião geral</option>
          <option value="conselho-classe">Conselho de Classe Deliberativo</option>
        </select>
      </label>
      <Campo rotulo="Setor" valor={f.setor} aoMudar={(v) => mudar({ setor: v })} />
      <Campo rotulo="Sigla" valor={f.sigla} aoMudar={(v) => mudar({ sigla: v })} />
      <label class="campo"><span>Identificação</span>
        <select value={f.identificacao.tipo}
          onChange={(e) => mudar({ identificacao: { ...f.identificacao, tipo: sel(e) as 'ata' | 'documento' } })}>
          <option value="ata">Ata Nº</option>
          <option value="documento">Documento</option>
        </select>
      </label>
      <Campo rotulo="Número (ex.: 6/2026 ou 13885)" valor={f.identificacao.numero}
        aoMudar={(v) => mudar({ identificacao: { ...f.identificacao, numero: v } })} />
      <label class="campo"><span>Tipo de reunião</span>
        <select value={f.modalidade} onChange={(e) => mudar({ modalidade: sel(e) as FichaT['modalidade'] })}>
          <option value="presencial">Presencial</option>
          <option value="webconferencia">Webconferência</option>
        </select>
      </label>
      {f.modalidade === 'webconferencia' && (
        <Campo rotulo="Link da webconferência" valor={f.link ?? ''} aoMudar={(v) => mudar({ link: v })} />
      )}
      <Campo rotulo="Local" valor={f.local} aoMudar={(v) => mudar({ local: v })} />
      <Campo rotulo="Data" tipo="date" valor={f.data} aoMudar={(v) => mudar({ data: v })} />
      <AreaTexto rotulo="Motivo da reunião" valor={f.motivo} aoMudar={(v) => mudar({ motivo: v })} linhas={3} />
      <CampoPessoa titulo="Presidente" pessoa={f.presidente} aoMudar={(p) => mudar({ presidente: p })} />
      <CampoPessoa titulo="Secretário(a)" pessoa={f.secretario} aoMudar={(p) => mudar({ secretario: p })} />
      <ListaConvocados lista={f.convocados} aoMudar={(l) => mudar({ convocados: l })} />
      <ListaPauta itens={f.pauta} aoMudar={(l) => mudar({ pauta: l })} />
      {ehConselho(f) && (
        <>
          <ListaSemRecurso lista={conselho.semRecurso} aoMudar={(l) => mudar({ conselho: { ...conselho, semRecurso: l } })} />
          <ListaResultado lista={conselho.resultado} aoMudar={(l) => mudar({ conselho: { ...conselho, resultado: l } })} />
        </>
      )}
      <AreaTexto rotulo="Nomes que podem ser citados (um por linha, opcional)" valor={citaveis} aoMudar={setCitaveis} linhas={4} />
      <label class="marcar">
        <input type="checkbox" checked={f.opcoes.incluirAusencias}
          onChange={(e) => mudar({ opcoes: { ...f.opcoes, incluirAusencias: chk(e) } })} />
        Incluir registro de ausência
      </label>
      <label class="marcar">
        <input type="checkbox" checked={f.opcoes.discussaoEncaminhamentosJuntos}
          onChange={(e) => mudar({ opcoes: { ...f.opcoes, discussaoEncaminhamentosJuntos: chk(e) } })} />
        Discussão e encaminhamentos juntos
      </label>

      <fieldset>
        <legend>Grupo</legend>
        <Campo rotulo="Nome do grupo" valor={nomeGrupo} aoMudar={setNomeGrupo} />
        <button type="button" class="secundario" onClick={salvarComoGrupo}>Salvar como grupo</button>
        {aviso && <p role="status" class="ok">{aviso}</p>}
      </fieldset>

      {erros.length > 0 && (
        <ul class="erros" role="alert">{erros.map((e) => <li key={e}>{e}</li>)}</ul>
      )}
      <button type="button" class="primario" onClick={salvarEIr}>Salvar e ir para gravação</button>
      <p><a href="#/">Voltar</a></p>
    </main>
  );
}
