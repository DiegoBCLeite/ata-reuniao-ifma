# Ata IFMA

Aplicativo para **gravar reuniões**, transcrever a conversa, identificar quem falou e gerar o **rascunho da ata** no padrão do SUAP (IFMA São João dos Patos). O que a IA não tiver certeza aparece marcado como `[conferir]`, e as falas que você pediu para não registrar ficam numa aba separada, fora da ata.

É gratuito e funciona direto no navegador. Não há servidor: gravações e atas ficam **somente no seu aparelho**.

## 1. Conseguir as chaves (gratuitas)

O app usa dois serviços de IA. Cada um pede uma "chave", que é como uma senha de uso pessoal.

**Gemini (principal: transcreve e redige a ata)**
1. Acesse <https://aistudio.google.com/apikey> e entre com sua conta Google.
2. Clique em **Create API key** (Criar chave de API) e copie o texto gerado.

> **Atenção:** na camada gratuita do Gemini, o Google pode usar o conteúdo enviado para melhorar os produtos dele. Evite reuniões com informações sigilosas ou dados pessoais sensíveis de alunos e servidores.

**Groq (plano B: só transcrição)**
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
3. **Deixe a tela ligada e o celular no carregador.** Se a tela apagar ou você trocar de aplicativo, o Android pode interromper a gravação. O app avisa quando isso acontece, mas o ideal é não deixar acontecer.
4. Use **Marcar momento** para anotar um ponto importante e **Pausar** nos intervalos.
5. Ao terminar, toque em **Encerrar**: o app já abre o processamento da reunião. Confira os falantes, revise o rascunho (principalmente os trechos `[conferir]`) e copie para o SUAP.

O áudio é salvo em blocos a cada 30 segundos, então um problema no meio da reunião não perde o que já foi gravado.

## 4. Plano B (se o Gemini falhar)

Se a cota gratuita do Gemini acabar ou a internet cair, o app tenta de novo algumas vezes e depois oferece o **plano B**: a transcrição é feita pela Groq, o app monta um "pacote" de texto, você **cola esse pacote no Claude.ai** (ou outro assistente) e cola a resposta de volta no app. O áudio e o que já foi processado continuam salvos, e o processamento pode ser retomado depois.

## 5. Exportar e importar

- **Reunião:** em **Histórico**, toque em **Exportar** na reunião (gera um arquivo `.zip`) e em **Importar reunião** no outro aparelho.
- **Grupos e configurações:** em Histórico, abra "Configurações e grupos" e use **Exportar/Importar grupos e configurações**.
- As **chaves de API nunca são exportadas**. Em um aparelho novo, cole as chaves de novo.

## 6. Onde ficam os dados

Tudo (áudios, transcrições, atas, chaves) fica no armazenamento do navegador do **seu aparelho**. Nada é guardado em servidor do projeto. Se você ligar a sincronização (seção 7), uma cópia das reuniões, dos áudios, dos grupos e dos padrões vai para uma pasta oculta do **seu** Google Drive; as chaves de API não vão. O áudio só sai do aparelho para ser enviado ao Gemini (ou à Groq no plano B), usando a sua chave.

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
