import { describe, it, expect } from 'vitest';
import { encaminhamentoDe, encaminhamentoPadrao, limparConselho, listaDisciplinas, normalizarConselho } from '../../src/ata/conselho';
import { schemaRedacao } from '../../src/ai/redigir';
import { interpretarRespostaClaude, montarPacoteClaude } from '../../src/ai/pacoteClaude';
import { montarAtaHtml, montarAtaTexto } from '../../src/ata/montarAta';
import { instrucoesRedacao } from '../../src/ai/prompts';
import { reuniaoExemplo, rascunhoExemplo } from '../fixtures/reuniaoExemplo';
import type { Reuniao } from '../../src/domain/types';

const conselho: Reuniao = {
  ...reuniaoExemplo,
  ficha: {
    ...reuniaoExemplo.ficha,
    tipoReuniao: 'conselho-classe',
    conselho: {
      semRecurso: [{ estudante: 'Aluno Sem Recurso', situacao: 'sem-prova-final', disciplinas: 'Química I; Biologia I' }],
      resultado: [
        { estudante: 'Aluna Um', disciplinas: 'Física I' },
        { estudante: 'Aluno Dois', disciplinas: 'A, B, C, D' },
        { estudante: 'Aluna Três', disciplinas: '' },
      ],
    },
  },
};

describe('regras do conselho', () => {
  it('separa disciplinas por ; , ou linha', () => {
    expect(listaDisciplinas('Física I; Matemática I, Química\n ')).toEqual(['Física I', 'Matemática I', 'Química']);
  });

  it('até 3 segue, mais de 3 retido, zero aprovado em conselho', () => {
    expect(encaminhamentoPadrao(0)).toBe('Aprovado(a) em Conselho de Classe');
    expect(encaminhamentoPadrao(3)).toMatch(/^Segue para a série seguinte/);
    expect(encaminhamentoPadrao(4)).toBe('Retido(a) na mesma série');
    expect(encaminhamentoDe({ estudante: 'x', disciplinas: 'A', encaminhamento: 'Outro' })).toBe('Outro');
  });

  it('limpa linhas sem estudante', () => {
    expect(limparConselho({ semRecurso: [{ estudante: ' ', situacao: 'sem-recurso', disciplinas: '' }], resultado: [{ estudante: 'A', disciplinas: '' }] }))
      .toEqual({ semRecurso: [], resultado: [{ estudante: 'A', disciplinas: '' }] });
  });
});

describe('ata do conselho', () => {
  it('traz as tabelas de estudantes sem recurso e de resultado final, numeradas na ordem', () => {
    const h = montarAtaHtml(conselho, rascunhoExemplo);
    expect(h).toContain('ESTUDANTES SEM RECURSO OU SEM PROVA FINAL');
    expect(h).toContain('Sem prova final (reprovado por falta)');
    expect(h).toContain('Química I; Biologia I');
    expect(h).toContain('RESULTADO FINAL DA DELIBERAÇÃO');
    expect(h).toContain('Retido(a) na mesma série');
    expect(h).toContain('<td style="border:1px solid #000;padding:4px;">Nenhuma</td>');
    const t = montarAtaTexto(conselho, rascunhoExemplo);
    expect(t.indexOf('PAUTA')).toBeLessThan(t.indexOf('SEM RECURSO'));
    expect(t.indexOf('ENCAMINHAMENTOS')).toBeLessThan(t.indexOf('RESULTADO FINAL'));
    expect(t.indexOf('RESULTADO FINAL')).toBeLessThan(t.indexOf('Nada mais havendo'));
  });

  it('reunião geral não ganha os quadros, mesmo com dados guardados', () => {
    const geral = { ...conselho, ficha: { ...conselho.ficha, tipoReuniao: 'geral' as const } };
    expect(montarAtaHtml(geral, rascunhoExemplo)).not.toContain('RESULTADO FINAL');
    expect(montarAtaHtml(reuniaoExemplo, rascunhoExemplo)).not.toContain('SEM RECURSO');
  });

  it('o prompt ganha as regras do conselho só no modelo de conselho', () => {
    const p = instrucoesRedacao(conselho.ficha);
    expect(p).toContain('CONSELHO DE CLASSE DELIBERATIVO');
    expect(p).toContain('Aprovado(a) em Conselho de Classe');
    expect(p).toContain('Aluno Dois – reprovado(a) em: A; B; C; D (total 4) – Retido(a) na mesma série');
    expect(p).toContain('art. 15, parágrafo único');
    expect(p.indexOf('CONSELHO DE CLASSE DELIBERATIVO')).toBeLessThan(p.indexOf('REGRAS DE FILTRAGEM'));
    expect(instrucoesRedacao(reuniaoExemplo.ficha)).not.toContain('CONSELHO DE CLASSE DELIBERATIVO');
  });
});

describe('quadros extraídos da transcrição', () => {
  const extraido = { semRecurso: [], resultado: [{ estudante: 'Da IA', disciplinas: 'Física I' }] };
  const semFicha: Reuniao = { ...conselho, ficha: { ...conselho.ficha, conselho: undefined } };

  it('a ata usa os quadros da IA quando o usuário não corrigiu', () => {
    const h = montarAtaHtml(semFicha, { ...rascunhoExemplo, conselho: extraido });
    expect(h).toContain('Da IA');
  });

  it('a correção do usuário prevalece sobre a IA', () => {
    const h = montarAtaHtml(conselho, { ...rascunhoExemplo, conselho: extraido });
    expect(h).not.toContain('Da IA');
    expect(h).toContain('Aluno Dois');
  });

  it('normaliza o que vem da IA', () => {
    expect(normalizarConselho({
      semRecurso: [{ estudante: ' A ', situacao: 'outra', disciplinas: ['X', 'Y'] }, { estudante: '' }],
      resultado: [{ estudante: 'B', disciplinas: 'nenhuma' }],
    })).toEqual({ semRecurso: [{ estudante: 'A', situacao: 'sem-recurso', disciplinas: 'X; Y' }], resultado: [{ estudante: 'B', disciplinas: '' }] });
    expect(normalizarConselho(null)).toEqual({ semRecurso: [], resultado: [] });
  });

  it('sem correção, o prompt pede para extrair os quadros e o campo "conselho"', () => {
    const p = instrucoesRedacao(semFicha.ficha);
    expect(p).toContain('NÃO foram informados antes da reunião');
    expect(p).toContain('"conselho.resultado"');
    expect(p).toContain('- "conselho": objeto');
    expect(p).not.toContain('QUADROS CORRIGIDOS');
    expect(instrucoesRedacao(conselho.ficha)).toContain('QUADROS CORRIGIDOS PELO USUÁRIO');
  });

  it('o schema do Gemini só exige "conselho" no modelo de conselho', () => {
    expect(schemaRedacao(true).required).toContain('conselho');
    expect(schemaRedacao(false).required).not.toContain('conselho');
  });

  it('o pacote do Claude pede e lê as seções de quadros', () => {
    const r: Reuniao = { ...semFicha, transcricao: { origem: 'groq', falantes: [], segmentos: [{ id: '1', inicio: 0, fim: 1, falanteId: '?', texto: 'oi' }] } };
    expect(montarPacoteClaude(r)).toContain('## RESULTADO FINAL');
    expect(montarPacoteClaude({ ...r, ficha: reuniaoExemplo.ficha })).not.toContain('## RESULTADO FINAL');
    const resp = `## DISCUSSÃO\nTexto.\n\n## ENCAMINHAMENTOS\n- Nenhum\n\n## FALAS NÃO REGISTRADAS\nNenhuma\n\n## ESTUDANTES SEM RECURSO\n- Ana | sem-prova-final | Química I; Biologia I\n\n## RESULTADO FINAL\n- Ana | Química I; Biologia I\n- Beto | nenhuma\n`;
    const rasc = interpretarRespostaClaude(resp);
    expect(rasc.conselho).toEqual({
      semRecurso: [{ estudante: 'Ana', situacao: 'sem-prova-final', disciplinas: 'Química I; Biologia I' }],
      resultado: [{ estudante: 'Ana', disciplinas: 'Química I; Biologia I' }, { estudante: 'Beto', disciplinas: '' }],
    });
    expect(interpretarRespostaClaude('## DISCUSSÃO\nT\n## ENCAMINHAMENTOS\nNenhum\n## FALAS NÃO REGISTRADAS\nNenhuma').conselho).toBeUndefined();
  });
});
