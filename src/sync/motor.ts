import type { Config, Exclusao, Grupo, Reuniao } from '../domain/types';
import {
  apagarEstadoSync, excluirAudio, excluirGrupo, excluirReuniao, gravarSegmentoAudio, listarExclusoes, listarGrupos,
  listarReunioes, obterConfig, obterEstadosSync, obterReuniao, obterSegmentosAudio, registrarExclusoes, salvarConfig,
  salvarEstadoSync, salvarGrupo, salvarReuniao, segmentosDeAudio,
} from '../storage/db';
import type { ArquivoDrive, Drive } from './drive';

export type Aviso = { reuniaoId: string; titulo: string; ficou: 'deste aparelho' | 'do outro aparelho'; em: number };
export type Decisao = 'nada' | 'enviar' | 'baixar' | 'conflito-local' | 'conflito-remoto';

const JSON_MIME = 'application/json';
const EXCLUIDOS = 'excluidos.json';
const GRUPOS = 'grupos.json';
const PADROES = 'padroes.json';
const nomeReuniao = (id: string) => `reuniao-${id}.json`;
const nomeAudio = (id: string, segmento: number) => `audio-${id}-${segmento}.webm`;
const RE_REUNIAO = /^reuniao-(.+)\.json$/;
const RE_AUDIO = /^audio-(.+)-(\d+)\.webm$/;
const emGravacao = (r?: Reuniao) => r?.estado === 'gravando' || r?.estado === 'pausada';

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

/** Reunião como vai para o Drive: sem o estado interno da transcrição em andamento. */
function paraEnvio(r: Reuniao): string {
  const { transcricaoParcial: _parcial, ...resto } = r;
  return JSON.stringify(resto);
}

type Contexto = {
  drive: Drive;
  remotos: Map<string, ArquivoDrive>;
  progresso: (texto: string) => void;
  avisos: Aviso[];
};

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

/** Une as exclusões dos dois lados e as aplica nos dois. Devolve o conjunto "tipo:id" excluído. */
async function sincronizarExclusoes(c: Contexto): Promise<Set<string>> {
  const remoto = c.remotos.get(EXCLUIDOS);
  const remotas: Exclusao[] = remoto ? JSON.parse(await c.drive.baixarTexto(remoto.id)) : [];
  const locais = await listarExclusoes();
  const todas = new Map<string, Exclusao>();
  for (const e of [...remotas, ...locais]) {
    const k = `${e.tipo}:${e.id}`;
    const atual = todas.get(k);
    if (!atual || e.em > atual.em) todas.set(k, e);
  }
  const lista = [...todas.values()].sort((a, b) => `${a.tipo}:${a.id}`.localeCompare(`${b.tipo}:${b.id}`));
  await registrarExclusoes(lista);
  const chavesRemotas = new Set(remotas.map((e) => `${e.tipo}:${e.id}`));
  if (!remoto || lista.some((e) => !chavesRemotas.has(`${e.tipo}:${e.id}`))) {
    await enviarJson(c, EXCLUIDOS, JSON.stringify(lista), Math.max(0, ...lista.map((e) => e.em)));
  }

  const estados = await obterEstadosSync();
  for (const e of lista) {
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
  return new Set(todas.keys());
}

async function sincronizarReuniao(c: Contexto, id: string, local: Reuniao | undefined, B: number | undefined) {
  const nome = nomeReuniao(id);
  const remoto = c.remotos.get(nome);
  const L = local ? (local.atualizadaEm ?? 1) : undefined;
  const R = remoto?.versao;
  let decisao = decidir(L, R, B);
  // reunião gravando ou pausada aqui nunca é sobrescrita: a versão de lá vira cópia de conflito
  if (emGravacao(local) && (decisao === 'baixar' || decisao === 'conflito-remoto')) decisao = 'conflito-local';

  const baixarRemota = async (): Promise<Reuniao> => {
    const r = JSON.parse(await c.drive.baixarTexto(remoto!.id)) as Reuniao;
    return { ...r, atualizadaEm: R, transcricaoParcial: local?.transcricaoParcial };
  };
  const guardarConflito = (texto: string) =>
    c.drive.enviar(`conflito-reuniao-${id}-${Date.now()}.json`, texto, JSON_MIME, 0);

  switch (decisao) {
    case 'nada':
      break;
    case 'enviar':
      await enviarJson(c, nome, paraEnvio(local!), L!);
      break;
    case 'baixar': {
      const r = await baixarRemota();
      // ainda gravando no outro aparelho: espera terminar, para não parecer gravação interrompida aqui
      if (emGravacao(r)) return;
      await salvarReuniao(r, { remota: true });
      break;
    }
    case 'conflito-local': {
      await guardarConflito(await c.drive.baixarTexto(remoto!.id));
      await enviarJson(c, nome, paraEnvio(local!), L!);
      c.avisos.push({ reuniaoId: id, titulo: local!.ficha.motivo, ficou: 'deste aparelho', em: L! });
      break;
    }
    case 'conflito-remoto': {
      const r = await baixarRemota();
      if (emGravacao(r)) return;
      await guardarConflito(paraEnvio(local!));
      await salvarReuniao(r, { remota: true });
      c.avisos.push({ reuniaoId: id, titulo: r.ficha.motivo, ficou: 'do outro aparelho', em: R! });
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

/** Sincroniza tudo com a pasta do app no Drive. Uma falha no meio deixa os dados locais intactos. */
export async function sincronizar(drive: Drive, progresso: (texto: string) => void = () => {}): Promise<{ avisos: Aviso[] }> {
  progresso('Verificando o Drive…');
  const remotos = new Map<string, ArquivoDrive>();
  for (const a of await drive.listar()) {
    const atual = remotos.get(a.nome);
    if (!atual || a.versao > atual.versao) remotos.set(a.nome, a);
  }
  const c: Contexto = { drive, remotos, progresso, avisos: [] };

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
    await sincronizarReuniao(c, id, locais.get(id), estados.get(nomeReuniao(id))?.versao);
  }
  for (const id of ids) {
    if (excluidos.has(`reuniao:${id}`) || excluidos.has(`audio:${id}`)) continue;
    await sincronizarAudio(c, id);
  }

  progresso('Sincronizando grupos e padrões…');
  await sincronizarGrupos(c, excluidos);
  await sincronizarPadroes(c);
  return { avisos: c.avisos };
}
