import { describe, it, expect, vi, beforeEach } from 'vitest';
import { redigirAta } from '../../src/ai/redigir';
import { instrucoesRedacao, formatarTranscricao } from '../../src/ai/prompts';
import { avaliarVerificacoes } from '../../src/ai/avaliacao';
import { ErroCota } from '../../src/ai/http';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Config, Reuniao, Rascunho } from '../../src/domain/types';

const cfg: Config = { geminiKey: 'K', modeloTranscricao: 't', modeloRedacao: 'gemini-flash', modeloWhisper: 'w', padroes: {} };

const reuniao: Reuniao = {
  ...reuniaoExemplo,
  transcricao: {
    origem: 'gemini',
    falantes: [
      { id: 'F1', confianca: 'alta', nomeConfirmado: 'Helena Costa Barros' },
      { id: 'F2', confianca: 'alta', nomeConfirmado: '' },
    ],
    segmentos: [
      { id: 's2', inicio: 3725, fim: 3730, falanteId: 'F1', texto: 'Por fim, encerramos.' },
      { id: 's1', inicio: 65, fim: 70, falanteId: 'F1', texto: 'Vamos falar do almoço de sexta, pessoal.' },
      { id: 's3', inicio: 80, fim: 82, falanteId: 'F2', texto: 'ruído' },
    ],
  },
};

const resposta = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
const json = (o: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: h });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

describe('instrucoesRedacao', () => {
  const p = instrucoesRedacao(reuniaoExemplo.ficha);
  it('contém cada item da pauta e a regra de não inventar', () => {
    for (const item of reuniaoExemplo.ficha.pauta) expect(p).toContain(item);
    expect(p).toContain('Nunca invente');
    expect(p).toContain('I – Manifestação da representação discente');
  });
  it('traz abertura pronta, presidente e secretário', () => {
    expect(p).toContain('treze dias do mês de outubro');
    expect(p).toContain('onze horas e trinta e nove minutos');
    expect(p).toContain('Helena Costa Barros');
    expect(p).toContain('Maria das Graças Silva');
  });
  it('usa [conferir] quando falta a hora de início', () => {
    const q = instrucoesRedacao({ ...reuniaoExemplo.ficha, horaInicio: undefined });
    expect(q).toContain('[conferir]');
  });
});

describe('formatarTranscricao', () => {
  it('ordena por tempo, usa mm:ss / hh:mm:ss e rotula ruído', () => {
    const t = formatarTranscricao(reuniao.transcricao!);
    expect(t.split('\n')).toEqual([
      '[01:05] Helena Costa Barros: Vamos falar do almoço de sexta, pessoal.',
      '[01:20] Ruído/fala não identificada: ruído',
      '[01:02:05] Helena Costa Barros: Por fim, encerramos.',
    ]);
  });
});

describe('redigirAta', () => {
  it('exige a chave', async () => {
    await expect(redigirAta(reuniao, { ...cfg, geminiKey: undefined })).rejects.toThrow('Configure a chave do Gemini');
  });

  it('monta a requisição e converte a resposta em Rascunho', async () => {
    fetchMock.mockResolvedValueOnce(json(resposta({
      discussao: 'Aos treze dias...\n\nPor fim...',
      encaminhamentos: ['Definir a data'],
      naoRegistradas: [{ inicio: 65, fim: 70, falante: 'Helena Costa Barros', motivo: 'fora_da_pauta',
        resumo: 'Conversa sobre almoço', trechoOriginal: 'Vamos falar do ALMOÇO de sexta' }],
    })));
    const r = await redigirAta(reuniao, cfg);
    expect(r.discussao).toBe('Aos treze dias...\n\nPor fim...');
    expect(r.encaminhamentos).toEqual(['Definir a data']);
    expect(r.naoRegistradas[0].resumo).toBe('Conversa sobre almoço');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/models/gemini-flash:generateContent');
    const corpo = JSON.parse(init.body);
    expect(corpo.generationConfig.temperature).toBe(0.3);
    expect(corpo.generationConfig.responseMimeType).toBe('application/json');
    expect(corpo.generationConfig.responseSchema.type).toBe('OBJECT');
    expect(corpo.systemInstruction.parts[0].text).toContain('Nunca invente');
    expect(corpo.contents[0].parts[0].text).toContain('[01:05] Helena Costa Barros:');
  });

  it('marca [conferir] quando trechoOriginal não existe na transcrição', async () => {
    fetchMock.mockResolvedValueOnce(json(resposta({
      discussao: 'x', encaminhamentos: [],
      naoRegistradas: [{ inicio: 1, fim: 2, falante: 'A', motivo: 'pedido_nao_registrar', resumo: 'Algo', trechoOriginal: 'frase que ninguém disse' }],
    })));
    const r = await redigirAta(reuniao, cfg);
    expect(r.naoRegistradas[0].resumo).toBe('[conferir] Algo');
  });

  it('resposta malformada vira erro claro', async () => {
    fetchMock.mockResolvedValueOnce(json({ candidates: [{ content: { parts: [{ text: 'não é json' }] } }] }));
    await expect(redigirAta(reuniao, cfg)).rejects.toThrow('A resposta do Gemini veio em formato inesperado.');
    fetchMock.mockResolvedValueOnce(json({ candidates: [] }));
    await expect(redigirAta(reuniao, cfg)).rejects.toThrow('formato inesperado');
  });

  it('429 persistente lança ErroCota', async () => {
    fetchMock.mockImplementation(async () => json({}, 429));
    await expect(redigirAta(reuniao, cfg, { esperar: async () => {} })).rejects.toBeInstanceOf(ErroCota);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe('avaliarVerificacoes', () => {
  const rascunho: Rascunho = {
    discussao: 'A professora Ana informou o calendário.',
    encaminhamentos: ['Publicar o calendário até dia 10'],
    naoRegistradas: [{ inicio: 1, fim: 2, falante: 'B', motivo: 'pedido_nao_registrar', resumo: 'r', trechoOriginal: 'o aluno Pedro teve problema em casa' }],
  };
  it('avalia cada tipo de verificação', () => {
    const r = avaliarVerificacoes(rascunho, [
      { tipo: 'discussao_nao_contem', texto: 'problema em casa' },
      { tipo: 'discussao_contem', texto: 'calendário' },
      { tipo: 'encaminhamentos_contem', texto: 'Publicar' },
      { tipo: 'nao_registrada_cobre', motivo: 'pedido_nao_registrar', trechoContem: 'problema em casa' },
      { tipo: 'discussao_contem', texto: 'inexistente' },
      { tipo: 'nao_registrada_cobre', motivo: 'fora_da_pauta', trechoContem: 'problema em casa' },
    ]);
    expect(r.map((x) => x.aprovado)).toEqual([true, true, true, true, false, false]);
  });
});

describe('correções da revisão', () => {
  it('prompt lista convocados com nome – função', () => {
    const p = instrucoesRedacao(reuniaoExemplo.ficha);
    expect(p).toContain('Helena Costa Barros – Chefe do Departamento de Ensino');
    expect(p).toContain('[conferir]');
  });
  it('trecho que abrange dois segmentos consecutivos não recebe [conferir]', async () => {
    fetchMock.mockResolvedValueOnce(json(resposta({
      discussao: 'x', encaminhamentos: [],
      naoRegistradas: [{ inicio: 65, fim: 82, falante: 'Helena', motivo: 'fora_da_pauta', resumo: 'R',
        trechoOriginal: 'Vamos falar do almoço de sexta, pessoal. ruído' }],
    })));
    const r = await redigirAta(reuniao, cfg);
    expect(r.naoRegistradas[0].resumo).toBe('R');
  });
});
