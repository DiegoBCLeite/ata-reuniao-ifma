# App de Ata de Reunião — IFMA Campus São João dos Patos

**Documento de design** · 11/12/2026 · Usuário inicial: Chefe do Departamento de Ensino (DE-SJP)

---

## 1. Intenção e motivação

As secretarias das reuniões demoram para lavrar as atas, e com isso prazos importantes se perdem. O app acompanha a reunião inteira pelo microfone, com start/stop no próprio app, e logo após o stop entrega um **rascunho de ata no padrão do campus/SUAP**. O rascunho já identifica quem falou e registra só o que diz respeito à pauta. O que fica de fora não é descartado: vai para uma seção própria.

O critério de sucesso é ter **a ata pronta para revisão minutos depois do stop**, e não dias depois.

## 2. Objetivos, não-objetivos e antiobjetivos

**Objetivos**
- Gravar reuniões de até ~3h no celular ou no notebook, com qualquer microfone reconhecido pelo sistema (embutido, USB, headset).
- Ao parar a gravação, transcrever o áudio, separar os falantes e associá-los a nomes.
- Gerar a ata no esqueleto do SUAP (seção 6), com a Discussão em prosa narrativa formal.
- Filtrar o conteúdo pela pauta. Falas fora do assunto e falas com pedido de "não registrar em ata" vão para a aba **Falas não registradas**, com horário, autor, motivo e resumo.
- Exportar para colar no SUAP (rich text) e em DOCX.
- **Custo zero**: só serviços com cota gratuita e hospedagem gratuita.

**Não-objetivos (por agora)**
- Login, vários usuários, setores e banco de dados na nuvem. Isso entra numa expansão futura para o campus.
- Integração automática com o SUAP. O fluxo é copiar e colar.
- Reconhecimento biométrico de voz entre reuniões diferentes.
- App nativo de loja (Android/iOS).

**Antiobjetivos** (o projeto falha se acontecer qualquer um destes, mesmo que "funcione")
- Perder a gravação de uma reunião por queda de bateria, internet ou tela.
- Inserir na ata uma fala que alguém pediu para não registrar.
- **Descartar** silenciosamente uma fala: tudo que não vai para a ata precisa aparecer na aba de não registradas.
- Atribuir uma fala ao nome errado sem dar ao usuário a chance de conferir.
- Inventar deliberações, números, datas ou nomes que não estão no áudio.

## 3. Restrições

- **Custo zero.** O usuário não quer gastar dinheiro nesta fase.
- **Plataforma:** navegador (Chrome/Edge no notebook, **Chrome no Android**, que é o celular do usuário). O iPhone/Safari **não** é alvo desta fase: o app só mostra um aviso de que gravações longas não são garantidas nele.
- **Privacidade:** o usuário **decidiu** enviar o áudio de todas as reuniões, conselhos de classe incluídos, ao Gemini no plano gratuito, ciente de que o Google pode usar esse conteúdo para melhorar seus produtos. Os participantes são avisados da gravação pelo próprio condutor. O app mostra um lembrete disso ao dar start.
- **Navegador de celular corta a gravação quando a tela apaga ou o app vai para segundo plano.** O app precisa manter a tela ligada (Wake Lock API) e avisar visivelmente se perder o foco ou se a gravação parar.
- **Cotas gratuitas mudam.** Os limites atuais do Gemini (AI Studio) e da Groq precisam ser confirmados no início da implementação, e os nomes de modelo ficam configuráveis.
- Idioma: português do Brasil, com nomes próprios brasileiros e siglas institucionais (DE, DRCA, CAE, NAPNE, MGI, SUAP etc.).

## 4. Abordagens consideradas

| Abordagem | Como | Por que (não) |
|---|---|---|
| **A. App web no navegador (escolhida)** | PWA estática; o áudio vai a APIs gratuitas | Funciona no celular e no notebook sem instalar, entrega rápida, fácil de expandir |
| B. Programa local com Whisper no notebook | Transcrição offline | Não funciona no celular; num notebook comum transcrever é lento (≥1h para uma reunião de 1h30); difícil distribuir |
| C. Apps Script + Google Drive | Igual ao dashboard de carga horária | Limite de 6 min de execução e de tamanho de payload; trava em reuniões longas |

Na abordagem A, o usuário escolheu **A1 + A2**:
- **A1 (principal, automático):** o áudio vai ao **Gemini**, que transcreve, separa falantes e redige a ata.
- **A2 (plano B):** o áudio vai à **Groq (Whisper)**, que transcreve sem separar falantes. O app monta um "pacote" (transcrição + dados da reunião + modelo + instruções) e o usuário cola no **Claude.ai**, onde já tem assinatura. É usado quando o Gemini falha ou a cota acaba.

Também foi considerada a transcrição inteiramente no navegador (Whisper via WebGPU). Foi descartada por ser lenta demais e contrariar o objetivo de ganhar prazo.

## 5. Fluxo do usuário

### 5.1 Configuração (uma vez)
- Colar a chave do Google AI Studio (Gemini) e a da Groq. Elas ficam salvas só no aparelho.
- Cadastrar os padrões: campus, setor padrão (ex.: "Departamento de Ensino - Campus São João dos Patos - DE-SJP"), nome e função de quem costuma secretariar.

### 5.2 Antes da reunião — ficha
Campos:
- Setor (texto livre, com o padrão pré-preenchido)
- Identificação: "Ata Nº X/AAAA" **ou** "Documento NNNNN", porque as duas formas aparecem nos modelos
- Tipo: presencial / webconferência, e link se for web
- Local; data (preenchida automaticamente)
- Motivo da reunião
- Presidente (nome + função); Secretário(a) (nome + função)
- **Convocados**: lista de nome + função + 🔧 identificador opcional (SIAPE ou matrícula, já que a Ata 5 usa a coluna "Matrícula")
- **Pauta**: itens numerados (I, II, III…)
- 🔧 **Nomes que podem ser citados** (opcional): lista livre, por exemplo os alunos da turma num conselho de classe. Vai para os prompts para que nomes de terceiros saiam com a grafia certa. Nome citado que não estiver na lista sai com `[conferir]`.

**Grupos salvos**: o usuário salva conjuntos reutilizáveis (ex.: "Conselho de Classe Logística 3 – Matutino") com convocados, presidente, secretário e setor. Ao escolher um grupo, a ficha é pré-preenchida.

Os horários inicial e final **vêm da gravação** (start/stop) e podem ser editados.

### 5.3 Durante
- Seleção do microfone (lista de dispositivos de entrada).
- Lembrete de aviso aos participantes no start. Sugere-se começar com uma **rodada de apresentações** ("Sou fulano, função").
- Controles: **Iniciar / Pausar / Retomar / Encerrar**, cronômetro e medidor de nível de áudio.
- Botão **"Marcar momento"** (decisão do builder, opcional): registra um timestamp para ajudar a revisão.
- Tela mantida ligada; aviso forte se a aba perder o foco no celular.
- **Gravação resiliente:** o áudio é gravado em blocos (ex.: a cada 30–60 s) e salvo no IndexedDB à medida que chega. Se a página fechar ou travar, ao reabrir o app oferece retomar ou processar a gravação incompleta.

### 5.4 Depois do stop — processamento (A1)
1. Envio do áudio ao Gemini (Files API; formato compacto, ex.: Opus/WebM mono ~32 kbps).
2. **Etapa 1 – Transcrição com falantes:** o Gemini devolve uma transcrição estruturada (JSON) com segmentos `{início, fim, falante_id, texto}` e uma proposta de mapeamento `falante_id → nome` da lista de convocados. A proposta usa as apresentações e a passagem de palavra pelo nome, com um nível de confiança.
3. **Tela de conferência de falantes:** para cada falante, mostra o nome sugerido, a confiança e 1–2 trechos de fala, com botão para ouvir o trecho no áudio local. O usuário confirma ou troca o nome (dropdown dos convocados + "outro"). Convocados que não foram associados a nenhum falante aparecem como **sugestão de ausência**.
   - 🔧 **Correção por trecho:** com ~13 pessoas e um só microfone, a separação automática vai às vezes juntar duas pessoas num falante ou dividir uma pessoa em dois. Por isso, além de renomear o falante inteiro, a tela tem uma visão da transcrição em que cada trecho pode ser reatribuído a outro nome. Quando um nome é corrigido depois de a ata já ter sido gerada, aparece o botão **"Regenerar ata"**, que roda de novo a Etapa 2.
4. **Etapa 2 – Redação:** com a transcrição já com nomes confirmados, os dados da ficha e o guia de estilo (seção 6), o Gemini devolve JSON com:
   - `discussao` (prosa narrativa)
   - `encaminhamentos` (lista)
   - `nao_registradas`: lista de `{inicio, fim, falante, motivo: "pedido_nao_registrar" | "fora_da_pauta", resumo, trecho_original}`
5. O app monta a ata final juntando ficha, participantes, ausências, pauta, discussão, encaminhamentos e fecho.

Separar em duas etapas permite que a correção de nomes feita pelo usuário entre na redação.

### 5.5 Plano B (A2)
Se o Gemini falhar (erro, cota ou arquivo grande demais):
- O áudio é enviado à Groq (Whisper). Os arquivos grandes são divididos em pedaços abaixo do limite de upload e os textos são concatenados com timestamps.
- O app gera o **pacote para o Claude**: instruções completas (as mesmas regras da Etapa 2, mais a instrução de inferir falantes pelo contexto e, sem certeza, usar forma genérica como "um docente") + ficha + transcrição.
- Botão **"Copiar pacote"**. O usuário cola no Claude.ai e cola a resposta de volta num campo do app, que a exibe no mesmo editor de ata. A resposta esperada segue um formato definido (Markdown com seções fixas ou JSON) para que o app a interprete.

### 5.6 Resultado
Duas abas:
- **Ata (rascunho)**: editor de texto rico com a ata completa e editável.
- **Falas não registradas (N)**: cartões com horário, autor, motivo, resumo e trecho original; botão "ouvir trecho"; botão **"Mover para a ata"** (gera um parágrafo e insere na Discussão).

Ações: **Copiar para o SUAP** (copia HTML para a área de transferência, para colar no editor do SUAP mantendo tabelas e negrito), **Baixar DOCX**, **Copiar texto simples**.

### 5.7 Histórico
Lista local das reuniões: ficha, áudio, transcrição, ata e não registradas. O usuário pode reabrir, reprocessar ou apagar. 🔧 Os áudios ocupam espaço, então o app mostra o uso de armazenamento e permite apagar só o áudio mantendo a ata.

🔧 **Exportar/Importar reunião** (um arquivo `.zip` com áudio, ficha, transcrição e ata), para gravar no celular e revisar no notebook. Também há exportar/importar dos **grupos salvos** e das configurações.

## 6. Modelo da ata (extraído das 5 atas reais em `modelos-de-ata/`)

O SUAP acrescenta sozinho o logo, a marca "Não Finalizado", o rodapé de endereço, o bloco de assinaturas eletrônicas e o QR code. **O app gera do cabeçalho do setor até "(assinado eletronicamente)".**

```
CAMPUS SÃO JOÃO DOS PATOS
<Setor> - Campus São João dos Patos - <SIGLA>
Ata Nº <n>/<ano>   |   Documento <n>

DADOS DA REUNIÃO: <link, se webconferência>
TIPO: ( X ) PRESENCIAL  (   ) WEBCONFERÊNCIA
LOCAL: <local>
DATA: <data>   HORÁRIO INICIAL: <hh:mm>   HORÁRIO FINAL: <hh:mm>
MOTIVO DA REUNIÃO: <motivo>
Presidente: <nome> – <função>
Secretário(a): <nome> – <função>

1) PARTICIPANTES        tabela: Nº | Nome | Função  [| SIAPE/Matrícula, se preenchido]
2) REGISTRO DE AUSÊNCIA tabela: Nº | Nome | Motivo   (padrão "Ausente"; editável, ex.: "Férias", "Atestado"; ou "Não se aplica")
3) PAUTA                itens: "I – …; II – …"
4) DISCUSSÃO            prosa
5) ENCAMINHAMENTOS      "I – …; II – …"
<fecho>
(assinado eletronicamente)
```

Variações observadas: em algumas atas a Pauta vem como item 2 (sem Registro de Ausência), e "4) DISCUSSÃO E ENCAMINHAMENTOS" aparece como seção única. 🔧 O app usa o formato completo (seções 1–5) como padrão, com opções na ficha: "incluir Registro de Ausência" e "Discussão e Encaminhamentos juntos".

**Guia de estilo da Discussão** (para o prompt):
- Terceira pessoa, pretérito, registro formal, parágrafos corridos.
- Abertura por extenso: "Aos treze dias do mês de outubro do ano de dois mil e vinte e seis, às onze horas e trinta e nove minutos, no Instituto Federal de Educação, Ciência e Tecnologia do Maranhão (IFMA), Campus São João dos Patos, realizou-se…/reuniram-se…"
- Na primeira menção, nome com cargo ou função ("o Chefe do Departamento de Ensino, professor Diego Botelho Campelo Leite"); depois, forma curta ("o professor Francisco Junior", "a Diretora", "o Coordenador").
- Verbos de registro: informou, relatou, destacou, esclareceu, ponderou, propôs, solicitou, manifestou preocupação, reforçou.
- Seguir a ordem da pauta e as transições naturais ("Em seguida", "Na sequência", "Por fim").
- Registrar decisões de forma explícita ("Não havendo manifestação contrária, ficou decidido que…").
- **Resumida** = sintetizar em narrativa, sem transcrever: manter quem propôs ou relatou o quê e o que foi decidido, e cortar repetições, cumprimentos e falas sem conteúdo.
- Nunca inventar. Em caso de dúvida sobre um número, nome ou data, marcar `[conferir]` no texto.
- Fecho: "Nada mais havendo a tratar, a reunião foi encerrada às <hora por extenso>, e eu, <secretário>, <função>, lavrei a presente ata, que, após lida e aprovada, será assinada por mim e pelos demais participantes."

## 7. Regras de filtragem (o que não vai para a ata)

1. **Pedido explícito de não registrar**: qualquer variação ("não registra isso em ata", "isso fica fora da ata", "off", "não coloca isso", "só entre nós"). Fica de fora o trecho a que o pedido se refere, que pode vir **antes** ou **depois** da frase de pedido; o modelo deve inferir o escopo. O próprio pedido também não entra.
2. **Fora da pauta**: conversas paralelas, assuntos pessoais, piadas, problemas técnicos ("está me ouvindo?"), cumprimentos e logística da própria reunião, além de assuntos institucionais que não se ligam a nenhum item da pauta.
   - Exceção: o que for relevante e tratado como deliberação, mesmo sem constar da pauta (ex.: "aproveitando, vamos decidir…"), **entra** na ata. A pauta orienta, mas uma decisão tomada na reunião é registrada.
3. Em caso de dúvida, o conteúdo **vai para as não registradas**, com o motivo "fora da pauta (dúvida)", e o usuário pode movê-lo para a ata.
4. Nada é descartado: a soma entre ata e não registradas cobre toda a reunião (exceto ruído e silêncio).

## 8. Arquitetura (decidida)

- **Frontend estático (PWA)**, hospedado gratuitamente (GitHub Pages, Vercel ou Cloudflare Pages: 🔧 escolha do builder).
- **Sem servidor próprio**: o navegador chama as APIs do Gemini e da Groq diretamente, com as chaves do próprio usuário salvas localmente (IndexedDB/localStorage). Como as chaves são pessoais e o app é de uso individual, isso é aceitável nesta fase. Na expansão, as chamadas passam por um backend.
- **Armazenamento local**: IndexedDB para áudio (blocos), fichas, grupos, transcrições e atas.
- **Gravação**: `getUserMedia` com seleção de `deviceId`, `MediaRecorder` (Opus/WebM), Wake Lock API.
- **Exportação**: HTML na área de transferência (`ClipboardItem` com `text/html` + `text/plain`); DOCX gerado no navegador (ex.: biblioteca `docx`).
- **Achado de 11/12/2026 (docs do Google AI Studio):** o modelo dedicado `gemini-transcribe-1` é gratuito (30 RPM, 100 mil TPM, 300 RPD), mas a separação de falantes dele só funciona em áudios de até **15 min** e com até **8 falantes**. Um conselho de classe tem 13 pessoas e dura cerca de 1h. Por isso a estratégia de transcrição com falantes é decidida num **teste com áudio real** (Tarefa 6 do plano). As duas candidatas são: (a) um modelo Gemini Flash genérico ouvindo o áudio inteiro e separando falantes por instrução; (b) `gemini-transcribe-1` em blocos de ≤15 min, com os rótulos de falante ligados entre os blocos.
- **Modelos de IA configuráveis** na tela de configurações (nome do modelo Gemini e do Whisper), para acompanhar as mudanças nas cotas.

## 9. Decisões deixadas ao builder

Marcadas com 🔧 ao longo do texto, além de:
- framework de frontend e biblioteca de editor rico;
- tamanho dos blocos de gravação e formato exato do áudio;
- esquema JSON detalhado e texto final dos prompts (respeitando as seções 6 e 7);
- visual da interface. Deve ser simples, legível no celular e com identidade sóbria (cores do IFMA são bem-vindas, mas o logo oficial não precisa entrar, porque o SUAP já o coloca);
- estratégia de testes, incluindo um conjunto de áudios curtos de exemplo para validar a filtragem e os nomes.

**Validações que dependem do usuário** (entram no plano como marcos):
- **Colar no SUAP:** cedo na implementação, o usuário testa colar no editor de documento do SUAP uma ata de exemplo gerada pelo app (tabelas + negrito). Se o SUAP perder a formatação, ajusta-se o HTML exportado (tabelas simples, estilos inline).
- **Reunião piloto:** gravar uma reunião real curta para calibrar a identificação de falantes e a filtragem.

**Usuário:** nesta fase, só o Chefe do DE, com as próprias chaves e a própria assinatura do Claude (plano B). Secretarias entram na expansão.

## 10. Expansão futura (fora do escopo, só para não fechar portas)
Login institucional, várias secretarias, histórico na nuvem por setor, chaves e custos centralizados, e talvez um modelo de ata por setor. A arquitetura local-first deve manter as funções de IA isoladas num módulo, para que depois passem a ser chamadas por um backend.
