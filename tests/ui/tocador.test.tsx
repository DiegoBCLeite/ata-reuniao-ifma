import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/preact';

const db = vi.hoisted(() => ({ obterSegmentosAudio: vi.fn() }));
vi.mock('../../src/storage/db', () => db);

import { useTocadorTrecho } from '../../src/ui/componentes/TocadorTrecho';

class AudioFalso {
  static todos: AudioFalso[] = [];
  currentTime = 0; src = ''; attrs: Record<string, string> = {};
  ouvintes: Record<string, () => void> = {};
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
  constructor() { AudioFalso.todos.push(this); }
  addEventListener(n: string, f: () => void) { this.ouvintes[n] = f; }
  getAttribute(n: string) { return this.attrs[n] ?? null; }
  setAttribute(n: string, v: string) { this.attrs[n] = v; }
}

let tocar!: (i: number, f: number) => Promise<void>;
function Sonda({ id }: { id: string }) { tocar = useTocadorTrecho(id); return null; }
const blob = (n: string) => new Blob([n]);

beforeEach(() => {
  AudioFalso.todos = [];
  vi.stubGlobal('Audio', AudioFalso);
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
  // fora de ordem de propósito
  db.obterSegmentosAudio.mockResolvedValue([
    { segmento: 1, inicioSeg: 100, blob: blob('b') },
    { segmento: 0, inicioSeg: 0, blob: blob('a') },
    { segmento: 2, inicioSeg: 300, blob: blob('c') },
  ]);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('useTocadorTrecho', () => {
  it('escolhe o último segmento com inicioSeg <= t e ajusta currentTime', async () => {
    render(<Sonda id="r1" />);
    const a = AudioFalso.todos[0];
    await tocar(150, 160);
    expect(a.src).toBe('blob:1');
    expect(a.currentTime).toBe(50);
    expect(a.play).toHaveBeenCalled();
    await tocar(310, 320);
    expect(a.src).toBe('blob:2');
    expect(a.currentTime).toBe(10);
    await tocar(5, 8);
    expect(a.currentTime).toBe(5);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(3);
  });

  it('pausa ao atingir fim - inicioSeg', async () => {
    render(<Sonda id="r1" />);
    const a = AudioFalso.todos[0];
    await tocar(150, 160);
    a.currentTime = 59; a.ouvintes.timeupdate();
    expect(a.pause).not.toHaveBeenCalled();
    a.currentTime = 60; a.ouvintes.timeupdate();
    expect(a.pause).toHaveBeenCalled();
  });

  it('reaproveita a URL por segmento e revoga ao desmontar', async () => {
    const { unmount } = render(<Sonda id="r1" />);
    await tocar(110, 120);
    await tocar(130, 140);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(db.obterSegmentosAudio).toHaveBeenCalledTimes(1);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });

  it('recarrega os segmentos quando a reunião muda', async () => {
    const { rerender } = render(<Sonda id="r1" />);
    await tocar(10, 20);
    rerender(<Sonda id="r2" />);
    await waitFor(() => expect(AudioFalso.todos.length).toBe(2));
    await tocar(10, 20);
    expect(db.obterSegmentosAudio).toHaveBeenCalledTimes(2);
    expect(db.obterSegmentosAudio).toHaveBeenLastCalledWith('r2');
  });

  it('ignora carga obsoleta: trocar de reunião durante a carga não toca nem vaza URL', async () => {
    let resolver!: (v: unknown) => void;
    db.obterSegmentosAudio.mockImplementationOnce(() => new Promise((r) => { resolver = r; }));
    const { rerender } = render(<Sonda id="r1" />);
    const pendente = tocar(10, 20);
    const antigo = AudioFalso.todos[0];
    rerender(<Sonda id="r2" />);
    await waitFor(() => expect(AudioFalso.todos.length).toBe(2));
    resolver([{ segmento: 0, inicioSeg: 0, blob: blob('velho') }]);
    await pendente;
    expect(antigo.play).not.toHaveBeenCalled();
    expect(AudioFalso.todos[1].play).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    // r2 carrega os próprios segmentos, sem cache do r1
    await tocar(10, 20);
    expect(db.obterSegmentosAudio).toHaveBeenLastCalledWith('r2');
    expect(AudioFalso.todos[1].play).toHaveBeenCalled();
  });
});
