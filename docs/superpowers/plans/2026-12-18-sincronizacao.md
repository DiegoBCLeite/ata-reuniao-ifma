# Sincronização entre aparelhos — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** reuniões, áudio, grupos e padrões da ficha iguais no Android e no computador, via a pasta oculta do app no Google Drive do usuário.

**Arquitetura:** a camada de armazenamento (`src/storage/db.ts`) carimba versões, registra exclusões e avisa quando algo muda. `src/sync/` tem quatro partes:
- o cliente do Drive (REST v3, `appDataFolder`);
- o login (Google Identity Services, token no navegador);
- o motor, que compara as versões local, remota e da última sincronização e decide enviar, baixar ou resolver um conflito;
- o agendador, que dispara o motor e expõe o estado para a interface.

**Tecnologias:** TypeScript, Preact, idb, Vitest, fake-indexeddb, jsdom. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-18-sincronizacao-design.md`

## Restrições globais

- Escopo do Drive: `https://www.googleapis.com/auth/drive.appdata`. Todos os arquivos ficam em `spaces=appDataFolder`.
- Nomes de arquivo no Drive:
  - `reuniao-<id>.json`
  - `audio-<reuniaoId>-<segmento>.webm`
  - `grupos.json`
  - `padroes.json`
  - `excluidos.json`
  - `conflito-reuniao-<id>-<ms>.json`
- `geminiKey`, `groqKey` e `transcricaoParcial` **nunca** vão para o Drive.
- Sem login ou sem internet, o app funciona como hoje. Uma falha de sincronização nunca bloqueia nem apaga dados locais.
- Textos da interface em português do Brasil. Testes com `fetch` e `google` simulados, nunca rede real.
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Foco de revisão

1. **Reunião gravando num aparelho e aberta no outro:** a versão local em `gravando` ou `pausada` nunca é sobrescrita pela remota, e o último trecho (ainda aberto) não é enviado. Teste na Tarefa 4.
2. **Primeira sincronização com dados nos dois aparelhos:** sem base, versões diferentes contam como conflito. Fica a mais recente, e a perdedora é salva como `conflito-…`. Teste na Tarefa 4.
3. **Áudio apagado no Histórico para liberar espaço:** não volta do Drive, e os arquivos remotos dele são apagados. Teste na Tarefa 4.
4. **Token vencido no meio da sincronização (401):** o agendador marca "Entre de novo com o Google" e não marca nada como sincronizado. Teste na Tarefa 5.
5. **Duas sincronizações disparadas juntas** (salvar + foco): roda uma só, e a segunda vira uma nova rodada depois da primeira. Teste na Tarefa 5.

---

### Tarefa 1: Armazenamento — versões, exclusões, estado de sincronização e eventos

**Arquivos:**
- Modificar: `src/domain/types.ts`, `src/storage/db.ts`
- Testes: `tests/storage/dbSync.test.ts` (novo); ajustar `tests/storage/db.test.ts` se comparar objetos salvos

**Interfaces — produz:**
```ts
// types.ts
Reuniao.atualizadaEm?: number;   Grupo.atualizadoEm?: number;   Config.padroesAtualizadosEm?: number;
Config.googleClientId?: string;
export type Exclusao = { tipo: 'reuniao' | 'audio' | 'grupo'; id: string; em: number };
export type EstadoSyncItem = { chave: string /* nome do arquivo no Drive */; versao: number; arquivoId?: string };

// db.ts (versão 2 do banco: novos stores 'sync' (keyPath 'chave') e 'exclusoes' (keyPath ['tipo','id']))
salvarReuniao(r: Reuniao, opts?: { remota?: boolean }): Promise<void>   // sem remota: carimba atualizadaEm = Date.now()
salvarGrupo(g: Grupo, opts?: { remota?: boolean }): Promise<void>       // idem com atualizadoEm
salvarConfig(c: Config, opts?: { remota?: boolean }): Promise<void>     // sem remota: carimba padroesAtualizadosEm só se padroes ou modelos mudaram
excluirReuniao / excluirAudio / excluirGrupo                              // também registram Exclusao (a não ser com { remota: true })
listarExclusoes(): Promise<Exclusao[]>;  registrarExclusoes(e: Exclusao[]): Promise<void>
obterEstadosSync(): Promise<Map<string, EstadoSyncItem>>;  salvarEstadoSync(e: EstadoSyncItem): Promise<void>;  apagarEstadoSync(chave: string): Promise<void>
segmentosDeAudio(reuniaoId): Promise<{ segmento: number; inicioSeg: number; fimSeg: number }[]>   // sem carregar dados
gravarSegmentoAudio(reuniaoId, segmento, inicioSeg, fimSeg, dados: ArrayBuffer): Promise<void>    // um bloco, índice livre seguinte
aoMudarDados(fn: () => void): () => void   // chamado depois de toda gravação local (não remota); devolve o cancelamento
```
- [ ] **Passo 1: testes que falham** em `dbSync.test.ts`:
  - `salvarReuniao` carimba `atualizadaEm` e chama o ouvinte de `aoMudarDados`;
  - com `{ remota: true }`, mantém o `atualizadaEm` recebido e não chama o ouvinte;
  - `excluirReuniao('r1')` registra `{tipo:'reuniao', id:'r1'}`;
  - `excluirAudio` registra `tipo:'audio'`;
  - um banco v1 com dados abre em v2 sem perder reuniões;
  - `gravarSegmentoAudio` seguido de `obterSegmentosAudio` devolve o trecho com o `inicioSeg` e o `fimSeg` informados;
  - `segmentosDeAudio` lista os segmentos sem os dados;
  - `salvarConfig` só muda `padroesAtualizadosEm` quando os padrões mudam (trocar só a `geminiKey` não muda).
- [ ] **Passo 2:** `npx vitest run tests/storage` → os testes novos falham.
- [ ] **Passo 3:** implementar. Atualização para v2: `if (velha < 1)` cria os stores da v1, `if (velha < 2)` cria `sync` e `exclusoes`.
- [ ] **Passo 4:** `npx vitest run` → tudo passa. `npx tsc --noEmit` → sem erros.
- [ ] **Passo 5:** commit `feat: versões, exclusões e estado de sincronização no armazenamento`.

### Tarefa 2: Cliente do Google Drive

**Arquivos:** criar `src/sync/drive.ts`; teste em `tests/sync/drive.test.ts`

**Interfaces — produz:**
```ts
export type ArquivoDrive = { id: string; nome: string; versao: number /* appProperties.versao, 0 se ausente */; tamanho: number; props: Record<string, string> /* demais appProperties */ };
export class ErroAutenticacao extends Error {}           // 401
export function criarDrive(obterToken: () => Promise<string>, opts?: OpcoesRetry): {
  listar(): Promise<ArquivoDrive[]>;                      // paginado; q 'trashed=false', fields id,name,size,appProperties
  baixarTexto(id: string): Promise<string>;               // alt=media
  baixarBinario(id: string): Promise<ArrayBuffer>;
  enviar(nome: string, conteudo: Blob | string, mime: string, versao: number, id?: string, props?: Record<string, string>): Promise<ArquivoDrive>;
  // sem id: POST upload multipart com parents ['appDataFolder']; com id: PATCH upload multipart
  apagar(id: string): Promise<void>;                      // 404 conta como sucesso
};
```
- [ ] **Passo 1: testes que falham:**
  - `listar` junta duas páginas (`nextPageToken`) e manda `spaces=appDataFolder` e `Authorization: Bearer <token>`;
  - `enviar` sem id faz POST em `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart` com os metadados `{name, parents:['appDataFolder'], appProperties:{versao:'123'}}`;
  - `enviar` com id faz PATCH em `…/files/<id>?uploadType=multipart`, sem `parents`;
  - resposta 401 → `ErroAutenticacao`;
  - `apagar` com 404 resolve.
- [ ] **Passo 2:** rodar → falham.
- [ ] **Passo 3:** implementar com `fetchComRetry` (`src/ai/http.ts`). Para isso, `Provedor` ganha `'Google Drive'`, e `artigo`, `de` e `com` passam a tratá-lo. O corpo multipart é montado como `Blob` com o boundary.
- [ ] **Passo 4:** rodar → passam.
- [ ] **Passo 5:** commit `feat: cliente do Google Drive (pasta do app)`.

### Tarefa 3: Login com o Google

**Arquivos:** criar `src/sync/google.ts`; teste em `tests/sync/google.test.ts`

**Interfaces — produz:**
```ts
export function criarSessaoGoogle(clientId: string, carregar?: () => Promise<void> /* injeta o script https://accounts.google.com/gsi/client */): {
  entrar(): Promise<void>;                          // prompt 'consent' na primeira vez, '' depois
  token(): Promise<string>;                         // reaproveita até 1 min antes de expirar; senão pede com prompt ''; falha → ErroAutenticacao
  sair(): Promise<void>;                            // google.accounts.oauth2.revoke + esquece o token
  conectado(): boolean;                             // localStorage 'sync.conectado' === '1'
};
```
- [ ] **Passo 1: testes que falham.** `window.google.accounts.oauth2.initTokenClient` é falso nos testes.
  - `entrar` pede o escopo `drive.appdata` e grava `sync.conectado`;
  - `token()` com o token válido não chama o Google de novo;
  - com o token vencido, pede com `prompt: ''`;
  - um callback com `error` gera `ErroAutenticacao`;
  - `sair` revoga e limpa.
- [ ] **Passos 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: login com o Google para a sincronização`.

### Tarefa 4: Motor de sincronização

**Arquivos:** criar `src/sync/motor.ts`; teste em `tests/sync/motor.test.ts`, com um Drive falso em memória que implementa a interface da Tarefa 2, e fake-indexeddb.

**Interfaces — consome:** Tarefas 1 e 2. **Produz:**
```ts
export type Aviso = { reuniaoId: string; titulo: string /* ficha.motivo */; ficou: 'deste aparelho' | 'do outro aparelho'; em: number };
export async function sincronizar(drive: ReturnType<typeof criarDrive>, progresso?: (texto: string) => void): Promise<{ avisos: Aviso[] }>;
```
**Regra por item** (L = versão local, R = remota, B = `EstadoSyncItem.versao` da última sincronização, ausente = indefinida):
- L = R: nada a fazer; só grava B.
- Sem B e os dois existem com L ≠ R: conflito.
- L > B e R = B (ou não há remoto): envia.
- R > B e L = B (ou não há local): baixa, com `{ remota: true }`.
- L > B e R > B: conflito. Vence o maior. A versão perdedora é enviada como `conflito-reuniao-<id>-<agora>.json` e gera um `Aviso`.
- Reunião local em `gravando` ou `pausada`: nunca é baixada por cima, e o último segmento dela não é enviado.
- Áudio:
  - envia os segmentos fechados que não estão no Drive, com `versao = fimSeg`;
  - envia o `inicioSeg` e o `fimSeg` de cada segmento em `props` (`inicio`, `fim`);
  - baixa os segmentos remotos ausentes localmente com `gravarSegmentoAudio`, usando esses `props`.
- Exclusões:
  - `excluidos.json` remoto e local são unidos e regravados;
  - um item excluído é apagado nos dois lados e não volta;
  - uma exclusão de `audio` apaga os `audio-<id>-*` remotos e impede baixá-los.
- `grupos.json`: união por id, fica o maior `atualizadoEm`, sem os excluídos. Grava local e remoto se algo mudou.
- `padroes.json`: `{ padroes, modeloTranscricao, modeloRedacao, modeloWhisper, padroesAtualizadosEm }`. Fica o maior `padroesAtualizadosEm`, e as chaves locais são preservadas.

- [ ] **Passo 1: testes que falham:**
  - reunião só local → envia `reuniao-<id>.json` sem `transcricaoParcial`;
  - reunião só remota → aparece no local com o mesmo `atualizadaEm`;
  - mudada só aqui → envia e não baixa;
  - mudada nos dois → fica a mais nova, há um arquivo `conflito-…` e um `Aviso`;
  - primeira sincronização (sem B) com versões diferentes → conflito;
  - local em `gravando` + remota mais nova → o local fica intacto e o último segmento não sobe;
  - dois segmentos fechados sobem; segmentos remotos descem com o `inicioSeg` e o `fimSeg` certos;
  - `excluirReuniao` → o arquivo remoto é apagado e numa segunda sincronização não volta;
  - `excluirAudio` → os áudios remotos são apagados e não descem de novo;
  - grupos dos dois lados são unidos;
  - padrões mais novos do remoto entram, e a `geminiKey` local fica.
- [ ] **Passo 2:** rodar → falham.
- [ ] **Passo 3:** implementar. As funções puras de decisão ficam separadas da execução, para que os testes acima cubram a tabela inteira.
- [ ] **Passo 4:** `npx vitest run` → tudo passa.
- [ ] **Passo 5:** commit `feat: motor de sincronização`.

### Tarefa 5: Agendador e estado da sincronização

**Arquivos:** criar `src/sync/agendador.ts`; teste em `tests/sync/agendador.test.ts`

**Interfaces — produz:**
```ts
export type EstadoSync =
  | { tipo: 'desligada' } | { tipo: 'sincronizando'; texto: string }
  | { tipo: 'ok'; ultima: number } | { tipo: 'pendente' /* sem internet */; ultima?: number }
  | { tipo: 'reentrar' } | { tipo: 'erro'; mensagem: string; ultima?: number };
export function iniciarSincronizacao(deps?: { sessao?; drive?; agora?: () => number; esperaMs?: number /* 5000 */ }): void; // liga gatilhos
export function sincronizarAgora(): Promise<void>;
export function aoMudarEstado(fn: (e: EstadoSync, avisos: Aviso[]) => void): () => void;
export function dispensarAviso(reuniaoId: string): void;
```
- **Gatilhos:**
  - ao iniciar, se `conectado()`;
  - `online`;
  - `visibilitychange` para visível;
  - `aoMudarDados`, com espera de `esperaMs` para juntar várias gravações;
  - o fim da gravação, que já gera `salvarReuniao`.
- `localStorage['sync.ultima']` guarda a hora da última sincronização bem-sucedida.
- Os avisos ficam em `localStorage['sync.avisos']` até serem dispensados.

- [ ] **Passo 1: testes que falham** (motor e sessão falsos, temporizadores falsos):
  - dois disparos seguidos rodam o motor 2 vezes, nunca ao mesmo tempo;
  - cinco `aoMudarDados` em 1 s rodam uma vez só, depois da espera;
  - `ErroAutenticacao` leva ao estado `reentrar`, e `sync.ultima` não muda;
  - `navigator.onLine = false` leva a `pendente`, sem chamar o motor;
  - sucesso leva a `ok` com a hora;
  - os avisos do motor ficam guardados até `dispensarAviso`.
- [ ] **Passos 2–4:** falha → implementar → passa.
- [ ] **Passo 5:** commit `feat: agendamento e estado da sincronização`.

### Tarefa 6: Telas — Configurações e início

**Arquivos:** modificar `src/ui/Config.tsx`, `src/ui/Home.tsx` e `src/main.tsx` (chamar `iniciarSincronizacao()`); testes em `tests/ui/config.test.tsx` e `tests/ui/home.test.tsx`

**Comportamento:**
- **Configurações**, seção **"Sincronização entre aparelhos"**:
  - campo "ID do cliente Google";
  - botão **Entrar com Google**, ou o texto "Conectado" com os botões **Sincronizar agora** e **Sair**;
  - linha "Última sincronização: dd/mm/aaaa hh:mm" ou o estado atual;
  - a dica "As chaves ficam salvas só neste aparelho" continua.
- **Início:** uma linha discreta com o estado, que leva às Configurações:
  - "Sincronizado às hh:mm";
  - "Sincronizando…";
  - "Sem internet — sincroniza depois";
  - "Entre de novo com o Google";
  - "Erro na sincronização".
- **Aviso de conflito no início:** "A reunião "<motivo>" foi alterada nos dois aparelhos; ficou a versão <ficou> (<hora>).", com o botão **Ok**, que chama `dispensarAviso`.
- [ ] **Passo 1: testes que falham:**
  - sem ID do cliente, Entrar fica desabilitado com a dica "Preencha o ID do cliente Google";
  - com o estado `ok`, o início mostra "Sincronizado às";
  - um aviso aparece e some com Ok.
- [ ] **Passos 2–4:** falha → implementar → passa. `npm run build` sem erros.
- [ ] **Passo 5:** commit `feat: telas da sincronização`.

### Tarefa 7: Guia de configuração e publicação

**Arquivos:** modificar `README.md` (seção "Sincronização entre aparelhos": passo a passo do Google Cloud do spec)

- [ ] **Passo 1:** escrever o guia:
  1. criar o projeto;
  2. ativar a Google Drive API;
  3. configurar a tela de consentimento como Externa, em modo de teste, com o e-mail do usuário entre os usuários de teste e o escopo `drive.appdata`;
  4. criar as credenciais OAuth do tipo "Aplicativo da Web", com as origens `https://diegobcleite.github.io` e `http://localhost:5173`;
  5. copiar o ID do cliente para Configurações nos dois aparelhos.
- [ ] **Passo 2:** `npx vitest run` e `npm run build` passam. Fazer push para a `main` e conferir que a publicação no Pages terminou com sucesso.
- [ ] **Passo 3 (com o usuário):** entrar nos dois aparelhos, gravar 1 min no celular, sincronizar e abrir a reunião no computador com o áudio tocando.
