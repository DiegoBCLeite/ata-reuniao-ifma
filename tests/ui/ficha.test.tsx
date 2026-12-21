import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

const db = vi.hoisted(() => ({
  listarGrupos: vi.fn(),
  obterConfig: vi.fn(),
  salvarGrupo: vi.fn(),
  salvarReuniao: vi.fn(),
}));
vi.mock('../../src/storage/db', () => db);

import { Ficha } from '../../src/ui/Ficha';

const grupo = {
  id: 'g1', nome: 'Conselho de Classe',
  base: {
    setor: 'Departamento de Ensino', sigla: 'DE-SJP',
    presidente: { nome: 'Helena', funcao: 'Chefe' },
    convocados: [{ nome: 'Ana Souza', funcao: 'Professora' }, { nome: 'Bruno Lima', funcao: 'Pedagogo' }],
  },
};

beforeEach(() => {
  window.location.hash = '#/nova';
  db.listarGrupos.mockResolvedValue([grupo]);
  db.obterConfig.mockResolvedValue({ padroes: { setor: 'Departamento de Ensino', sigla: 'DE-SJP', secretario: { nome: 'Sec', funcao: 'TAE' } } });
  db.salvarReuniao.mockResolvedValue(undefined);
  db.salvarGrupo.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const preencher = (rotulo: string, v: string) =>
  fireEvent.input(screen.getByLabelText(rotulo), { target: { value: v } });

describe('Ficha', () => {
  it('sem pauta mostra o erro e não salva', async () => {
    render(<Ficha />);
    preencher('Motivo da reunião', 'Conselho');
    preencher('Convocado 1 - nome', 'Ana');
    preencher('Convocado 2 - nome', 'Bruno');
    fireEvent.click(screen.getByText('Salvar e ir para gravação'));
    expect(await screen.findByText('Informe ao menos um item de pauta')).toBeTruthy();
    expect(db.salvarReuniao).not.toHaveBeenCalled();
  });

  it('mostra as mensagens de motivo e convocados', async () => {
    render(<Ficha />);
    fireEvent.click(screen.getByText('Salvar e ir para gravação'));
    expect(await screen.findByText('Informe o motivo da reunião')).toBeTruthy();
    expect(screen.getByText('Informe ao menos dois convocados')).toBeTruthy();
  });

  it('escolher um grupo preenche os convocados', async () => {
    render(<Ficha />);
    await screen.findByText('Conselho de Classe');
    fireEvent.change(screen.getByLabelText('Usar grupo'), { target: { value: 'g1' } });
    await waitFor(() => expect((screen.getByLabelText('Convocado 1 - nome') as HTMLInputElement).value).toBe('Ana Souza'));
    expect((screen.getByLabelText('Convocado 2 - nome') as HTMLInputElement).value).toBe('Bruno Lima');
  });

  it('pré-preenche setor e sigla dos padrões da config', async () => {
    render(<Ficha />);
    await waitFor(() => expect((screen.getByLabelText('Sigla') as HTMLInputElement).value).toBe('DE-SJP'));
  });

  it('ficha válida cria a reunião e vai para a gravação', async () => {
    render(<Ficha />);
    await waitFor(() => expect((screen.getByLabelText('Sigla') as HTMLInputElement).value).toBe('DE-SJP')); // padrões (secretário) carregados
    preencher('Motivo da reunião', 'Conselho');
    preencher('Convocado 1 - nome', 'Ana');
    preencher('Convocado 2 - nome', 'Bruno');
    preencher('Item de pauta 1', 'Notas');
    preencher('Nomes que podem ser citados (um por linha, opcional)', 'Fulano\n\n Beltrano ');
    fireEvent.click(screen.getByText('Salvar e ir para gravação'));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    const r = db.salvarReuniao.mock.calls[0][0];
    expect(r.estado).toBe('ficha');
    expect(r.presentes).toEqual([]);
    expect(r.marcacoes).toEqual([]);
    expect(r.ficha.pauta).toEqual(['Notas']);
    expect(r.ficha.nomesCitaveis).toEqual(['Fulano', 'Beltrano']);
    expect(r.ficha.opcoes).toEqual({ incluirAusencias: true, discussaoEncaminhamentosJuntos: false });
    expect(window.location.hash).toBe(`#/reuniao/${r.id}/gravar`);
  });

  it('salvar como grupo grava o grupo com os convocados', async () => {
    render(<Ficha />);
    preencher('Convocado 1 - nome', 'Ana');
    preencher('Nome do grupo', 'Meu grupo');
    fireEvent.click(screen.getByText('Salvar como grupo'));
    await waitFor(() => expect(db.salvarGrupo).toHaveBeenCalled());
    const g = db.salvarGrupo.mock.calls[0][0];
    expect(g.nome).toBe('Meu grupo');
    expect(g.base.convocados).toEqual([{ nome: 'Ana', funcao: '' }]);
  });

  it('o grupo guarda e reaplica pauta, motivo, nomes citáveis e modelo de ata', async () => {
    render(<Ficha />);
    fireEvent.change(screen.getByLabelText('Modelo de ata'), { target: { value: 'conselho-classe' } });
    await waitFor(() => expect((screen.getByLabelText('Item de pauta 1') as HTMLInputElement).value).toMatch(/^Abertura/));
    preencher('Motivo da reunião', 'Conselho Final');
    preencher('Convocado 1 - nome', 'Ana');
    preencher('Nomes que podem ser citados (um por linha, opcional)', 'Fulano\nBeltrano');
    preencher('Nome do grupo', 'CC 2º M');
    fireEvent.click(screen.getByText('Salvar como grupo'));
    await waitFor(() => expect(db.salvarGrupo).toHaveBeenCalled());
    const g = db.salvarGrupo.mock.calls[0][0];
    expect(g.base.tipoReuniao).toBe('conselho-classe');
    expect(g.base.motivo).toBe('Conselho Final');
    expect(g.base.nomesCitaveis).toEqual(['Fulano', 'Beltrano']);
    expect(g.base.pauta.length).toBe(6);

    cleanup();
    db.listarGrupos.mockResolvedValue([g]);
    render(<Ficha />);
    await screen.findByText('CC 2º M');
    fireEvent.change(screen.getByLabelText('Usar grupo'), { target: { value: g.id } });
    await waitFor(() => expect((screen.getByLabelText('Motivo da reunião') as HTMLTextAreaElement).value).toBe('Conselho Final'));
    expect((screen.getByLabelText('Modelo de ata') as HTMLSelectElement).value).toBe('conselho-classe');
    expect((screen.getByLabelText('Nomes que podem ser citados (um por linha, opcional)') as HTMLTextAreaElement).value).toBe('Fulano\nBeltrano');
    expect(screen.getByText(/identificados pela IA na transcrição/)).toBeTruthy();
  });

  it('no modelo de conselho, não pede os quadros antes da gravação', async () => {
    render(<Ficha />);
    await waitFor(() => expect((screen.getByLabelText('Sigla') as HTMLInputElement).value).toBe('DE-SJP'));
    fireEvent.change(screen.getByLabelText('Modelo de ata'), { target: { value: 'conselho-classe' } });
    expect(screen.queryByText('Resultado final da deliberação')).toBeNull();
    preencher('Motivo da reunião', 'Conselho');
    preencher('Convocado 1 - nome', 'Ana');
    preencher('Convocado 2 - nome', 'Bruno');
    fireEvent.click(screen.getByText('Salvar e ir para gravação'));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    const r = db.salvarReuniao.mock.calls[0][0];
    expect(r.ficha.tipoReuniao).toBe('conselho-classe');
    expect(r.ficha.conselho).toBeUndefined();
    expect(r.ficha.pauta.length).toBe(6);
  });
});

describe('validarFicha - secretário', () => {
  it('exige o nome do(a) secretário(a) (usado no fecho da ata)', async () => {
    const { validarFicha, fichaInicial } = await import('../../src/ui/Ficha');
    const f = { ...fichaInicial(), motivo: 'm', pauta: ['p'], convocados: [{ nome: 'A', funcao: '' }, { nome: 'B', funcao: '' }] };
    expect(validarFicha(f)).toEqual(['Informe o nome do(a) secretário(a)']);
    expect(validarFicha({ ...f, secretario: { nome: 'Sec', funcao: '' } })).toEqual([]);
  });
});

describe('Ficha: servidores do campus e motivo do conselho', () => {
  it('escolher o presidente na lista preenche nome e função', async () => {
    render(<Ficha />);
    fireEvent.change(screen.getByLabelText('Presidente - escolher servidor'), { target: { value: 'Nilma Silva Rego' } });
    await waitFor(() => expect((screen.getByLabelText('Presidente - nome') as HTMLInputElement).value).toBe('Nilma Silva Rego'));
    expect((screen.getByLabelText('Presidente - função') as HTMLInputElement).value).toBe('Assistente Social');
  });

  it('marcar um servidor ocupa a primeira linha vazia de convocados e desmarcar o retira', async () => {
    render(<Ficha />);
    const caixa = screen.getByLabelText(/Nilma Silva Rego/) as HTMLInputElement;
    fireEvent.click(caixa);
    await waitFor(() => expect((screen.getByLabelText('Convocado 1 - nome') as HTMLInputElement).value).toBe('Nilma Silva Rego'));
    expect((screen.getByLabelText('Convocado 1 - SIAPE/Matrícula') as HTMLInputElement).value).toBe('1871713');
    fireEvent.click(screen.getByLabelText(/Nilma Silva Rego/));
    await waitFor(() => expect(screen.queryByDisplayValue('Nilma Silva Rego')).toBeNull());
  });

  it('o modelo de conselho propõe o motivo e exige trocar [turma] e [curso]', async () => {
    render(<Ficha />);
    fireEvent.change(screen.getByLabelText('Modelo de ata'), { target: { value: 'conselho-classe' } });
    await waitFor(() => expect((screen.getByLabelText('Motivo da reunião') as HTMLTextAreaElement).value).toContain('Resolução CONEPE/IFMA nº 3/2022'));
    fireEvent.click(screen.getByText('Salvar e ir para gravação'));
    expect(await screen.findByText('Troque [turma] e [curso] no motivo da reunião')).toBeTruthy();
  });
});
