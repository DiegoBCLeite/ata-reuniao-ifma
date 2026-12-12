import { describe, expect, it } from 'vitest';
import { htmlParaTexto, moverParaAta, nomeArquivoDocx, rotuloMotivo, tempo } from '../../src/ui/resultadoUtil';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Reuniao } from '../../src/domain/types';

const nr = (n: number) => ({ inicio: 65 + n, fim: 80 + n, falante: `Ana${n}`, motivo: 'fora_da_pauta' as const, resumo: `resumo ${n}`, trechoOriginal: 't' });
const base = (): Reuniao => ({
  ...reuniaoExemplo,
  rascunho: { discussao: 'Abertura.', encaminhamentos: [], naoRegistradas: [nr(0), nr(1), nr(2)] },
  ataHtmlEditada: '<p>editada</p>',
});

describe('moverParaAta', () => {
  it('remove a fala, acrescenta "<falante> <resumo>" à discussão e descarta a edição manual', () => {
    const r = base();
    const novo = moverParaAta(r, 1);
    expect(novo.rascunho!.naoRegistradas.map((n) => n.falante)).toEqual(['Ana0', 'Ana2']);
    expect(novo.rascunho!.discussao).toBe('Abertura.\n\nAna1 resumo 1');
    expect(novo.ataHtmlEditada).toBeUndefined();
    expect(r.rascunho!.naoRegistradas).toHaveLength(3); // pura
    expect(r.ataHtmlEditada).toBe('<p>editada</p>');
  });
  it('com discussão vazia não deixa linha em branco; índice inválido não muda nada', () => {
    const r = { ...base(), rascunho: { discussao: '', encaminhamentos: [], naoRegistradas: [nr(0)] } };
    expect(moverParaAta(r, 0).rascunho!.discussao).toBe('Ana0 resumo 0');
    expect(moverParaAta(r, 5)).toBe(r);
  });
});

describe('auxiliares', () => {
  it('rótulos e tempo', () => {
    expect(rotuloMotivo('pedido_nao_registrar')).toBe('Pedido para não registrar');
    expect(rotuloMotivo('fora_da_pauta')).toBe('Fora da pauta');
    expect(rotuloMotivo('fora_da_pauta_duvida')).toBe('Fora da pauta (dúvida)');
    expect(tempo(65, 130.4)).toBe('01:05–02:10');
  });
  it('nome do DOCX: motivo resumido sem caracteres inválidos + data', () => {
    const r = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, motivo: 'Reunião: ordinária/2º semestre?', data: '2026-10-13' } };
    expect(nomeArquivoDocx(r)).toBe('Ata - Reunião ordinária 2º semestre - 13-10-2026.docx');
    const longo = { ...r, ficha: { ...r.ficha, motivo: 'a'.repeat(200) } };
    expect(nomeArquivoDocx(longo).length).toBeLessThan(90);
  });
  it('htmlParaTexto: parágrafos e tabelas', () => {
    const t = htmlParaTexto('<p>Um</p><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><p></p><p>Dois</p>');
    expect(t).toBe('Um\n\nA | B\n1 | 2\n\nDois');
  });
});
