import { normalizar } from './redigir';
import type { NaoRegistrada, Rascunho } from '../domain/types';

export type Verificacao =
  | { tipo: 'discussao_nao_contem'; texto: string }
  | { tipo: 'discussao_contem'; texto: string }
  | { tipo: 'encaminhamentos_contem'; texto: string }
  | { tipo: 'nao_registrada_cobre'; motivo: NaoRegistrada['motivo']; trechoContem: string };

export type Resultado = { verificacao: Verificacao; aprovado: boolean };

const tem = (haystack: string, agulha: string) => normalizar(haystack).includes(normalizar(agulha));

/** Aplica as verificações de uma fixture a um rascunho (comparação sem acentos/maiúsculas). */
export function avaliarVerificacoes(r: Rascunho, verificacoes: Verificacao[]): Resultado[] {
  return verificacoes.map((v) => {
    let aprovado: boolean;
    switch (v.tipo) {
      case 'discussao_nao_contem':
        aprovado = !tem(r.discussao, v.texto);
        break;
      case 'discussao_contem':
        aprovado = tem(r.discussao, v.texto);
        break;
      case 'encaminhamentos_contem':
        aprovado = r.encaminhamentos.some((e) => tem(e, v.texto));
        break;
      case 'nao_registrada_cobre':
        aprovado = r.naoRegistradas.some((n) => n.motivo === v.motivo && tem(n.trechoOriginal, v.trechoContem));
        break;
    }
    return { verificacao: v, aprovado };
  });
}
