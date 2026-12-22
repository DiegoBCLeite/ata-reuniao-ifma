import { describe, expect, it } from 'vitest';
import { conferirCitacoes } from '../../src/ai/citacoes';
import { instrucoesRedacao } from '../../src/ai/prompts';
import type { Transcricao } from '../../src/domain/types';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

const t: Transcricao = {
  origem: 'gemini',
  falantes: [
    { id: 'F1', confianca: 'alta', nomeConfirmado: 'Helena Costa Barros' },
    { id: 'F2', confianca: 'alta', nomeConfirmado: 'Roberto Nunes Pereira' },
  ],
  segmentos: [
    { id: 'a', inicio: 0, fim: 5, falanteId: 'F1', texto: 'Eu, é, eu proponho que a gente divulgue o calendário até sexta, né, para todo mundo.' },
    { id: 'b', inicio: 6, fim: 9, falanteId: 'F2', texto: 'Concordo com a proposta, mas preciso do laboratório livre na quinta.' },
  ],
};
const conferir = (s: string) => conferirCitacoes(s, t);

describe('conferirCitacoes', () => {
  it('fala literal fica como está', () => {
    const s = 'O professor Roberto Nunes Pereira respondeu: “Concordo com a proposta, mas preciso do laboratório livre na quinta.”';
    expect(conferir(s)).toBe(s);
  });
  it('aceita corte de hesitação, repetição e trecho marcado com […]', () => {
    const s = 'A professora Helena afirmou: “Proponho que a gente divulgue o calendário […] para todo mundo”.';
    expect(conferir(s)).toBe(s);
    const s2 = 'A Chefe afirmou: “proponho que a gente divulgue o calendário até sexta, para todo mundo”.';
    expect(conferir(s2)).toBe(s2);
  });
  it('fala que ninguém disse recebe [conferir]', () => {
    expect(conferir('Helena afirmou: “O calendário será divulgado no próximo mês”. Seguiu-se a pauta.'))
      .toBe('Helena afirmou: “O calendário será divulgado no próximo mês” [conferir]. Seguiu-se a pauta.');
  });
  it('fala atribuída a outra pessoa recebe [conferir]', () => {
    expect(conferir('A professora Helena afirmou: “preciso do laboratório livre na quinta”.')).toContain('quinta” [conferir]');
    expect(conferir('“Preciso do laboratório livre na quinta”, disse Roberto.')).not.toContain('[conferir]');
  });
  it('duas falas na mesma frase são conferidas cada uma com o seu autor', () => {
    const s = 'Helena propôs: “divulgue o calendário até sexta”, e Roberto respondeu: “preciso do laboratório livre na quinta”.';
    expect(conferir(s)).toBe(s);
  });
  it('ignora termos curtos entre aspas e não duplica a marca', () => {
    expect(conferir('Tratou-se do projeto “Semana de Ensino”.')).not.toContain('[conferir]');
    expect(conferir('Disse: “isto nunca foi dito aqui” [conferir].').match(/\[conferir\]/g)).toHaveLength(1);
  });
});

describe('prompt', () => {
  it('pede discurso direto literal como forma principal', () => {
    const p = instrucoesRedacao(reuniaoExemplo.ficha);
    expect(p).toContain('DISCURSO DIRETO (obrigatório)');
    expect(p).toContain('NUNCA crie uma fala');
    expect(p).not.toContain('sem transcrever');
  });
});
