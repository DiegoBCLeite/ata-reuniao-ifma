import type { ModeloLocal } from '../../domain/types';

const ID = 'onnx-community/whisper-large-v3-turbo';
const url = (arquivo: string) => `https://huggingface.co/${ID}/resolve/main/onnx/${arquivo}.onnx`;

/** Modelos do Whisper que rodam no navegador. `arquivos` são as URLs que a biblioteca guarda no cache. */
export const MODELOS: Record<ModeloLocal, { nome: string; id: string; dtype: Record<string, string>; tamanho: string; arquivos: string[] }> = {
  'turbo-leve': {
    nome: 'Turbo leve', id: ID, tamanho: 'cerca de 560 MB',
    dtype: { encoder_model: 'q4f16', decoder_model_merged: 'q4f16' },
    arquivos: [url('encoder_model_q4f16'), url('decoder_model_merged_q4f16')],
  },
  turbo: {
    nome: 'Turbo', id: ID, tamanho: 'cerca de 1,6 GB',
    dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' },
    arquivos: [url('encoder_model_fp16'), url('decoder_model_merged_q4')],
  },
};
