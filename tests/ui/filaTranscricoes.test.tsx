import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import type { VistaItem } from '../../src/fila/fila';

const fila = vi.hoisted(() => ({
  itens: [] as VistaItem[],
  aoMudarFila: vi.fn(), enfileirar: vi.fn(), cancelar: vi.fn(), tentarDeNovo: vi.fn(), trocarOpcao: vi.fn(), dispensar: vi.fn(),
}));
vi.mock('../../src/fila/fila', () => fila);
const db = vi.hoisted(() => ({ obterConfig: vi.fn() }));
vi.mock('../../src/storage/db', () => db);
const local = vi.hoisted(() => ({ suporteLocal: vi.fn(async () => ({ ok: true })), modeloBaixado: vi.fn(async () => true) }));
vi.mock('../../src/ai/local/local', () => local);

import { FilaTranscricoes } from '../../src/ui/componentes/FilaTranscricoes';

const it_ = (extra: Partial<VistaItem>): VistaItem => ({ reuniaoId: 'r1', opcao: 'local', entrouEm: 1, estado: 'na-fila', titulo: 'Reunião A', ...extra });

beforeEach(() => {
  window.location.hash = '#/';
  fila.aoMudarFila.mockImplementation((fn: (v: VistaItem[]) => void) => { fn(fila.itens); return () => {}; });
  for (const f of [fila.cancelar, fila.tentarDeNovo, fila.trocarOpcao, fila.dispensar]) f.mockResolvedValue(undefined);
  db.obterConfig.mockResolvedValue({ geminiKey: 'k', groqKey: 'g', padroes: {} });
  local.modeloBaixado.mockResolvedValue(true);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('FilaTranscricoes', () => {
  it('sem itens não mostra nada', () => {
    fila.itens = [];
    render(<FilaTranscricoes />);
    expect(screen.queryByText('Transcrições')).toBeNull();
  });

  it('lista os itens com estado, opção e botões', () => {
    fila.itens = [
      it_({ reuniaoId: 'a', titulo: 'Reunião A', estado: 'transcrevendo', pct: 40, etapa: 'trecho 1 de 2' }),
      it_({ reuniaoId: 'b', titulo: 'Reunião B', estado: 'na-fila', opcao: 'groq' }),
      it_({ reuniaoId: 'c', titulo: 'Reunião C', estado: 'pronta' }),
      it_({ reuniaoId: 'd', titulo: 'Reunião D', estado: 'erro', erro: 'out of memory' }),
      it_({ reuniaoId: 'e', titulo: 'Reunião E', estado: 'ja-transcrita' }),
    ];
    render(<FilaTranscricoes />);
    expect(screen.getByText('Transcrições')).toBeTruthy();
    expect(screen.getByText('Transcrevendo')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('40');
    expect(screen.getByText('trecho 1 de 2')).toBeTruthy();
    expect(screen.getByText('Na fila')).toBeTruthy();
    expect(screen.getByText('Pronta para conferir')).toBeTruthy();
    expect(screen.getByText('Erro: out of memory')).toBeTruthy();
    expect(screen.getByText('Já transcrita no outro aparelho')).toBeTruthy();
    expect(screen.getByText('Reunião B — Groq')).toBeTruthy();
    expect(screen.getByText('Reunião A — Neste computador')).toBeTruthy();
    expect(screen.getAllByText('Cancelar')).toHaveLength(2);
  });

  it('Conferir dispensa e navega; Cancelar chama cancelar; Ok dispensa', async () => {
    fila.itens = [it_({ reuniaoId: 'a', estado: 'na-fila' }), it_({ reuniaoId: 'c', estado: 'pronta' }), it_({ reuniaoId: 'e', estado: 'ja-transcrita' })];
    render(<FilaTranscricoes />);
    fireEvent.click(screen.getByText('Cancelar'));
    expect(fila.cancelar).toHaveBeenCalledWith('a');
    fireEvent.click(screen.getByText('Ok'));
    expect(fila.dispensar).toHaveBeenCalledWith('e');
    fireEvent.click(screen.getByText('Conferir'));
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/c/processar'));
    expect(fila.dispensar).toHaveBeenCalledWith('c');
  });

  it('Tentar de novo de item do computador sem o modelo: recusar não devolve à fila', async () => {
    fila.itens = [it_({ reuniaoId: 'd', estado: 'erro', opcao: 'local', erro: 'x' })];
    const { modeloBaixado } = await import('../../src/ai/local/local');
    vi.mocked(modeloBaixado).mockResolvedValue(false);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<FilaTranscricoes />);
    fireEvent.click(screen.getByText('Tentar de novo'));
    await waitFor(() => expect(confirmar).toHaveBeenCalled());
    expect(fila.tentarDeNovo).not.toHaveBeenCalled();
    confirmar.mockRestore();
  });

  it('erro: Tentar de novo e Trocar opção', async () => {
    fila.itens = [it_({ reuniaoId: 'd', estado: 'erro', erro: 'x' })];
    render(<FilaTranscricoes />);
    fireEvent.click(screen.getByText('Tentar de novo'));
    await waitFor(() => expect(fila.tentarDeNovo).toHaveBeenCalledWith('d'));
    fireEvent.click(screen.getByText('Trocar opção'));
    fireEvent.click(await screen.findByLabelText(/Groq/));
    fireEvent.click(screen.getByText('Usar esta opção'));
    await waitFor(() => expect(fila.trocarOpcao).toHaveBeenCalledWith('d', 'groq'));
  });
});
