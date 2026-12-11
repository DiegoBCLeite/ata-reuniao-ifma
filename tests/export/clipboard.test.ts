import { afterEach, describe, expect, it, vi } from 'vitest';
import { copiarParaSuap } from '../../src/export/clipboard';

class FakeItem {
  constructor(public dados: Record<string, Blob>) {}
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('copiarParaSuap', () => {
  it('escreve text/html e text/plain com navigator.clipboard.write', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    vi.stubGlobal('ClipboardItem', FakeItem);
    Object.defineProperty(navigator, 'clipboard', { value: { write, writeText }, configurable: true });

    const r = await copiarParaSuap('<p><b>Ata</b></p>', 'Ata');

    expect(r).toBe('html');
    expect(write).toHaveBeenCalledTimes(1);
    const item = write.mock.calls[0][0][0] as FakeItem;
    expect(Object.keys(item.dados).sort()).toEqual(['text/html', 'text/plain']);
    expect(await item.dados['text/html'].text()).toBe('<p><b>Ata</b></p>');
    expect(await item.dados['text/plain'].text()).toBe('Ata');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('sem ClipboardItem cai para writeText e avisa que copiou só o texto', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    expect(await copiarParaSuap('<p>x</p>', 'x')).toBe('texto');
    expect(writeText).toHaveBeenCalledWith('x');
  });

  it('se write rejeitar, tenta writeText', async () => {
    const write = vi.fn().mockRejectedValue(new Error('nao'));
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', FakeItem);
    Object.defineProperty(navigator, 'clipboard', { value: { write, writeText }, configurable: true });
    expect(await copiarParaSuap('<p>x</p>', 'x')).toBe('texto');
    expect(writeText).toHaveBeenCalledWith('x');
  });
});

describe('celulasSemParagrafo', () => {
  it('desembrulha o <p> único das células do Tiptap e mantém os atributos', async () => {
    const { celulasSemParagrafo } = await import('../../src/export/clipboard');
    expect(celulasSemParagrafo('<table><tr><th style="a"><p>Nº</p></th><td colspan="1"><p style="x">Ana <b>B</b></p></td></tr></table>'))
      .toBe('<table><tr><th style="a">Nº</th><td colspan="1">Ana <b>B</b></td></tr></table>');
  });
  it('não mexe em célula com vários parágrafos nem em parágrafos fora de tabela', async () => {
    const { celulasSemParagrafo } = await import('../../src/export/clipboard');
    const h = '<p>fora</p><table><tr><td><p>a</p><p>b</p></td></tr></table>';
    expect(celulasSemParagrafo(h)).toBe(h);
  });
  it('copiarParaSuap já copia o HTML desembrulhado', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', FakeItem);
    Object.defineProperty(navigator, 'clipboard', { value: { write, writeText: vi.fn() }, configurable: true });
    await copiarParaSuap('<table><tr><td><p>x</p></td></tr></table>', 'x');
    const item = write.mock.calls[0][0][0] as FakeItem;
    expect(await item.dados['text/html'].text()).toBe('<table><tr><td>x</td></tr></table>');
  });
});
