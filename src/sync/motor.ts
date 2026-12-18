import type { Config, Exclusao, Grupo, Reuniao } from '../domain/types';
import {
  apagarEstadoSync, excluirAudio, excluirGrupo, excluirReuniao, gravarSegmentoAudio, listarExclusoes, listarGrupos,
  listarReunioes, marcarReuniaoEnviada, obterConfig, obterEstadosSync, obterReuniao, obterSegmentosAudio,
  registrarExclusoes, removerExclusao, salvarConfig, salvarEstadoSync, salvarGrupo, salvarReuniao,
  salvarReuniaoRemotaSeIgual, segmentosDeAudio,
} from '../storage/db';
import { ErroAutenticacao, type ArquivoDrive, type Drive } from './drive';

export type Aviso = {
  reuniaoId: string; titulo: string; ficou: 'deste aparelho' | 'do outro aparelho'; em: number;
  /** Arquivo no Drive com a versão que perdeu, para recuperar como reunião nova. */
  copiaId?: string;
};
export type Decisao = 'nada' | 'enviar' | 'baixar' | 'conflito-local' | 'conflito-remoto';
export type Resultado = {
  avisos: Aviso[];
  /** Falhas em itens isolados (o resto sincronizou). */
  erros: string[];
  /** Algo mudou aqui durante a rodada: vale rodar de novo em seguida. */
  pendente: boolean;
};

const JSON_MIME = 'application/json';
const EXCLUIDOS = 'excluidos.json';
const GRUPOS = 'grupos.json';
const PADROES = 'padroes.json';
const nomeReuniao = (id: string) => `reuniao-${id}.json`;
const nomeAudio = (id: string, segmento: number) => `audio-${id}-${segmento}.webm`;
const RE_REUNIAO = /^reuniao-(.+)\.json$/;
const RE_AUDIO = /^audio-(.+)-(\d+)\.webm$/;
const emGravacao = (r?: Reuniao) => r?.estado === 'gravando' || r?.estado === 'pausada';
const chaveExclusao = (e: Pick<Exclusao, 'tipo' | 'id'>) => `${e.tipo}:${e.id}`;

/**
 * Decide o que fazer com um item a partir das versões local (L), remota (R) e da última sincronização (B).
 * Ausente = undefined. Sem B e com L ≠ R, os dois lados mudaram sem que se saiba quem veio antes: conflito.
 */
export function decidir(L: number | undefined, R: number | undefined, B: number | undefined): Decisao {
  if (L === undefined && R === undefined) return 'nada';
  if (R === undefined) return 'enviar';
  if (L === undefined) return 'baixar';
  if (L === R) return 'nada';
  const mudouAqui = B === undefined || L !== B;
  const mudouLa = B === undefined || R !== B;
  if (mudouAqui && !mudouLa) return 'enviar';
  if (mudouLa && !mudouAqui) return 'baixar';
  return L > R ? 'conflito-local' : 'conflito-remoto';
}

/** Reunião como vai para o Drive: sem o estado interno da transcrição em andamento nem as marcas da sincronização. */
function paraEnvio(r: Reuniao): string {
  const { transcricaoParcial: _p, origemRemota: _o, sobrescreveuRemota: _s, ...resto } = r;
  return JSON.stringify(resto);
}

type Contexto = {
  drive: Drive;
  remotos: Map<string, ArquivoDrive>;
  progresso: (texto: string) => void;
  avisos: Aviso[];
  erros: string[];
  pendente: boolean;
};

async function tentar(c: Contexto, rotulo: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ErroAutenticacao) throw e;
    c.erros.push(`${rotulo}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function enviarJson(c: Contexto, nome: string, texto: string, versao: number): Promise<ArquivoDrive> {
  const a = await c.drive.enviar(nome, texto, JSON_MIME, versao, c.remotos.get(nome)?.id);
  c.remotos.set(nome, a);
  return a;
}

async function apagarRemoto(c: Contexto, nome: string) {
  const a = c.remotos.get(nome);
  if (!a) return;
  await c.drive.apagar(a.id);
  c.remotos.delete(nome);
}

/**
 * Uma exclusão só vale para o que é mais antigo que ela. Reunião gravando aqui, reimportada ou editada
 * depois da exclusão (aqui ou lá) desfaz a exclusão.
 */
async function exclusaoSuperada(c: Contexto, e: Exclusao): Promise<boolean> {
  if (e.tipo === 'grupo') return false;
  const local = await obterReuniao(e.id);
  if (emGravacao(local)) return true;
  if (e.tipo === 'reuniao') {
    const remota = c.remotos.get(nomeReuniao(e.id));
    return (local?.atualizadaEm ?? 0) > e.em || (remota?.versao ?? 0) > e.em;
  }
  // áudio: só volta se há áudio aqui de novo (reimportado) numa reunião alterada depois da exclusão
  return (local?.atualizadaEm ?? 0) > e.em && (await segmentosDeAudio(e.id)).length > 0;
}

/** Une as exclusões dos dois lados e as aplica nos dois. Devolve o conjunto "tipo:id" excluído. */
async function sincronizarExclusoes(c: Contexto): Promise<Set<string>> {
  const remoto = c.remotos.get(EXCLUIDOS);
  const remotas: Exclusao[] = remoto ? JSON.parse(await c.drive.baixarTexto(remoto.id)) : [];
  const todas = new Map<string, Exclusao>();
  for (const e of [...remotas, ...(await listarExclusoes())]) {
    const atual = todas.get(chaveExclusao(e));
    if (!atual || e.em > atual.em) todas.set(chaveExclusao(e), e);
  }
  const validas: Exclusao[] = [];
  for (const e of todas.values()) {
    if (await exclusaoSuperada(c, e)) await removerExclusao(e.tipo, e.id);
    else validas.push(e);
  }
  validas.sort((a, b) => chaveExclusao(a).localeCompare(chaveExclusao(b)));
  await registrarExclusoes(validas);
  const chavesRemotas = remotas.map(chaveExclusao).sort().join('|');
  if (!remoto || chavesRemotas !== validas.map(chaveExclusao).join('|')) {
    await enviarJson(c, EXCLUIDOS, JSON.stringify(validas), Math.max(0, ...validas.map((e) => e.em)));
  }

  const estados = await obterEstadosSync();
  for (const e of validas) {
    if (e.tipo === 'reuniao') {
      if (await obterReuniao(e.id)) await excluirReuniao(e.id, { remota: true });
      await apagarRemoto(c, nomeReuniao(e.id));
      if (estados.has(nomeReuniao(e.id))) await apagarEstadoSync(nomeReuniao(e.id));
    }
    if (e.tipo === 'reuniao' || e.tipo === 'audio') {
      if (e.tipo === 'audio' && (await segmentosDeAudio(e.id)).length > 0) await excluirAudio(e.id, { remota: true });
      for (const nome of [...c.remotos.keys()]) {
        const m = RE_AUDIO.exec(nome);
        if (m && m[1] === e.id) await apagarRemoto(c, nome);
      }
    }
    if (e.tipo === 'grupo' && (await listarGrupos()).some((g) => g.id === e.id)) await excluirGrupo(e.id, { remota: true });
  }
  return new Set(validas.map(chaveExclusao));
}

async function sincronizarReuniao(c: Contexto, id: string, local: Reuniao | undefined, B: number | undefined) {
  const nome = nomeReuniao(id);
  const remoto = c.remotos.get(nome);
  const L = local ? (local.atualizadaEm ?? 1) : undefined;
  const R = remoto?.versao;
  let decisao = decidir(L, R, B);
  // reunião gravando ou pausada aqui nunca é sobrescrita: a versão de lá vira cópia de conflito
  if (emGravacao(local) && (decisao === 'baixar' || decisao === 'conflito-remoto')) decisao = 'conflito-local';
  // uma tela salvou por cima da versão que veio de lá: a de lá vira cópia, em vez de sumir
  if (decisao === 'enviar' && local?.sobrescreveuRemota && remoto) decisao = 'conflito-local';

  const baixarRemota = async (): Promise<Reuniao> => {
    const r = JSON.parse(await c.drive.baixarTexto(remoto!.id)) as Reuniao;
    return { ...r, atualizadaEm: R, transcricaoParcial: local?.transcricaoParcial };
  };
  const guardarConflito = async (texto: string) =>
    (await c.drive.enviar(`conflito-reuniao-${id}-${Date.now()}.json`, texto, JSON_MIME, 0)).id;
  /** Grava a versão de lá só se nada mudou aqui desde a leitura; senão, deixa para a próxima rodada. */
  const gravarRemota = async (r: Reuniao): Promise<boolean> => {
    const ok = await salvarReuniaoRemotaSeIgual(r, { existe: !!local, atualizadaEm: local?.atualizadaEm });
    if (!ok) c.pendente = true;
    return ok;
  };

  switch (decisao) {
    case 'nada':
      break;
    case 'enviar':
      await enviarJson(c, nome, paraEnvio(local!), L!);
      await marcarReuniaoEnviada(id, local!.atualizadaEm);
      break;
    case 'baixar': {
      const r = await baixarRemota();
      // ainda gravando no outro aparelho: espera terminar, para não parecer gravação interrompida aqui
      if (emGravacao(r)) return;
      if (!(await gravarRemota(r))) return;
      break;
    }
    case 'conflito-local': {
      const copiaId = await guardarConflito(await c.drive.baixarTexto(remoto!.id));
      await enviarJson(c, nome, paraEnvio(local!), L!);
      await marcarReuniaoEnviada(id, local!.atualizadaEm);
      c.avisos.push({ reuniaoId: id, titulo: local!.ficha.motivo, ficou: 'deste aparelho', em: L!, copiaId });
      break;
    }
    case 'conflito-remoto': {
      const r = await baixarRemota();
      if (emGravacao(r)) return;
      const copiaId = await guardarConflito(paraEnvio(local!));
      if (!(await gravarRemota(r))) return;
      c.avisos.push({ reuniaoId: id, titulo: r.ficha.motivo, ficou: 'do outro aparelho', em: R!, copiaId });
      break;
    }
  }
  const final = c.remotos.get(nome);
  if (final) await salvarEstadoSync({ chave: nome, versao: final.versao, arquivoId: final.id });
}

async function sincronizarAudio(c: Contexto, id: string) {
  const reuniao = await obterReuniao(id);
  if (!reuniao) return;
  const locais = await segmentosDeAudio(id);
  const gravando = emGravacao(reuniao);
  const ultimo = Math.max(-1, ...locais.map((s) => s.segmento));
  const fechados = gravando ? locais.filter((s) => s.segmento !== ultimo) : locais;
  const faltamLa = fechados.filter((s) => !c.remotos.has(nomeAudio(id, s.segmento)));
  if (faltamLa.length > 0) {
    const blobs = new Map((await obterSegmentosAudio(id)).map((s) => [s.segmento, s.blob]));
    for (const s of faltamLa) {
      // a gravação pode ter recomeçado durante a rodada: o trecho aberto nunca sobe
      const agora = await obterReuniao(id);
      if (emGravacao(agora)) {
        const aberto = Math.max(-1, ...(await segmentosDeAudio(id)).map((x) => x.segmento));
        if (s.segmento >= aberto) continue;
      }
      c.progresso('Enviando áudio…');
      const nome = nomeAudio(id, s.segmento);
      const a = await c.drive.enviar(nome, blobs.get(s.segmento)!, 'audio/webm', s.fimSeg, undefined,
        { inicio: String(s.inicioSeg), fim: String(s.fimSeg) });
      c.remotos.set(nome, a);
    }
  }
  if (gravando) return;
  const temAqui = new Set(locais.map((s) => s.segmento));
  const remotos = [...c.remotos.values()]
    .map((a) => ({ a, m: RE_AUDIO.exec(a.nome) }))
    .filter(({ m }) => m && m[1] === id && !temAqui.has(Number(m[2])))
    .sort((x, y) => Number(x.m![2]) - Number(y.m![2]));
  for (const { a, m } of remotos) {
    c.progresso('Baixando áudio…');
    await gravarSegmentoAudio(id, Number(m![2]), Number(a.props.inicio) || 0, Number(a.props.fim) || 0, await c.drive.baixarBinario(a.id));
  }
}

async function sincronizarGrupos(c: Contexto, excluidos: Set<string>) {
  const remoto = c.remotos.get(GRUPOS);
  const remotos: Grupo[] = remoto ? JSON.parse(await c.drive.baixarTexto(remoto.id)) : [];
  const locais = await listarGrupos();
  const unidos = new Map<string, Grupo>();
  for (const g of [...remotos, ...locais]) {
    if (excluidos.has(`grupo:${g.id}`)) continue;
    const atual = unidos.get(g.id);
    if (!atual || (g.atualizadoEm ?? 0) > (atual.atualizadoEm ?? 0)) unidos.set(g.id, g);
  }
  const lista = [...unidos.values()].sort((a, b) => a.id.localeCompare(b.id));
  const porIdLocal = new Map(locais.map((g) => [g.id, JSON.stringify(g)]));
  for (const g of lista) if (porIdLocal.get(g.id) !== JSON.stringify(g)) await salvarGrupo(g, { remota: true });
  const texto = JSON.stringify(lista);
  const remotoOrdenado = JSON.stringify([...remotos].sort((a, b) => a.id.localeCompare(b.id)));
  if (texto !== remotoOrdenado && (remoto || lista.length > 0)) {
    await enviarJson(c, GRUPOS, texto, Math.max(0, ...lista.map((g) => g.atualizadoEm ?? 0)));
  }
}

type Padroes = Pick<Config, 'padroes' | 'modeloTranscricao' | 'modeloRedacao' | 'modeloWhisper' | 'padroesAtualizadosEm'>;

async function sincronizarPadroes(c: Contexto) {
  const remoto = c.remotos.get(PADROES);
  const cfg = await obterConfig();
  const L = cfg.padroesAtualizadosEm ?? 0;
  const R = remoto ? remoto.versao : -1;
  if (R > L) {
    const p = JSON.parse(await c.drive.baixarTexto(remoto!.id)) as Padroes;
    await salvarConfig({
      ...cfg,
      padroes: p.padroes ?? {},
      modeloTranscricao: p.modeloTranscricao ?? cfg.modeloTranscricao,
      modeloRedacao: p.modeloRedacao ?? cfg.modeloRedacao,
      modeloWhisper: p.modeloWhisper ?? cfg.modeloWhisper,
      padroesAtualizadosEm: R,
    }, { remota: true });
  } else if (L > R) {
    const p: Padroes = {
      padroes: cfg.padroes, modeloTranscricao: cfg.modeloTranscricao, modeloRedacao: cfg.modeloRedacao,
      modeloWhisper: cfg.modeloWhisper, padroesAtualizadosEm: L,
    };
    await enviarJson(c, PADROES, JSON.stringify(p), L);
  }
}

/**
 * Sincroniza tudo com a pasta do app no Drive. Um item com defeito não impede os outros (vai para `erros`);
 * login recusado e falha nas exclusões interrompem a rodada. Os dados locais nunca são apagados por uma falha.
 */
export async function sincronizar(drive: Drive, progresso: (texto: string) => void = () => {}): Promise<Resultado> {
  progresso('Verificando o Drive…');
  const remotos = new Map<string, ArquivoDrive>();
  for (const a of await drive.listar()) {
    const atual = remotos.get(a.nome);
    if (!atual || a.versao > atual.versao) remotos.set(a.nome, a);
  }
  const c: Contexto = { drive, remotos, progresso, avisos: [], erros: [], pendente: false };

  const excluidos = await sincronizarExclusoes(c);

  progresso('Sincronizando reuniões…');
  const locais = new Map((await listarReunioes()).map((r) => [r.id, r]));
  const ids = new Set(locais.keys());
  for (const nome of remotos.keys()) {
    const m = RE_REUNIAO.exec(nome);
    if (m) ids.add(m[1]);
  }
  const estados = await obterEstadosSync();
  for (const id of ids) {
    if (excluidos.has(`reuniao:${id}`)) continue;
    await tentar(c, `Reunião ${locais.get(id)?.ficha.motivo ?? id}`,
      () => sincronizarReuniao(c, id, locais.get(id), estados.get(nomeReuniao(id))?.versao));
  }
  for (const id of ids) {
    if (excluidos.has(`reuniao:${id}`) || excluidos.has(`audio:${id}`)) continue;
    await tentar(c, `Áudio da reunião ${locais.get(id)?.ficha.motivo ?? id}`, () => sincronizarAudio(c, id));
  }

  progresso('Sincronizando grupos e padrões…');
  await tentar(c, 'Grupos', () => sincronizarGrupos(c, excluidos));
  await tentar(c, 'Padrões da ficha', () => sincronizarPadroes(c));
  return { avisos: c.avisos, erros: c.erros, pendente: c.pendente };
}

/** Baixa a cópia guardada num conflito e a salva aqui como uma reunião nova (sem o áudio). */
export async function recuperarCopiaConflito(drive: Drive, copiaId: string): Promise<Reuniao> {
  const r = JSON.parse(await drive.baixarTexto(copiaId)) as Reuniao;
  const { origemRemota: _o, sobrescreveuRemota: _s, transcricaoParcial: _p, ...resto } = r;
  const nova: Reuniao = {
    ...resto,
    id: crypto.randomUUID(),
    estado: emGravacao(r) ? 'gravada' : r.estado,
    ficha: { ...r.ficha, motivo: `${r.ficha.motivo} (versão recuperada)` },
  };
  await salvarReuniao(nova);
  return nova;
}
