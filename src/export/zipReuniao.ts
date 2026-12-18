import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Config, Grupo, Reuniao } from '../domain/types';
import {
  anexarBlocoAudio, excluirAudio, excluirReuniao, listarGrupos, obterConfig, obterReuniao, obterSegmentosAudio,
  salvarConfig, salvarGrupo, salvarReuniao,
} from '../storage/db';

type SegmentoExportado = { segmento: number; inicioSeg: number; fimSeg: number };
const ehNumero = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const INVALIDO = 'Arquivo de reunião inválido.';
const INVALIDO_GRUPOS = 'Arquivo de grupos e configurações inválido.';

function lerBlob(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
    fr.onerror = () => reject(fr.error);
    fr.readAsArrayBuffer(blob);
  });
}

/** Zip com reuniao.json (+ audioSegmentos) e audio/segmento-<n>.webm. Nunca inclui Config nem chaves. */
export async function exportarReuniao(id: string): Promise<Blob> {
  const reuniao = await obterReuniao(id);
  if (!reuniao) throw new Error('Reunião não encontrada.');
  const segmentos = await obterSegmentosAudio(id);
  const audioSegmentos: SegmentoExportado[] = segmentos.map((s, i) => ({
    segmento: s.segmento,
    inicioSeg: s.inicioSeg,
    fimSeg: ehNumero(s.fimSeg) && s.fimSeg >= s.inicioSeg ? s.fimSeg
      : i + 1 < segmentos.length ? segmentos[i + 1].inicioSeg : Math.max(s.inicioSeg, reuniao.duracaoSeg || 0),
  }));
  const arquivos: Record<string, Uint8Array> = {
    'reuniao.json': strToU8(JSON.stringify({ ...reuniao, audioSegmentos })),
  };
  for (const s of segmentos) arquivos[`audio/segmento-${s.segmento}.webm`] = await lerBlob(s.blob);
  // Opus/WebM já é comprimido: nível 0 (só armazenar) evita CPU inútil.
  return new Blob([zipSync(arquivos, { level: 0 }) as BlobPart], { type: 'application/zip' });
}

const ESTADOS = ['ficha', 'gravando', 'pausada', 'gravada', 'transcrita', 'conferida', 'redigida'];

export async function importarReuniao(zip: Blob): Promise<Reuniao> {
  let arquivos: Record<string, Uint8Array>;
  let bruto: Record<string, unknown>;
  try {
    arquivos = unzipSync(await lerBlob(zip));
    if (!arquivos['reuniao.json']) throw new Error();
    bruto = JSON.parse(strFromU8(arquivos['reuniao.json']));
  } catch {
    throw new Error(INVALIDO);
  }
  if (!bruto || typeof bruto !== 'object' || typeof bruto.id !== 'string' || !bruto.id
    || !bruto.ficha || typeof bruto.ficha !== 'object' || typeof bruto.estado !== 'string'
    || !ESTADOS.includes(bruto.estado)) {
    throw new Error(INVALIDO);
  }
  const f = bruto.ficha as Record<string, unknown>;
  if (typeof f.data !== 'string' || typeof f.motivo !== 'string'
    || !Array.isArray(f.convocados) || !Array.isArray(f.pauta)
    || !Array.isArray(bruto.presentes) || !Array.isArray(bruto.ausentes) || !Array.isArray(bruto.marcacoes)) {
    throw new Error(INVALIDO);
  }
  const { audioSegmentos, ...resto } = bruto as Record<string, unknown> & { audioSegmentos?: unknown };
  const lista: SegmentoExportado[] = Array.isArray(audioSegmentos) ? audioSegmentos : [];
  const blobs: Blob[] = [];
  for (const s of lista) {
    const dados = ehNumero(s?.segmento) && ehNumero(s?.inicioSeg) && ehNumero(s?.fimSeg)
      ? arquivos[`audio/segmento-${s.segmento}.webm`] : undefined;
    if (!dados) throw new Error(INVALIDO);
    blobs.push(new Blob([dados as BlobPart], { type: 'audio/webm' }));
  }

  const importada = resto as unknown as Reuniao;
  if (await obterReuniao(importada.id)) importada.id = crypto.randomUUID();
  // Não existe gravador ativo neste aparelho: a gravação interrompida passa a ser processável.
  if (importada.estado === 'gravando' || importada.estado === 'pausada') importada.estado = 'gravada';

  // Áudio primeiro e a reunião por último: uma falha no meio nunca deixa uma reunião truncada.
  try {
    for (let i = 0; i < lista.length; i++) {
      await anexarBlocoAudio(importada.id, i, blobs[i], lista[i].segmento, lista[i].inicioSeg, lista[i].fimSeg);
    }
    await salvarReuniao(importada);
  } catch (e) {
    // limpeza local: { remota: true } não registra exclusão (senão a sincronização apagaria no outro aparelho)
    try { await excluirAudio(importada.id, { remota: true }); } catch { /* melhor esforço */ }
    try { await excluirReuniao(importada.id, { remota: true }); } catch { /* melhor esforço */ }
    throw new Error('Não foi possível importar a reunião (espaço insuficiente ou erro de armazenamento).', { cause: e });
  }
  return importada;
}

export async function exportarGruposEConfig(): Promise<Blob> {
  const { geminiKey: _g, groqKey: _q, ...config } = await obterConfig();
  void _g; void _q;
  const json = JSON.stringify({ grupos: await listarGrupos(), config }, null, 2);
  return new Blob([json], { type: 'application/json' });
}

export async function importarGruposEConfig(json: Blob): Promise<void> {
  let dados: { grupos?: Grupo[]; config?: Partial<Config> };
  try {
    dados = JSON.parse(new TextDecoder().decode(await lerBlob(json)));
    if (!dados || typeof dados !== 'object' || (dados.grupos !== undefined && !Array.isArray(dados.grupos))) throw new Error();
  } catch {
    throw new Error(INVALIDO_GRUPOS);
  }
  for (const g of dados.grupos ?? []) {
    if (g && typeof g.id === 'string' && typeof g.nome === 'string') await salvarGrupo(g);
  }
  if (dados.config && typeof dados.config === 'object') {
    const { geminiKey: _g, groqKey: _q, ...nova } = dados.config;
    void _g; void _q;
    const atual = await obterConfig();
    await salvarConfig({ ...atual, ...nova, geminiKey: atual.geminiKey, groqKey: atual.groqKey });
  }
}
