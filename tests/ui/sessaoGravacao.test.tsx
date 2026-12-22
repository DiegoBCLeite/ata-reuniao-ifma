import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/preact';
import type { Gravador } from '../../src/recording/recorder';
import { BarraGravacao } from '../../src/ui/componentes/BarraGravacao';
import { consumirRetomada, encerrarSessao, gravacaoParaRetomar, registrarSessao } from '../../src/ui/sessaoGravacao';

const gravador = (estado = 'gravando') => ({ estado, religando: false, duracaoSeg: 3725 }) as unknown as Gravador;
const permissao = (state: string) =>
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state }) } });
const sair = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
/** O que a aba guarda ao ser recarregada no meio da gravação. */
const recarregar = (g = gravador()) => {
  registrarSessao('r1', () => g);
  window.dispatchEvent(new Event('pagehide'));
  const guardado = sessionStorage.getItem('ata.gravando');
  encerrarSessao('r1');
  if (guardado) sessionStorage.setItem('ata.gravando', guardado);
};

afterEach(() => { cleanup(); encerrarSessao('r1'); sessionStorage.clear(); vi.restoreAllMocks(); });

describe('sessão de gravação', () => {
  it('fechar a página pede confirmação só enquanto há gravação', () => {
    expect(sair()).toBe(false);
    registrarSessao('r1', () => gravador());
    expect(sair()).toBe(true);
    encerrarSessao('r1');
    expect(sair()).toBe(false);
  });

  it('página recarregada no meio da gravação: devolve a reunião uma única vez', async () => {
    permissao('granted');
    recarregar();
    expect(await gravacaoParaRetomar()).toBe('r1');
    expect(consumirRetomada('outra')).toBe(false);
    expect(consumirRetomada('r1')).toBe(true);
    expect(consumirRetomada('r1')).toBe(false);
    expect(await gravacaoParaRetomar()).toBeUndefined();
  });

  it('não recomeça se estava pausada, se passou muito tempo ou sem permissão do microfone', async () => {
    permissao('granted');
    recarregar(gravador('pausada'));
    expect(await gravacaoParaRetomar()).toBeUndefined();
    recarregar();
    expect(await gravacaoParaRetomar(Date.now() + 10 * 60_000)).toBeUndefined();
    permissao('prompt');
    recarregar();
    expect(await gravacaoParaRetomar()).toBeUndefined();
  });
});

describe('BarraGravacao', () => {
  it('aparece fora da tela de gravação, com o tempo e o caminho de volta', () => {
    registrarSessao('r1', () => gravador());
    const { rerender } = render(<BarraGravacao caminho="/config" />);
    expect(screen.getByText('01:02:05')).toBeTruthy();
    expect(screen.getByText('Voltar para a gravação').getAttribute('href')).toBe('#/reuniao/r1/gravar');
    rerender(<BarraGravacao caminho="/reuniao/r1/gravar" />);
    expect(screen.queryByText('01:02:05')).toBeNull();
  });
});
