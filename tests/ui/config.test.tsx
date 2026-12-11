import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

const db = vi.hoisted(() => ({
  obterConfig: vi.fn(), salvarConfig: vi.fn(), listarGrupos: vi.fn(), excluirGrupo: vi.fn(),
}));
vi.mock('../../src/storage/db', () => db);

import { Config } from '../../src/ui/Config';
import { Grupos } from '../../src/ui/Grupos';

beforeEach(() => {
  db.obterConfig.mockResolvedValue({
    modeloTranscricao: 'gemini-transcribe-1', modeloRedacao: 'gemini-flash-latest',
    modeloWhisper: 'whisper-large-v3-turbo', padroes: {},
  });
  db.salvarConfig.mockResolvedValue(undefined);
  db.listarGrupos.mockResolvedValue([{ id: 'g1', nome: 'Meu grupo', base: { convocados: [{ nome: 'A', funcao: 'B' }] } }]);
  db.excluirGrupo.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Config', () => {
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

describe('Grupos', () => {
  it('lista e exclui grupos', async () => {
    render(<Grupos />);
    expect(await screen.findByText('Meu grupo')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Excluir grupo Meu grupo'));
    await waitFor(() => expect(db.excluirGrupo).toHaveBeenCalledWith('g1'));
    await waitFor(() => expect(screen.queryByText('Meu grupo')).toBeNull());
  });
});
