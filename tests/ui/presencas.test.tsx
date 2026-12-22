import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import type { Reuniao } from '../../src/domain/types';

const db = vi.hoisted(() => ({ salvarReuniao: vi.fn() }));
vi.mock('../../src/storage/db', () => db);

import { PresencasSemFalantes } from '../../src/ui/PresencasSemFalantes';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const convocados = [{ nome: 'Ana', funcao: 'Professora' }, { nome: 'Bruno', funcao: 'Pedagogo' }];
const base = (extra: Partial<Reuniao> = {}): Reuniao => ({
  ...reuniaoExemplo, id: 'r1', estado: 'transcrita', presentes: [], ausentes: [], rascunho: undefined,
  ficha: { ...reuniaoExemplo.ficha, convocados },
  transcricao: { origem: 'local', falantes: [{ id: '?', confianca: 'baixa' }], segmentos: [] }, ...extra,
});

beforeEach(() => { db.salvarReuniao.mockResolvedValue(undefined); window.location.hash = '#/reuniao/r1/processar'; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('PresencasSemFalantes', () => {
  it('Gerar ata salva presentes e ausentes e vai para o resultado', async () => {
    render(<PresencasSemFalantes reuniao={base()} />);
    expect(screen.getByText(/A ata vai deduzir quem falou pelo contexto e marcar \[conferir\]/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Bruno — presente/));
    fireEvent.input(screen.getByLabelText('Motivo da ausência de Bruno'), { target: { value: 'Férias' } });
    fireEvent.click(screen.getByText('Gerar ata'));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    const salvo = db.salvarReuniao.mock.calls[0][0] as Reuniao;
    expect(salvo.estado).toBe('conferida');
    expect(salvo.presentes.map((p) => p.nome)).toEqual(['Ana']);
    expect(salvo.ausentes).toEqual([{ pessoa: convocados[1], motivo: 'Férias' }]);
    expect(window.location.hash).toBe('#/reuniao/r1/resultado');
  });

  it('com ata já redigida: mantém o rascunho e marca falantesAlterados se as presenças mudaram', async () => {
    const rascunho = { discussao: 'x', encaminhamentos: [], naoRegistradas: [] };
    render(<PresencasSemFalantes reuniao={base({ estado: 'redigida', rascunho, presentes: convocados })} />);
    fireEvent.click(screen.getByLabelText(/Bruno — presente/));
    fireEvent.click(screen.getByText('Gerar ata'));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    const salvo = db.salvarReuniao.mock.calls[0][0] as Reuniao;
    expect(salvo.estado).toBe('redigida');
    expect(salvo.rascunho).toEqual(rascunho);
    expect(salvo.falantesAlterados).toBe(true);
  });

  it('link do Plano B', () => {
    render(<PresencasSemFalantes reuniao={base()} />);
    expect(screen.getByText('Construir a ata em outro assistente').getAttribute('href')).toBe('#/reuniao/r1/planob');
  });
});
