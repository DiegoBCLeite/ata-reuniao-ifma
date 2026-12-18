import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

const s = vi.hoisted(() => {
  let ouvinte: ((e: any, a: any[]) => void) | undefined;
  return {
    estado: { tipo: 'desligada' } as any,
    avisos: [] as any[],
    aoMudarEstado: vi.fn((fn: (e: any, a: any[]) => void) => { ouvinte = fn; fn(s.estado, s.avisos); return () => {}; }),
    emitir: (e: any, a: any[] = []) => ouvinte?.(e, a),
    dispensarAviso: vi.fn(),
    sincronizarAgora: vi.fn(async () => {}),
    entrarComGoogle: vi.fn(async () => {}),
    sairDoGoogle: vi.fn(async () => {}),
    recuperarVersao: vi.fn(async () => 'nova'),
  };
});
vi.mock('../../src/sync/agendador', () => s);

import { AvisosSync, SecaoSync, StatusSync } from '../../src/ui/componentes/Sincronizacao';

beforeEach(() => { s.estado = { tipo: 'desligada' }; s.avisos = []; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('StatusSync (início)', () => {
  it('estado ok mostra "Sincronizado às" e leva às configurações', () => {
    s.estado = { tipo: 'ok', ultima: new Date(2026, 11, 18, 14, 5).getTime() };
    render(<StatusSync />);
    const link = screen.getByText('Sincronizado às 14:05');
    expect(link.closest('a')!.getAttribute('href')).toBe('#/config');
  });
  it('desligada não mostra nada', () => {
    const { container } = render(<StatusSync />);
    expect(container.textContent).toBe('');
  });
  it('mostra os outros estados', () => {
    render(<StatusSync />);
    act(() => s.emitir({ tipo: 'reentrar' }));
    expect(screen.getByText('Entre de novo com o Google')).toBeTruthy();
  });
  it('reentrar tem botão que entra de novo (toque do usuário abre a janela do Google)', async () => {
    s.estado = { tipo: 'reentrar' };
    render(<StatusSync />);
    fireEvent.click(screen.getByText('Entrar de novo'));
    await waitFor(() => expect(s.entrarComGoogle).toHaveBeenCalled());
  });
});

describe('AvisosSync (início)', () => {
  it('aviso aparece e Ok dispensa', () => {
    s.avisos = [{ reuniaoId: 'a', titulo: 'Conselho', ficou: 'do outro aparelho', em: new Date(2026, 11, 18, 9, 30).getTime() }];
    render(<AvisosSync />);
    expect(screen.getByText(/A reunião "Conselho" foi alterada nos dois aparelhos; ficou a versão do outro aparelho \(18\/12\/2026 09:30\)\./)).toBeTruthy();
    fireEvent.click(screen.getByText('Ok'));
    expect(s.dispensarAviso).toHaveBeenCalledWith('a');
  });
  it('com cópia guardada, Recuperar a outra versão chama a recuperação', async () => {
    const aviso = { reuniaoId: 'a', titulo: 'C', ficou: 'deste aparelho', em: 1, copiaId: 'c1' };
    s.avisos = [aviso];
    render(<AvisosSync />);
    fireEvent.click(screen.getByText('Recuperar a outra versão'));
    await waitFor(() => expect(s.recuperarVersao).toHaveBeenCalledWith(aviso));
  });
});

describe('SecaoSync (configurações)', () => {
  it('sem ID do cliente, Entrar fica desabilitado com a dica', () => {
    render(<SecaoSync clientId="" aoMudarClientId={() => {}} aoSalvar={async () => {}} />);
    expect((screen.getByText('Entrar com Google') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Preencha o ID do cliente Google')).toBeTruthy();
  });
  it('Entrar salva a configuração antes de entrar', async () => {
    const aoSalvar = vi.fn(async () => {});
    render(<SecaoSync clientId="CID" aoMudarClientId={() => {}} aoSalvar={aoSalvar} />);
    fireEvent.click(screen.getByText('Entrar com Google'));
    await waitFor(() => expect(s.entrarComGoogle).toHaveBeenCalled());
    expect(aoSalvar.mock.invocationCallOrder[0]).toBeLessThan(s.entrarComGoogle.mock.invocationCallOrder[0]);
  });
  it('conectado: mostra Sincronizar agora, Sair e a última sincronização', () => {
    s.estado = { tipo: 'ok', ultima: new Date(2026, 11, 18, 14, 5).getTime() };
    render(<SecaoSync clientId="CID" aoMudarClientId={() => {}} aoSalvar={async () => {}} />);
    expect(screen.getByText('Última sincronização: 18/12/2026 14:05')).toBeTruthy();
    fireEvent.click(screen.getByText('Sincronizar agora'));
    expect(s.sincronizarAgora).toHaveBeenCalled();
    fireEvent.click(screen.getByText('Sair'));
    expect(s.sairDoGoogle).toHaveBeenCalled();
  });
});
