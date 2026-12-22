// Confere as falas citadas entre aspas (discurso direto) contra a transcrição.
import type { Transcricao } from '../domain/types';

const MARCA = '[conferir]';
/** Hesitações que a redação pode cortar sem mudar a fala. */
const MULETAS = new Set(['ah', 'ahn', 'eh', 'ehh', 'hum', 'hm', 'ne', 'uh', 'uhum']);
/** Aspas com menos palavras que isto são termos ou títulos, não falas. */
const MIN_PALAVRAS = 4;
const CITACAO = /“([^”]+)”|"([^"\n]+)"|«([^»]+)»/g;

/** Palavras sem acento, caixa, pontuação, hesitações nem repetição imediata. */
function palavras(s: string): string[] {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter((p) => p && !MULETAS.has(p)).filter((p, i, l) => p !== l[i - 1]);
}
const texto = (s: string) => ` ${palavras(s).join(' ')} `;

/** Os trechos da citação (separados por "[…]" ou outro colchete) aparecem em `base`, nesta ordem? */
function contem(base: string, trechos: string[]): boolean {
  let pos = 0;
  return trechos.every((t) => {
    const i = base.indexOf(t, pos);
    pos = i + t.length - 1; // o espaço final serve de início para o próximo
    return i >= 0;
  });
}

const PARTICULAS = new Set(['das', 'dos', 'del']);
const partesDoNome = (nome: string) => palavras(nome).filter((p) => p.length > 2 && !PARTICULAS.has(p));

/**
 * Acrescenta [conferir] depois da citação que não está na transcrição com essas palavras, ou que está na voz de
 * uma pessoa enquanto a frase cita só outra.
 */
export function conferirCitacoes(discussao: string, t: Transcricao): string {
  const ordenados = [...t.segmentos].sort((a, b) => a.inicio - b.inicio);
  const tudo = texto(ordenados.map((s) => s.texto).join(' '));
  const vozes = t.falantes.map((f) => ({
    nome: partesDoNome(f.nomeConfirmado ?? f.nomeSugerido ?? ''),
    fala: texto(ordenados.filter((s) => s.falanteId === f.id).map((s) => s.texto).join(' ')),
  }));
  let anterior = 0;
  return discussao.replace(CITACAO, (inteira, a, b, c, posicao: number) => {
    const inicio = Math.max(anterior, discussao.lastIndexOf('\n', posicao) + 1);
    const fim = posicao + inteira.length;
    anterior = fim;
    const depois = discussao.slice(fim);
    const trechos = String(a ?? b ?? c).split(/\[[^\]]*\]|\(\.\.\.\)/).map(texto).filter((x) => x.trim());
    const total = trechos.reduce((n, x) => n + x.trim().split(' ').length, 0);
    if (total < MIN_PALAVRAS || /^[\s,.;]*\[conferir\]/.test(depois)) return inteira;

    const donos = vozes.filter((v) => contem(v.fala, trechos));
    if (donos.length === 0) return contem(tudo, trechos) ? inteira : `${inteira} ${MARCA}`;
    // quem a frase apresenta: do fim da citação anterior até o fim desta frase ("…", disse Fulano.)
    const frase = texto(discussao.slice(inicio, posicao) + ' ' + depois.split(/[.\n“"«]/, 1)[0]);
    const citada = (v: { nome: string[] }) => v.nome.some((p) => frase.includes(` ${p} `));
    const deOutra = !donos.some((v) => v.nome.length === 0 || citada(v)) && vozes.some((v) => v.nome.length > 0 && citada(v));
    return deOutra ? `${inteira} ${MARCA}` : inteira;
  });
}
