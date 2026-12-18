# Escolha da transcrição, fila em segundo plano e transcrição no computador — Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Escolher Gemini, Groq ou "Neste computador" para transcrever; toda transcrição passa por uma fila que roda em segundo plano (inclusive enquanto outra reunião é gravada); a opção do computador roda o Whisper no navegador.

**Architecture:** Três "motores" com a mesma assinatura (`src/ai/motores.ts`); uma fila guardada no IndexedDB (store `fila`, só deste aparelho) com um executor único (`src/fila/fila.ts`) que transcreve uma reunião por vez e avisa as telas; o motor local (`src/ai/local/`) fala com um Web Worker que roda `@huggingface/transformers` na WebGPU. As telas de processamento, gravação, início e configuração passam a usar a fila; transcrições sem falantes (Groq e computador) ganham um passo de presenças e uma instrução de redação que deduz quem falou.

**Tech Stack:** Preact + Vite PWA, TypeScript, idb, Vitest + jsdom + fake-indexeddb + @testing-library/preact, `@huggingface/transformers` 4.3.x (novo).

**Spec:** `docs/superpowers/specs/2026-12-18-transcricao-fila-local-design.md`

## Global Constraints

- O app continua PWA estático no GitHub Pages: nada para instalar, sem servidor.
- A biblioteca do Whisper só carrega quando a opção "Neste computador" é usada (dentro do Worker, carregado sob demanda).
- Modelos: Turbo leve = `onnx-community/whisper-large-v3-turbo`, dtype `{ encoder_model: 'q4f16', decoder_model_merged: 'q4f16' }`, "cerca de 560 MB" (padrão); Turbo = mesmo id, `{ encoder_model: 'fp16', decoder_model_merged: 'q4' }`, "cerca de 1,6 GB".
- Transcrição local: `device: 'webgpu'`, `language: 'portuguese'`, `task: 'transcribe'`, `chunk_length_s: 30`, `stride_length_s: 5`, `return_timestamps: true`, áudio mono 16 kHz. Sem caminho pelo processador.
- A opção "Neste computador" não aparece sem WebGPU com `shader-f16` nem em telas com `max-width: 768px`.
- Nunca baixar o modelo sem confirmação mostrando o tamanho.
- `transcricaoPadrao`, `modeloLocal` e a fila são deste aparelho: não vão para `padroes.json` nem para o Drive, e não carimbam `padroesAtualizadosEm`.
- Uma transcrição por vez, na ordem de entrada (`entrouEm`). Uma aba por vez executa a fila (`navigator.locks`, nome `ata-fila`).
- A fila nunca sobrescreve edições da reunião: salva o parcial e o resultado sobre a versão relida.
- Reunião que já tem `transcricao` nunca é transcrita de novo pela fila.
- Textos das telas em português, como no restante do app. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Navegador apagou o modelo do cache (falta de espaço): o app deve pedir a confirmação de download de novo, não baixar 560 MB calado — teste na Tarefa 2 (`modeloBaixado` falso quando falta um arquivo) e na Tarefa 6 (confirmação ao enfileirar).
2. App fechado no meio de uma transcrição (item gravado como `transcrevendo`): ao reabrir, volta para a fila e retoma do último trecho salvo, sem ficar travado — teste na Tarefa 3.
3. O usuário edita a ficha da reunião enquanto ela é transcrita em segundo plano: a edição permanece depois de cada trecho e no resultado final — teste na Tarefa 3.
4. O Worker morre (placa sem memória, erro da biblioteca): o item vira `erro` com mensagem legível e a fila segue para a próxima reunião — testes nas Tarefas 2 e 3.
5. Duas abas abertas: só uma executa a fila — teste na Tarefa 3.

---

### Task 1: Tipos, configuração deste aparelho e store da fila

**Files:**
- Modify: `src/domain/types.ts`, `src/storage/db.ts`
- Test: `tests/storage/dbFila.test.ts` (novo), `tests/sync/motor.test.ts`

**Interfaces:**
- Produces:
  - `export type OpcaoTranscricao = 'gemini' | 'groq' | 'local';`
  - `export type ModeloLocal = 'turbo-leve' | 'turbo';`
  - `Transcricao.origem: 'gemini' | 'groq' | 'local'`
  - `Config.transcricaoPadrao?: OpcaoTranscricao` (ausente = `'gemini'`), `Config.modeloLocal?: ModeloLocal` (ausente = `'turbo-leve'`)
  - `export type EstadoItemFila = 'na-fila' | 'transcrevendo' | 'erro' | 'pronta' | 'ja-transcrita';`
  - `export type ItemFila = { reuniaoId: string; opcao: OpcaoTranscricao; entrouEm: number; estado: EstadoItemFila; erro?: string };`
  - em `db.ts`: `listarFila(): Promise<ItemFila[]>` (ordenada por `entrouEm`), `obterItemFila(id): Promise<ItemFila | undefined>`, `salvarItemFila(i: ItemFila): Promise<void>`, `removerItemFila(id): Promise<void>`. Store `fila`, keyPath `reuniaoId`, banco versão 3 (upgrade guardado por `velha < 3`). Essas funções **não** chamam `aoMudarDados` (a fila não dispara sincronização).

- [ ] **Step 1: Escrever os testes**
  - `dbFila.test.ts`: "salva, lista em ordem de entrada e remove" (dois itens com `entrouEm` 20 e 10 → `listarFila()` devolve o de 10 primeiro; `removerItemFila` some com ele); "banco v2 existente ganha a fila sem perder reuniões" (abrir v2 com uma reunião, reabrir com o código novo, `obterReuniao` ainda acha e `listarFila()` é `[]`); "gravar na fila não dispara aoMudarDados".
  - `motor.test.ts`: "transcricaoPadrao e modeloLocal não vão para padroes.json" — `salvarConfig({...cfg, padroes:{sigla:'X'}, transcricaoPadrao:'local', modeloLocal:'turbo'})`, `sincronizar`, e o JSON de `padroes.json` não tem as chaves `transcricaoPadrao` nem `modeloLocal`; e "mudar só a transcrição padrão não carimba padroesAtualizadosEm".
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run tests/storage/dbFila.test.ts tests/sync/motor.test.ts` → falha (funções inexistentes).
- [ ] **Step 3: Implementar** os tipos e as funções acima.
- [ ] **Step 4: Rodar** `npx vitest run` → tudo passa; `npx tsc --noEmit` sem erros.
- [ ] **Step 5: Commit** `feat: opção de transcrição e fila no armazenamento`.

### Task 2: Motor local (Whisper no navegador)

**Files:**
- Create: `src/ai/local/modelos.ts`, `src/ai/local/whisperWorker.ts`, `src/ai/local/local.ts`
- Modify: `package.json` (dependência `@huggingface/transformers@^4.3.2`)
- Test: `tests/ai/local.test.ts`

**Interfaces:**
- Consumes: `ModeloLocal`, `Transcricao`, `Reuniao`, `Config` (Task 1); `obterSegmentosAudio` (db).
- Produces:
  - `modelos.ts`: `export const MODELOS: Record<ModeloLocal, { id: string; dtype: Record<string,string>; tamanho: string; arquivos: string[] }>` (`tamanho` = "cerca de 560 MB" / "cerca de 1,6 GB"; `arquivos` = URLs `https://huggingface.co/onnx-community/whisper-large-v3-turbo/resolve/main/onnx/<arquivo>.onnx` do encoder e do decoder daquele dtype).
  - Protocolo do Worker (`whisperWorker.ts`): entrada `{ tipo: 'transcrever'; id: number; modelo: ModeloLocal; audio: Float32Array }`; saída `{ tipo: 'download'; mb: number; totalMb: number }`, `{ tipo: 'resultado'; id: number; chunks: { timestamp: [number, number | null]; text: string }[] }`, `{ tipo: 'erro'; id?: number; mensagem: string }`. O Worker carrega o pipeline uma vez por modelo (com `progress_callback` somando `loaded`/`total` por arquivo) e o reutiliza.
  - `local.ts`:
    - `export type WorkerLike = { postMessage(m: unknown, t?: Transferable[]): void; terminate(): void; onmessage: ((e: { data: any }) => void) | null; onerror: ((e: unknown) => void) | null };`
    - `export type DepsLocal = { criarWorker: () => WorkerLike; decodificar: (b: Blob) => Promise<Float32Array> };`
    - `export async function transcreverLocal(r: Reuniao, cfg: Config, progresso: (etapa: string, pct: number) => void, aoSalvarParcial: (p: Reuniao['transcricaoParcial']) => Promise<void>, sinal?: AbortSignal, deps?: Partial<DepsLocal>): Promise<Transcricao>`
    - `export async function suporteLocal(): Promise<{ ok: boolean; placa?: string; motivo?: string }>` — `ok` só com `navigator.gpu`, adaptador `powerPreference: 'high-performance'` com `shader-f16`, e `!matchMedia('(max-width: 768px)').matches`; `placa` = `vendor architecture description` do `adapter.info`.
    - `export async function modeloBaixado(m: ModeloLocal): Promise<boolean>` — `caches.open('transformers-cache')` e `match` de cada URL de `MODELOS[m].arquivos`; sem `caches`, `false`.
  - O Worker padrão é um singleton do módulo: `new Worker(new URL('./whisperWorker.ts', import.meta.url), { type: 'module' })`; é encerrado (e esquecido) ao cancelar ou em `onerror`.
  - `decodificar` padrão: `OfflineAudioContext` a 16 kHz, média dos canais.

- [ ] **Step 1: Escrever os testes** (Worker falso que responde a cada `transcrever` com `chunks` predefinidos e `decodificar` falso):
  - "um bloco por trecho, tempos somados ao início do trecho, sem falantes": dois trechos (início 0 e 840); chunks `[{timestamp:[1.5,4], text:' Bom dia. '}]` → segmentos `{ id:'l0-0', inicio:1.5, fim:4, falanteId:'?', texto:'Bom dia.' }` e `{ id:'l1-0', inicio:841.5, … }`; `falantes` = `[{ id:'?', confianca:'baixa' }]`; `origem` = `'local'`.
  - "timestamp final nulo usa o início": `[3, null]` → `fim: 3`. Chunk de texto vazio é descartado.
  - "salva o parcial depois de cada trecho e retoma pulando os prontos": `aoSalvarParcial` chamado com `{ blocosConcluidos: 1, dados: { motor: 'local', blocos: [...] } }`; com esse parcial na reunião, o Worker só recebe o 2º trecho.
  - "parcial de outro motor é ignorado": `transcricaoParcial = { blocosConcluidos: 1, dados: { blocos: [...] } }` (sem `motor: 'local'`) → transcreve os dois trechos.
  - "cancelar encerra o Worker e lança AbortError": aborta durante o 1º trecho → `rejects` com `name === 'AbortError'` e `terminate` chamado.
  - "erro do Worker vira erro legível": Worker responde `{tipo:'erro', mensagem:'out of memory'}` → rejeita com mensagem contendo `Falha na transcrição neste computador: out of memory`; `onerror` do Worker idem e o singleton é descartado.
  - "progresso do download e dos trechos": mensagem `download` → `progresso('Baixando o modelo (só na primeira vez): 100 de 560 MB…', 0)`; antes de cada trecho `progresso('Transcrevendo neste computador (trecho 1 de 2)…', 0)`.
  - "modeloBaixado falso quando falta um arquivo no cache" (cache falso com só o encoder) e "verdadeiro com todos".
  - "suporteLocal: sem navigator.gpu → ok false com motivo"; "tela pequena → ok false".
- [ ] **Step 2: Rodar** `npx vitest run tests/ai/local.test.ts` → falha.
- [ ] **Step 3: Implementar** `modelos.ts`, `local.ts` e `whisperWorker.ts` (o Worker não tem teste unitário: usa a biblioteca real). `npm install @huggingface/transformers@^4.3.2`.
- [ ] **Step 4: Rodar** `npx vitest run` → passa; `npm run build` → passa. Se o build avisar que o arquivo do Worker é grande demais para o pré-cache, excluí-lo com `workbox.globIgnores` (ele é baixado sob demanda); `.wasm` e `.onnx` não entram no pré-cache.
- [ ] **Step 5: Commit** `feat: transcrição neste computador (Whisper no navegador)`.

### Task 3: Motores e fila em segundo plano

**Files:**
- Create: `src/ai/motores.ts`, `src/fila/fila.ts`
- Test: `tests/fila/fila.test.ts`

**Interfaces:**
- Consumes: `transcreverReuniao` (Gemini, já existe), `transcreverGroq(r, cfg, progresso, { sinal })`, `transcreverLocal` (Task 2), funções da fila no db (Task 1).
- Produces:
  - `motores.ts`: `export type Motor = (r: Reuniao, cfg: Config, progresso: (etapa: string, pct: number) => void, aoSalvarParcial: (p: Reuniao['transcricaoParcial']) => Promise<void>, sinal: AbortSignal) => Promise<Transcricao>;` e `export function motorDe(o: OpcaoTranscricao): Motor`; `export const NOME_OPCAO: Record<OpcaoTranscricao, string> = { gemini: 'Gemini', groq: 'Groq', local: 'Neste computador' }`.
  - `fila.ts`:
    - `export type VistaItem = ItemFila & { titulo: string; etapa?: string; pct?: number };`
    - `export async function enfileirar(reuniaoId: string, opcao: OpcaoTranscricao): Promise<void>` — ignora reunião inexistente ou com `transcricao`; item existente em `na-fila`/`erro` só troca a opção (igual a `trocarOpcao`); em `transcrevendo` não muda nada.
    - `export async function trocarOpcao(reuniaoId: string, opcao: OpcaoTranscricao): Promise<void>` — só `na-fila`/`erro`; apaga `transcricaoParcial` da reunião (relida) e volta a `na-fila`.
    - `export async function tentarDeNovo(reuniaoId: string): Promise<void>` — `erro` → `na-fila`.
    - `export async function cancelar(reuniaoId: string): Promise<void>` — remove o item; se estiver rodando, aborta (o parcial fica na reunião).
    - `export async function dispensar(reuniaoId: string): Promise<void>` — remove item `pronta`/`ja-transcrita`.
    - `export function aoMudarFila(fn: (itens: VistaItem[]) => void): () => void` — chama na hora e a cada mudança (inclusive progresso, que fica só em memória).
    - `export function iniciarFila(d?: Partial<{ motorDe: (o: OpcaoTranscricao) => Motor; agora: () => number }>): void` — itens `transcrevendo` voltam a `na-fila` e o executor começa; `export function pararFila(): void` (testes).
  - Regras do executor (um laço por vez, dentro de `navigator.locks.request('ata-fila', …)` quando existir):
    1. pega o `na-fila` mais antigo → `transcrevendo`;
    2. relê a reunião: inexistente → remove o item; já tem `transcricao` → `ja-transcrita`;
    3. roda `motorDe(item.opcao)` com `obterConfig()`; `aoSalvarParcial` relê a reunião e salva `{ ...relida, transcricaoParcial }`; se a relida já tiver `transcricao`, aborta e marca `ja-transcrita`;
    4. no fim relê: com `transcricao` → `ja-transcrita` sem salvar; `estado !== 'gravada'` → `erro` "A reunião mudou enquanto a transcrição rodava. Tente de novo."; senão salva `{ ...relida, transcricao, estado: 'transcrita' }` → `pronta`;
    5. erro (não cancelamento) → `erro` com `textoErroIA(e, provedor)` (provedor Gemini/Groq; para local, a mensagem do erro); segue para o próximo.
- [ ] **Step 1: Escrever os testes** (motor falso controlável, fake-indexeddb):
  - "transcreve um por vez, na ordem de entrada" (duas reuniões `gravada`; o motor da 2ª só começa depois da 1ª terminar; as duas ficam `transcrita` e os itens `pronta`).
  - "continua do trecho salvo ao reabrir": item gravado como `transcrevendo` + reunião com `transcricaoParcial` → `iniciarFila` → o motor recebe a reunião com o parcial.
  - "edição da ficha durante a transcrição permanece": durante o motor, `salvarReuniao({...r, ficha:{...ficha, motivo:'novo'}})`; o motor chama `aoSalvarParcial`; no fim a reunião tem `motivo:'novo'` e `transcricao`.
  - "transcrição que chegou do outro aparelho: para e não sobrescreve" (durante o motor, salvar a reunião com uma `transcricao` de origem gemini → item `ja-transcrita`, a transcrição salva continua a do Gemini).
  - "erro vira estado erro e a fila segue" (1º motor rejeita `new Error('out of memory')` → item 1 `erro` com a mensagem; item 2 `pronta`).
  - "cancelar aborta o motor em andamento e remove o item" (o `sinal` do motor fica `aborted`; `listarFila()` sem o item; a reunião continua `gravada`).
  - "trocarOpcao apaga o parcial e volta para a fila com a nova opção"; "enfileirar reunião já transcrita não faz nada".
  - "com navigator.locks, roda sob a trava ata-fila" (como em `tests/sync/agendador.test.ts`).
  - "aoMudarFila mostra título, etapa e pct do item em andamento".
- [ ] **Step 2: Rodar** `npx vitest run tests/fila/fila.test.ts` → falha.
- [ ] **Step 3: Implementar** `motores.ts` e `fila.ts`.
- [ ] **Step 4: Rodar** `npx vitest run` → passa.
- [ ] **Step 5: Commit** `feat: fila de transcrição em segundo plano`.

### Task 4: Redação sem falantes identificados

**Files:**
- Modify: `src/ai/prompts.ts`, `src/ai/redigir.ts`
- Test: `tests/ai/redigir.test.ts`

**Interfaces:**
- Produces:
  - `export function semFalantes(t: Transcricao): boolean` → `t.origem !== 'gemini'`.
  - `formatarTranscricao(t)`: com `semFalantes(t)`, linhas `[mm:ss] texto` (sem nome); sem mudança para o Gemini.
  - `instrucoesRedacao(ficha: Ficha, opts?: { semFalantes?: boolean; presentes?: Pessoa[] }): string` — sem `opts`, texto idêntico ao atual (o pacote do Claude não muda). Com `semFalantes`, o bloco FORMATO DA TRANSCRIÇÃO passa a ser exatamente:
    > Esta transcrição NÃO identifica quem fala: cada linha é "[mm:ss] texto" (ou "[hh:mm:ss]" a partir de uma hora). Deduza quem falou pelo contexto (por exemplo, "vou passar a fala para a Auditora Rebeca", "obrigado, professora Rebeca"), entre os presentes listados abaixo, e escreva [conferir] logo após o nome de cada pessoa a quem você atribuiu uma fala por dedução. Na dúvida, redija sem atribuir (por exemplo, "Foi informado que…"). Em "naoRegistradas", use "falante": "Não identificado".
    seguido de `- Presentes (marcados pelo usuário): <nome – função; …>` (ou "(não informados)").
  - `redigirAta` passa `{ semFalantes: true, presentes: r.presentes }` quando `semFalantes(r.transcricao)`.
- [ ] **Step 1: Escrever os testes**: "sem falantes: linhas sem nome" (`origem:'local'` → `[00:01] Bom dia.`); "instruções sem opts não mudam" (compara com o texto atual via snapshot inline do trecho "Cada linha é \"[mm:ss] Nome: texto\""); "sem falantes: instrução de dedução e presentes" (contém `Deduza quem falou pelo contexto`, `[conferir]` e `Rebeca Marinho – Auditora`); "redigirAta com origem groq manda a instrução de dedução" (corpo enviado ao Gemini simulado contém `NÃO identifica quem fala`).
- [ ] **Step 2: Rodar** `npx vitest run tests/ai/redigir.test.ts` → falha.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** `npx vitest run` → passa.
- [ ] **Step 5: Commit** `feat: ata deduz quem falou quando a transcrição não identifica falantes`.

### Task 5: Tela de processamento e presenças

**Files:**
- Create: `src/ui/componentes/MarcarPresencas.tsx`, `src/ui/PresencasSemFalantes.tsx`, `src/ui/componentes/EscolhaTranscricao.tsx`
- Modify: `src/ui/Processamento.tsx`, `src/ui/PlanoB.tsx`, `src/ui/Historico.tsx`
- Test: `tests/ui/processamento.test.tsx` (novo), `tests/ui/presencas.test.tsx` (novo), `tests/ui/historico.test.tsx`, `tests/ui/planob.test.tsx`

**Interfaces:**
- Consumes: fila (Task 3), `NOME_OPCAO`, `suporteLocal`, `modeloBaixado`, `MODELOS` (Task 2), `semFalantes` (Task 4).
- Produces:
  - `MarcarPresencas.tsx`: `export type Marca = { presente: boolean; motivo: string }`, `export function marcasIniciais(r: Reuniao): Record<string, Marca>`, `export function presencasDeMarcas(convocados: Pessoa[], m: Record<string, Marca>): { presentes: Pessoa[]; ausentes: Ausente[] }`, `export function MarcarPresencas(p: { convocados: Pessoa[]; marcas: Record<string, Marca>; aoMudar(m: Record<string, Marca>): void })` — o código que hoje está no `PlanoB.tsx` (mesmos rótulos), que passa a usá-lo.
  - `EscolhaTranscricao.tsx`: `export function EscolhaTranscricao(p: { cfg: Config; valor: OpcaoTranscricao; aoMudar(o: OpcaoTranscricao): void })` — rádios "Gemini — identifica quem fala", "Groq — rápido, não identifica quem fala", "Neste computador — grátis, não identifica quem fala" (este só com `suporteLocal().ok`); dica "Configure a chave do Gemini em Configuração." / "…da Groq…" quando falta a chave da opção marcada.
  - `export async function confirmarDownload(opcao: OpcaoTranscricao, cfg: Config): Promise<boolean>` (em `EscolhaTranscricao.tsx`): para `local` sem `modeloBaixado`, `window.confirm('A transcrição neste computador vai baixar o modelo ${NOME} (${tamanho}) uma única vez. Continuar?')`; senão `true`.
  - `PresencasSemFalantes({ reuniao })`: título "Presenças", dica "A transcrição não identifica quem falou: marque quem esteve presente. A ata vai deduzir quem falou pelo contexto e marcar [conferir].", `MarcarPresencas`, botão **Gerar ata** (salva presentes/ausentes e `estado:'conferida'`, ou `'redigida'` com `falantesAlterados` se já houver rascunho, como `ConferenciaFalantes`) → `/reuniao/:id/resultado`; link **Usar o Claude.ai (Plano B)** → `/reuniao/:id/planob`.
- Regras de `Processamento`:
  - com `transcricao`: `semFalantes` → `PresencasSemFalantes`; senão `ConferenciaFalantes` (como hoje);
  - com item na fila: mostra o estado pelo `aoMudarFila` ("Na fila — aguardando as transcrições anteriores.", "Transcrevendo com <opção>", barra de progresso, botão **Cancelar**); ao ficar `pronta`, chama `dispensar`, relê e mostra a conferência; em `erro`, `ErroIA` com **Tentar de novo** (`tentarDeNovo`), **Trocar opção** (`EscolhaTranscricao` + `trocarOpcao`) e Plano B; em `ja-transcrita`, `dispensar` e mostra a conferência;
  - sem item: `EscolhaTranscricao` com `cfg.transcricaoPadrao ?? 'gemini'` e botão **Transcrever** (desabilitado sem a chave da opção) → `confirmarDownload` → `enfileirar`;
  - sair da tela não cancela mais nada.
- `Historico`: `transcrita` vai sempre para `/processar` (a regra `origem === 'groq'` → `/planob` sai).
- [ ] **Step 1: Escrever os testes** (fila e `suporteLocal` simulados com `vi.mock`):
  - processamento: "sem item, mostra a escolha com a opção padrão e Transcrever enfileira" (cfg `transcricaoPadrao:'groq'`, rádio Groq marcado; clicar → `enfileirar('r1','groq')`); "Neste computador só aparece com suporte"; "local sem modelo baixado pede confirmação; recusar não enfileira"; "item transcrevendo mostra o progresso e Cancelar chama cancelar"; "erro mostra Tentar de novo e Trocar opção"; "transcrição sem falantes abre Presenças, com falantes abre a conferência".
  - presenças: "Gerar ata salva presentes e ausentes e vai para o resultado"; "link do Plano B".
  - historico: "transcrita pela Groq vai para processar".
  - planob: os testes existentes continuam passando com o componente extraído.
- [ ] **Step 2: Rodar** os quatro arquivos → falham.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** `npx vitest run` → passa.
- [ ] **Step 5: Commit** `feat: escolha da transcrição e presenças sem falantes`.

### Task 6: Gravação, início, configuração e guia

**Files:**
- Create: `src/ui/componentes/FilaTranscricoes.tsx`
- Modify: `src/ui/Gravacao.tsx`, `src/ui/Home.tsx`, `src/ui/Config.tsx`, `src/main.tsx`, `README.md`
- Test: `tests/ui/gravacao.test.tsx`, `tests/ui/home.test.tsx` (ou `tests/ui/fila.test.tsx` novo), `tests/ui/config.test.tsx`

**Interfaces:**
- Consumes: tudo das Tarefas 2, 3 e 5 (`confirmarDownload`, `EscolhaTranscricao`).
- Produces:
  - Gravação: no diálogo "Encerrar a reunião?", além de **Sim, encerrar**, o botão **Encerrar e transcrever depois**: mesmo encerramento, depois `confirmarDownload(padrão)` → `enfileirar(id, padrão)` (se recusar, a reunião fica `gravada` e o app vai para o início do mesmo jeito) → `navegar('/')`.
  - `FilaTranscricoes()` no início (abaixo dos banners, acima de "Nova reunião"), título "Transcrições", só com itens: "Na fila" (+ Cancelar), "Transcrevendo — 40%" com a etapa como dica (+ Cancelar), "Pronta para conferir" (+ **Conferir** → `dispensar` e `/reuniao/:id/processar`), "Erro: <mensagem>" (+ **Tentar de novo**, **Trocar opção**), "Já transcrita no outro aparelho" (+ **Ok** → `dispensar`). Cada linha mostra o título da reunião e a opção (`NOME_OPCAO`).
  - Config: seção **Transcrição** com `EscolhaTranscricao` rotulada "Transcrição padrão", seletor "Modelo deste computador" (Turbo leve — cerca de 560 MB / Turbo — cerca de 1,6 GB, mais preciso), e a linha "Placa de vídeo em uso: <placa>" ou "Este navegador não permite a transcrição neste computador (<motivo>)."
  - `main.tsx`: `iniciarFila()` ao lado de `iniciarSincronizacao()`.
  - README: na seção da gravação/transcrição, as três opções, a fila ("Encerrar e transcrever depois"), o download do modelo e "Para usar a placa de vídeo dedicada no Windows" (Configurações → Sistema → Tela → Gráficos → navegador em Alto desempenho; `chrome://flags/#force-high-performance-gpu`; Painel de controle NVIDIA).
- [ ] **Step 1: Escrever os testes**: gravação "Encerrar e transcrever depois enfileira com a opção padrão e volta ao início"; início "lista os itens com estado e botões; Conferir dispensa e navega; Cancelar chama cancelar"; config "salva a transcrição padrão e o modelo"; "sem suporte mostra o motivo e não oferece Neste computador".
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** `npx vitest run` → passa; `npm run build` → passa e `dist/assets/` contém o chunk do `whisperWorker`.
- [ ] **Step 5: Verificação manual** com `npm run dev` no Chrome: escolher "Neste computador", gravar uma reunião curta, "Encerrar e transcrever depois", começar outra gravação e conferir que a primeira chega a "Pronta para conferir" e que a segunda gravação sai completa. Anotar no ledger o tempo e a placa.
- [ ] **Step 6: Commit** `feat: fila no início, encerrar e transcrever depois, configuração da transcrição`.
