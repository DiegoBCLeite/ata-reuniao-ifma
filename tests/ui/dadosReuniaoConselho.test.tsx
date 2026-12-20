import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { DadosReuniao } from '../../src/ui/DadosReuniao';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

afterEach(cleanup);

describe('DadosReuniao no conselho de classe', () => {
  it('corrige o quadro de resultado e devolve ao aplicar', () => {
    const aoAplicar = vi.fn();
    const r = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, tipoReuniao: 'conselho-classe' as const,
      conselho: { semRecurso: [], resultado: [{ estudante: 'Aluna', disciplinas: 'Física I' }] } } };
    render(<DadosReuniao reuniao={r} aoAplicar={aoAplicar} />);
    fireEvent.input(screen.getByLabelText('Resultado 1 - disciplinas reprovadas'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Aplicar alterações'));
    expect(aoAplicar.mock.calls[0][0].conselho).toEqual({ semRecurso: [], resultado: [{ estudante: 'Aluna', disciplinas: '' }] });
  });

  it('começa com os quadros da IA e só os grava como correção se mudarem', () => {
    const aoAplicar = vi.fn();
    const r = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, tipoReuniao: 'conselho-classe' as const },
      rascunho: { discussao: '', encaminhamentos: [], naoRegistradas: [], conselho: { semRecurso: [], resultado: [{ estudante: 'Da IA', disciplinas: 'Física I' }] } } };
    render(<DadosReuniao reuniao={r} aoAplicar={aoAplicar} />);
    expect((screen.getByLabelText('Resultado 1 - estudante') as HTMLInputElement).value).toBe('Da IA');
    fireEvent.click(screen.getByText('Aplicar alterações'));
    expect(aoAplicar.mock.calls[0][0].conselho).toBeUndefined();
    fireEvent.input(screen.getByLabelText('Resultado 1 - disciplinas reprovadas'), { target: { value: 'Física I; Química I' } });
    fireEvent.click(screen.getByText('Aplicar alterações'));
    expect(aoAplicar.mock.calls[1][0].conselho.resultado[0].disciplinas).toBe('Física I; Química I');
  });

  it('reunião geral não mostra os quadros', () => {
    render(<DadosReuniao reuniao={reuniaoExemplo} aoAplicar={vi.fn()} />);
    expect(screen.queryByText('Resultado final da deliberação')).toBeNull();
  });
});
