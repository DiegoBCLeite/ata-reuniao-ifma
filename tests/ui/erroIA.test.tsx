import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/preact';
import { ErroConexao, ErroCota, ErroHttp } from '../../src/ai/http';
import { ErroIA, textoErroIA } from '../../src/ui/componentes/ErroIA';

afterEach(cleanup);

describe('ErroIA', () => {
  it('escolhe o texto pelo tipo de erro e pelo provedor', () => {
    expect(textoErroIA(new ErroCota('Groq'), 'Groq')).toBe('A cota da Groq acabou ou o limite de requisições foi atingido. Espere alguns minutos e tente de novo.');
    expect(textoErroIA(new ErroHttp('Gemini', 401, 'x'))).toBe('O Gemini recusou a chave de API. Confira a chave nas configurações.');
    expect(textoErroIA(new ErroConexao('Groq', new TypeError('Failed to fetch')), 'Groq')).toBe('Não foi possível falar com a Groq. Verifique a conexão com a internet e tente de novo.');
    expect(textoErroIA(new Error('x'))).toBe('O Gemini não conseguiu concluir o pedido.');
  });

  it('chave recusada oferece o link para as configurações', () => {
    render(<ErroIA titulo="T" erro={new ErroHttp('Gemini', 403, 'API key not valid')} aoPlanoB={() => {}} />);
    expect(screen.getByText('O Gemini recusou a chave de API. Confira a chave nas configurações.')).toBeTruthy();
    expect(screen.getByText('API key not valid')).toBeTruthy();
    expect(screen.getByText('Abrir configurações')).toBeTruthy();
  });
});
