import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarSessaoGoogle } from '../../src/sync/google';
import { ErroAutenticacao } from '../../src/sync/drive';

type Resposta = { access_token?: string; expires_in?: number; error?: string };
let respostas: Resposta[];
let pedidos: Array<{ config: any; prompt?: string }>;
const revoke = vi.fn((_t: string, feito: () => void) => feito());

beforeEach(() => {
  localStorage.clear();
  respostas = [];
  pedidos = [];
  revoke.mockClear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_000_000);
  (window as any).google = {
    accounts: {
      oauth2: {
        initTokenClient: (config: any) => ({
          requestAccessToken: (o?: { prompt?: string }) => {
            pedidos.push({ config, prompt: o?.prompt });
            const r = respostas.shift() ?? { error: 'sem resposta' };
            queueMicrotask(() => config.callback(r));
          },
        }),
        revoke,
      },
    },
  };
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as any).google;
});

const carregar = async () => {};

describe('criarSessaoGoogle', () => {
  it('entrar pede o escopo drive.appdata com consentimento e marca conectado', async () => {
    respostas.push({ access_token: 'T1', expires_in: 3600 });
    const s = criarSessaoGoogle('CID', carregar);
    expect(s.conectado()).toBe(false);
    await s.entrar();
    expect(pedidos[0].config.client_id).toBe('CID');
    expect(pedidos[0].config.scope).toBe('https://www.googleapis.com/auth/drive.appdata');
    expect(pedidos[0].prompt).toBe('consent');
    expect(s.conectado()).toBe(true);
    expect(await s.token()).toBe('T1');
    expect(pedidos).toHaveLength(1);
  });

  it('token vencido (a menos de 1 min do fim) é renovado sem tela', async () => {
    respostas.push({ access_token: 'T1', expires_in: 3600 }, { access_token: 'T2', expires_in: 3600 });
    const s = criarSessaoGoogle('CID', carregar);
    await s.entrar();
    vi.setSystemTime(1_000_000 + 3_550_000);
    expect(await s.token()).toBe('T2');
    expect(pedidos[1].prompt).toBe('');
  });

  it('sem token em memória (app reaberto) pede com prompt vazio', async () => {
    localStorage.setItem('sync.conectado', '1');
    respostas.push({ access_token: 'T9', expires_in: 3600 });
    const s = criarSessaoGoogle('CID', carregar);
    expect(await s.token()).toBe('T9');
    expect(pedidos[0].prompt).toBe('');
  });

  it('pedidos simultâneos compartilham uma só renovação', async () => {
    localStorage.setItem('sync.conectado', '1');
    respostas.push({ access_token: 'T9', expires_in: 3600 });
    const s = criarSessaoGoogle('CID', carregar);
    expect(await Promise.all([s.token(), s.token()])).toEqual(['T9', 'T9']);
    expect(pedidos).toHaveLength(1);
  });

  it('erro do Google vira ErroAutenticacao', async () => {
    respostas.push({ error: 'interaction_required' });
    const s = criarSessaoGoogle('CID', carregar);
    await expect(s.token()).rejects.toBeInstanceOf(ErroAutenticacao);
  });

  it('sair revoga o token e esquece a conexão', async () => {
    respostas.push({ access_token: 'T1', expires_in: 3600 });
    const s = criarSessaoGoogle('CID', carregar);
    await s.entrar();
    await s.sair();
    expect(revoke).toHaveBeenCalledWith('T1', expect.any(Function));
    expect(s.conectado()).toBe(false);
  });
});
