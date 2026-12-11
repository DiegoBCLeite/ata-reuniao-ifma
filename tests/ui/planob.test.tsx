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
    expect(screen.getByText(/Cole no Claude\.ai e copie a resposta inteira/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copiar pacote' }));
    await waitFor(() => expect(escrever).toHaveBeenCalled());
    expect(escrever.mock.calls[0][0]).toContain('## FALAS NÃO REGISTRADAS');
    expect(escrever.mock.calls[0][0]).toContain('Vamos falar do almoço de sexta.');

    fireEvent.input(screen.getByLabelText('Cole aqui a resposta do Claude'), { target: { value: RESP } });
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
    const caixa = (await screen.findByLabelText('Cole aqui a resposta do Claude')) as HTMLTextAreaElement;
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
