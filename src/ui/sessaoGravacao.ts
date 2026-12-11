import type { EventoGravador, Gravador } from '../recording/recorder';

export interface Ouvintes { aoNivel(n: number): void; aoEvento(e: EventoGravador): void }

export interface Sessao {
  reuniaoId: string;
  gravador: Gravador;
  /** Ouvintes da tela atual; null quando a tela de gravação não está montada. */
  ouvintes: Ouvintes | null;
  ultimoEvento?: EventoGravador;
  ultimoNivel: number;
}

const sessoes = new Map<string, Sessao>();

export function obterSessao(reuniaoId: string): Sessao | undefined {
  return sessoes.get(reuniaoId);
}

export function sessoesAtivas(): string[] {
  return [...sessoes.keys()];
}

/** Cria o Gravador via `criar` (que recebe os callbacks a repassar) e o guarda na sessão. */
export function registrarSessao(reuniaoId: string, criar: (cb: Ouvintes) => Gravador): Sessao {
  const sessao = { reuniaoId, ouvintes: null, ultimoNivel: 0 } as unknown as Sessao;
  sessao.gravador = criar({
    aoNivel: (n) => { sessao.ultimoNivel = n; sessao.ouvintes?.aoNivel(n); },
    aoEvento: (e) => { sessao.ultimoEvento = e; sessao.ouvintes?.aoEvento(e); },
  });
  sessoes.set(reuniaoId, sessao);
  return sessao;
}

export function encerrarSessao(reuniaoId: string): void {
  sessoes.delete(reuniaoId);
}
