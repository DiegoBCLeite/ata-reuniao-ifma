import { ErroHttp, fetchComRetry, type OpcoesRetry } from './http';

const BASE = 'https://generativelanguage.googleapis.com';

export type OpcoesUpload = {
  /** Espera injetável (testes). */
  esperar?: (ms: number) => Promise<void>;
  /** Intervalo entre consultas de estado (padrão 2000 ms). */
  intervaloMs?: number;
  /** Tempo máximo aguardando o processamento (padrão 5 min). */
  limiteMs?: number;
  /** Cancela o envio. */
  sinal?: AbortSignal;
};

const esperarPadrao = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function mensagemDeErro(r: Response): Promise<string> {
  try {
    const j = await r.json();
    const m = j?.error?.message;
    if (typeof m === 'string' && m) return m;
  } catch {
    /* corpo não é JSON */
  }
  return '';
}

async function erroHttp(contexto: string, r: Response): Promise<Error> {
  const detalhe = await mensagemDeErro(r);
  return new ErroHttp('Gemini', r.status, `${contexto} (erro ${r.status})${detalhe ? `: ${detalhe}` : ''}`);
}

type ArquivoApi = { name: string; uri: string; state?: string };

export async function enviarArquivoGemini(
  blob: Blob,
  mime: string,
  key: string,
  opts: OpcoesUpload = {},
): Promise<{ uri: string; name: string }> {
  const esperar = opts.esperar ?? esperarPadrao;
  const intervalo = opts.intervaloMs ?? 2000;
  const limite = opts.limiteMs ?? 5 * 60 * 1000;

  const inicio = await fetchComRetry(`${BASE}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': key,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(blob.size),
      'X-Goog-Upload-Header-Content-Type': mime,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: 'reuniao' } }),
  }, { sinal: opts.sinal });
  if (!inicio.ok) throw await erroHttp('Falha ao iniciar o envio do áudio ao Gemini', inicio);
  const urlUpload = inicio.headers.get('x-goog-upload-url');
  if (!urlUpload) throw new Error('O Gemini não devolveu o endereço de envio do áudio.');

  const envio = await fetchComRetry(urlUpload, {
    method: 'POST',
    headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    body: blob,
  }, { sinal: opts.sinal });
  if (!envio.ok) throw await erroHttp('Falha ao enviar o áudio ao Gemini', envio);
  let arquivo = ((await envio.json()) as { file: ArquivoApi }).file;

  let aguardado = 0;
  while (arquivo.state === 'PROCESSING') {
    if (aguardado >= limite) throw new Error('O Gemini demorou demais para processar o áudio.');
    await esperar(intervalo);
    aguardado += intervalo;
    const r = await fetchComRetry(`${BASE}/v1beta/${arquivo.name}`, { headers: { 'x-goog-api-key': key } }, { sinal: opts.sinal });
    if (!r.ok) throw await erroHttp('Falha ao consultar o processamento do áudio', r);
    arquivo = (await r.json()) as ArquivoApi;
  }
  if (arquivo.state === 'FAILED') throw new Error('O Gemini não conseguiu processar o áudio.');
  return { uri: arquivo.uri, name: arquivo.name };
}

/** Interactions API (usada pelo modelo de transcrição `gemini-transcribe-1`). */
export async function criarInteracao(corpo: unknown, key: string, opts?: OpcoesRetry): Promise<unknown> {
  const r = await fetchComRetry(`${BASE}/v1beta/interactions`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  }, opts);
  if (!r.ok) throw await erroHttp('Falha na transcrição pelo Gemini', r);
  return r.json();
}

export async function gerarConteudo(modelo: string, corpo: unknown, key: string, opts?: OpcoesRetry): Promise<unknown> {
  const r = await fetchComRetry(`${BASE}/v1beta/models/${modelo}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  }, opts);
  if (!r.ok) throw await erroHttp('Falha na chamada ao Gemini', r);
  return r.json();
}
