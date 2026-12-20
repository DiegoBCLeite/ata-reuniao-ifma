import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

const m = vi.hoisted(() => {
  const inst: { opts?: any; duracaoSeg: number; estado?: string; iniciar: any; pausar: any; retomar: any; encerrar: any } = {
    duracaoSeg: 42, iniciar: undefined, pausar: undefined, retomar: undefined, encerrar: undefined,
  };
  return { inst, instancias: [] as unknown[], obterReuniao: vi.fn(), salvarReuniao: vi.fn(), proximaPosicaoAudio: vi.fn(), listarMicrofones: vi.fn(),
    obterConfig: vi.fn(), enfileirar: vi.fn(), modeloBaixado: vi.fn() };
});
vi.mock('../../src/storage/db', () => ({
  obterReuniao: m.obterReuniao, salvarReuniao: m.salvarReuniao, proximaPosicaoAudio: m.proximaPosicaoAudio, obterConfig: m.obterConfig,
}));
vi.mock('../../src/fila/fila', () => ({ aoMudarFila: vi.fn(() => () => {}), enfileirar: m.enfileirar ?? vi.fn(),
  cancelar: vi.fn(), tentarDeNovo: vi.fn(), trocarOpcao: vi.fn(), dispensar: vi.fn() }));
vi.mock('../../src/ai/local/local', () => ({ modeloBaixado: m.modeloBaixado, suporteLocal: vi.fn(async () => ({ ok: true })) }));
vi.mock('../../src/recording/recovery', () => ({ reunioesInterrompidas: async () => [] }));
vi.mock('../../src/recording/recorder', () => ({
  listarMicrofones: m.listarMicrofones,
  Gravador: class {
    constructor(opts: any) { m.inst.opts = opts; m.instancias.push(this); }
    get estado() { return m.inst.estado ?? 'gravando'; }
    get duracaoSeg() { return m.inst.duracaoSeg; }
    iniciar() { return m.inst.iniciar(); }
    pausar() { return m.inst.pausar(); }
    retomar(d?: string) { return m.inst.retomar(d); }
    encerrar() { return m.inst.encerrar(); }
  },
}));

import { Gravacao } from '../../src/ui/Gravacao';
import { Home } from '../../src/ui/Home';
import { sessoesAtivas, encerrarSessao } from '../../src/ui/sessaoGravacao';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const nova = () => ({
  ...reuniaoExemplo, id: 'r1', estado: 'ficha' as const, marcacoes: [], duracaoSeg: 0,
  ficha: { ...reuniaoExemplo.ficha, horaInicio: undefined, horaFim: undefined },
});
const ultimoSalvo = () => m.salvarReuniao.mock.calls.at(-1)![0];

async function iniciarGravacao() {
  render(<Gravacao id="r1" />);
  fireEvent.click(await screen.findByText('Entendi, iniciar'));
  await screen.findByText('Pausar');
}

beforeEach(() => {
  window.location.hash = '#/reuniao/r1/gravar';
  m.obterReuniao.mockResolvedValue(nova());
  m.salvarReuniao.mockResolvedValue(undefined);
  m.proximaPosicaoAudio.mockResolvedValue({ indice: 3, segmento: 1, inicioSeg: 90 });
  m.listarMicrofones.mockResolvedValue({ padrao: 'Microfone (Realtek)', microfones: [{ deviceId: 'usb', label: 'Microfone USB' }] });
  m.inst.iniciar = vi.fn().mockResolvedValue(undefined);
  m.inst.pausar = vi.fn();
  m.inst.retomar = vi.fn().mockResolvedValue(undefined);
  m.inst.encerrar = vi.fn().mockResolvedValue({ duracaoSeg: 120 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); sessoesAtivas().forEach(encerrarSessao); m.instancias.length = 0; m.inst.estado = undefined; });

describe('Gravacao', () => {
  it('mostra o lembrete e lista os microfones', async () => {
    render(<Gravacao id="r1" />);
    expect(await screen.findByText(/Avise os participantes de que a reunião será gravada/)).toBeTruthy();
    expect(await screen.findByText('Microfone USB')).toBeTruthy();
    expect(screen.getByText('Padrão do sistema: Microfone (Realtek)')).toBeTruthy();
  });

  it('Entendi, iniciar começa a gravar, grava horaInicio e estado gravando', async () => {
    await iniciarGravacao();
    expect(m.inst.opts.posicaoInicial).toEqual({ indice: 3, segmento: 1, inicioSeg: 90 });
    const r = ultimoSalvo();
    expect(r.estado).toBe('gravando');
    expect(r.ficha.horaInicio).toMatch(/^\d\d:\d\d$/);
  });

  it('Pausar e Retomar atualizam o estado', async () => {
    await iniciarGravacao();
    fireEvent.click(screen.getByText('Pausar'));
    await screen.findByText('Retomar');
    expect(ultimoSalvo().estado).toBe('pausada');
    fireEvent.click(screen.getByText('Retomar'));
    await screen.findByText('Pausar');
    expect(m.inst.retomar).toHaveBeenCalled();
    expect(ultimoSalvo().estado).toBe('gravando');
  });

  it('Marcar momento salva a duração atual em marcacoes', async () => {
    await iniciarGravacao();
    fireEvent.click(screen.getByText('Marcar momento'));
    await waitFor(() => expect(ultimoSalvo().marcacoes).toEqual([42]));
  });

  it('Encerrar pede confirmação e só salva gravada depois de confirmar', async () => {
    await iniciarGravacao();
    m.salvarReuniao.mockClear();
    fireEvent.click(screen.getByText('Encerrar'));
    expect(await screen.findByText(/Encerrar a reunião\?/)).toBeTruthy();
    expect(m.inst.encerrar).not.toHaveBeenCalled();
    expect(m.salvarReuniao).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Sim, encerrar'));
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/r1/processar'));
    const r = ultimoSalvo();
    expect(r.estado).toBe('gravada');
    expect(r.duracaoSeg).toBe(120);
    expect(r.ficha.horaFim).toMatch(/^\d\d:\d\d$/);
  });

  it('Encerrar e transcrever depois enfileira com a opção padrão e volta ao início', async () => {
    m.obterConfig.mockResolvedValue({ padroes: {}, transcricaoPadrao: 'local' });
    m.modeloBaixado.mockResolvedValue(true);
    m.enfileirar.mockResolvedValue(undefined);
    await iniciarGravacao();
    fireEvent.click(screen.getByText('Encerrar'));
    fireEvent.click(await screen.findByText('Encerrar e transcrever depois'));
    await waitFor(() => expect(window.location.hash).toBe('#/'));
    expect(ultimoSalvo().estado).toBe('gravada');
    expect(m.enfileirar).toHaveBeenCalledWith('r1', 'local');
  });

  it('Encerrar e transcrever depois: recusar o download não enfileira, mas volta ao início', async () => {
    m.obterConfig.mockResolvedValue({ padroes: {}, transcricaoPadrao: 'local' });
    m.modeloBaixado.mockResolvedValue(false);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await iniciarGravacao();
    fireEvent.click(screen.getByText('Encerrar'));
    fireEvent.click(await screen.findByText('Encerrar e transcrever depois'));
    await waitFor(() => expect(window.location.hash).toBe('#/'));
    expect(confirmar).toHaveBeenCalled();
    expect(m.enfileirar).not.toHaveBeenCalled();
    expect(ultimoSalvo().estado).toBe('gravada');
    confirmar.mockRestore();
  });

  it('cancelar a confirmação mantém a gravação', async () => {
    await iniciarGravacao();
    fireEvent.click(screen.getByText('Encerrar'));
    fireEvent.click(await screen.findByText('Continuar gravando'));
    expect(m.inst.encerrar).not.toHaveBeenCalled();
    expect(screen.queryByText(/Encerrar a reunião\?/)).toBeNull();
  });

  it('eventos do gravador mostram a faixa vermelha em pt-BR', async () => {
    await iniciarGravacao();
    act(() => m.inst.opts.aoEvento('wakelock_perdido'));
    expect(await screen.findByText('O app saiu da tela. Mantenha-o aberto e com a tela ligada para não perder a gravação.')).toBeTruthy();
    act(() => m.inst.opts.aoEvento('erro'));
    expect(await screen.findByText('Erro na gravação. O que já foi gravado está salvo.')).toBeTruthy();
  });

  it('falha de armazenamento mostra o aviso na hora e a gravação continua', async () => {
    await iniciarGravacao();
    act(() => m.inst.opts.aoEvento('armazenamento_falhou'));
    expect(await screen.findByText('Não foi possível salvar o áudio no aparelho (espaço cheio?). Não feche o app; libere espaço — o áudio está guardado na memória e será salvo assim que possível.')).toBeTruthy();
    expect(screen.getByText('Pausar')).toBeTruthy();
  });

  it('microfone desconectado pausa e mostra o aviso', async () => {
    await iniciarGravacao();
    act(() => m.inst.opts.aoEvento('microfone_desconectado'));
    expect(await screen.findByText('O microfone foi desconectado. Escolha outro microfone e toque em Retomar.')).toBeTruthy();
    await screen.findByText('Retomar');
    await waitFor(() => expect(ultimoSalvo().estado).toBe('pausada'));
  });

  it('avisa em iOS', async () => {
    const original = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', configurable: true });
    render(<Gravacao id="r1" />);
    expect(await screen.findByText(/Gravações longas não são garantidas neste aparelho/)).toBeTruthy();
    Object.defineProperty(navigator, 'userAgent', { value: original, configurable: true });
  });
});

describe('Gravacao - sessão, falhas e guarda de estado', () => {
  it('desmontar no meio da gravação e remontar reata o mesmo Gravador', async () => {
    await iniciarGravacao();
    expect(m.instancias).toHaveLength(1);
    cleanup();
    expect(m.inst.pausar).not.toHaveBeenCalled();
    expect(m.inst.encerrar).not.toHaveBeenCalled();
    m.obterReuniao.mockResolvedValue({ ...nova(), estado: 'gravando' });
    render(<Gravacao id="r1" />);
    await screen.findByText('Pausar');
    expect(screen.queryByText('Entendi, iniciar')).toBeNull();
    expect(m.instancias).toHaveLength(1);
    act(() => m.inst.opts.aoEvento('erro'));
    expect(await screen.findByText('Erro na gravação. O que já foi gravado está salvo.')).toBeTruthy();
  });

  it('Home mostra "Gravação em andamento" com sessão viva e não oferece Continuar gravando', async () => {
    await iniciarGravacao();
    cleanup();
    render(<Home />);
    expect(await screen.findByText('Gravação em andamento')).toBeTruthy();
    fireEvent.click(screen.getByText('Voltar para a gravação'));
    expect(window.location.hash).toBe('#/reuniao/r1/gravar');
    expect(screen.queryByText('Há uma gravação interrompida')).toBeNull();
  });

  it('Home bloqueia "Nova reunião" com gravação ativa; outra reunião não começa a gravar', async () => {
    await iniciarGravacao();
    cleanup();
    render(<Home />);
    expect(await screen.findByText('Encerre a gravação em andamento antes de começar uma nova reunião.')).toBeTruthy();
    expect((screen.getByText('Nova reunião') as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    m.obterReuniao.mockResolvedValue({ ...nova(), id: 'r2' });
    render(<Gravacao id="r2" />);
    fireEvent.click(await screen.findByText('Entendi, iniciar'));
    expect(await screen.findByText(/Já há outra reunião sendo gravada/)).toBeTruthy();
    expect(m.instancias).toHaveLength(1);
  });

  it('falha ao salvar após iniciar mantém fase gravando e não cria segundo Gravador', async () => {
    m.salvarReuniao.mockRejectedValue(new Error('disco'));
    render(<Gravacao id="r1" />);
    fireEvent.click(await screen.findByText('Entendi, iniciar'));
    await screen.findByText('Pausar');
    expect(await screen.findByText('Não foi possível salvar o estado da reunião; a gravação continua.')).toBeTruthy();
    expect(screen.queryByText('Entendi, iniciar')).toBeNull();
    expect(m.instancias).toHaveLength(1);
  });

  it.each(['gravada', 'transcrita', 'conferida', 'redigida'] as const)('estado %s redireciona para processar', async (estado) => {
    m.obterReuniao.mockResolvedValue({ ...nova(), estado });
    render(<Gravacao id="r1" />);
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/r1/processar'));
    expect(screen.queryByText('Entendi, iniciar')).toBeNull();
    expect(m.instancias).toHaveLength(0);
  });

  it('reunião inexistente mostra "Reunião não encontrada"', async () => {
    m.obterReuniao.mockResolvedValue(undefined);
    render(<Gravacao id="r1" />);
    expect(await screen.findByText('Reunião não encontrada')).toBeTruthy();
    expect(screen.getByText('Voltar ao início')).toBeTruthy();
  });
});
