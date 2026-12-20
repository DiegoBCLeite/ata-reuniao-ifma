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

  it('reunião geral não mostra os quadros', () => {
    render(<DadosReuniao reuniao={reuniaoExemplo} aoAplicar={vi.fn()} />);
    expect(screen.queryByText('Resultado final da deliberação')).toBeNull();
  });
});
