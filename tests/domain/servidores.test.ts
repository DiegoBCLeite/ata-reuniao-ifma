import { describe, expect, it } from 'vitest';
import { SERVIDORES, filtrarServidores, funcaoDoServidor, pessoaDoServidor, servidorPorNome } from '../../src/domain/servidores';

const RETIRADOS = ['Cynara Barros de Morais', 'Elissandro Tavares da Silva', 'Lucilene Rodrigues da Silva',
  'Mayara Leal Reis Fernandes', 'Samuel Filgueiras Rodrigues', 'Samuel Saraiva Gomes Barroso'];

describe('servidores do campus', () => {
  it('tem 58 docentes e 32 TAEs, sem os retirados e sem matrícula repetida', () => {
    expect(SERVIDORES.filter((s) => s.categoria === 'docente')).toHaveLength(58);
    expect(SERVIDORES.filter((s) => s.categoria === 'tae')).toHaveLength(32);
    for (const n of RETIRADOS) expect(servidorPorNome(n)).toBeUndefined();
    const mats = SERVIDORES.map((s) => s.matricula).filter(Boolean);
    expect(new Set(mats).size).toBe(mats.length);
    expect(new Set(SERVIDORES.map((s) => s.nome)).size).toBe(SERVIDORES.length);
    expect(SERVIDORES.filter((s) => s.categoria === 'docente' && !s.area)).toEqual([]);
  });

  it('TAE ligado ao ensino traz o cargo; os demais, técnico administrativo', () => {
    expect(funcaoDoServidor(servidorPorNome('Ana Paula Brito Sousa')!)).toBe('Pedagoga');
    expect(funcaoDoServidor(servidorPorNome('Rayane Leite dos Santos')!)).toBe('Técnica em Assuntos Educacionais');
    expect(funcaoDoServidor(servidorPorNome('Iago Viana Monteiro')!)).toBe('Técnico(a) Administrativo(a)');
  });

  it('docente sem área vira "Docente"; com área, "Docente - área"', () => {
    expect(funcaoDoServidor({ nome: 'X', matricula: '1', categoria: 'docente', area: '' })).toBe('Docente');
    expect(funcaoDoServidor({ nome: 'X', matricula: '1', categoria: 'docente', area: 'Química' })).toBe('Docente - Química');
  });

  it('docentes trazem a área da planilha de demanda 2027.1; com as correções do usuário', () => {
    expect(funcaoDoServidor(servidorPorNome('Diego Botelho Campelo Leite')!)).toBe('Docente - Química');
    expect(funcaoDoServidor(servidorPorNome('Julia Cerutti Dal Bosco')!)).toBe('Docente - Português / Inglês');
    expect(funcaoDoServidor(servidorPorNome('Diego Grosmann')!)).toBe('Docente - Informática');
    expect(pessoaDoServidor(servidorPorNome('Pedro Henrique Santana de Amorim')!)).toEqual({ nome: 'Pedro Henrique Santana de Amorim', funcao: 'Docente - Informática' });
  });

  it('pessoa leva nome, função e matrícula; a busca ignora acentos', () => {
    expect(pessoaDoServidor(servidorPorNome('Nilma Silva Rego')!)).toEqual({ nome: 'Nilma Silva Rego', funcao: 'Assistente Social', identificador: '1871713' });
    expect(filtrarServidores('psicólogo').map((s) => s.nome)).toEqual(['Aluizio Jose Goncalves de Sousa']);
  });
});
