import { describe, it, expect } from 'vitest';
import { dataPorExtenso, horaPorExtenso } from '../../src/domain/extenso';

describe('dataPorExtenso', () => {
  it('escreve data comum', () => {
    expect(dataPorExtenso('2026-10-13')).toBe('aos treze dias do mês de outubro do ano de dois mil e vinte e seis');
  });
  it('usa "primeiro" no dia 1', () => {
    expect(dataPorExtenso('2026-10-01')).toBe('ao primeiro dia do mês de outubro do ano de dois mil e vinte e seis');
  });
  it('escreve anos redondos e dias compostos', () => {
    expect(dataPorExtenso('2030-03-31')).toBe('aos trinta e um dias do mês de março do ano de dois mil e trinta');
    expect(dataPorExtenso('2000-01-02')).toBe('aos dois dias do mês de janeiro do ano de dois mil');
    expect(dataPorExtenso('2100-12-25')).toBe('aos vinte e cinco dias do mês de dezembro do ano de dois mil e cem');
  });
});

describe('horaPorExtenso', () => {
  it('hora e minutos', () => {
    expect(horaPorExtenso('11:39')).toBe('onze horas e trinta e nove minutos');
    expect(horaPorExtenso('12:35')).toBe('doze horas e trinta e cinco minutos');
  });
  it('minutos zero omitem minutos', () => {
    expect(horaPorExtenso('14:00')).toBe('quatorze horas');
  });
  it('singular e gênero', () => {
    expect(horaPorExtenso('01:01')).toBe('uma hora e um minuto');
    expect(horaPorExtenso('02:02')).toBe('duas horas e dois minutos');
    expect(horaPorExtenso('21:22')).toBe('vinte e uma horas e vinte e dois minutos');
  });
  it('meia-noite', () => {
    expect(horaPorExtenso('00:30')).toBe('zero hora e trinta minutos');
  });
});
