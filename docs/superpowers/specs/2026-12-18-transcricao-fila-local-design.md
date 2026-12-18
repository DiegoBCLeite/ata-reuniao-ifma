# Escolha da transcrição, fila em segundo plano e transcrição no computador

## Intenção

O usuário grava **várias reuniões seguidas no computador**. Hoje a transcrição só roda com a tela "Processando a reunião" aberta, e sair dela cancela a transcrição: não dá para começar a gravar a próxima enquanto a anterior é transcrita. O usuário quer:

1. escolher a opção de transcrição (hoje é sempre o Gemini; a Groq só aparece no "Plano B");
2. transcrever **no próprio computador**, em segundo plano, enquanto grava a reunião seguinte.

O computador de gravação é a escolha primária. O motivo não é privacidade: é não ficar esperando e não depender de internet nem de cota numa sequência de reuniões.

## O que o teste mostrou (2026-12-18)

Página de teste descartável, Whisper no navegador (transformers.js 4.3.2, `onnx-community/whisper-large-v3-turbo`, encoder e decoder `q4f16`, cerca de 560 MB), no computador do usuário (i7-13700H, RTX 4050 e Iris Xe; o navegador escolhe a Iris Xe por padrão no Windows):

- 2 min 52 s de áudio em português transcritos em 54 s: **3,2 vezes o tempo real**, ou seja, cerca de 19 min por hora de reunião;
- carregar o modelo levou 40 s (já baixado);
- uma gravação feita ao mesmo tempo saiu completa (1 min 34 s de 1 min 34 s esperados);
- texto: nomes próprios corretos e sentido compreensível, com alguns erros de palavra ("previvendo" por "presidindo", "adicente" por "discente").

## Objetivos

1. **Escolha da transcrição.** Configuração ganha "Transcrição padrão": **Gemini** (identifica quem fala; precisa de chave e internet), **Groq** (rápido; precisa de chave; não identifica quem fala) e **Neste computador** (grátis e sem internet depois do download; não identifica quem fala). Ao processar uma reunião, a opção padrão vem marcada e pode ser trocada só para aquela reunião.
2. **Fila em segundo plano**, para as três opções:
   - a tela de gravação ganha **Encerrar e transcrever depois**: a reunião entra na fila e o app volta ao início, pronto para a próxima;
   - no início, a seção **Transcrições** lista cada item: "Na fila", "Transcrevendo — 40%", "Pronta para conferir" ou "Erro: …" (com Tentar de novo), e tem o botão Cancelar;
   - **uma transcrição por vez**, na ordem em que as reuniões entraram;
   - continua enquanto o usuário navega e grava outra reunião;
   - sobrevive ao app fechado: a fila fica guardada, e ao reabrir continua do trecho onde parou.
3. **Transcrição no computador:**
   - Whisper rodando no navegador, numa thread separada (Web Worker), na placa de vídeo (WebGPU). Sem caminho pelo processador: seria mais lento que a reunião e exigiria outro download (decisão do desenho);
   - processa trecho a trecho (os trechos de 14 min já gravados) e salva cada trecho pronto;
   - modelo padrão **Turbo leve** (cerca de 560 MB). Em Configuração dá para escolher **Turbo** (cerca de 1,6 GB, mais preciso);
   - o primeiro uso pede confirmação mostrando o tamanho do download.
4. **Depois de uma transcrição sem falantes** (Groq ou computador): o usuário marca quem estava presente e o Gemini redige a ata a partir do texto, como já faz hoje. O caminho de colar no Claude.ai continua disponível.
5. Configuração mostra qual placa de vídeo o navegador está usando. O README explica como passar o navegador para a placa de alto desempenho no Windows.

## Decisões do desenho (depois da leitura do revisor)

- **Tela depois de uma transcrição sem falantes:** um passo novo de presenças (o mesmo formulário de presenças do Plano B), que leva à tela de resultado com a redação pelo Gemini. A tela de conferência de falantes não aparece nesse caso.
- **Quem disse o quê sem falantes identificados (decisão do usuário):** o Gemini deduz pelo contexto (por exemplo, "vou passar a fala para a Auditora Rebeca") e redige como hoje ("A Auditora Rebeca Marinho informou que…"), marcando com [conferir] cada fala atribuída por dedução. Na dúvida, redige sem atribuir. Isso exige um ajuste nas instruções de redação para o caso sem falantes.
- **Trocar a opção de uma reunião:** na seção Transcrições, um item "Na fila" ou "Erro" tem **Trocar opção**. Trocar descarta só o andamento parcial da opção anterior, nunca uma transcrição pronta. Reunião já transcrita não entra de novo na fila (fora do escopo).
- **Reunião transcrita no outro aparelho enquanto está na fila aqui:** a fila confere antes de cada trecho e antes de salvar. Se já chegou uma transcrição, o item para com "Já transcrita no outro aparelho" e nada é salvo por cima.
- **"Transcrição padrão" e o modelo do computador** são deste aparelho e não vão na sincronização (no celular, a opção do computador nem existe).

## Não objetivos

- Identificar quem fala na transcrição pelo computador.
- Transcrição no computador no celular: a opção não aparece em telas pequenas ou sem WebGPU.
- Duas transcrições ao mesmo tempo.
- Transcrever com o app fechado.

## O que não pode acontecer

- A transcrição em segundo plano atrapalhar a gravação (perder áudio, travar os botões).
- Perder uma transcrição pronta, ou a fila sobrescrever algo que o usuário editou na reunião.
- Confirmar falantes ou presenças sozinho. A conferência sempre espera o usuário.
- Baixar centenas de MB sem o usuário saber.

## Restrições

- O app continua um PWA estático no GitHub Pages, sem nada para instalar e sem servidor.
- O modelo é baixado do Hugging Face no primeiro uso e guardado pelo navegador. Ele não entra no pré-cache do service worker e não vai na sincronização.
- O app deve continuar funcionando em quem não usa a opção do computador. A biblioteca só carrega quando essa opção é usada.
- As chaves continuam só no aparelho.

## Caminhos considerados

- **A. Whisper dentro do app (escolhido pelo usuário):** nada para instalar, usa a placa de vídeo pelo navegador. O teste mostrou cerca de 19 min por hora de reunião, mesmo na placa integrada.
- **B. Programa instalado no Windows chamado pelo app:** mais rápido e poderia identificar falantes, mas exige instalar Python e o programa, deixá-lo aberto e mantê-lo. Descartado.
- **C. Só a fila, com Gemini e Groq:** o mais simples, mas depende de internet e de cota. Descartado como única opção (a fila de A já cobre o Gemini e a Groq).

## Fica a cargo de quem constrói

- Como a fila é guardada (um campo na reunião ou um store próprio) e como ela convive com a sincronização. A fila é deste aparelho e não deve ir para o outro.
- O protocolo entre a tela e a thread do Whisper, os parâmetros de corte (janelas de 30 s), e como os tempos viram os trechos da transcrição.
- Como a tela de processamento atual passa a usar a fila sem perder o retomar por trecho que o Gemini já tem.
- De onde a biblioteca carrega os arquivos de execução (do próprio site ou de CDN), desde que funcione no GitHub Pages.
