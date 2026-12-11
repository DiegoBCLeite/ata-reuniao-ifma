import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarDebounce } from '../../src/ui/debounce';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('criarDebounce', () => {
  it('só dispara com o último valor após o intervalo', () => {
    const fn = vi.fn();
    const d = criarDebounce(fn, 1000);
    d.chamar('a'); vi.advanceTimersByTime(600); d.chamar('b'); vi.advanceTimersByTime(999);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('b');
  });
  it('descarregar dispara já o valor pendente (uma vez) e cancelar o descarta', () => {
    const fn = vi.fn();
    const d = criarDebounce(fn, 1000);
    d.chamar('x'); d.descarregar(); d.descarregar();
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(1);
    d.chamar('y'); d.cancelar(); vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
