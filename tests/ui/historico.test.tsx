import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

const mocks = vi.hoisted(() => ({
  listarReunioes: vi.fn(), salvarReuniao: vi.fn(), excluirReuniao: vi.fn(), excluirAudio: vi.fn(),
  tamanhoAudio: vi.fn(), obterSessao: vi.fn(), exportarReuniao: vi.fn(), importarReuniao: vi.fn(),
  exportarGruposEConfig: vi.fn(), importarGruposEConfig: vi.fn(),
}));
vi.mock('../../src/storage/db', () => ({
  listarReunioes: mocks.listarReunioes, salvarReuniao: mocks.salvarReuniao, excluirReuniao: mocks.excluirReuniao,
  excluirAudio: mocks.excluirAudio, tamanhoAudio: mocks.tamanhoAudio,
}));
vi.mock('../../src/ui/sessaoGravacao', () => ({ obterSessao: mocks.obterSessao, gravandoEmOutraAba: async () => [] }));
vi.mock('../../src/export/zipReuniao', () => ({
  exportarReuniao: mocks.exportarReuniao, importarReuniao: mocks.importarReuniao,
  exportarGruposEConfig: mocks.exportarGruposEConfig, importarGruposEConfig: mocks.importarGruposEConfig,
}));

import { Historico } from '../../src/ui/Historico';
import { rascunhoExemplo, reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const rA = { ...reuniaoExemplo, id: 'a', estado: 'redigida' as const, rascunho: rascunhoExemplo, ficha: { ...reuniaoExemplo.ficha, data: '2026-03-05', motivo: 'Conselho de classe' } };

beforeEach(() => {
  window.location.hash = '#/historico';
  mocks.listarReunioes.mockResolvedValue([rA]);
  mocks.tamanhoAudio.mockResolvedValue(2 * 1024 * 1024);
  mocks.obterSessao.mockReturnValue(undefined);
  mocks.salvarReuniao.mockResolvedValue(undefined);
  mocks.excluirReuniao.mockResolvedValue(undefined);
  mocks.excluirAudio.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'storage', { value: { estimate: async () => ({ usage: 5 * 1024 * 1024, quota: 100 * 1024 * 1024 }) }, configurable: true });
  vi.stubGlobal('confirm', vi.fn(() => true));
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe('Historico', () => {
  it('mostra data, motivo, estado em pt-BR, tamanho do áudio e uso de armazenamento', async () => {
    render(<Historico />);
    expect(await screen.findByText(/Conselho de classe/)).toBeTruthy();
    expect(screen.getByText(/05\/03\/2026/)).toBeTruthy();
    expect(screen.getByText('Ata redigida')).toBeTruthy();
    expect(screen.getByText(/2,0 MB/)).toBeTruthy();
    expect(await screen.findByText('Usando 5,0 MB de 100,0 MB')).toBeTruthy();
  });

  it('Abrir roteia pelo estado', async () => {
    mocks.listarReunioes.mockResolvedValue([
      { ...rA, id: 'f', estado: 'ficha' }, { ...rA, id: 'g', estado: 'gravada' }, rA,
    ]);
    render(<Historico />);
    const botoes = await screen.findAllByText('Abrir');
    fireEvent.click(botoes[0]); expect(window.location.hash).toBe('#/reuniao/f/gravar');
    fireEvent.click(botoes[1]); expect(window.location.hash).toBe('#/reuniao/g/processar');
    fireEvent.click(botoes[2]); expect(window.location.hash).toBe('#/reuniao/a/resultado');
  });

  it('Reprocessar confirma, limpa resultados e vai para processar', async () => {
    render(<Historico />);
    fireEvent.click(await screen.findByText('Reprocessar'));
    expect(confirm).toHaveBeenCalledWith('Isso apaga a transcrição e a ata desta reunião e processa o áudio de novo. Continuar?');
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/a/processar'));
    const salva = mocks.salvarReuniao.mock.calls[0][0];
    expect(salva.estado).toBe('gravada');
    for (const k of ['transcricao', 'transcricaoParcial', 'rascunho', 'ataHtmlEditada']) expect(salva[k]).toBeUndefined();
    expect(salva.presentes).toEqual([]); expect(salva.ausentes).toEqual([]);
  });

  it('Reprocessar cancelado não faz nada', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false));
    render(<Historico />);
    fireEvent.click(await screen.findByText('Reprocessar'));
    expect(mocks.salvarReuniao).not.toHaveBeenCalled();
  });

  it('Reprocessar fica desabilitado sem áudio', async () => {
    mocks.tamanhoAudio.mockResolvedValue(0);
    render(<Historico />);
    const b = (await screen.findByText('Reprocessar')) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
  });

  it('Excluir confirma com o texto e exclui', async () => {
    render(<Historico />);
    fireEvent.click(await screen.findByText('Excluir'));
    expect(confirm).toHaveBeenCalledWith('Excluir esta reunião e o áudio? Não dá para desfazer.');
    await waitFor(() => expect(mocks.excluirReuniao).toHaveBeenCalledWith('a'));
  });

  it('Apagar só o áudio chama excluirAudio', async () => {
    render(<Historico />);
    const botao = (await screen.findByText('Apagar só o áudio')) as HTMLButtonElement;
    expect(botao.disabled).toBe(false);
    fireEvent.click(botao);
    await waitFor(() => expect(mocks.excluirAudio).toHaveBeenCalledWith('a'));
  });

  it('reunião com sessão de gravação ativa tem ações destrutivas desabilitadas', async () => {
    mocks.obterSessao.mockReturnValue({});
    render(<Historico />);
    for (const t of ['Excluir', 'Apagar só o áudio', 'Reprocessar']) {
      expect(((await screen.findByText(t)) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('Exportar baixa o zip com nome reuniao-<data>-<motivo>.zip', async () => {
    mocks.exportarReuniao.mockResolvedValue(new Blob(['z']));
    let nome = '';
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { nome = this.download; };
    render(<Historico />);
    fireEvent.click(await screen.findByText('Exportar'));
    await waitFor(() => expect(nome).toBe('reuniao-2026-03-05-Conselho de classe.zip'));
    HTMLAnchorElement.prototype.click = orig;
  });

  it('Importar reunião chama importarReuniao e recarrega a lista', async () => {
    mocks.importarReuniao.mockResolvedValue({ ...rA, id: 'n' });
    render(<Historico />);
    await screen.findByText(/Conselho de classe/);
    const input = document.querySelector('input[type=file][accept=".zip"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['z'], 'x.zip')] } });
    await waitFor(() => expect(mocks.importarReuniao).toHaveBeenCalled());
    expect(await screen.findByText(/Reunião importada/)).toBeTruthy();
    expect(mocks.listarReunioes.mock.calls.length).toBeGreaterThan(1);
  });

  it('erro de importação aparece na tela', async () => {
    mocks.importarReuniao.mockRejectedValue(new Error('Arquivo de reunião inválido.'));
    render(<Historico />);
    await screen.findByText(/Conselho de classe/);
    const input = document.querySelector('input[type=file][accept=".zip"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['z'], 'x.zip')] } });
    expect(await screen.findByText('Arquivo de reunião inválido.')).toBeTruthy();
  });

  it('esconde o uso de armazenamento quando indisponível', async () => {
    Object.defineProperty(navigator, 'storage', { value: undefined, configurable: true });
    render(<Historico />);
    await screen.findByText(/Conselho de classe/);
    expect(screen.queryByText(/Usando/)).toBeNull();
  });

  it('tem exportar/importar grupos e configurações', async () => {
    mocks.exportarGruposEConfig.mockResolvedValue(new Blob(['{}']));
    render(<Historico />);
    expect(await screen.findByText('Exportar grupos e configurações')).toBeTruthy();
    expect(document.querySelector('input[type=file][accept=".json"]')).toBeTruthy();
  });
});

describe('Historico defensivo', () => {
  it('registro sem ficha.data/motivo não derruba a página', async () => {
    mocks.listarReunioes.mockResolvedValue([{ ...rA, id: 'ruim', ficha: {} }, rA]);
    render(<Historico />);
    expect(await screen.findByText('Reunião sem motivo')).toBeTruthy();
    expect(screen.getAllByText('Excluir').length).toBe(2);
    expect(screen.getByText('—')).toBeTruthy();
  });
});

describe('Historico - revisão final', () => {
  it('Apagar só o áudio fica desabilitado sem ata redigida (gravada/transcrita)', async () => {
    mocks.listarReunioes.mockResolvedValue([
      { ...rA, id: 'g', estado: 'gravada', rascunho: undefined, ataHtmlEditada: undefined },
      { ...rA, id: 't', estado: 'transcrita', rascunho: undefined, ataHtmlEditada: undefined },
      rA,
    ]);
    render(<Historico />);
    const botoes = (await screen.findAllByText('Apagar só o áudio')) as HTMLButtonElement[];
    expect(botoes.map((b) => b.disabled)).toEqual([true, true, false]);
    expect(botoes[0].title).toMatch(/depois que a ata for redigida/);
  });

  it('transcrita pela Groq vai para processar', async () => {
    mocks.listarReunioes.mockResolvedValue([
      { ...rA, id: 'q', estado: 'transcrita', transcricao: { origem: 'groq', falantes: [], segmentos: [] } },
      { ...rA, id: 'm', estado: 'transcrita', transcricao: { origem: 'gemini', falantes: [], segmentos: [] } },
    ]);
    render(<Historico />);
    const botoes = await screen.findAllByText('Abrir');
    fireEvent.click(botoes[0]); expect(window.location.hash).toBe('#/reuniao/q/processar');
    fireEvent.click(botoes[1]); expect(window.location.hash).toBe('#/reuniao/m/processar');
  });
});
