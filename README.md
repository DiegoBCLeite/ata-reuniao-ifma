# Ata IFMA

Aplicativo para **gravar reuniões**, transcrever a conversa, identificar quem falou e gerar o **rascunho da ata** no padrão do SUAP (IFMA São João dos Patos). O que a IA não tiver certeza aparece marcado como `[conferir]`, e as falas que você pediu para não registrar ficam numa aba separada, fora da ata.

É gratuito e funciona direto no navegador. Não há servidor: gravações e atas ficam **somente no seu aparelho**.

## 1. Conseguir as chaves (gratuitas)

O app usa dois serviços de IA. Cada um pede uma "chave", que é como uma senha de uso pessoal.

**Gemini (principal: transcreve e redige a ata)**
1. Acesse <https://aistudio.google.com/apikey> e entre com sua conta Google.
2. Clique em **Create API key** (Criar chave de API) e copie o texto gerado.

> **Atenção:** na camada gratuita do Gemini, o Google pode usar o conteúdo enviado para melhorar os produtos dele. Evite reuniões com informações sigilosas ou dados pessoais sensíveis de alunos e servidores.

**Groq (alternativa: só transcrição)**
1. Acesse <https://console.groq.com> e crie uma conta.
2. No menu **API Keys**, crie uma chave e copie.

**Colocar as chaves no app:** abra o app, toque em **Configuração**, cole cada chave no campo correspondente ("Chave do Gemini" e "Chave da Groq") e toque em **Salvar configuração**. Aproveite para preencher o setor e a sigla padrão.

## 2. Instalar no Android

1. Abra o endereço do app no **Chrome**.
2. Toque no menu (três pontinhos) e escolha **Instalar app** (ou **Adicionar à tela inicial**).
3. O ícone "Ata IFMA" aparece na tela inicial e o app abre como um aplicativo comum.

## 3. Gravar uma reunião

1. Toque em **Nova reunião**, preencha os dados e vá para a gravação.
2. Escolha o microfone e toque para iniciar.
3. **Navegue à vontade: a gravação continua.** Você pode abrir outras páginas do app ou trocar de aba; uma barra no topo mostra o tempo gravado e leva de volta à gravação. Só não feche a aba nem o navegador (ele pede confirmação antes). No celular, deixe a tela ligada e o aparelho no carregador: com a tela apagada, o Android pode interromper o microfone.
4. Use **Marcar momento** para anotar um ponto importante e **Pausar** nos intervalos.
5. Ao terminar, toque em **Encerrar**. Há dois caminhos:
   - **Encerrar e escolher agora**: o app abre a tela **Transcrição e ata**, em que você escolhe como transcrever e como construir a ata. Nada é enviado nem gasta cota antes disso.
   - **Encerrar e escolher depois**: a reunião fica no início, em **Pronta para transcrever**, e você já pode gravar a próxima.

   Depois, confira os falantes (ou marque as presenças), revise o rascunho (principalmente os trechos `[conferir]`) e copie para o SUAP.

O áudio é salvo em blocos a cada 5 segundos, então um problema no meio da reunião não perde o que já foi gravado. Se o microfone for desconectado, o app tenta religar sozinho (o mesmo ou o padrão do sistema). Se a página for recarregada, a gravação continua na mesma reunião; perdem-se só os segundos da recarga. Fechar o navegador, desligar ou suspender o aparelho interrompe a gravação, e o início oferece **Continuar gravando**.

### Servidores do campus

Em **Presidente** e **Secretário(a)**, a lista **escolher servidor** preenche nome e função de uma vez. Em **Convocados**, abra **Selecionar servidores do campus**, busque por nome, cargo ou matrícula e marque quem foi convocado: cada marcado entra com nome, função e matrícula (desmarcar retira). A lista vem das relações de docentes e TAEs do SUAP (25/11/2026), em `src/domain/servidores.ts`. Docentes aparecem como "Docente - área", com a área da planilha "Demanda 2027.1 - C.H"; TAEs ligados ao ensino, com o cargo; os demais, como "Técnico(a) Administrativo(a)".

### Grupos

**Salvar como grupo** guarda setor, sigla, local, presidente, secretário(a), convocados, modalidade, motivo, pauta, nomes citáveis, opções e o modelo de ata. Para reuniões que se repetem (por exemplo, um grupo por turma), basta escolher o grupo e ajustar o que mudou.

### Conselho de Classe Deliberativo

Em **Modelo de ata**, escolha **Conselho de Classe Deliberativo** (uma reunião e uma ata por turma). Não é preciso informar recursos, estudantes nem disciplinas antes de gravar: a IA identifica tudo na transcrição. O app:

- começa com o motivo proposto (Conselho de Classe Final Deliberativo, em grau de recurso, após a recuperação final, nos termos da Resolução CONEPE/IFMA nº 3/2022); troque **[turma]** e **[curso]** antes de salvar;
- começa com a pauta-modelo do rito;
- monta, a partir da transcrição, os quadros **Estudantes sem recurso ou sem prova final** e **Resultado final da deliberação** (disciplinas em que cada estudante continua reprovado; até 3 segue para a série seguinte, mais de 3 fica retido). Se precisar, corrija os quadros em **Dados da reunião**: a correção prevalece nas próximas redações;
- redige com as regras da Resolução CONEPE/IFMA nº 3/2022: um parágrafo por recurso, votação por disciplina com contagem, "Aprovado(a) em Conselho de Classe", empate favorável ao estudante, representantes de turma sem voto e sigilo sobre dados sensíveis.

Para o app reconhecer quem fala e montar os quadros, faça uma rodada de apresentação no início, chame cada pessoa pelo nome, diga em voz alta o nome do estudante e as disciplinas de cada recurso e anuncie o resultado de cada votação.

### Opções de transcrição

Em **Configuração → Transcrição padrão** você escolhe a opção que vem marcada. Ao transcrever uma reunião, ela pode ser trocada só para aquela reunião.

- **Gemini:** identifica quem fala. Precisa da chave e de internet.
- **Groq:** rápida. Precisa da chave e não identifica quem fala.
- **Neste computador:** grátis e funciona sem internet depois do primeiro uso. Não identifica quem fala. Só aparece no computador, em navegadores com WebGPU (Chrome ou Edge atualizados). Leva cerca de 20 minutos por hora de reunião.

**Limites gratuitos** (publicados pelos serviços, consultados em 22/12/2026; podem mudar):

| Opção | Limite gratuito | O que o app faz |
| --- | --- | --- |
| Gemini (transcrição, `gemini-transcribe-1`) | 100 mil tokens por minuto e 300 pedidos por dia; 1 hora de áudio tem cerca de 90 mil tokens ([fonte](https://ai.google.dev/gemini-api/docs/rate-limits)) | Espera o minuto virar e continua do trecho em que parou |
| Groq | 30 min de áudio por hora e 2 h por dia ([fonte](https://console.groq.com/docs/rate-limits)) | Salva cada trecho, espera a cota voltar e continua, com o app aberto |
| Neste computador | Não há | — |

Quando a transcrição não identifica quem fala (Groq ou computador), o app pede para você marcar quem esteve presente. A ata deduz quem falou pelo contexto e marca essas atribuições com `[conferir]`.

**Fila em segundo plano.** Toda transcrição entra numa fila, que aparece no início em **Transcrições**: "Na fila", "Transcrevendo — 40%", "Pronta para conferir" ou "Erro" (com **Tentar de novo** e **Trocar opção**). Uma reunião é transcrita por vez, na ordem em que entraram, enquanto você navega ou grava outra reunião. Se o app for fechado, a transcrição continua do trecho onde parou quando você abrir de novo. Com o app fechado, nada é transcrito.

**Primeiro uso no computador.** O app baixa o modelo de transcrição uma única vez e pede confirmação antes: **Turbo leve**, cerca de 560 MB (padrão), ou **Turbo**, cerca de 1,6 GB e mais preciso (escolha em Configuração → Modelo deste computador). O modelo fica guardado no navegador. Se o navegador apagá-lo para liberar espaço, o app pede confirmação de novo antes de baixar.

**Para usar a placa de vídeo dedicada no Windows.** Em notebooks com duas placas, o navegador costuma usar a integrada, que é mais lenta. Em Configuração, a linha **Placa de vídeo em uso** mostra qual está sendo usada. Para trocar:
1. Abra **Configurações do Windows → Sistema → Tela → Gráficos**, escolha o navegador (Chrome ou Edge), clique em **Opções** e marque **Alto desempenho**. Feche e abra o navegador de novo.
2. Se não mudar, abra `chrome://flags/#force-high-performance-gpu` (ou `edge://flags/#force-high-performance-gpu`), ative a opção e reinicie o navegador.
3. Em placas NVIDIA, também dá para escolher no **Painel de controle NVIDIA → Gerenciar configurações 3D → Configurações do programa**: selecione o navegador e o "Processador NVIDIA de alto desempenho".

## 4. Construir a ata

Ao fim da gravação você escolhe quem redige a ata, seja qual for a transcrição:

- **Pelo app:** o Gemini redige sozinho, usando a cota da sua chave.
- **Por outro assistente:** o app monta um "pacote" de texto, você cola no Claude, no ChatGPT ou no Gemini do navegador e cola a resposta de volta. Não usa a cota da chave. O pacote leva a transcrição completa: evite em reuniões com dados sensíveis.

Se a cota acabar no meio, o áudio e o que já foi processado continuam salvos, e dá para trocar de opção. Com a ata pronta, **Refazer em outro assistente** gera outra versão.

**Discurso direto.** A ata traz as falas entre aspas, com as palavras de quem falou. O app compara cada citação com a transcrição e escreve `[conferir]` quando as palavras não estão lá ou parecem ser de outra pessoa. A transcrição automática também erra: ouça o trecho antes de levar uma citação para o SUAP.

## 5. Exportar e importar

- **Reunião:** em **Histórico**, toque em **Exportar** na reunião (gera um arquivo `.zip`) e em **Importar reunião** no outro aparelho.
- **Grupos e configurações:** em Histórico, abra "Configurações e grupos" e use **Exportar/Importar grupos e configurações**.
- As **chaves de API nunca são exportadas**. Em um aparelho novo, cole as chaves de novo.

## 6. Onde ficam os dados

Tudo (áudios, transcrições, atas, chaves) fica no armazenamento do navegador do **seu aparelho**. Nada é guardado em servidor do projeto. Se você ligar a sincronização (seção 7), uma cópia das reuniões, dos áudios, dos grupos e dos padrões vai para uma pasta oculta do **seu** Google Drive; as chaves de API não vão. O áudio só sai do aparelho para ser enviado ao Gemini (ou à Groq), usando a sua chave. Com a opção **Neste computador**, o áudio não sai do aparelho.

> **Atenção:** limpar os dados do navegador (ou do site, ou desinstalar o app) apaga **as reuniões e também as chaves de API**. Antes, exporte as reuniões que quiser manter (Histórico → **Exportar**) e guarde suas chaves em local seguro para colá-las de novo.

## 7. Sincronizar o celular e o computador

O app pode manter os mesmos dados nos dois aparelhos, usando uma pasta oculta do seu Google Drive (não aparece na lista de arquivos e não custa nada). É preciso liberar o login do Google uma única vez:

1. Entre em https://console.cloud.google.com com a sua conta Google e crie um projeto (por exemplo, "Ata IFMA").
2. Em **APIs e serviços → Biblioteca**, procure **Google Drive API** e clique em **Ativar**.
3. Em **APIs e serviços → Tela de consentimento OAuth** (ou **Google Auth Platform**): tipo **Externo**, nome do app "Ata IFMA", seu e-mail como contato. Em **Público-alvo**, deixe em **Teste** e adicione o seu e-mail como usuário de teste. Em **Acesso a dados**, adicione o escopo `.../auth/drive.appdata`.
4. Em **Credenciais → Criar credenciais → ID do cliente OAuth**: tipo **Aplicativo da Web**. Em **Origens JavaScript autorizadas**, adicione `https://diegobcleite.github.io` e `http://localhost:5173`. Salve e copie o **ID do cliente** (termina em `.apps.googleusercontent.com`).
5. No app, em **Configuração → Sincronização entre aparelhos**, cole o ID do cliente e toque em **Entrar com Google**. Faça isso no celular e no computador, com a mesma conta.

Depois disso o app sincroniza sozinho ao abrir, alguns segundos depois de cada alteração e ao encerrar uma gravação; também há o botão **Sincronizar agora**. Se a mesma reunião for alterada nos dois aparelhos, fica a versão mais recente e o app avisa no início (a outra versão fica guardada no Drive). Uma reunião que ainda está sendo gravada só aparece no outro aparelho depois de encerrada.

O login do Google vale por cerca de 1 hora. Depois disso, o início mostra **Entre de novo com o Google** com o botão **Entrar de novo**: um toque e a sincronização continua (o Google não deixa o app abrir essa janela sozinho). Se uma reunião for alterada nos dois aparelhos, o aviso no início oferece **Recuperar a outra versão**, que a traz como uma reunião nova no Histórico. Mantenha a data e a hora dos dois aparelhos automáticas: a versão "mais recente" é decidida pelo relógio de cada um.

---

## Para desenvolvedores

Stack: Vite + Preact + TypeScript, Vitest, `vite-plugin-pwa`. App estático com roteador por hash, então funciona em qualquer hospedagem estática (`base: './'`).

```bash
npm install
npm run dev      # servidor local
npm test         # testes (vitest run)
npm run build    # gera dist/ com manifest.webmanifest e sw.js
```

- Avaliar os prompts com o Gemini real: `GEMINI_API_KEY=... npx tsx scripts/avaliar-prompts.ts` (opcional: `GEMINI_MODELO=...`).
- Regenerar os ícones da PWA: `node scripts/gerar-icones.mjs` (saída em `public/icons/`).
- Publicação: `.github/workflows/pages.yml` publica `dist/` no GitHub Pages a cada push na branch `main` (depois de habilitar Pages com fonte "GitHub Actions" nas configurações do repositório).
- As chamadas às APIs nunca passam pelo cache do service worker.
