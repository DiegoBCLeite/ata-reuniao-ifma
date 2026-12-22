import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import type { Reuniao, Transcricao } from '../../src/domain/types';
import type { VistaItem } from '../../src/fila/fila';

const db = vi.hoisted(() => ({ obterReuniao: vi.fn(), salvarReuniao: vi.fn(), obterConfig: vi.fn(), obterSegmentosAudio: vi.fn() }));
vi.mock('../../src/storage/db', () => db);
const fila = vi.hoisted(() => {
  let ouvinte: ((v: VistaItem[]) => void) | undefined;
  return {
    emitir: (v: VistaItem[]) => ouvinte?.(v),
    aoMudarFila: vi.fn((fn: (v: VistaItem[]) => void) => { ouvinte = fn; setTimeout(() => fn([]), 0); return () => { ouvinte = undefined; }; }),
    enfileirar: vi.fn(), cancelar: vi.fn(), tentarDeNovo: vi.fn(), trocarOpcao: vi.fn(), dispensar: vi.fn(),
  };
});
vi.mock('../../src/fila/fila', () => fila);
const local = vi.hoisted(() => ({ suporteLocal: vi.fn(), modeloBaixado: vi.fn() }));
vi.mock('../../src/ai/local/local', () => local);

import { Processamento } from '../../src/ui/Processamento';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const base = (extra: Partial<Reuniao> = {}): Reuniao =>
  ({ ...reuniaoExemplo, id: 'r1', estado: 'gravada', transcricao: undefined, rascunho: undefined, ...extra });
const trans = (origem: Transcricao['origem']): Transcricao => ({
  origem, falantes: [{ id: origem === 'gemini' ? 'F1' : '?', confianca: 'baixa' }],
  segmentos: [{ id: 's', inicio: 0, fim: 1, falanteId: origem === 'gemini' ? 'F1' : '?', texto: 'oi' }],
});
const item = (extra: Partial<VistaItem>): VistaItem => ({ reuniaoId: 'r1', opcao: 'local', entrouEm: 1, estado: 'na-fila', titulo: 'T', ...extra });

beforeEach(() => {
  window.location.hash = '#/reuniao/r1/processar';
  db.obterReuniao.mockResolvedValue(base());
  db.obterConfig.mockResolvedValue({ geminiKey: 'k', groqKey: 'g', padroes: {} });
  db.salvarReuniao.mockResolvedValue(undefined);
  local.suporteLocal.mockResolvedValue({ ok: true, placa: 'nvidia' });
  local.modeloBaixado.mockResolvedValue(true);
  Object.values(fila).forEach((f) => typeof f === 'function' && 'mockResolvedValue' in f && (f as any).mockResolvedValue(undefined));
  fila.aoMudarFila.mockImplementation((fn) => { setTimeout(() => fn([]), 0); return () => {}; });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const ouvinteAtual = () => fila.aoMudarFila.mock.calls.at(-1)![0] as (v: VistaItem[]) => void;

describe('Processamento com a fila', () => {
  it('sem item, mostra a escolha com a opção padrão e Transcrever enfileira', async () => {
    db.obterConfig.mockResolvedValue({ geminiKey: 'k', groqKey: 'g', padroes: {}, transcricaoPadrao: 'groq' });
    render(<Processamento id="r1" />);
    const groq = (await screen.findByLabelText(/Groq/)) as HTMLInputElement;
    expect(groq.checked).toBe(true);
    fireEvent.click(screen.getByText('Transcrever'));
    await waitFor(() => expect(fila.enfileirar).toHaveBeenCalledWith('r1', 'groq'));
  });

  it('a escolha da ata é guardada na reunião antes de transcrever', async () => {
    render(<Processamento id="r1" />);
    fireEvent.click(await screen.findByLabelText(/copiar e colar/));
    fireEvent.click(screen.getByText('Transcrever'));
    await waitFor(() => expect(fila.enfileirar).toHaveBeenCalledWith('r1', 'gemini'));
    expect(db.salvarReuniao).toHaveBeenCalledWith(expect.objectContaining({ opcaoAta: 'assistente' }));
    expect(db.salvarReuniao.mock.invocationCallOrder[0]).toBeLessThan(fila.enfileirar.mock.invocationCallOrder[0]);
  });

  it('Neste computador só aparece com suporte', async () => {
    local.suporteLocal.mockResolvedValue({ ok: false, motivo: 'sem WebGPU' });
    render(<Processamento id="r1" />);
    await screen.findByLabelText(/identifica quem fala.*chave/);
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByLabelText(/Neste computador/)).toBeNull();
  });

  it('sem a chave da opção marcada, Transcrever fica desabilitado e há a dica', async () => {
    db.obterConfig.mockResolvedValue({ padroes: {} });
    render(<Processamento id="r1" />);
    await screen.findByText('Configure a chave do Gemini em Configuração.');
    expect((screen.getByText('Transcrever') as HTMLButtonElement).disabled).toBe(true);
  });

  it('local sem modelo baixado pede confirmação; recusar não enfileira', async () => {
    db.obterConfig.mockResolvedValue({ padroes: {}, transcricaoPadrao: 'local' });
    local.modeloBaixado.mockResolvedValue(false);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Processamento id="r1" />);
    await waitFor(() => expect((screen.getByLabelText(/Neste computador/) as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByText('Transcrever'));
    await waitFor(() => expect(confirmar).toHaveBeenCalled());
    expect(confirmar.mock.calls[0][0]).toBe('A transcrição neste computador vai baixar o modelo Turbo leve (cerca de 560 MB) uma única vez. Continuar?');
    expect(fila.enfileirar).not.toHaveBeenCalled();
    confirmar.mockRestore();
  });

  it('local sem modelo baixado: confirmar enfileira levando a autorização do download', async () => {
    db.obterConfig.mockResolvedValue({ padroes: {}, transcricaoPadrao: 'local' });
    local.modeloBaixado.mockResolvedValue(false);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Processamento id="r1" />);
    await waitFor(() => expect((screen.getByLabelText(/Neste computador/) as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByText('Transcrever'));
    await waitFor(() => expect(fila.enfileirar).toHaveBeenCalledWith('r1', 'local', 'turbo-leve'));
    confirmar.mockRestore();
  });

  it('Tentar de novo num item do computador sem o modelo pede confirmação e leva a autorização', async () => {
    local.modeloBaixado.mockResolvedValue(false);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Processamento id="r1" />);
    await screen.findByText('Transcrever');
    act(() => ouvinteAtual()([item({ estado: 'erro', opcao: 'local', erro: 'O modelo Turbo leve (cerca de 560 MB) não está neste computador.' })]));
    fireEvent.click(await screen.findByText('Tentar de novo'));
    await waitFor(() => expect(fila.tentarDeNovo).toHaveBeenCalledWith('r1', 'turbo-leve'));
    expect(confirmar).toHaveBeenCalled();
    confirmar.mockRestore();
  });

  it('item transcrevendo mostra o progresso e Cancelar chama cancelar', async () => {
    render(<Processamento id="r1" />);
    await screen.findByText('Transcrever');
    act(() => ouvinteAtual()([item({ estado: 'transcrevendo', etapa: 'Transcrevendo neste computador (trecho 1 de 2)…', pct: 40 })]));
    expect(await screen.findByText('Transcrevendo com Neste computador')).toBeTruthy();
    expect(screen.getByText('Transcrevendo neste computador (trecho 1 de 2)…')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('40');
    fireEvent.click(screen.getByText('Cancelar'));
    expect(fila.cancelar).toHaveBeenCalledWith('r1');
  });

  it('item na fila avisa que aguarda as anteriores', async () => {
    render(<Processamento id="r1" />);
    await screen.findByText('Transcrever');
    act(() => ouvinteAtual()([item({ estado: 'na-fila' })]));
    expect(await screen.findByText('Na fila — aguardando as transcrições anteriores.')).toBeTruthy();
  });

  it('erro mostra a mensagem, Tentar de novo e Trocar opção', async () => {
    render(<Processamento id="r1" />);
    await screen.findByText('Transcrever');
    act(() => ouvinteAtual()([item({ estado: 'erro', erro: 'Falha na transcrição neste computador: out of memory' })]));
    expect(await screen.findByText('Falha na transcrição neste computador: out of memory')).toBeTruthy();
    fireEvent.click(screen.getByText('Tentar de novo'));
    await waitFor(() => expect(fila.tentarDeNovo).toHaveBeenCalledWith('r1'));
    fireEvent.click(screen.getByText('Trocar opção'));
    fireEvent.click(await screen.findByLabelText(/Groq/));
    fireEvent.click(screen.getByText('Usar esta opção'));
    await waitFor(() => expect(fila.trocarOpcao).toHaveBeenCalledWith('r1', 'groq'));
  });

  it('ao ficar pronta, dispensa o item e abre a conferência', async () => {
    render(<Processamento id="r1" />);
    await screen.findByText('Transcrever');
    db.obterReuniao.mockResolvedValue(base({ transcricao: trans('gemini'), estado: 'transcrita' }));
    act(() => ouvinteAtual()([item({ estado: 'pronta', opcao: 'gemini' })]));
    expect(await screen.findByText('Conferência de falantes')).toBeTruthy();
    expect(fila.dispensar).toHaveBeenCalledWith('r1');
  });

  it('transcrição sem falantes abre Presenças, com falantes abre a conferência', async () => {
    db.obterReuniao.mockResolvedValue(base({ transcricao: trans('local'), estado: 'transcrita' }));
    render(<Processamento id="r1" />);
    expect(await screen.findByRole('heading', { name: 'Presenças' })).toBeTruthy();
    cleanup();
    db.obterReuniao.mockResolvedValue(base({ transcricao: trans('gemini'), estado: 'transcrita' }));
    render(<Processamento id="r1" />);
    expect(await screen.findByText('Conferência de falantes')).toBeTruthy();
  });

  it('sair da tela não cancela nada', async () => {
    render(<Processamento id="r1" />);
    await screen.findByText('Transcrever');
    act(() => ouvinteAtual()([item({ estado: 'transcrevendo' })]));
    cleanup();
    expect(fila.cancelar).not.toHaveBeenCalled();
  });
});
