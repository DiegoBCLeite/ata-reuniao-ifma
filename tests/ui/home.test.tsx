import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

const mocks = vi.hoisted(() => ({ reunioesInterrompidas: vi.fn(), aguardando: vi.fn(), salvarReuniao: vi.fn() }));
vi.mock('../../src/recording/recovery', () => ({ reunioesInterrompidas: mocks.reunioesInterrompidas, gravacoesAguardandoEscolha: mocks.aguardando }));
vi.mock('../../src/storage/db', () => ({ salvarReuniao: mocks.salvarReuniao }));
vi.mock('../../src/fila/fila', () => ({ aoMudarFila: vi.fn(() => () => {}) }));

import { Home } from '../../src/ui/Home';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const interrompida = { ...reuniaoExemplo, id: 'abc', estado: 'gravando' as const };

beforeEach(() => { window.location.hash = '#/'; mocks.salvarReuniao.mockResolvedValue(undefined); mocks.aguardando.mockResolvedValue([]); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Home', () => {
  it('sem interrompidas não mostra o banner', async () => {
    mocks.reunioesInterrompidas.mockResolvedValue([]);
    render(<Home />);
    await waitFor(() => expect(mocks.reunioesInterrompidas).toHaveBeenCalled());
    expect(screen.queryByText('Há uma gravação interrompida')).toBeNull();
    expect(screen.getByText('Nova reunião')).toBeTruthy();
  });

  it('mostra o banner quando há uma gravação interrompida', async () => {
    mocks.reunioesInterrompidas.mockResolvedValue([interrompida]);
    render(<Home />);
    expect(await screen.findByText('Há uma gravação interrompida')).toBeTruthy();
  });

  it('gravação encerrada sem escolha aparece com o atalho para escolher', async () => {
    mocks.reunioesInterrompidas.mockResolvedValue([]);
    mocks.aguardando.mockResolvedValue([{ ...interrompida, estado: 'gravada' }]);
    render(<Home />);
    fireEvent.click(await screen.findByText('Escolher transcrição e ata'));
    expect(window.location.hash).toBe('#/reuniao/abc/processar');
  });

  it('reunião gravada em outra aba não é oferecida como interrompida', async () => {
    mocks.reunioesInterrompidas.mockResolvedValue([interrompida]);
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { query: async () => ({ held: [{ name: 'ata-gravacao:abc' }] }) } });
    render(<Home />);
    expect(await screen.findByText('Gravação em andamento em outra aba')).toBeTruthy();
    expect(screen.queryByText('Continuar gravando')).toBeNull();
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  });

  it('Continuar gravando abre a tela de gravação', async () => {
    mocks.reunioesInterrompidas.mockResolvedValue([interrompida]);
    render(<Home />);
    fireEvent.click(await screen.findByText('Continuar gravando'));
    expect(window.location.hash).toBe('#/reuniao/abc/gravar');
  });

  it('Processar o que foi gravado marca como gravada e vai para processar', async () => {
    mocks.reunioesInterrompidas.mockResolvedValue([interrompida]);
    render(<Home />);
    fireEvent.click(await screen.findByText('Processar o que foi gravado'));
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/abc/processar'));
    expect(mocks.salvarReuniao.mock.calls[0][0].estado).toBe('gravada');
  });
});
