import { useState } from 'preact/hooks';

/**
 * Passo a passo para cada pessoa criar a própria chave do Gemini.
 * Fonte: documentação oficial do Google, "Using Gemini API keys" (https://ai.google.dev/gemini-api/docs/api-key), consultada em 21/12/2026.
 */
const LINK_CHAVES = 'https://aistudio.google.com/apikey';
const LINK_DOC = 'https://ai.google.dev/gemini-api/docs/api-key?hl=pt-br';
const LINK_USO = 'https://aistudio.google.com/usage';

/** `aberto` vale só ao abrir a tela: digitar a chave não fecha o passo a passo. */
export function TutorialGemini({ aberto }: { aberto: boolean }) {
  const [inicial] = useState(aberto);
  return (
    <details class="tutorial" open={inicial}>
      <summary>Como obter a sua chave do Gemini (passo a passo)</summary>
      <p class="dica">
        Cada pessoa usa a própria chave, criada gratuitamente na sua conta Google. Leva cerca de 5 minutos e só precisa
        ser feito uma vez em cada aparelho.
      </p>
      <ol>
        <li>
          Abra a página de chaves do Google AI Studio:{' '}
          <a href={LINK_CHAVES} target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a>.
          Entre com a sua conta Google.
        </li>
        <li>
          No primeiro acesso, leia e aceite os Termos de Serviço. Para quem nunca usou o AI Studio, o Google já cria
          um projeto e uma chave automaticamente, que aparecem na lista da página <strong>API Keys</strong>.
        </li>
        <li>
          Se a lista estiver vazia, clique em <strong>Create API key</strong> (Criar chave de API), escolha o projeto
          e confirme.
        </li>
        <li>
          Na linha da chave, clique no botão de copiar para copiar a chave inteira (um texto longo de letras e números).
        </li>
        <li>
          Volte a esta tela, cole a chave no campo <strong>“Chave do Gemini”</strong>, logo abaixo, e clique em{' '}
          <strong>“Salvar configuração”</strong>.
        </li>
        <li>
          Uma chave recém-criada pode levar até 1 minuto para começar a funcionar. Se aparecer erro de chave logo em
          seguida, aguarde um minuto e tente de novo.
        </li>
      </ol>
      <p class="tutorial-titulo">Se não conseguir criar a chave</p>
      <ul>
        <li>
          Contas de organização (como a conta institucional) podem estar bloqueadas pelo administrador para criar
          projetos ou chaves. Nesse caso, use uma conta Google pessoal ou peça a liberação à TI do campus.
        </li>
        <li>
          Se o botão <strong>Create API key</strong> estiver desativado com o aviso de falta de permissão, o projeto
          escolhido não é seu: crie a chave em outro projeto ou com a conta pessoal.
        </li>
      </ul>
      <p class="tutorial-titulo">Cuidados com a chave</p>
      <ul>
        <li>
          Trate a chave como uma senha: não a envie por WhatsApp ou e-mail e não a coloque em documentos. Quem tiver a
          sua chave consome a cota do seu projeto.
        </li>
        <li>
          Neste app a chave fica salva só neste aparelho. Ela não vai para a sincronização com o Google Drive nem para
          o arquivo .zip da reunião. Em outro computador ou celular, cole a chave de novo.
        </li>
        <li>
          Sem faturamento ativado, o uso tem limites gratuitos. Se aparecer erro de cota, espere um pouco e tente de
          novo. Você acompanha o consumo na página{' '}
          <a href={LINK_USO} target="_blank" rel="noopener noreferrer">Usage</a> do AI Studio.
        </li>
        <li>
          Se a chave vazar: crie uma nova no AI Studio, cole-a aqui e depois exclua a antiga.
        </li>
      </ul>
      <p class="dica">
        Fonte: documentação oficial do Google,{' '}
        <a href={LINK_DOC} target="_blank" rel="noopener noreferrer">Usar chaves da API Gemini</a>.
      </p>
    </details>
  );
}
