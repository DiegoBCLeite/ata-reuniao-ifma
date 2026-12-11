import type { Reuniao } from '../domain/types';
import { listarReunioes, tamanhoAudio } from '../storage/db';

/** Reuniões que ficaram gravando/pausadas (ex.: página fechada) e têm áudio salvo. */
export async function reunioesInterrompidas(): Promise<Reuniao[]> {
  const candidatas = (await listarReunioes()).filter((r) => r.estado === 'gravando' || r.estado === 'pausada');
  const tamanhos = await Promise.all(candidatas.map((r) => tamanhoAudio(r.id)));
  return candidatas.filter((_, i) => tamanhos[i] > 0);
}
