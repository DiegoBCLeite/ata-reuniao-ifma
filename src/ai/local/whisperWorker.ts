/// <reference lib="webworker" />
// Thread separada que roda o Whisper (transformers.js) na placa de vídeo. Carregada só quando
// a opção "Neste computador" é usada; a biblioteca vem junto deste arquivo, sob demanda.
import { pipeline } from '@huggingface/transformers';
import { MODELOS } from './modelos';
import type { ModeloLocal } from '../../domain/types';

type Entrada = { tipo: 'transcrever'; id: number; modelo: ModeloLocal; audio: Float32Array };
type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ chunks?: { timestamp: [number, number | null]; text: string }[]; text?: string }>;

const carregados = new Map<ModeloLocal, Promise<Asr>>();

function carregar(modelo: ModeloLocal): Promise<Asr> {
  let p = carregados.get(modelo);
  if (!p) {
    const m = MODELOS[modelo];
    const arquivos = new Map<string, [number, number]>();
    p = pipeline('automatic-speech-recognition', m.id, {
      device: 'webgpu',
      dtype: m.dtype as never,
      progress_callback: (info: { status?: string; file?: string; loaded?: number; total?: number }) => {
        if (info.status !== 'progress' || !info.total || !info.file) return;
        arquivos.set(info.file, [info.loaded ?? 0, info.total]);
        let l = 0, t = 0;
        for (const [a, b] of arquivos.values()) { l += a; t += b; }
        self.postMessage({ tipo: 'download', mb: l / 1e6, totalMb: t / 1e6 });
      },
    }) as unknown as Promise<Asr>;
    carregados.set(modelo, p);
    p.catch(() => carregados.delete(modelo));
  }
  return p;
}

self.onmessage = async (e: MessageEvent<Entrada>) => {
  const { id, modelo, audio } = e.data;
  try {
    const asr = await carregar(modelo);
    const saida = await asr(audio, {
      language: 'portuguese', task: 'transcribe',
      chunk_length_s: 30, stride_length_s: 5, return_timestamps: true,
    });
    const chunks = saida.chunks ?? (saida.text ? [{ timestamp: [0, null] as [number, null], text: saida.text }] : []);
    self.postMessage({ tipo: 'resultado', id, chunks });
  } catch (erro) {
    self.postMessage({ tipo: 'erro', id, mensagem: String((erro as Error)?.message ?? erro) });
  }
};
