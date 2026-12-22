import { describe, expect, it } from 'vitest';
import { ErroFormato, interpretarRespostaClaude, montarPacoteClaude } from '../../src/ai/pacoteClaude';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Reuniao } from '../../src/domain/types';

const reuniao: Reuniao = {
  ...reuniaoExemplo,
  transcricao: {
    origem: 'groq',
    falantes: [{ id: '?', confianca: 'baixa' }],
    segmentos: [
      { id: 'a', inicio: 65, fim: 70, falanteId: '?', texto: 'Vamos falar do almoço de sexta, pessoal.' },
      { id: 'b', inicio: 3725, fim: 3730, falanteId: '?', texto: 'Por fim, encerramos a reunião.' },
    ],
  },
};

const RESP = `## DISCUSSÃO
Aos treze dias do mês de outubro, reuniram-se os docentes.

Em seguida, tratou-se do almoço.

## ENCAMINHAMENTOS
- Definir o cardápio até sexta.
- Enviar o convite aos docentes.

## FALAS NÃO REGISTRADAS
- [01:05–01:10] Um docente | fora_da_pauta | Conversa sobre o almoço | "Vamos falar do almoço de sexta, pessoal."
`;

describe('montarPacoteClaude', () => {
  const p = montarPacoteClaude(reuniao);
  it('contém pauta, instruções, transcrição e o formato exigido', () => {
    for (const item of reuniaoExemplo.ficha.pauta) expect(p).toContain(item);
    expect(p).toContain('Nunca invente');
    expect(p).toContain('[01:05] (falante não identificado): Vamos');
    expect(p).toContain('## DISCUSSÃO');
    expect(p).toContain('## ENCAMINHAMENTOS');
    expect(p).toContain('## FALAS NÃO REGISTRADAS');
    expect(p).toContain('pedido_nao_registrar');
    expect(p).toContain('um docente');
    expect(p).toContain('Markdown');
  });
  it('com a transcrição do Gemini, manda usar os nomes que já estão nela', () => {
    const g = montarPacoteClaude({ ...reuniao, transcricao: { ...reuniao.transcricao!, origem: 'gemini', falantes: [{ id: '?', confianca: 'alta', nomeConfirmado: 'Ana Lima' }] } });
    expect(g).toContain('[01:05] Ana Lima: Vamos');
    expect(g).toContain('já traz, em cada linha, o nome de quem fala');
    expect(g).not.toContain('Infira o falante');
  });
  it('sem transcrição: erro', () => {
    expect(() => montarPacoteClaude({ ...reuniao, transcricao: undefined })).toThrow('transcrição');
  });
});

describe('interpretarRespostaClaude', () => {
  it('interpreta discussão, encaminhamentos e não registradas', () => {
    const r = interpretarRespostaClaude(RESP);
    expect(r.discussao).toBe('Aos treze dias do mês de outubro, reuniram-se os docentes.\n\nEm seguida, tratou-se do almoço.');
    expect(r.encaminhamentos).toEqual(['Definir o cardápio até sexta.', 'Enviar o convite aos docentes.']);
    expect(r.naoRegistradas).toEqual([{
      inicio: 65, fim: 70, falante: 'Um docente', motivo: 'fora_da_pauta',
      resumo: 'Conversa sobre o almoço', trechoOriginal: 'Vamos falar do almoço de sexta, pessoal.',
    }]);
  });
  it('tolera CRLF, hífen, hh:mm:ss, espaços extras e aspas ausentes', () => {
    const txt = `## DISCUSSÃO\r\nTexto.\r\n\r\n## ENCAMINHAMENTOS\r\nNenhum.\r\n\r\n## FALAS NÃO REGISTRADAS\r\n  -  [1:02:03 - 1:02:09]  Ana  |  pedido_nao_registrar  |  Assunto pessoal  |  trecho sem aspas  \r\n`;
    const r = interpretarRespostaClaude(txt);
    expect(r.discussao).toBe('Texto.');
    expect(r.encaminhamentos).toEqual([]);
    expect(r.naoRegistradas[0]).toMatchObject({ inicio: 3723, fim: 3729, falante: 'Ana', motivo: 'pedido_nao_registrar', trechoOriginal: 'trecho sem aspas' });
  });
  it('aceita títulos sem ## (resposta copiada já formatada do Claude.ai)', () => {
    const txt = 'DISCUSSÃO\nAos treze dias, reuniram-se.\n\nENCAMINHAMENTOS\nDefinir o cardápio.\nEnviar o convite.\n\nFALAS NÃO REGISTRADAS\n[01:05–01:10] Um docente | fora_da_pauta | Almoço | "Vamos falar do almoço"\n';
    const r = interpretarRespostaClaude(txt);
    expect(r.discussao).toBe('Aos treze dias, reuniram-se.');
    expect(r.encaminhamentos).toEqual(['Definir o cardápio.', 'Enviar o convite.']);
    expect(r.naoRegistradas[0]).toMatchObject({ inicio: 65, fim: 70, falante: 'Um docente' });
  });

  it('aceita títulos em negrito, com dois-pontos, numerados ou sem acento', () => {
    const txt = '**Discussão:**\nTexto.\n2) ENCAMINHAMENTOS\n- Um.\n**FALAS NAO REGISTRADAS**\nNenhuma.';
    const r = interpretarRespostaClaude(txt);
    expect(r.discussao).toBe('Texto.');
    expect(r.encaminhamentos).toEqual(['Um.']);
    expect(r.naoRegistradas).toEqual([]);
  });

  it('frase que só menciona a seção não vira título', () => {
    const r = interpretarRespostaClaude('## DISCUSSÃO\nOs encaminhamentos foram aprovados.\n## ENCAMINHAMENTOS\n- a\n## FALAS NÃO REGISTRADAS\nNenhuma');
    expect(r.discussao).toBe('Os encaminhamentos foram aprovados.');
  });

  it('seção vazia ou "Nenhuma" vira lista vazia', () => {
    const r = interpretarRespostaClaude('## DISCUSSÃO\nX\n## ENCAMINHAMENTOS\n- Nenhum\n## FALAS NÃO REGISTRADAS\nNenhuma\n');
    expect(r.encaminhamentos).toEqual([]);
    expect(r.naoRegistradas).toEqual([]);
  });
  it('motivo desconhecido vira fora_da_pauta_duvida', () => {
    const r = interpretarRespostaClaude('## DISCUSSÃO\nX\n## ENCAMINHAMENTOS\n## FALAS NÃO REGISTRADAS\n- [00:10–00:20] A | sei lá | r | "t"');
    expect(r.naoRegistradas[0].motivo).toBe('fora_da_pauta_duvida');
  });
  it('sem a seção DISCUSSÃO: ErroFormato amigável', () => {
    expect(() => interpretarRespostaClaude('## ENCAMINHAMENTOS\n- a')).toThrow(ErroFormato);
    expect(() => interpretarRespostaClaude('## ENCAMINHAMENTOS\n- a')).toThrow('A resposta não tem a seção "## DISCUSSÃO". Copie a resposta inteira do assistente.');
    expect(() => interpretarRespostaClaude('')).toThrow(ErroFormato);
  });
  it('sem as demais seções: ErroFormato', () => {
    expect(() => interpretarRespostaClaude('## DISCUSSÃO\nX')).toThrow('"## ENCAMINHAMENTOS"');
  });
  it('item de falas não registradas malformado: ErroFormato com a linha', () => {
    expect(() => interpretarRespostaClaude('## DISCUSSÃO\nX\n## ENCAMINHAMENTOS\n## FALAS NÃO REGISTRADAS\n- sem formato')).toThrow(/sem formato/);
  });
  it('trecho fora da transcrição ganha [conferir] quando a transcrição é passada', () => {
    const r = interpretarRespostaClaude(RESP.replace('Vamos falar do almoço de sexta, pessoal.', 'Texto inventado'), reuniao.transcricao);
    expect(r.naoRegistradas[0].resumo).toBe('[conferir] Conversa sobre o almoço');
    const ok = interpretarRespostaClaude(RESP, reuniao.transcricao);
    expect(ok.naoRegistradas[0].resumo).toBe('Conversa sobre o almoço');
  });
});
