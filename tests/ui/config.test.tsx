import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

const db = vi.hoisted(() => ({
  obterConfig: vi.fn(), salvarConfig: vi.fn(), listarGrupos: vi.fn(), excluirGrupo: vi.fn(),
}));
vi.mock('../../src/storage/db', () => db);
const local = vi.hoisted(() => ({ suporteLocal: vi.fn(), modeloBaixado: vi.fn() }));
vi.mock('../../src/ai/local/local', () => local);

import { Config } from '../../src/ui/Config';
import { Grupos } from '../../src/ui/Grupos';

beforeEach(() => {
  db.obterConfig.mockResolvedValue({
    modeloTranscricao: 'gemini-transcribe-1', modeloRedacao: 'gemini-flash-latest',
    modeloWhisper: 'whisper-large-v3-turbo', padroes: {},
  });
  db.salvarConfig.mockResolvedValue(undefined);
  local.suporteLocal.mockResolvedValue({ ok: true, placa: 'nvidia ada RTX 4050' });
  db.listarGrupos.mockResolvedValue([{ id: 'g1', nome: 'Meu grupo', base: { convocados: [{ nome: 'A', funcao: 'B' }] } }]);
  db.excluirGrupo.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Config', () => {
  it('mostra o passo a passo da chave do Gemini aberto quando não há chave, e ele não fecha ao digitar', async () => {
    const { container } = render(<Config />);
    const campo = await screen.findByLabelText('Chave do Gemini');
    const tutorial = container.querySelector('details.tutorial') as HTMLDetailsElement;
    expect(tutorial.open).toBe(true);
    expect(screen.getByRole('link', { name: 'aistudio.google.com/apikey' }).getAttribute('href')).toBe('https://aistudio.google.com/apikey');
    fireEvent.input(campo, { target: { value: 'k1' } });
    expect(tutorial.open).toBe(true);
  });

  it('com a chave já salva, o passo a passo começa fechado', async () => {
    db.obterConfig.mockResolvedValue({ geminiKey: 'k', modeloTranscricao: 'a', modeloRedacao: 'b', modeloWhisper: 'c', padroes: {} });
    const { container } = render(<Config />);
    await screen.findByLabelText('Chave do Gemini');
    expect((container.querySelector('details.tutorial') as HTMLDetailsElement).open).toBe(false);
  });

  it('chaves são campos de senha com mostrar/ocultar e modelos vêm preenchidos', async () => {
    render(<Config />);
    const chave = (await screen.findByLabelText('Chave do Gemini')) as HTMLInputElement;
    expect(chave.type).toBe('password');
    fireEvent.click(screen.getByLabelText('Mostrar Chave do Gemini'));
    expect(chave.type).toBe('text');
    expect((screen.getByLabelText('Modelo Whisper (Groq)') as HTMLInputElement).value).toBe('whisper-large-v3-turbo');
  });

  it('salva a configuração com as chaves e os padrões', async () => {
    render(<Config />);
    fireEvent.input(await screen.findByLabelText('Chave do Gemini'), { target: { value: 'k1' } });
    fireEvent.input(screen.getByLabelText('Sigla'), { target: { value: 'DE-SJP' } });
    fireEvent.input(screen.getByLabelText('Secretário(a) - nome'), { target: { value: 'Maria' } });
    fireEvent.click(screen.getByText('Salvar configuração'));
    await waitFor(() => expect(db.salvarConfig).toHaveBeenCalled());
    const c = db.salvarConfig.mock.calls[0][0];
    expect(c.geminiKey).toBe('k1');
    expect(c.padroes.sigla).toBe('DE-SJP');
    expect(c.padroes.secretario).toEqual({ nome: 'Maria', funcao: '' });
    expect(await screen.findByText('Configuração salva.')).toBeTruthy();
  });
});

describe('Config — transcrição', () => {
  it('salva a transcrição padrão e o modelo, e mostra a placa de vídeo', async () => {
    render(<Config />);
    expect(await screen.findByText('Placa de vídeo em uso: nvidia ada RTX 4050')).toBeTruthy();
    fireEvent.click(await screen.findByLabelText(/Neste computador/));
    fireEvent.change(screen.getByLabelText('Modelo deste computador'), { target: { value: 'turbo' } });
    fireEvent.click(screen.getByText('Salvar configuração'));
    await waitFor(() => expect(db.salvarConfig).toHaveBeenCalled());
    const c = db.salvarConfig.mock.calls[0][0];
    expect(c.transcricaoPadrao).toBe('local');
    expect(c.modeloLocal).toBe('turbo');
  });

  it('sem suporte mostra o motivo e não oferece Neste computador', async () => {
    local.suporteLocal.mockResolvedValue({ ok: false, motivo: 'sem WebGPU' });
    render(<Config />);
    expect(await screen.findByText('Este navegador não permite a transcrição neste computador (sem WebGPU).')).toBeTruthy();
    expect(screen.queryByLabelText(/Neste computador/)).toBeNull();
    expect(screen.queryByLabelText('Modelo deste computador')).toBeNull();
  });
});

describe('Grupos', () => {
  it('lista e exclui grupos', async () => {
    render(<Grupos />);
    expect(await screen.findByText('Meu grupo')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Excluir grupo Meu grupo'));
    await waitFor(() => expect(db.excluirGrupo).toHaveBeenCalledWith('g1'));
    await waitFor(() => expect(screen.queryByText('Meu grupo')).toBeNull());
  });
});
