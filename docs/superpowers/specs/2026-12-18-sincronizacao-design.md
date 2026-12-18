# Sincronização entre aparelhos — design

Data: 18/12/2026. Aprovado pelo usuário na conversa.

## Intenção

Hoje cada aparelho guarda tudo no IndexedDB do próprio navegador, então o que é feito no celular (Android) não aparece no computador, e vice-versa. O usuário quer os mesmos dados nos dois. O uso previsto é gravar no celular durante a reunião e continuar no computador (processar, conferir falantes, revisar a ata), mas qualquer etapa pode ser feita em qualquer aparelho.

## Objetivos

- As reuniões (ficha, estado, transcrição, conferência, rascunho, ata editada), o **áudio**, os grupos e os padrões da ficha aparecem nos dois aparelhos.
- Sincroniza sozinho: ao abrir o app, ao salvar e ao terminar uma gravação. Há também um botão **"Sincronizar agora"** e a hora da última sincronização.
- Funciona sem internet. O que mudou fica pendente e sobe quando a conexão voltar.
- Custo zero.

## Fora do escopo

- Várias pessoas ou compartilhamento com outros usuários: um único usuário, por enquanto.
- Edição simultânea em tempo real.
- Sincronizar as chaves de API: elas ficam só no aparelho onde foram cadastradas.

## O que não pode acontecer (anti-objetivos)

- Perder uma gravação ou uma ata por causa da sincronização. Em caso de conflito, nada é apagado em silêncio.
- Dados das reuniões passarem por servidor de terceiros além do Google Drive do próprio usuário (e do Gemini, já aceito).
- O app deixar de funcionar sem login ou sem internet. A sincronização é opcional; quem não entra com o Google usa o app como hoje.

## Restrições

- O app é estático no GitHub Pages, sem servidor.
- Os conselhos de classe falam de alunos (LGPD). Os dados vão só para o Drive do usuário.
- O áudio ocupa cerca de 15 MB por hora, dividido em trechos de até 14 min (cerca de 3,4 MB cada).

## Abordagens consideradas

1. **Google Drive do usuário, na pasta oculta do app (`appDataFolder`)** — escolhida. É grátis, usa os 15 GB que o usuário já tem, não exige servidor e os dados ficam na conta dele. A pasta não aparece na lista de arquivos do Drive. Custo: o usuário cria uma vez um projeto gratuito no Google Cloud para obter o ID de cliente do login.
2. **Supabase ou Firebase, no plano gratuito** — descartada. Os dados passariam a ficar num serviço de terceiros. O armazenamento de arquivos do Firebase agora exige plano pago, e o plano gratuito do Supabase pausa projetos parados.
3. **Exportar e importar um arquivo à mão** — descartada. Não atende ao "sincroniza sozinho".

## Decisões do usuário

- Os dados ficam no Google Drive do usuário, na pasta oculta do app.
- O login é feito uma vez por aparelho, com "Entrar com Google".
- Sincroniza ao abrir, ao salvar e ao terminar a gravação, e também pelo botão "Sincronizar agora", que mostra a última sincronização.
- Sincroniza reuniões, áudio, grupos e padrões da ficha. As chaves de API não vão.
- Em conflito, vale a versão mais recente e o app avisa.
- Sem internet, o app continua funcionando e sincroniza depois.

## Decisões técnicas (escolhas do Claude, ajustáveis pelo construtor)

- **Login:** Google Identity Services, com o fluxo de token no navegador (`initTokenClient`) e o escopo `https://www.googleapis.com/auth/drive.appdata`. O token dura cerca de 1 h. Quando ele vence, o app pede um novo sem mostrar tela (`prompt: ''`). Se o Google exigir interação, a sincronização fica pendente e o app mostra "Entre de novo com o Google".
- **ID de cliente:** um campo em Configurações ("ID do cliente Google"). Ele é público e não é segredo. Por isso pode ir para o código no lugar do campo, se o construtor preferir.
- **Arquivos no Drive** (Drive API v3, `spaces=appDataFolder`):
  - `reuniao-<id>.json`: a `Reuniao` inteira, sem o campo interno `transcricaoParcial`;
  - `audio-<reuniaoId>-<segmento>.webm`: um arquivo por trecho, enviado só quando o trecho está fechado (a gravação passou para o trecho seguinte ou foi encerrada). Um trecho fechado não muda mais;
  - `grupos.json`: a lista de grupos;
  - `padroes.json`: `Config.padroes` e os nomes de modelo, sem as chaves;
  - `excluidos.json`: as exclusões, com id, tipo e data, para que uma reunião apagada num aparelho não volte do outro.
- **Versões:** a `Reuniao` e o `Grupo` ganham `atualizadaEm` (ms), carimbado pela camada de armazenamento a cada gravação. Um novo store local `sync` guarda, por item, a versão enviada ou recebida na última sincronização e o id do arquivo no Drive.
- **Regra de sincronização por item:**
  - só mudou aqui: envia;
  - só mudou lá: baixa;
  - mudou nos dois desde a última sincronização: fica o `atualizadaEm` maior, e o app mostra o aviso "A reunião X foi alterada nos dois aparelhos; ficou a versão de <hora>".
- **Dados nunca descartados em conflito:** antes de sobrescrever a versão local perdida, o app a guarda no Drive como `conflito-reuniao-<id>-<hora>.json`. O usuário não vê esse arquivo, mas ele permite recuperar a versão manualmente.
- **Reunião em andamento:** uma reunião em estado `gravando` não é baixada por cima da versão local.
- **Áudio baixado:** vira blocos no store `blocosAudio`, um bloco por trecho, para manter o formato de que `obterSegmentosAudio` depende.
- **Quando sincroniza:** ao abrir o app, ao voltar o foco ou a conexão, depois de salvar (com espera de alguns segundos para juntar gravações seguidas) e ao encerrar a gravação. Só uma sincronização roda por vez.
- **Interface:**
  - Configurações ganha a seção "Sincronização", com Entrar/Sair com Google, a conta conectada, "Sincronizar agora" e a última sincronização;
  - o início mostra um indicador discreto: sincronizado, pendente ou erro;
  - os avisos de conflito aparecem no início.

## Fica a cargo do construtor

- A estrutura de módulos (`src/sync/*`), os nomes e os testes, com fetch e GIS simulados.
- Os detalhes do envio (`multipart` ou `resumable` para o áudio).
- Como mostrar o progresso do envio de áudio.

## Pendências do usuário

- Criar o projeto no Google Cloud, ativar a Drive API, configurar a tela de consentimento em modo de teste com o próprio e-mail como usuário de teste e criar um ID de cliente OAuth do tipo "Aplicativo da Web", com a origem `https://diegobcleite.github.io` e `http://localhost:5173`. O Claude guia o passo a passo.
