import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import type { Reuniao } from '../../src/domain/types';

const db = vi.hoisted(() => ({ obterReuniao: vi.fn(), salvarReuniao: vi.fn(), obterConfig: vi.fn() }));
vi.mock('../../src/storage/db', () => db);
const groq = vi.hoisted(() => ({ transcreverGroq: vi.fn() }));
vi.mock('../../src/ai/groq', () => groq);

import { PlanoB } from '../../src/ui/PlanoB';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const transcricao = {
  origem: 'groq' as const,
  falantes: [{ id: '?', confianca: 'baixa' as const }],
  segmentos: [{ id: 'a', inicio: 65, fim: 70, falanteId: '?', texto: 'Vamos falar do almoço de sexta.' }],
};
const base = (): Reuniao => ({ ...reuniaoExemplo, id: 'r1', estado: 'gravada', transcricao: undefined, presentes: [], rascunho: undefined });
const RESP = '## DISCUSSÃO\nTexto.\n\n## ENCAMINHAMENTOS\n- Um.\n- Dois.\n\n## FALAS NÃO REGISTRADAS\n- [01:05–01:10] Ana | fora_da_pauta | Almoço | "Vamos falar do almoço de sexta."';

let escrever: ReturnType<typeof vi.fn>;
beforeEach(() => {
  Object.values(db).forEach((m) => m.mockReset());
  groq.transcreverGroq.mockReset();
  db.obterConfig.mockResolvedValue({ groqKey: 'G', modeloWhisper: 'w' });
  escrever = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: escrever }, configurable: true });
  window.location.hash = '#/reuniao/r1/planob';
});
afterEach(cleanup);

describe('PlanoB', () => {
  it('transcreve com a Groq, salva, copia o pacote e usa a resposta', async () => {
    db.obterReuniao.mockResolvedValue(base());
    groq.transcreverGroq.mockResolvedValue(transcricao);
    render(<PlanoB id="r1" />);

    await screen.findByRole('button', { name: 'Copiar pacote' });
    expect(db.salvarReuniao).toHaveBeenCalledWith(expect.objectContaining({ estado: 'transcrita', transcricao }));
    expect(screen.getByRole('link', { name: 'ChatGPT' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copiar pacote' }));
    await waitFor(() => expect(escrever).toHaveBeenCalled());
    expect(escrever.mock.calls[0][0]).toContain('## FALAS NÃO REGISTRADAS');
    expect(escrever.mock.calls[0][0]).toContain('Vamos falar do almoço de sexta.');

    fireEvent.input(screen.getByLabelText('Cole aqui a resposta do assistente'), { target: { value: RESP } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta resposta' }));
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/r1/resultado'));
    const salva = db.salvarReuniao.mock.calls.at(-1)![0] as Reuniao;
    expect(salva.estado).toBe('redigida');
    expect(salva.rascunho!.encaminhamentos).toEqual(['Um.', 'Dois.']);
    expect(salva.rascunho!.naoRegistradas).toHaveLength(1);
    expect(salva.presentes).toEqual(reuniaoExemplo.ficha.convocados);
    expect(salva.ausentes).toEqual([]);
  });

  it('reaproveita transcrição da Groq já salva', async () => {
    db.obterReuniao.mockResolvedValue({ ...base(), transcricao, estado: 'transcrita' });
    render(<PlanoB id="r1" />);
    await screen.findByRole('button', { name: 'Copiar pacote' });
    expect(groq.transcreverGroq).not.toHaveBeenCalled();
  });

  it('resposta inválida mostra a mensagem e mantém o texto', async () => {
    db.obterReuniao.mockResolvedValue({ ...base(), transcricao, estado: 'transcrita' });
    render(<PlanoB id="r1" />);
    const caixa = (await screen.findByLabelText('Cole aqui a resposta do assistente')) as HTMLTextAreaElement;
    fireEvent.input(caixa, { target: { value: '## ENCAMINHAMENTOS\n- a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta resposta' }));
    await screen.findByText(/não tem a seção "## DISCUSSÃO"/);
    expect(caixa.value).toBe('## ENCAMINHAMENTOS\n- a');
    expect(window.location.hash).toBe('#/reuniao/r1/planob');
  });

  it('falha da Groq mostra o erro e permite tentar de novo', async () => {
    db.obterReuniao.mockResolvedValue(base());
    groq.transcreverGroq.mockRejectedValueOnce(new Error('Configure a chave da Groq')).mockResolvedValue(transcricao);
    render(<PlanoB id="r1" />);
    await screen.findByText('Configure a chave da Groq');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await screen.findByRole('button', { name: 'Copiar pacote' });
  });
});

describe('PlanoB - volta ao Gemini', () => {
  it('Prefiro que o app redija com o Gemini guarda a escolha e as presenças', async () => {
    db.obterReuniao.mockResolvedValue({ ...base(), transcricao, estado: 'transcrita', opcaoAta: 'assistente' });
    render(<PlanoB id="r1" />);
    fireEvent.click(await screen.findByText('Prefiro que o app redija com o Gemini'));
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/r1/resultado'));
    expect(db.salvarReuniao.mock.calls.at(-1)![0]).toMatchObject({ opcaoAta: 'gemini', estado: 'conferida', presentes: reuniaoExemplo.ficha.convocados });
  });
});

describe('PlanoB - revisão final', () => {
  const gemini = {
    origem: 'gemini' as const,
    falantes: [{ id: 'F1', confianca: 'alta' as const, nomeConfirmado: 'Ana' }],
    segmentos: [{ id: 's1', inicio: 0, fim: 5, falanteId: 'F1', texto: 'Bom dia.' }],
  };

  it('transcrição do Gemini já conferida: não chama a Groq e mantém presentes/ausentes', async () => {
    const presentes = [reuniaoExemplo.ficha.convocados[0]];
    const ausentes = [{ pessoa: reuniaoExemplo.ficha.convocados[1], motivo: 'Férias' }];
    db.obterReuniao.mockResolvedValue({ ...base(), transcricao: gemini, estado: 'conferida', presentes, ausentes });
    render(<PlanoB id="r1" />);
    await screen.findByRole('button', { name: 'Copiar pacote' });
    expect(groq.transcreverGroq).not.toHaveBeenCalled();
    expect(screen.queryByText('3. Confira as presenças')).toBeNull();
    fireEvent.input(screen.getByLabelText('Cole aqui a resposta do assistente'), { target: { value: RESP } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta resposta' }));
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/r1/resultado'));
    const salva = db.salvarReuniao.mock.calls.at(-1)![0] as Reuniao;
    expect(salva.transcricao).toEqual(gemini);
    expect(salva.presentes).toEqual(presentes);
    expect(salva.ausentes).toEqual(ausentes);
  });

  it('transcrição da Groq: a lista de convocados decide presentes e ausentes (com motivo)', async () => {
    db.obterReuniao.mockResolvedValue({ ...base(), transcricao, estado: 'transcrita', ausentes: [] });
    render(<PlanoB id="r1" />);
    await screen.findByText('3. Confira as presenças');
    const [primeiro, segundo] = reuniaoExemplo.ficha.convocados;
    fireEvent.click(screen.getByLabelText(`${segundo.nome} — presente`));
    fireEvent.input(await screen.findByLabelText(`Motivo da ausência de ${segundo.nome}`), { target: { value: 'Licença' } });
    fireEvent.input(screen.getByLabelText('Cole aqui a resposta do assistente'), { target: { value: RESP } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta resposta' }));
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/r1/resultado'));
    const salva = db.salvarReuniao.mock.calls.at(-1)![0] as Reuniao;
    expect(salva.presentes).toContainEqual(primeiro);
    expect(salva.presentes).not.toContainEqual(segundo);
    expect(salva.ausentes).toEqual([{ pessoa: segundo, motivo: 'Licença' }]);
  });

  it('transcrição deste computador já conferida: ainda pede as presenças (não identifica falantes)', async () => {
    db.obterReuniao.mockResolvedValue({ ...base(), transcricao: { ...transcricao, origem: 'local' }, estado: 'conferida', ausentes: [] });
    render(<PlanoB id="r1" />);
    expect(await screen.findByText('3. Confira as presenças')).toBeTruthy();
    expect(screen.getByText('A transcrição feita neste computador está pronta (sem identificar quem fala).')).toBeTruthy();
    expect(groq.transcreverGroq).not.toHaveBeenCalled();
  });

  it('não sobrescreve a edição manual sem confirmar', async () => {
    db.obterReuniao.mockResolvedValue({ ...base(), transcricao, estado: 'redigida', ataHtmlEditada: '<p>minha</p>' });
    const conf = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<PlanoB id="r1" />);
    fireEvent.input(await screen.findByLabelText('Cole aqui a resposta do assistente'), { target: { value: RESP } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta resposta' }));
    await waitFor(() => expect(conf).toHaveBeenCalled());
    expect(db.salvarReuniao).not.toHaveBeenCalled();
    conf.mockRestore();
  });

  it('sair da tela cancela a transcrição da Groq', async () => {
    db.obterReuniao.mockResolvedValue(base());
    let sinal: AbortSignal | undefined;
    groq.transcreverGroq.mockImplementation((_r, _c, _p, o?: { sinal?: AbortSignal }) => { sinal = o?.sinal; return new Promise(() => {}); });
    render(<PlanoB id="r1" />);
    await waitFor(() => expect(sinal).toBeDefined());
    cleanup();
    await waitFor(() => expect(sinal!.aborted).toBe(true));
  });

  it('erro da Groq usa o texto da Groq, não o do Gemini', async () => {
    const { ErroCota } = await import('../../src/ai/http');
    db.obterReuniao.mockResolvedValue(base());
    groq.transcreverGroq.mockRejectedValue(new ErroCota('Groq'));
    render(<PlanoB id="r1" />);
    expect(await screen.findByText(/A cota da Groq acabou/)).toBeTruthy();
  });
});
