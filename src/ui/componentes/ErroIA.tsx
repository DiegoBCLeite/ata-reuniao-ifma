import { ErroCota, artigo, tipoDeErro, type Provedor } from '../../ai/http';

const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Texto principal da falha, escolhido pelo tipo de erro e pelo provedor. */
export function textoErroIA(erro: unknown, provedor: Provedor = 'Gemini'): string {
  const o = `${artigo(provedor)} ${provedor}`;
  switch (tipoDeErro(erro)) {
    case 'cota':
      if (erro instanceof ErroCota && erro.limite.dia) {
        return provedor === 'Gemini'
          ? 'A cota gratuita de hoje do Gemini acabou. Ela renova à meia-noite do horário do Pacífico (entre 4h e 5h da manhã em Brasília). Para não esperar, escolha outra opção.'
          : `A cota de hoje ${provedor === 'Groq' ? 'da' : 'do'} ${provedor} acabou. O que já foi transcrito está salvo: tente mais tarde ou escolha outra opção.`;
      }
      return `A cota ${provedor === 'Groq' ? 'da' : 'do'} ${provedor} acabou ou o limite de requisições foi atingido. Espere alguns minutos e tente de novo.`;
    case 'chave': return `${maiuscula(o)} recusou a chave de API. Confira a chave nas configurações.`;
    case 'conexao': return `Não foi possível falar com ${o}. Verifique a conexão com a internet e tente de novo.`;
    default: return `${maiuscula(o)} não conseguiu concluir o pedido.`;
  }
}

/** Tela de falha ao chamar a IA, compartilhada por Processamento e Resultado. */
export function ErroIA({ titulo, semChave, textoSemChave, erro, provedor = 'Gemini', aoTentar, aoPlanoB }: {
  titulo: string;
  semChave?: boolean;
  textoSemChave?: string;
  erro?: unknown;
  provedor?: Provedor;
  aoTentar?(): void;
  aoPlanoB(): void;
}) {
  const planoB = <button type="button" class="secundario" onClick={aoPlanoB}>Usar outro assistente</button>;
  if (semChave) {
    return (
      <main>
        <h1>{titulo}</h1>
        <p class="erros" role="alert">{textoSemChave ?? "Configure a chave do Gemini."}</p>
        <a href="#/config">Abrir configurações</a>
        <div>{planoB}</div>
      </main>
    );
  }
  const mensagem = erro instanceof Error ? erro.message : erro ? String(erro) : '';
  return (
    <main>
      <h1>{titulo}</h1>
      <p class="erros" role="alert">{textoErroIA(erro, provedor)}</p>
      {mensagem && <p class="dica">{mensagem}</p>}
      {tipoDeErro(erro) === 'chave' && <p><a href="#/config">Abrir configurações</a></p>}
      {aoTentar && <button type="button" class="primario" onClick={aoTentar}>Tentar de novo</button>}
      {planoB}
    </main>
  );
}
