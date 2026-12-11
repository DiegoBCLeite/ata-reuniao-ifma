/** Tela de falha ao chamar o Gemini, compartilhada por Processamento e Resultado. */
export function ErroIA({ titulo, semChave, textoSemChave, mensagem, aoTentar, aoPlanoB }: {
  titulo: string;
  semChave?: boolean;
  textoSemChave?: string;
  mensagem?: string;
  aoTentar?(): void;
  aoPlanoB(): void;
}) {
  const planoB = <button type="button" class="secundario" onClick={aoPlanoB}>Usar plano B</button>;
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
  return (
    <main>
      <h1>{titulo}</h1>
      <p class="erros" role="alert">O Gemini não respondeu (cota ou conexão).</p>
      {mensagem && <p class="dica">{mensagem}</p>}
      {aoTentar && <button type="button" class="primario" onClick={aoTentar}>Tentar de novo</button>}
      {planoB}
    </main>
  );
}
