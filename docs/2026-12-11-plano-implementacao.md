# App de Ata de Reunião IFMA — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** PWA que grava reuniões no navegador (Android/Chrome e notebook), transcreve e identifica falantes com o Gemini (cota gratuita) e gera um rascunho de ata no padrão SUAP do IFMA São João dos Patos. As falas não registradas ficam numa aba separada. O plano B é Groq + colar no Claude.ai.

**Arquitetura:** app estático, *local-first*: todo o estado fica no IndexedDB do aparelho e as APIs (Gemini, Groq) são chamadas direto do navegador com as chaves do usuário. As funções de IA ficam isoladas em `src/ai/`, para que mais tarde passem a ser chamadas por um backend. A gravação é feita em blocos persistidos a cada 30 s.

**Stack:** Vite + TypeScript + Preact · Vitest + fake-indexeddb + @testing-library/preact · `idb` · Tiptap (editor) · `docx` (DOCX) · `fflate` (zip) · `vite-plugin-pwa`.

**Spec:** `docs/2026-12-11-app-ata-reuniao-design.md`. Leia junto com este plano: as seções 6 (modelo da ata) e 7 (filtragem) são a fonte do texto dos prompts.

## Restrições globais

- Custo zero: nenhuma dependência paga e nenhum backend próprio. Hospedagem estática gratuita.
- Alvo: Chrome no Android e Chrome/Edge no notebook. iPhone/Safari: só um aviso de que "gravações longas não são garantidas neste aparelho".
- Interface toda em português do Brasil.
- Chaves de API ficam só no aparelho (IndexedDB). Nunca são registradas em logs nem exportadas no `.zip` de reunião.
- Nomes de modelo (Gemini transcrição, Gemini redação, Groq Whisper) são configuráveis. Padrões: `gemini-transcribe-1` / modelo Flash gratuito atual (ver Tarefa 6) / `whisper-large-v3-turbo`.
- Nada é descartado: todo trecho da transcrição termina na ata **ou** em `naoRegistradas`.
- A IA nunca inventa: incertezas aparecem como `[conferir]` no texto.
- Áudio: `MediaRecorder` com `audio/webm;codecs=opus`, mono, `audioBitsPerSecond: 32000`, `timeslice` de 30 000 ms.
- A ata gerada vai do cabeçalho do setor até "(assinado eletronicamente)". O resto o SUAP acrescenta.

## Foco de revisão

1. **Tela apaga ou aba vai para segundo plano no Android durante a gravação:** o Wake Lock é readquirido ao voltar, um aviso fica visível e os blocos já gravados nunca se perdem. → teste na Tarefa 4.
2. **Microfone USB desconectado no meio da reunião** (`track.onended`): a gravação pausa sozinha, o app avisa e oferece trocar de microfone e retomar na mesma reunião. → teste na Tarefa 4.
3. **Cota do Gemini esgotada (429) ou internet caindo no processamento:** até 3 novas tentativas com espera crescente, depois o app oferece o plano B. Áudio e progresso já obtido continuam salvos e o processamento pode ser retomado. → testes nas Tarefas 7 e 9.
4. **"Não registra isso" dito *depois* do trecho a excluir:** o trecho anterior vai para as não registradas, não para a ata. → caso de avaliação na Tarefa 9.
5. **Reunião de 2–3 h com mais de 8 falantes:** o processamento funciona dentro das cotas gratuitas (dividindo em blocos se preciso) e os rótulos de falante ficam consistentes entre blocos. → teste na Tarefa 7.

---

## Estrutura de arquivos

```
ata-reuniao-ifma/
  index.html  vite.config.ts  tsconfig.json  package.json
  src/
    main.tsx                  # monta <App/>, rotas por hash
    domain/types.ts           # todos os tipos compartilhados
    domain/extenso.ts         # data/hora por extenso
    ata/montarAta.ts          # Reuniao + Rascunho → HTML e texto da ata
    storage/db.ts             # IndexedDB: reuniões, áudio, grupos, config
    recording/recorder.ts     # Gravador (MediaRecorder + WakeLock + nível)
    recording/recovery.ts     # reuniões com gravação interrompida
    ai/http.ts                # fetch com retry/backoff
    ai/gemini.ts              # upload de arquivo + generateContent/interactions
    ai/prompts.ts             # textos dos prompts (spec §6 e §7)
    ai/transcrever.ts         # estratégia escolhida na Tarefa 6
    ai/redigir.ts             # Etapa 2: rascunho + não registradas
    ai/groq.ts                # plano B: Whisper em blocos
    ai/pacoteClaude.ts        # monta pacote e interpreta a resposta
    export/clipboard.ts  export/docx.ts  export/zipReuniao.ts
    ui/ (App, Config, Grupos, Ficha, Gravacao, Processamento,
         ConferenciaFalantes, Resultado, Historico, componentes/)
  tests/  (espelha src/)
  tests/fixtures/  (transcrições de exemplo para avaliação dos prompts)
```

---

### Tarefa 1: Projeto, tipos e por extenso

**Arquivos:** criar os arquivos de config, `src/domain/types.ts`, `src/domain/extenso.ts`, `tests/domain/extenso.test.ts`

**Interfaces — produz** (`types.ts`, usados por todas as tarefas):
```ts
export type Pessoa = { nome: string; funcao: string; identificador?: string };
export type Ficha = {
  setor: string; sigla: string;
  identificacao: { tipo: 'ata' | 'documento'; numero: string };   // "6/2026" | "13885"
  modalidade: 'presencial' | 'webconferencia'; link?: string; local: string;
  data: string /* AAAA-MM-DD */; horaInicio?: string; horaFim?: string; // "HH:MM"
  motivo: string; presidente: Pessoa; secretario: Pessoa;
  convocados: Pessoa[]; pauta: string[]; nomesCitaveis: string[];
  opcoes: { incluirAusencias: boolean; discussaoEncaminhamentosJuntos: boolean };
};
export type Segmento = { id: string; inicio: number; fim: number; falanteId: string; texto: string }; // segundos
export type Falante = { id: string; nomeSugerido?: string; confianca: 'alta'|'media'|'baixa'; nomeConfirmado?: string };
export type Transcricao = { segmentos: Segmento[]; falantes: Falante[]; origem: 'gemini' | 'groq' };
export type NaoRegistrada = { inicio: number; fim: number; falante: string;
  motivo: 'pedido_nao_registrar' | 'fora_da_pauta' | 'fora_da_pauta_duvida'; resumo: string; trechoOriginal: string };
export type Rascunho = { discussao: string /* parágrafos separados por \n\n */; encaminhamentos: string[]; naoRegistradas: NaoRegistrada[] };
export type Ausente = { pessoa: Pessoa; motivo: string };  // padrão "Ausente"
export type EstadoReuniao = 'ficha' | 'gravando' | 'pausada' | 'gravada' | 'transcrita' | 'conferida' | 'redigida';
export type Reuniao = { id: string; criadaEm: number; estado: EstadoReuniao; ficha: Ficha;
  presentes: Pessoa[]; ausentes: Ausente[]; transcricao?: Transcricao; rascunho?: Rascunho;
  ataHtmlEditada?: string; marcacoes: number[]; duracaoSeg: number;
  transcricaoParcial?: { blocosConcluidos: number; dados: unknown } };  // retomada da Tarefa 7
export type Grupo = { id: string; nome: string; base: Partial<Ficha> };
export type Config = { geminiKey?: string; groqKey?: string; modeloTranscricao: string;
  modeloRedacao: string; modeloWhisper: string; padroes: Partial<Ficha> };
```
- `dataPorExtenso(iso: string): string` e `horaPorExtenso(hhmm: string): string`.

- [ ] **Passo 1:** `npm create vite@latest . -- --template preact-ts`, instalar as dependências da stack, configurar Vitest (jsdom). `git init` e `.gitignore`.
- [ ] **Passo 2: Teste que falha** `tests/domain/extenso.test.ts`:
  - `dataPorExtenso('2026-10-13')` → `'aos treze dias do mês de outubro do ano de dois mil e vinte e seis'`
  - `dataPorExtenso('2026-10-01')` → `'ao primeiro dia do mês de outubro do ano de dois mil e vinte e seis'`
  - `horaPorExtenso('11:39')` → `'onze horas e trinta e nove minutos'`
  - `horaPorExtenso('14:00')` → `'quatorze horas'`
  - `horaPorExtenso('01:01')` → `'uma hora e um minuto'`
  - `horaPorExtenso('12:35')` → `'doze horas e trinta e cinco minutos'`
- [ ] **Passo 3:** rodar `npx vitest run tests/domain` → FALHA (função não definida).
- [ ] **Passo 4:** implementar em `src/domain/extenso.ts` (números de 1 a 59 por tabela + regra para o ano).
- [ ] **Passo 5:** `npx vitest run tests/domain` → PASSA.
- [ ] **Passo 6:** commit `feat: projeto base, tipos e data/hora por extenso`.

### Tarefa 2: Montagem da ata (HTML/texto) + teste de colar no SUAP

**Arquivos:** `src/ata/montarAta.ts`, `tests/ata/montarAta.test.ts`, `public/exemplo-ata.html` (página estática de demonstração)

**Interfaces:**
- Consome: tipos da Tarefa 1, `dataPorExtenso`, `horaPorExtenso`.
- Produz: `montarAtaHtml(r: Reuniao, rasc: Rascunho): string` e `montarAtaTexto(r: Reuniao, rasc: Rascunho): string`.

Regras (spec §6):
- Cabeçalho: `CAMPUS SÃO JOÃO DOS PATOS` / `<setor> - <sigla>` / `Ata N° <n>` ou `Documento <n>`.
- Bloco de dados: rótulos em negrito, `TIPO: ( X ) PRESENCIAL (   ) WEBCONFERÊNCIA` marcando a opção certa. Presidente e Secretário(a) com " – função".
- `1) PARTICIPANTES`: tabela com Nº (01, 02…) | Nome | Função, e a coluna SIAPE/Matrícula só se algum presente tiver identificador.
- `2) REGISTRO DE AUSÊNCIA`: tabela Nº | Nome | Motivo, ou o parágrafo "Não se aplica" se a lista estiver vazia. Se `incluirAusencias=false`, a seção é omitida e as seguintes são renumeradas.
- Pauta e Encaminhamentos: `I – item; II – item.` em algarismos romanos.
- `discussaoEncaminhamentosJuntos` → seção única "DISCUSSÃO E ENCAMINHAMENTOS".
- O fecho é gerado pelo código (não pela IA): `Nada mais havendo a tratar, a reunião foi encerrada às <horaPorExtenso(horaFim)>, e eu, <secretario.nome>, <secretario.funcao>, lavrei a presente ata, que, após lida e aprovada, será assinada por mim e pelos demais participantes.` seguido de `(assinado eletronicamente)`.
- HTML com **estilos inline e tabelas simples** (`border="1"`, sem classes CSS), para sobreviver à colagem.

- [ ] **Passo 1: Testes que falham**, usando uma `Reuniao` fixture recriando a Ata 3 (13 presentes, 5 ausentes, 5 itens de pauta):
  - contém `'Ata N° 6/2026'`, `'( X ) PRESENCIAL'`, `'<b>3) PAUTA</b>'`, `'I – Manifestação da representação discente; II –'`
  - a tabela de participantes tem 13 linhas de dados e a primeira célula é `'01'`
  - com `ausentes: []` → contém `'Não se aplica'`
  - com `incluirAusencias:false` → a pauta vira `'2) PAUTA'`
  - o fecho contém `'encerrada às doze horas e trinta e cinco minutos, e eu, Ana Cristina Gomes Albuquerque, Pedagoga'`
  - `montarAtaTexto` não contém `<`
- [ ] **Passo 2:** rodar → FALHA. **Passo 3:** implementar. **Passo 4:** rodar → PASSA.
- [ ] **Passo 5: Validação com o usuário (marco).** Gerar `public/exemplo-ata.html` a partir da fixture, com um botão "Copiar" (`ClipboardItem` text/html). O usuário abre no Chrome, copia, cola num documento rascunho do SUAP e relata se tabelas e negrito se mantiveram. Se não, ajustar o HTML (ex.: `<strong>`, `<table style>`) e repetir. **Não seguir para a Tarefa 11 sem esse retorno.**
- [ ] **Passo 6:** commit `feat: montagem da ata no padrão SUAP`.

### Tarefa 3: Armazenamento local

**Arquivos:** `src/storage/db.ts`, `tests/storage/db.test.ts` (com `fake-indexeddb/auto`)

**Interfaces — produz:**
```ts
salvarReuniao(r: Reuniao): Promise<void>; obterReuniao(id): Promise<Reuniao|undefined>;
listarReunioes(): Promise<Reuniao[]>  /* mais recente primeiro */; excluirReuniao(id): Promise<void>;
anexarBlocoAudio(reuniaoId: string, indice: number, blob: Blob): Promise<void>;
obterAudio(reuniaoId): Promise<Blob|undefined>  /* concatena blocos na ordem, tipo audio/webm */;
excluirAudio(reuniaoId): Promise<void>; tamanhoAudio(reuniaoId): Promise<number>;
salvarGrupo / listarGrupos / excluirGrupo; obterConfig(): Promise<Config>; salvarConfig(c: Config)
```
Stores: `reunioes`, `blocosAudio` (chave `[reuniaoId, indice]`), `grupos`, `config`.

- [ ] **Passo 1: Testes que falham:** ida e volta de reunião; `listarReunioes` ordenada; 3 blocos anexados fora de ordem (2,0,1) → `obterAudio` devolve na ordem 0,1,2 com tamanho igual à soma; `excluirAudio` mantém a reunião; `excluirReuniao` remove também os blocos; `obterConfig` sem nada salvo devolve os padrões de modelo das Restrições globais.
- [ ] **Passo 2–4:** falha → implementar com `idb` → passa.
- [ ] **Passo 5:** commit `feat: armazenamento local`.

### Tarefa 4: Gravador resiliente

**Arquivos:** `src/recording/recorder.ts`, `src/recording/recovery.ts`, `tests/recording/*.test.ts` (com mocks de `MediaRecorder`, `navigator.mediaDevices` e `navigator.wakeLock`)

**Interfaces — produz:**
```ts
listarMicrofones(): Promise<{deviceId: string; label: string}[]>;
class Gravador {
  constructor(opts: { reuniaoId: string; deviceId?: string; aoNivel(n: number): void;
    aoEvento(e: 'microfone_desconectado'|'wakelock_perdido'|'erro'): void });
  iniciar(): Promise<void>; pausar(): void; retomar(deviceId?: string): Promise<void>;
  encerrar(): Promise<{ duracaoSeg: number }>; get duracaoSeg(): number;
}
reunioesInterrompidas(): Promise<Reuniao[]>  // estado 'gravando' | 'pausada' com blocos salvos
```
O índice do bloco continua entre pausas e retomadas, inclusive com troca de microfone (novo `MediaRecorder`, mesmo `reuniaoId`). O nível de áudio vem de `AnalyserNode` (RMS 0–1). O Wake Lock é pedido no `iniciar` e de novo no `visibilitychange → visible`.

- [ ] **Passo 1: Testes que falham:**
  - cada `dataavailable` do mock chama `anexarBlocoAudio` com índices 0,1,2…
  - `pausar()` + `retomar('outro-mic')` → o próximo bloco tem índice 3 (continua a sequência)
  - **(Foco 2)** disparar `ended` na track do mock → `aoEvento('microfone_desconectado')`, estado `pausada`, blocos preservados
  - **(Foco 1)** o wake lock solto + `visibilitychange` para `visible` durante a gravação → `wakeLock.request` chamado de novo; `aoEvento('wakelock_perdido')` emitido quando o documento fica `hidden`
  - `reunioesInterrompidas()` devolve a reunião com estado `gravando` e 2 blocos salvos
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: gravador resiliente com recuperação`.

### Tarefa 5: Telas de configuração, grupos, ficha e gravação

**Arquivos:** `src/ui/App.tsx`, `Config.tsx`, `Grupos.tsx`, `Ficha.tsx`, `Gravacao.tsx`, `src/main.tsx`, `tests/ui/*.test.tsx`

**Interfaces:** consome as Tarefas 1, 3 e 4. Rotas por hash: `#/config`, `#/grupos`, `#/nova`, `#/reuniao/:id/gravar`, `#/historico` (Tarefa 12).

Comportamento:
- Abertura: se `reunioesInterrompidas()` não estiver vazia, mostrar o banner "Há uma gravação interrompida" → [Continuar gravando] [Processar o que foi gravado].
- **Ficha**: campos da spec §5.2. "Usar grupo" pré-preenche. "Salvar como grupo". O secretário vem dos padrões da Config. Validação: motivo, pelo menos 1 item de pauta e pelo menos 2 convocados.
- **Gravação**: seletor de microfone; lembrete "Avise os participantes de que a reunião será gravada e peça que cada um diga seu nome e função ao começar." com botão [Entendi, iniciar]. Botões Iniciar / Pausar / Retomar / Encerrar (o Encerrar pede confirmação), cronômetro, barra de nível, botão "Marcar momento" (grava `marcacoes`). Faixa vermelha fixa para os eventos do Gravador. `horaInicio`/`horaFim` preenchidos a partir do relógio no iniciar/encerrar.
- Detecção de iOS (`/iPhone|iPad/`) → aviso na tela de gravação.
- Visual: simples, legível no celular, verde IFMA `#2f9e41` como cor de destaque, sem logo.

- [ ] **Passo 1: Testes que falham** (testing-library): a ficha sem pauta mostra o erro "Informe ao menos um item de pauta"; escolher um grupo preenche os convocados; o banner de interrompida aparece quando o mock de `reunioesInterrompidas` devolve 1 item; o Encerrar pede confirmação.
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5: Verificação manual:** `npm run dev -- --host`, abrir no Chrome do Android pela rede local (ou `npm run preview` com HTTPS do Vite) e gravar 3 min com a tela ligada, depois 1 min com o app em segundo plano. Conferir os blocos salvos e os avisos.
- [ ] **Passo 6:** commit `feat: telas de ficha, grupos e gravação`.

### Tarefa 6: SPIKE (descartável) — estratégia de transcrição com falantes

Teste de verdade com áudio real, por causa do achado da spec §8 (diarização do `gemini-transcribe-1` limitada a 15 min e 8 falantes).

- [ ] **Passo 1:** o usuário fornece ou grava uma reunião real ou simulada de 20 a 40 min com 9 ou mais pessoas e rodada de apresentações (pode ser gravação do Meet).
- [ ] **Passo 2:** script Node descartável em `spike/` testando:
  - **(a)** um modelo Flash gratuito (o mais novo com cota gratuita listado em AI Studio → Rate limits) com o áudio inteiro e um prompt pedindo JSON `{segmentos:[{inicio,fim,falante,texto}], falantes:[{id, nome_sugerido, confianca, evidencia}]}`;
  - **(b)** `gemini-transcribe-1` em blocos de 14 min com 30 s de sobreposição e `diarization_mode:"speaker"`, `language_codes:["pt-BR"]`, `custom_vocabulary` = nomes da ficha + siglas, seguido de uma chamada de texto (Flash) que unifica os rótulos `spk:N` entre blocos usando a sobreposição e as apresentações, e sugere nomes.
- [ ] **Passo 3:** medir para cada estratégia: % de falas com nome certo (gabarito manual em 30 trechos), tokens e tempo totais, e se cabe na cota gratuita para 1h, 2h e 3h.
- [ ] **Passo 4:** registrar o resultado em `docs/spike-transcricao.md` com a estratégia escolhida, o modelo, o tamanho dos blocos e o prompt final. **A Tarefa 7 implementa a vencedora.** Os arquivos de `spike/` não vão para o app.

### Tarefa 7: Transcrição com falantes (Etapa 1)

**Arquivos:** `src/ai/http.ts`, `src/ai/gemini.ts`, `src/ai/prompts.ts` (parte de transcrição), `src/ai/transcrever.ts`, `tests/ai/*.test.ts` (fetch mockado)

**Interfaces — produz:**
```ts
fetchComRetry(url, init, opts?: { tentativas?: number /*3*/; baseMs?: number /*2000*/ }): Promise<Response>
  // repete em 429/5xx/erro de rede, com espera exponencial; respeita Retry-After; lança ErroCota em 429 persistente
class ErroCota extends Error {}
enviarArquivoGemini(blob: Blob, mime: string, key: string): Promise<{ uri: string }>
transcreverReuniao(audio: Blob, ficha: Ficha, cfg: Config,
  progresso: (etapa: string, pct: number) => void): Promise<Transcricao>
```
A implementação segue `docs/spike-transcricao.md`. Quando houver blocos, o resultado parcial de cada bloco é salvo em `Reuniao` (campo interno `transcricaoParcial`) para retomar depois de uma falha sem refazer os blocos prontos. Os `inicio`/`fim` dos segmentos ficam sempre em segundos absolutos da reunião.

- [ ] **Passo 1: Testes que falham:**
  - `fetchComRetry`: 429, 429, 200 → resolve em 3 chamadas; 429 ×4 → lança `ErroCota`
  - resposta JSON da API mockada → `Transcricao` com segmentos ordenados e `origem:'gemini'`
  - **(Foco 5)** áudio de 2h30 (blob sintético + duração) → o número de chamadas respeita o plano de blocos do spike, e os rótulos do bloco 2 que a resposta de unificação mapeia para os do bloco 1 saem unificados
  - **(Foco 3)** falha no bloco 3 de 5 → a re-execução chama só os blocos 3–5
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: transcrição com identificação de falantes`.

### Tarefa 8: Tela de processamento e conferência de falantes

**Arquivos:** `src/ui/Processamento.tsx`, `src/ui/ConferenciaFalantes.tsx`, `tests/ui/conferencia.test.tsx`

**Interfaces:** consome `transcreverReuniao`, `obterAudio`. Produz `Reuniao.transcricao` com `nomeConfirmado` em todos os falantes, os `presentes`, os `ausentes` sugeridos e `estado:'conferida'`.

Comportamento (spec §5.4, item 3):
- Processamento: barra de progresso com o texto da etapa. Em `ErroCota` ou falha persistente: "O Gemini não respondeu (cota ou conexão). [Tentar de novo] [Usar plano B]".
- Conferência: um cartão por falante com o nome sugerido, um selo de confiança, 2 trechos com ▶ (toca `audio.currentTime = inicio` até `fim`) e um seletor (convocados + "Outra pessoa…" + "Ignorar ruído").
- Aba "Transcrição": lista de segmentos, cada um com seletor de nome (correção por trecho). Trocar o nome de um trecho cria um falante novo com aquele nome, se não existir.
- Ausentes sugeridos = convocados sem nenhum segmento confirmado, editáveis (marcar como presente, editar motivo).
- [Gerar ata] só habilita quando todos os falantes têm nome ou foram marcados como ignorados.

- [ ] **Passo 1: Testes que falham:** confirmar nomes → `presentes` contém exatamente os nomes atribuídos; convocado sem fala aparece em ausentes com motivo `'Ausente'`; reatribuir 1 segmento de Falante 2 para "Júlia" altera só esse segmento; [Gerar ata] desabilitado com um falante sem nome.
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: conferência de falantes`.

### Tarefa 9: Redação da ata e filtragem (Etapa 2)

**Arquivos:** `src/ai/prompts.ts` (parte de redação), `src/ai/redigir.ts`, `tests/ai/redigir.test.ts`, `tests/fixtures/*.json`, `scripts/avaliar-prompts.ts`

**Interfaces — produz:**
```ts
redigirAta(r: Reuniao /* com transcricao conferida */, cfg: Config): Promise<Rascunho>
instrucoesRedacao(ficha: Ficha): string   // reutilizado pelo pacote do Claude (Tarefa 10)
```
- O prompt contém, quase literalmente, o **Guia de estilo** da spec §6 (menos o fecho, que é feito pelo código) e as **Regras de filtragem** da spec §7, além da ficha (pauta, presidente, nomes citáveis) e da transcrição no formato `[mm:ss] Nome: texto`.
- Saída em JSON via `responseSchema` (`discussao`, `encaminhamentos[]`, `naoRegistradas[]`), com `temperature` 0.3.
- A abertura da discussão usa `dataPorExtenso`/`horaPorExtenso`, passados prontos no prompt.
- Validação pós-resposta: todo `naoRegistradas[i].trechoOriginal` precisa existir na transcrição (comparação normalizada). Se não existir, o item recebe o prefixo `[conferir]` no resumo.

- [ ] **Passo 1: Testes unitários que falham** (fetch mockado): o prompt contém cada item da pauta e o texto "Nunca invente"; a resposta mockada vira `Rascunho`; um `trechoOriginal` inexistente recebe `[conferir]`; um 429 persistente lança `ErroCota` **(Foco 3)**.
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5: Avaliação real dos prompts** (`npx tsx scripts/avaliar-prompts.ts`, chave Gemini do usuário em variável de ambiente). Fixtures de transcrição **escritas à mão** em `tests/fixtures/`, cada uma com as verificações esperadas:
  - `pedido-depois.json` **(Foco 4)**: "…o aluno X teve problema em casa. — Ah, isso não registra em ata." → nem "problema em casa" nem o pedido aparecem em `discussao`; 1 item `pedido_nao_registrar` cobre esse trecho.
  - `pedido-antes.json`: "Não registra isso: [fala]" → idem.
  - `conversa-paralela.json`: assunto do almoço no meio de um item de pauta → `fora_da_pauta`.
  - `decisao-fora-pauta.json`: "aproveitando, vamos decidir a data X" → **entra** na discussão e nos encaminhamentos.
  - `nomes-citados.json`: aluno citado que está em `nomesCitaveis` sai com a grafia certa; aluno fora da lista recebe `[conferir]`.
  O script imprime APROVADO/REPROVADO por verificação. Ajustar o prompt até todas passarem e registrar a versão final.
- [ ] **Passo 6:** commit `feat: redação da ata com filtragem`.

### Tarefa 10: Plano B — Groq + pacote para o Claude

**Arquivos:** `src/ai/groq.ts`, `src/ai/pacoteClaude.ts`, `src/ui/PlanoB.tsx`, `tests/ai/groq.test.ts`, `tests/ai/pacoteClaude.test.ts`

**Interfaces — produz:**
```ts
transcreverGroq(audio: Blob, cfg: Config, progresso): Promise<Transcricao>
  // blocos < 24 MB (≈ 90 min a 32 kbps; usar 20 min por segurança), language "pt", response_format verbose_json;
  // um único falanteId "?" por segmento
montarPacoteClaude(r: Reuniao): string        // instrucoesRedacao + regra de inferir falante pelo contexto
                                               // (sem certeza → "um docente"/"um participante") + ficha + transcrição
                                               // + formato de resposta exigido (abaixo)
interpretarRespostaClaude(txt: string): Rascunho   // lança ErroFormato com mensagem amigável
```
Formato exigido do Claude: Markdown com exatamente `## DISCUSSÃO`, `## ENCAMINHAMENTOS` (lista `- `) e `## FALAS NÃO REGISTRADAS`, com itens `- [mm:ss–mm:ss] Nome | motivo | resumo | "trecho"`.

Tela: [Copiar pacote] → caixa de texto "Cole aqui a resposta do Claude" → [Usar esta resposta]. No plano B não há tela de conferência de falantes, porque a autoria vem do Claude. Presentes = convocados (editáveis na tela de resultado).

- [ ] **Passo 1: Testes que falham:** blob de 50 min → 3 requisições ao Groq, timestamps somados por bloco; o pacote contém a pauta e a transcrição; uma resposta Markdown de exemplo → `Rascunho` com 2 encaminhamentos e 1 não registrada; resposta sem `## DISCUSSÃO` → `ErroFormato`.
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: plano B com Groq e Claude`.

### Tarefa 11: Tela de resultado, edição e exportação

**Arquivos:** `src/ui/Resultado.tsx`, `src/export/clipboard.ts`, `src/export/docx.ts`, `tests/export/*.test.ts`, `tests/ui/resultado.test.tsx`

**Interfaces — produz:**
```ts
copiarParaSuap(html: string, texto: string): Promise<void>   // ClipboardItem text/html + text/plain
gerarDocx(html: string): Promise<Blob>                        // converte o HTML da ata (títulos, parágrafos, tabelas, negrito)
moverParaAta(r: Reuniao, idx: number): Reuniao                // remove de naoRegistradas e acrescenta um parágrafo
                                                               // "<falante> <resumo>" ao fim de discussao; ataHtmlEditada é descartada
```
- Aba **Ata (rascunho)**: editor Tiptap carregado com `ataHtmlEditada ?? montarAtaHtml(...)`. As edições são salvas em `ataHtmlEditada` (com debounce de 1 s). Botões [Copiar para o SUAP] [Baixar DOCX] [Copiar texto] [Regenerar ata] (pede confirmação se houver edição manual).
- Aba **Falas não registradas (N)**: cartões com horário, falante, selo de motivo, resumo, trecho, ▶ e [Mover para a ata].
- Os presentes e ausentes podem ser editados por aqui também (regenera o HTML).

- [ ] **Passo 1: Testes que falham:** `copiarParaSuap` chama `navigator.clipboard.write` com os dois tipos; `gerarDocx` com uma tabela de 3 linhas → o zip do docx contém `w:tbl` com 3 `w:tr` além do cabeçalho; `moverParaAta` diminui `naoRegistradas` em 1 e a discussão passa a conter o resumo; o contador da aba reflete N.
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: resultado, edição e exportação`.

### Tarefa 12: Histórico e exportar/importar

**Arquivos:** `src/ui/Historico.tsx`, `src/export/zipReuniao.ts`, `tests/export/zipReuniao.test.ts`

**Interfaces — produz:**
```ts
exportarReuniao(id: string): Promise<Blob>      // zip: reuniao.json + audio.webm (se houver); nunca inclui Config
importarReuniao(zip: Blob): Promise<Reuniao>    // novo id se o id já existir
exportarGruposEConfig(): Promise<Blob>          // JSON sem geminiKey/groqKey
importarGruposEConfig(json: Blob): Promise<void>
```
Histórico: lista com data, motivo, estado e tamanho do áudio; ações [Abrir] [Reprocessar] [Apagar só o áudio] [Exportar] [Excluir] (confirmação); uso total de armazenamento (`navigator.storage.estimate()`); [Importar reunião].

- [ ] **Passo 1: Testes que falham:** exportar → importar devolve a reunião igual (outro id quando há colisão) e áudio com o mesmo tamanho; o JSON exportado de config **não contém** `geminiKey` nem `groqKey`.
- [ ] **Passo 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: histórico e exportação de reuniões`.

### Tarefa 13: PWA, publicação e reunião piloto

**Arquivos:** `vite.config.ts` (vite-plugin-pwa: manifest com nome "Ata IFMA", ícones, cor `#2f9e41`), `README.md` (como obter as chaves Gemini/Groq e instalar no Android)

- [ ] **Passo 1:** configurar a PWA; `npm run build` sem erros; Lighthouse "Installable" OK.
- [ ] **Passo 2:** `npx vitest run` → tudo passa.
- [ ] **Passo 3: Publicação (com o usuário):** criar o repositório no GitHub do usuário e publicar no GitHub Pages (workflow de Actions) **ou** no Netlify/Vercel. Confirmar com o usuário antes, porque cria conta/repositório em nome dele.
- [ ] **Passo 4: Reunião piloto (marco):** o usuário instala no Android, grava uma reunião real curta e percorre o fluxo inteiro até colar no SUAP. Registrar os problemas encontrados como tarefas novas.
- [ ] **Passo 5:** commit `chore: PWA e documentação de uso`.
