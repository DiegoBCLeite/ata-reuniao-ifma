import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import type { Pessoa, Reuniao, Transcricao } from '../../src/domain/types';

const db = vi.hoisted(() => ({
  obterReuniao: vi.fn(), salvarReuniao: vi.fn(), obterConfig: vi.fn(), obterSegmentosAudio: vi.fn(),
}));
vi.mock('../../src/storage/db', () => db);
const ia = vi.hoisted(() => ({ transcreverReuniao: vi.fn() }));
vi.mock('../../src/ai/transcrever', () => ia);

import { aplicarNome, calcularPresentes, podeGerarAta, reatribuirSegmento, sugerirAusentes } from '../../src/ui/conferencia';
import { Processamento } from '../../src/ui/Processamento';

const convocados: Pessoa[] = [
  { nome: 'Ana', funcao: 'Professora', identificador: '123' },
  { nome: 'Bruno', funcao: 'Pedagogo' },
  { nome: 'Júlia', funcao: 'Docente' },
];
const trans = (): Transcricao => ({
  origem: 'gemini',
  falantes: [
    { id: 'F1', nomeSugerido: 'Ana', confianca: 'alta' },
    { id: 'F2', nomeSugerido: 'Bruno', confianca: 'media' },
  ],
  segmentos: [
    { id: 's1', inicio: 0, fim: 5, falanteId: 'F1', texto: 'Bom dia' },
    { id: 's2', inicio: 5, fim: 10, falanteId: 'F2', texto: 'Oi' },
    { id: 's3', inicio: 10, fim: 15, falanteId: 'F2', texto: 'Tchau' },
  ],
});

describe('conferencia (lógica)', () => {
  it('presentes contém exatamente os nomes atribuídos, com dados dos convocados', () => {
    let t = aplicarNome(trans(), 'F1', 'Ana');
    t = aplicarNome(t, 'F2', 'Visitante X');
    const p = calcularPresentes(t, convocados);
    expect(p).toEqual([{ nome: 'Ana', funcao: 'Professora', identificador: '123' }, { nome: 'Visitante X', funcao: '' }]);
  });

  it('convocado sem fala vira ausente com motivo Ausente', () => {
    let t = aplicarNome(trans(), 'F1', 'Ana');
    t = aplicarNome(t, 'F2', 'Bruno');
    expect(sugerirAusentes(t, convocados)).toEqual([{ pessoa: convocados[2], motivo: 'Ausente' }]);
  });

  it('ignorar ruído exclui do presentes', () => {
    let t = aplicarNome(trans(), 'F1', 'Ana');
    t = aplicarNome(t, 'F2', null);
    expect(calcularPresentes(t, convocados).map((p) => p.nome)).toEqual(['Ana']);
    expect(sugerirAusentes(t, convocados).map((a) => a.pessoa.nome)).toEqual(['Bruno', 'Júlia']);
    expect(podeGerarAta(t)).toBe(true);
  });

  it('reatribuir 1 segmento altera só esse segmento e cria falante novo', () => {
    let t = aplicarNome(trans(), 'F1', 'Ana');
    t = aplicarNome(t, 'F2', 'Bruno');
    const r = reatribuirSegmento(t, 's3', 'Júlia');
    expect(r.segmentos.map((s) => s.falanteId)[0]).toBe('F1');
    expect(r.segmentos[1].falanteId).toBe('F2');
    const novo = r.falantes.find((f) => f.nomeConfirmado === 'Júlia')!;
    expect(r.segmentos[2].falanteId).toBe(novo.id);
    // reatribuir de novo reaproveita o falante
    const r2 = reatribuirSegmento(r, 's2', 'Júlia');
    expect(r2.falantes.filter((f) => f.nomeConfirmado === 'Júlia')).toHaveLength(1);
    expect(calcularPresentes(r, convocados).map((p) => p.nome)).toEqual(['Ana', 'Bruno', 'Júlia']);
  });

  it('podeGerarAta é falso com falante sem nome', () => {
    expect(podeGerarAta(aplicarNome(trans(), 'F1', 'Ana'))).toBe(false);
    expect(podeGerarAta(aplicarNome(aplicarNome(trans(), 'F1', 'Ana'), 'F2', 'Bruno'))).toBe(true);
  });
});

const reuniaoBase = (extra: Partial<Reuniao> = {}): Reuniao => ({
  id: 'r1', criadaEm: 1, estado: 'gravada', presentes: [], ausentes: [], marcacoes: [], duracaoSeg: 20,
  ficha: { convocados, pauta: [], nomesCitaveis: [] } as unknown as Reuniao['ficha'],
  ...extra,
});

beforeEach(() => {
  window.location.hash = '#/reuniao/r1/processar';
  db.salvarReuniao.mockResolvedValue(undefined);
  db.obterSegmentosAudio.mockResolvedValue([]);
  db.obterConfig.mockResolvedValue({ geminiKey: 'k', padroes: {} });
  window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  window.HTMLMediaElement.prototype.pause = vi.fn();
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Processamento', () => {
  it('erro mostra a mensagem e os dois botões', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase());
    ia.transcreverReuniao.mockRejectedValue(new Error('boom'));
    render(<Processamento id="r1" />);
    expect(await screen.findByText('O Gemini não conseguiu concluir o pedido.')).toBeTruthy();
    expect(screen.getByText('boom')).toBeTruthy();
    expect(screen.getByText('Tentar de novo')).toBeTruthy();
    fireEvent.click(screen.getByText('Usar plano B'));
    expect(window.location.hash).toBe('#/reuniao/r1/planob');
  });

  it('sem chave do Gemini orienta a configurar', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase());
    db.obterConfig.mockResolvedValue({ padroes: {} });
    render(<Processamento id="r1" />);
    expect(await screen.findByText(/Configure a chave do Gemini/)).toBeTruthy();
    expect(screen.getByText('Usar plano B')).toBeTruthy();
    expect(ia.transcreverReuniao).not.toHaveBeenCalled();
  });

  it('Gerar ata desabilitado com falante sem nome; habilita e salva ao nomear', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase({ transcricao: trans(), estado: 'transcrita' }));
    render(<Processamento id="r1" />);
    const gerar = (await screen.findByText('Gerar ata')) as HTMLButtonElement;
    expect(gerar.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Nome do falante F1'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Nome do falante F2'), { target: { value: 'Bruno' } });
    await waitFor(() => expect((screen.getByText('Gerar ata') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByText('Gerar ata'));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    const salvo = db.salvarReuniao.mock.calls.at(-1)![0] as Reuniao;
    expect(salvo.estado).toBe('conferida');
    expect(salvo.presentes.map((p) => p.nome)).toEqual(['Ana', 'Bruno']);
    expect(salvo.ausentes.map((a) => a.pessoa.nome)).toEqual(['Júlia']);
    expect(window.location.hash).toBe('#/reuniao/r1/resultado');
  });

  it('sucesso na transcrição salva e mostra a conferência', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase());
    ia.transcreverReuniao.mockResolvedValue(trans());
    render(<Processamento id="r1" />);
    expect(await screen.findByText('Gerar ata')).toBeTruthy();
    const salvo = db.salvarReuniao.mock.calls.at(-1)![0] as Reuniao;
    expect(salvo.estado).toBe('transcrita');
  });
});

describe('Processamento (persistência)', () => {
  it('aoSalvarParcial grava transcricaoParcial na reunião', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase());
    ia.transcreverReuniao.mockImplementation(async (_r, _c, _p, aoSalvar) => {
      await aoSalvar({ blocosConcluidos: 2, dados: { x: 1 } });
      return trans();
    });
    render(<Processamento id="r1" />);
    await screen.findByText('Gerar ata');
    const parcial = db.salvarReuniao.mock.calls.map((c) => c[0] as Reuniao).find((r) => r.transcricaoParcial);
    expect(parcial?.transcricaoParcial).toEqual({ blocosConcluidos: 2, dados: { x: 1 } });
  });

  it('transcrição existente pula transcreverReuniao', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase({ transcricao: trans(), estado: 'transcrita' }));
    render(<Processamento id="r1" />);
    await screen.findByText('Gerar ata');
    expect(ia.transcreverReuniao).not.toHaveBeenCalled();
  });
});

describe('conferencia (nomes e órfãos)', () => {
  it('compara nomes sem diferença de maiúsculas/espaços', () => {
    let t = aplicarNome(trans(), 'F1', '  ana  ');
    t = aplicarNome(t, 'F2', 'BRUNO');
    expect(calcularPresentes(t, convocados)).toEqual([convocados[0], convocados[1]]);
    expect(sugerirAusentes(t, convocados).map((a) => a.pessoa.nome)).toEqual(['Júlia']);
    const r = reatribuirSegmento(t, 's3', 'ana');
    expect(r.falantes).toHaveLength(2); // reaproveitou o falante "ana"
    expect(r.segmentos[2].falanteId).toBe('F1');
  });

  it('reatribuir descarta falante órfão sem decisão', () => {
    const t = aplicarNome(trans(), 'F1', 'Ana'); // F2 sem nome, tem s2 e s3
    let r = reatribuirSegmento(t, 's2', 'Ana');
    expect(r.falantes.map((f) => f.id)).toEqual(['F1', 'F2']);
    r = reatribuirSegmento(r, 's3', 'Ana');
    expect(r.falantes.map((f) => f.id)).toEqual(['F1']);
  });
});

describe('Processamento (cancelamento e corrida)', () => {
  it('sair da tela cancela a transcrição em andamento', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase());
    let sinal: AbortSignal | undefined;
    ia.transcreverReuniao.mockImplementation((_r, _c, _p, _s, s?: AbortSignal) => { sinal = s; return new Promise(() => {}); });
    render(<Processamento id="r1" />);
    await waitFor(() => expect(sinal).toBeDefined());
    expect(sinal!.aborted).toBe(false);
    cleanup();
    await waitFor(() => expect(sinal!.aborted).toBe(true));
  });

  it('Tentar de novo cancela a tentativa anterior antes de começar outra', async () => {
    db.obterReuniao.mockResolvedValue(reuniaoBase());
    const sinais: AbortSignal[] = [];
    ia.transcreverReuniao.mockImplementationOnce(async (_r, _c, _p, _s, s?: AbortSignal) => { sinais.push(s!); throw new Error('boom'); })
      .mockImplementationOnce((_r, _c, _p, _s, s?: AbortSignal) => { sinais.push(s!); return new Promise(() => {}); });
    render(<Processamento id="r1" />);
    fireEvent.click(await screen.findByText('Tentar de novo'));
    await waitFor(() => expect(sinais).toHaveLength(2));
    expect(sinais[0].aborted).toBe(true);
    expect(sinais[1].aborted).toBe(false);
  });

  it('não sobrescreve se a reunião já ganhou transcrição enquanto rodava (ex.: plano B)', async () => {
    const groq: Transcricao = { ...trans(), origem: 'groq' };
    db.obterReuniao.mockResolvedValueOnce(reuniaoBase())
      .mockResolvedValue(reuniaoBase({ transcricao: groq, estado: 'transcrita' }));
    ia.transcreverReuniao.mockResolvedValue(trans());
    render(<Processamento id="r1" />);
    await screen.findByText('Gerar ata');
    expect(db.salvarReuniao).not.toHaveBeenCalled();
  });
});

describe('Conferência depois da ata pronta', () => {
  it('Gerar ata mantém o rascunho e o estado redigida e marca falantesAlterados', async () => {
    const rascunho = { discussao: 'x', encaminhamentos: [], naoRegistradas: [] };
    db.obterReuniao.mockResolvedValue(reuniaoBase({
      transcricao: aplicarNome(aplicarNome(trans(), 'F1', 'Ana'), 'F2', 'Bruno'), estado: 'redigida', rascunho,
      ataHtmlEditada: '<p>minha</p>',
      ausentes: [{ pessoa: convocados[2], motivo: 'Férias' }],
    }));
    render(<Processamento id="r1" />);
    await screen.findByText('Gerar ata');
    expect((screen.getByLabelText('Motivo da ausência de Júlia') as HTMLInputElement).value).toBe('Férias');
    fireEvent.change(screen.getByLabelText('Nome do falante F2'), { target: { value: 'Júlia' } });
    fireEvent.click(screen.getByText('Gerar ata'));
    await waitFor(() => expect(db.salvarReuniao).toHaveBeenCalled());
    const salvo = db.salvarReuniao.mock.calls.at(-1)![0] as Reuniao;
    expect(salvo.estado).toBe('redigida');
    expect(salvo.rascunho).toEqual(rascunho);
    expect(salvo.ataHtmlEditada).toBe('<p>minha</p>');
    expect(salvo.falantesAlterados).toBe(true);
    expect(salvo.presentes.map((p) => p.nome)).toEqual(['Ana', 'Júlia']);
  });
});
