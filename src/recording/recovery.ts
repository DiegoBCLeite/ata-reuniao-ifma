import type { Reuniao } from '../domain/types';
import { listarFila, listarReunioes, temAudio } from '../storage/db';

/** Gravações encerradas que ainda esperam a escolha de como transcrever (fora da fila). */
export async function gravacoesAguardandoEscolha(): Promise<Reuniao[]> {
  const naFila = new Set((await listarFila()).map((i) => i.reuniaoId));
  const candidatas = (await listarReunioes()).filter((r) => r.estado === 'gravada' && !r.transcricao && !naFila.has(r.id));
  const tem = await Promise.all(candidatas.map((r) => temAudio(r.id)));
  return candidatas.filter((_, i) => tem[i]);
}

/** Reuniões que ficaram gravando/pausadas (ex.: página fechada) e têm áudio salvo. */
export async function reunioesInterrompidas(): Promise<Reuniao[]> {
  const candidatas = (await listarReunioes()).filter((r) => r.estado === 'gravando' || r.estado === 'pausada');
  const tem = await Promise.all(candidatas.map((r) => temAudio(r.id)));
  return candidatas.filter((_, i) => tem[i]);
}
