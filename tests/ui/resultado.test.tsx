import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import type { Rascunho, Reuniao } from '../../src/domain/types';

const db = vi.hoisted(() => ({
  obterReuniao: vi.fn(), salvarReuniao: vi.fn(), obterConfig: vi.fn(), obterSegmentosAudio: vi.fn(),
}));
vi.mock('../../src/storage/db', () => db);
const ia = vi.hoisted(() => ({ redigirAta: vi.fn() }));
vi.mock('../../src/ai/redigir', () => ia);
const docx = vi.hoisted(() => ({ gerarDocx: vi.fn() }));
vi.mock('../../src/export/docx', () => docx);

import { ErroCota } from '../../src/ai/http';
import { Resultado } from '../../src/ui/Resultado';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const rasc = (): Rascunho => ({
  discussao: 'Primeiro parágrafo.\n\nSegundo parágrafo.',
  encaminhamentos: ['Fazer X'],
  naoRegistradas: [
    { inicio: 65, fim: 80, falante: 'Ana', motivo: 'fora_da_pauta', resumo: 'falou do almoço', trechoOriginal: 'vamos falar do almoço' },
    { inicio: 3700, fim: 3710, falante: 'Bruno', motivo: 'pedido_nao_registrar', resumo: 'comentário reservado', trechoOriginal: 'não registra isso' },
  ],
});
const pronta = (extra: Partial<Reuniao> = {}): Reuniao => ({
  ...reuniaoExemplo, id: 'r1', estado: 'redigida', rascunho: rasc(),
  transcricao: { origem: 'gemini', falantes: [], segmentos: [] }, ...extra,
});
const conferida = (): Reuniao => pronta({ estado: 'conferida', rascunho: undefined, opcaoAta: 'gemini' });

const CONFIRMA = 'Isso descarta as edições manuais da ata. Continuar?';
let escreverTexto: ReturnType<typeof vi.fn>;
let escrever: ReturnType<typeof vi.fn>;

class FakeItem { constructor(public dados: Record<string, Blob>) {} }

beforeEach(() => {
  Object.values(db).forEach((m) => m.mockReset());
  ia.redigirAta.mockReset(); docx.gerarDocx.mockReset();
  db.obterConfig.mockResolvedValue({ geminiKey: 'K', modeloRedacao: 'm' });
  db.salvarReuniao.mockResolvedValue(undefined);
  db.obterSegmentosAudio.mockResolvedValue([]);
  escreverTexto = vi.fn().mockResolvedValue(undefined);
  escrever = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('ClipboardItem', FakeItem);
  Object.defineProperty(navigator, 'clipboard', { value: { write: escrever, writeText: escreverTexto }, configurable: true });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  window.location.hash = '#/reuniao/r1/resultado';
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ultimaSalva = (): Reuniao => db.salvarReuniao.mock.calls.at(-1)![0];

describe('Resultado: redação automática', () => {
  it('conferida sem rascunho: mostra progresso, redige, salva rascunho + estado redigida', async () => {
    db.obterReuniao.mockResolvedValue(conferida());
    let ok!: (r: Rascunho) => void;
    ia.redigirAta.mockReturnValue(new Promise<Rascunho>((res) => { ok = res; }));
    render(<Resultado id="r1" />);
    await screen.findByText('Redigindo a ata…');
    ok(rasc());
    await screen.findByRole('button', { name: 'Copiar para o SUAP' });
    expect(ultimaSalva()).toMatchObject({ estado: 'redigida', rascunho: rasc() });
  });

  it('erro: mensagem, detalhe, Tentar de novo refaz e Usar plano B navega', async () => {
    db.obterReuniao.mockResolvedValue(conferida());
    ia.redigirAta.mockRejectedValueOnce(new ErroCota()).mockResolvedValueOnce(rasc());
    render(<Resultado id="r1" />);
    await screen.findByText('A cota do Gemini acabou ou o limite de requisições foi atingido. Espere alguns minutos e tente de novo.');
    expect(screen.getByText(/Cota do Gemini esgotada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Usar outro assistente' }));
    expect(window.location.hash).toBe('#/reuniao/r1/planob');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await screen.findByRole('button', { name: 'Copiar para o SUAP' });
    expect(ia.redigirAta).toHaveBeenCalledTimes(2);
  });

  it('sem chave do Gemini: aviso, link para a configuração e plano B, sem chamar a IA', async () => {
    db.obterReuniao.mockResolvedValue(conferida());
    db.obterConfig.mockResolvedValue({});
    render(<Resultado id="r1" />);
    await screen.findByText(/Configure a chave do Gemini/);
    expect(screen.getByRole('link', { name: /configura/i }).getAttribute('href')).toBe('#/config');
    expect(screen.getByRole('button', { name: 'Usar outro assistente' })).toBeTruthy();
    expect(ia.redigirAta).not.toHaveBeenCalled();
  });

  it('sem escolha guardada, pergunta antes de gastar a cota', async () => {
    let guardada: Reuniao = { ...conferida(), opcaoAta: undefined };
    db.obterReuniao.mockImplementation(async () => guardada);
    db.salvarReuniao.mockImplementation(async (r: Reuniao) => { guardada = r; });
    ia.redigirAta.mockResolvedValue(rasc());
    render(<Resultado id="r1" />);
    const botao = await screen.findByRole('button', { name: 'Construir a ata' });
    expect(ia.redigirAta).not.toHaveBeenCalled();
    fireEvent.click(botao);
    await screen.findByRole('button', { name: 'Copiar para o SUAP' });
    expect(ia.redigirAta).toHaveBeenCalledTimes(1);
  });

  it('escolhido outro assistente: abre a tela de copiar e colar, sem chamar o Gemini', async () => {
    db.obterReuniao.mockResolvedValue({ ...conferida(), opcaoAta: 'assistente' });
    render(<Resultado id="r1" />);
    await waitFor(() => expect(window.location.hash).toBe('#/reuniao/r1/planob'));
    expect(ia.redigirAta).not.toHaveBeenCalled();
  });

  it('reunião inexistente', async () => {
    db.obterReuniao.mockResolvedValue(undefined);
    render(<Resultado id="r1" />);
    await screen.findByText('Reunião não encontrada');
  });
});

describe('Resultado: abas e falas não registradas', () => {
  it('contador da aba reflete N e os cartões mostram horário, falante, selo, resumo, trecho e ▶', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    render(<Resultado id="r1" />);
    const aba = await screen.findByRole('tab', { name: 'Falas não registradas (2)' });
    fireEvent.click(aba);
    expect(screen.getByText('01:05–01:20')).toBeTruthy();
    expect(screen.getByText('Fora da pauta')).toBeTruthy();
    expect(screen.getByText('Pedido para não registrar')).toBeTruthy();
    expect(screen.getByText('falou do almoço')).toBeTruthy();
    expect(screen.getByText(/não registra isso/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Ouvir trecho/ })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Mover para a ata' })).toHaveLength(2);
  });

  it('Mover para a ata: some do cartão, contador cai para 1, discussão ganha o parágrafo', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Falas não registradas (2)' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Mover para a ata' })[0]);
    await screen.findByRole('tab', { name: 'Falas não registradas (1)' });
    const salva = ultimaSalva();
    expect(salva.rascunho!.naoRegistradas).toHaveLength(1);
    expect(salva.rascunho!.discussao).toContain('Ana falou do almoço');
  });

  it('Mover com edição manual pede confirmação; recusar não muda nada', async () => {
    db.obterReuniao.mockResolvedValue(pronta({ ataHtmlEditada: '<p>editada</p>' }));
    const conf = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Falas não registradas (2)' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Mover para a ata' })[0]);
    expect(conf).toHaveBeenCalledWith(CONFIRMA);
    expect(screen.getByRole('tab', { name: 'Falas não registradas (2)' })).toBeTruthy();
    expect(db.salvarReuniao).not.toHaveBeenCalled();
    conf.mockReturnValue(true);
    fireEvent.click(screen.getAllByRole('button', { name: 'Mover para a ata' })[0]);
    await screen.findByRole('tab', { name: 'Falas não registradas (1)' });
    expect(ultimaSalva().ataHtmlEditada).toBeUndefined();
  });
});

describe('Resultado: exportação', () => {
  it('Copiar para o SUAP envia o HTML montado (com tabelas) e avisa', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar para o SUAP' }));
    await screen.findByText('Ata copiada. Cole no SUAP com Ctrl+V.');
    const item = escrever.mock.calls[0][0][0] as FakeItem;
    const html = await item.dados['text/html'].text();
    expect(html).toContain('<table border="1"');
    expect(html).toContain('Segundo parágrafo.');
    expect(await item.dados['text/plain'].text()).toContain('Segundo parágrafo.');
  });

  it('com edição salva copia o HTML editado', async () => {
    db.obterReuniao.mockResolvedValue(pronta({ ataHtmlEditada: '<p>Texto editado à mão</p>' }));
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar para o SUAP' }));
    await screen.findByText('Ata copiada. Cole no SUAP com Ctrl+V.');
    const item = escrever.mock.calls[0][0][0] as FakeItem;
    expect(await item.dados['text/html'].text()).toContain('Texto editado à mão');
    expect(await item.dados['text/plain'].text()).toBe('Texto editado à mão');
  });

  it('sem ClipboardItem avisa que só o texto foi copiado', async () => {
    vi.stubGlobal('ClipboardItem', undefined);
    db.obterReuniao.mockResolvedValue(pronta());
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar para o SUAP' }));
    await screen.findByText(/só o texto/);
    expect(escreverTexto).toHaveBeenCalled();
  });

  it('Copiar texto usa writeText com o texto simples', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar texto' }));
    await waitFor(() => expect(escreverTexto).toHaveBeenCalled());
    expect(escreverTexto.mock.calls[0][0]).toContain('1) PARTICIPANTES');
    await screen.findByText('Texto copiado.');
  });

  it('Baixar DOCX gera o arquivo com o nome padrão', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    docx.gerarDocx.mockResolvedValue(new Blob(['x']));
    (URL as any).createObjectURL = vi.fn(() => 'blob:fake');
    (URL as any).revokeObjectURL = vi.fn();
    let nome = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { nome = this.download; });
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Baixar DOCX' }));
    await waitFor(() => expect(nome).not.toBe(''));
    expect(nome).toBe('Ata - Reunião ordinária do Departamento de Ensino - 13-10-2026.docx');
    expect(docx.gerarDocx.mock.calls[0][0]).toContain('<table');
  });
});

describe('Resultado: regenerar e dados da reunião', () => {
  it('Regenerar ata sem edição: redige de novo, troca o rascunho', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    const novo = { ...rasc(), discussao: 'Texto novo.' };
    ia.redigirAta.mockResolvedValue(novo);
    const conf = vi.spyOn(window, 'confirm');
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerar ata' }));
    await waitFor(() => expect(ultimaSalva().rascunho).toEqual(novo));
    expect(conf).not.toHaveBeenCalled();
  });

  it('Regenerar com edição: confirma; recusar não chama a IA; aceitar limpa a edição', async () => {
    db.obterReuniao.mockResolvedValue(pronta({ ataHtmlEditada: '<p>editada</p>' }));
    ia.redigirAta.mockResolvedValue(rasc());
    const conf = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerar ata' }));
    expect(conf).toHaveBeenCalledWith(CONFIRMA);
    expect(ia.redigirAta).not.toHaveBeenCalled();
    conf.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Regenerar ata' }));
    await waitFor(() => expect(ia.redigirAta).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ultimaSalva().ataHtmlEditada).toBeUndefined());
    expect(ultimaSalva().estado).toBe('redigida');
  });

  it('erro ao regenerar mostra aviso sem perder a ata', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    ia.redigirAta.mockRejectedValue(new Error('falhou'));
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerar ata' }));
    await screen.findByText(/O Gemini não conseguiu concluir o pedido/);
    expect(screen.getByRole('button', { name: 'Copiar para o SUAP' })).toBeTruthy();
  });

  it('editar horário final em Dados da reunião salva e regenera o HTML (confirma se havia edição)', async () => {
    db.obterReuniao.mockResolvedValue(pronta({ ataHtmlEditada: '<p>editada</p>' }));
    const conf = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Resultado id="r1" />);
    await screen.findByRole('button', { name: 'Copiar para o SUAP' });
    fireEvent.input(screen.getByLabelText('Horário final'), { target: { value: '13:10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar alterações' }));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    expect(conf).toHaveBeenCalledWith(CONFIRMA);
    const salva = ultimaSalva();
    expect(salva.ficha.horaFim).toBe('13:10');
    expect(salva.ataHtmlEditada).toBeUndefined();
  });

  it('remover um presente e adicionar um ausente atualizam as listas', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    render(<Resultado id="r1" />);
    await screen.findByRole('button', { name: 'Copiar para o SUAP' });
    const n = reuniaoExemplo.presentes.length;
    const m = reuniaoExemplo.ausentes.length;
    fireEvent.click(screen.getByRole('button', { name: 'Remover presente 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ausente' }));
    fireEvent.input(screen.getByLabelText(`Ausente ${m + 1} - nome`), { target: { value: 'Zé' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar alterações' }));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    const salva = ultimaSalva();
    expect(salva.presentes).toHaveLength(n - 1);
    expect(salva.ausentes).toHaveLength(m + 1);
    expect(salva.ausentes.at(-1)).toEqual({ pessoa: { nome: 'Zé', funcao: '' }, motivo: 'Ausente' });
  });
});

describe('Resultado: editor durante a regeneração', () => {
  const editavel = () => document.querySelector('.editor-ata')!.getAttribute('contenteditable');

  it('editor fica somente leitura enquanto o Gemini roda e volta a editar se falhar', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    let falha!: (e: Error) => void;
    ia.redigirAta.mockReturnValue(new Promise((_, rej) => { falha = rej; }));
    render(<Resultado id="r1" />);
    await screen.findByRole('button', { name: 'Regenerar ata' });
    expect(editavel()).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Regenerar ata' }));
    await waitFor(() => expect(editavel()).toBe('false'));
    falha(new Error('x'));
    await screen.findByText(/O Gemini não conseguiu concluir o pedido/);
    expect(editavel()).toBe('true');
    db.salvarReuniao.mockClear();
    await new Promise((r) => setTimeout(r, 1300));
    expect(db.salvarReuniao).not.toHaveBeenCalled();
  });

  it('edição pendente antes de Regenerar pede confirmação e, depois, ataHtmlEditada fica indefinida', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    const novo = { ...rasc(), discussao: 'Texto novo.' };
    ia.redigirAta.mockResolvedValue(novo);
    const conf = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Resultado id="r1" />);
    await screen.findByRole('button', { name: 'Regenerar ata' });
    const ed = document.querySelector('.editor-ata') as HTMLElement;
    // simula digitação: altera o DOM editável e deixa o ProseMirror observar a mutação
    ed.querySelector('p')!.append(' DIGITADO');
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.click(screen.getByRole('button', { name: 'Regenerar ata' }));
    expect(conf).toHaveBeenCalledWith(CONFIRMA);
    await waitFor(() => expect(ia.redigirAta).toHaveBeenCalled());
    await waitFor(() => expect(ultimaSalva().rascunho).toEqual(novo));
    await new Promise((r) => setTimeout(r, 1200));
    expect(ultimaSalva().ataHtmlEditada).toBeUndefined();
    expect(document.querySelector('.editor-ata')!.innerHTML).toContain('Texto novo.');
    expect(document.querySelector('.editor-ata')!.innerHTML).not.toContain('DIGITADO');
  });
});

describe('Resultado - revisão final', () => {
  it('falha ao salvar a edição mostra aviso para copiar o texto', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    db.salvarReuniao.mockRejectedValue(new Error('QuotaExceededError'));
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('tab', { name: /Falas não registradas/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Mover para a ata' })[0]);
    expect(await screen.findByText('A edição não foi salva no aparelho — copie o texto da ata por segurança.')).toBeTruthy();
  });

  it('durante a regeração, Aplicar alterações e Mover para a ata ficam desabilitados', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    ia.redigirAta.mockReturnValue(new Promise(() => {}));
    render(<Resultado id="r1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerar ata' }));
    await screen.findByText('Redigindo a ata…');
    expect((screen.getByRole('button', { name: 'Aplicar alterações' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: /Falas não registradas/ }));
    for (const b of screen.getAllByRole('button', { name: 'Mover para a ata' })) expect((b as HTMLButtonElement).disabled).toBe(true);
  });

  it('link "Corrigir falantes" volta à conferência', async () => {
    db.obterReuniao.mockResolvedValue(pronta());
    render(<Resultado id="r1" />);
    const link = await screen.findByText('Corrigir falantes');
    expect(link.getAttribute('href')).toBe('#/reuniao/r1/processar');
  });

  it('nomes alterados na conferência: banner pede para regenerar e some depois', async () => {
    db.obterReuniao.mockResolvedValue(pronta({ falantesAlterados: true }));
    ia.redigirAta.mockResolvedValue(rasc());
    render(<Resultado id="r1" />);
    await screen.findByText('Nomes alterados — regenere a ata.');
    fireEvent.click(screen.getByRole('button', { name: 'Regenerar' }));
    await waitFor(() => expect(ia.redigirAta).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Nomes alterados — regenere a ata.')).toBeNull());
    expect(ultimaSalva().falantesAlterados).toBeUndefined();
  });
});
