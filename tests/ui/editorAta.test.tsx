import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/preact';
import { EditorAta, type ManipuladorEditor } from '../../src/ui/componentes/EditorAta';
import { montarAtaHtml } from '../../src/ata/montarAta';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

afterEach(() => { cleanup(); vi.useRealTimers(); });
const rasc = { discussao: 'Primeiro.\n\nSegundo.', encaminhamentos: ['X'], naoRegistradas: [] };
const conta = (s: string, re: RegExp) => (s.match(re) ?? []).length;

let desmontar: () => void = () => {};
async function montar(html: string, aoMudar = vi.fn()) {
  let h!: ManipuladorEditor;
  const r = render(<EditorAta html={html} aoMudar={aoMudar} aoPronto={(m) => { h = m; }} />);
  desmontar = r.unmount;
  await waitFor(() => expect(h).toBeTruthy());
  return h;
}

describe('EditorAta (Tiptap)', () => {
  it('as tabelas, o negrito e o alinhamento sobrevivem ao carregar e ler o HTML', async () => {
    const original = montarAtaHtml(reuniaoExemplo, rasc);
    const h = await montar(original);
    const saida = h.obterHtml();
    expect(conta(saida, /<table/g)).toBe(2);
    expect(conta(saida, /<tr/g)).toBe(conta(original, /<tr/g));
    expect(conta(saida, /<th/g)).toBe(conta(original, /<th/g));
    expect(saida).toContain('border="1"');
    expect(saida).toMatch(/border:\s*1px solid/);
    expect(saida).toMatch(/text-align:\s*center/);
    expect(saida).toMatch(/text-align:\s*justify/);
    expect(saida).toContain('<strong>CAMPUS SÃO JOÃO DOS PATOS</strong>');
    expect(saida).toContain('Helena Costa Barros');
  });

  it('HTML lido e salvo não tem <p> dentro das células (SUAP)', async () => {
    const h = await montar(montarAtaHtml(reuniaoExemplo, rasc));
    expect(h.editor.getHTML()).toMatch(/<td[^>]*><p/); // o Tiptap embrulha…
    expect(h.obterHtml()).not.toMatch(/<t[dh][^>]*><p/); // …e o app desembrulha
    expect(h.obterHtml()).toContain('(&nbsp;&nbsp;&nbsp;) WEBCONFERÊNCIA');
  });

  it('não chama aoMudar ao carregar; edição salva com debounce de 1 s', async () => {
    const aoMudar = vi.fn();
    const h = await montar('<p>Olá</p>', aoMudar);
    vi.useFakeTimers();
    expect(aoMudar).not.toHaveBeenCalled();
    h.editor.commands.insertContent('Novo');
    vi.advanceTimersByTime(900);
    expect(aoMudar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(aoMudar).toHaveBeenCalledTimes(1);
    expect(aoMudar.mock.calls[0][0]).toContain('Novo');
  });

  it('descarregar() grava já a edição pendente', async () => {
    const aoMudar = vi.fn();
    const h = await montar('<p>Olá</p>', aoMudar);
    h.editor.commands.insertContent('Zzz');
    h.descarregar();
    expect(aoMudar).toHaveBeenCalledTimes(1);
  });

  it('ao desmontar grava a edição pendente', async () => {
    const aoMudar = vi.fn();
    const h = await montar('<p>Olá</p>', aoMudar);
    h.editor.commands.insertContent('Zzz');
    desmontar();
    expect(aoMudar).toHaveBeenCalledTimes(1);
  });
});
