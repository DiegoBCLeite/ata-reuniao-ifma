import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  let ouvinte: (() => void) | undefined;
  return {
    aoMudarDados: vi.fn((fn: () => void) => { ouvinte = fn; return () => { ouvinte = undefined; }; }),
    disparar: () => ouvinte?.(),
    obterConfig: vi.fn(async () => ({ googleClientId: 'CID' })),
  };
});
vi.mock('../../src/storage/db', () => db);

import {
  aoMudarEstado, dispensarAviso, iniciarSincronizacao, pararSincronizacao, sincronizarAgora, type EstadoSync,
} from '../../src/sync/agendador';
import { ErroAutenticacao } from '../../src/sync/drive';
import type { Aviso } from '../../src/sync/motor';

let motor: ReturnType<typeof vi.fn>;
let estados: EstadoSync[];
let ultimosAvisos: Aviso[];
const sessao = { conectado: () => true, token: async () => 'T', entrar: vi.fn(), sair: vi.fn() };

function iniciar(extra: Record<string, unknown> = {}) {
  iniciarSincronizacao({ obterSessao: async () => sessao as any, motor: motor as any, esperaMs: 5000, agora: () => 123, ...extra });
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
  motor = vi.fn(async () => ({ avisos: [] }));
  estados = [];
  ultimosAvisos = [];
  aoMudarEstado((e, a) => { estados.push(e); ultimosAvisos = a; });
});
afterEach(() => {
  pararSincronizacao();
  vi.useRealTimers();
});

describe('agendador', () => {
  it('sucesso: estado ok com a hora e sync.ultima gravada', async () => {
    iniciar();
    await sincronizarAgora();
    expect(motor).toHaveBeenCalledTimes(1);
    expect(estados.at(-1)).toEqual({ tipo: 'ok', ultima: 123 });
    expect(localStorage.getItem('sync.ultima')).toBe('123');
  });

  it('dois disparos seguidos rodam o motor duas vezes, nunca ao mesmo tempo', async () => {
    let ativos = 0;
    let maximo = 0;
    motor.mockImplementation(async () => {
      ativos++;
      maximo = Math.max(maximo, ativos);
      await Promise.resolve();
      await Promise.resolve();
      ativos--;
      return { avisos: [] };
    });
    iniciar();
    await Promise.all([sincronizarAgora(), sincronizarAgora()]);
    expect(motor).toHaveBeenCalledTimes(2);
    expect(maximo).toBe(1);
  });

  it('várias gravações em sequência rodam uma vez só, depois da espera', async () => {
    iniciar();
    await vi.advanceTimersByTimeAsync(0);
    motor.mockClear();
    for (let i = 0; i < 5; i++) { db.disparar(); await vi.advanceTimersByTimeAsync(200); }
    expect(motor).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(motor).toHaveBeenCalledTimes(1);
  });

  it('token recusado: estado reentrar e sync.ultima não muda', async () => {
    localStorage.setItem('sync.ultima', '7');
    motor.mockRejectedValueOnce(new ErroAutenticacao());
    iniciar();
    await sincronizarAgora();
    expect(estados.at(-1)).toEqual({ tipo: 'reentrar' });
    expect(localStorage.getItem('sync.ultima')).toBe('7');
  });

  it('outro erro: estado erro com a mensagem', async () => {
    motor.mockRejectedValueOnce(new Error('falhou'));
    iniciar();
    await sincronizarAgora();
    expect(estados.at(-1)).toMatchObject({ tipo: 'erro', mensagem: 'falhou' });
  });

  it('sem internet: pendente, sem chamar o motor', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    iniciar();
    await sincronizarAgora();
    expect(motor).not.toHaveBeenCalled();
    expect(estados.at(-1)).toMatchObject({ tipo: 'pendente' });
  });

  it('sem login: desligada, sem chamar o motor', async () => {
    iniciar({ obterSessao: async () => undefined });
    await sincronizarAgora();
    expect(motor).not.toHaveBeenCalled();
    expect(estados.at(-1)).toEqual({ tipo: 'desligada' });
  });

  it('avisos do motor ficam guardados até serem dispensados', async () => {
    const aviso: Aviso = { reuniaoId: 'a', titulo: 'T', ficou: 'do outro aparelho', em: 1 };
    motor.mockResolvedValueOnce({ avisos: [aviso] });
    iniciar();
    await sincronizarAgora();
    expect(ultimosAvisos).toEqual([aviso]);
    expect(JSON.parse(localStorage.getItem('sync.avisos')!)).toEqual([aviso]);
    dispensarAviso('a');
    expect(ultimosAvisos).toEqual([]);
    expect(JSON.parse(localStorage.getItem('sync.avisos')!)).toEqual([]);
  });
});

describe('entrar e sair', () => {
  it('entrarComGoogle entra e sincroniza; sairDoGoogle sai e desliga', async () => {
    const { entrarComGoogle, sairDoGoogle } = await import('../../src/sync/agendador');
    iniciar();
    await entrarComGoogle();
    expect(sessao.entrar).toHaveBeenCalled();
    expect(motor).toHaveBeenCalledTimes(1);
    await sairDoGoogle();
    expect(sessao.sair).toHaveBeenCalled();
    expect(estados.at(-1)).toEqual({ tipo: 'desligada' });
  });

  it('entrar sem ID do cliente lança erro claro', async () => {
    const { entrarComGoogle } = await import('../../src/sync/agendador');
    iniciar({ obterSessao: async () => undefined });
    await expect(entrarComGoogle()).rejects.toThrow('Preencha o ID do cliente Google');
  });
});

describe('revisão — agendador', () => {
  it('erros em itens isolados: estado erro com a mensagem, mas a sincronização do resto conta', async () => {
    motor.mockResolvedValueOnce({ avisos: [], erros: ['Reunião X: falhou'], pendente: false });
    iniciar();
    await sincronizarAgora();
    expect(estados.at(-1)).toEqual({ tipo: 'erro', mensagem: 'Parte não sincronizou — Reunião X: falhou', ultima: 123 });
    expect(localStorage.getItem('sync.ultima')).toBe('123');
  });

  it('algo mudou durante a rodada: roda de novo depois da espera', async () => {
    motor.mockResolvedValueOnce({ avisos: [], erros: [], pendente: true });
    iniciar();
    await vi.advanceTimersByTimeAsync(0); // rodada inicial, que devolve pendente
    expect(motor).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4999);
    expect(motor).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(motor).toHaveBeenCalledTimes(2);
  });

  it('com navigator.locks, a rodada roda sob a trava "ata-sync" (uma aba por vez)', async () => {
    const nomes: string[] = [];
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request: async (nome: string, fn: () => Promise<void>) => { nomes.push(nome); return fn(); } },
    });
    iniciar();
    await sincronizarAgora();
    expect(nomes).toEqual(['ata-sync']);
    expect(motor).toHaveBeenCalledTimes(1);
    delete (navigator as any).locks;
  });

  it('recuperarVersao baixa a cópia como reunião nova e dispensa o aviso', async () => {
    const { recuperarVersao } = await import('../../src/sync/agendador');
    const recuperar = vi.fn(async () => ({ id: 'nova' }));
    const aviso: Aviso = { reuniaoId: 'a', titulo: 'T', ficou: 'deste aparelho', em: 1, copiaId: 'c1' };
    motor.mockResolvedValueOnce({ avisos: [aviso], erros: [], pendente: false });
    iniciar({ recuperar });
    await sincronizarAgora();
    expect(await recuperarVersao(aviso)).toBe('nova');
    expect(recuperar).toHaveBeenCalledWith(expect.anything(), 'c1');
    expect(ultimosAvisos).toEqual([]);
  });
});
