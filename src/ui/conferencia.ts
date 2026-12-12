import type { Ausente, Pessoa, Transcricao } from '../domain/types';

/**
 * Convenção: "Ignorar ruído" é representado por `nomeConfirmado === ''` (string vazia).
 * Um falante ignorado conta como resolvido (não bloqueia "Gerar ata"), mas seus
 * segmentos NÃO entram em `presentes` e não impedem a ausência de um convocado.
 * `nomeConfirmado === undefined` significa "ainda sem decisão".
 */
export const IGNORADO = '';

/** Chave de comparação de nomes: sem diferença de maiúsculas nem de espaços extras. */
const chave = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase();
const mesmoNome = (a: string, b: string) => chave(a) === chave(b);

/** Confirma o nome de um falante inteiro; `null` = ignorar ruído. */
export function aplicarNome(t: Transcricao, falanteId: string, nome: string | null): Transcricao {
  const valor = nome === null ? IGNORADO : nome.trim();
  return { ...t, falantes: t.falantes.map((f) => (f.id === falanteId ? { ...f, nomeConfirmado: valor } : f)) };
}

/** Reatribui só um segmento a `nome` (`null` = ignorar), criando o falante se ainda não existir. */
export function reatribuirSegmento(t: Transcricao, segmentoId: string, nome: string | null): Transcricao {
  const valor = nome === null ? IGNORADO : nome.trim();
  let falantes = t.falantes;
  let alvo = falantes.find((f) => f.nomeConfirmado !== undefined && mesmoNome(f.nomeConfirmado, valor));
  if (!alvo) {
    let n = falantes.length + 1;
    while (falantes.some((f) => f.id === `F${n}`)) n++;
    alvo = { id: `F${n}`, confianca: 'alta', nomeConfirmado: valor };
    falantes = [...falantes, alvo];
  }
  const segmentos = t.segmentos.map((s) => (s.id === segmentoId ? { ...s, falanteId: alvo!.id } : s));
  // falantes sem nenhum segmento e sem decisão deixam de existir (não bloqueiam a geração da ata)
  const usados = new Set(segmentos.map((s) => s.falanteId));
  falantes = falantes.filter((f) => usados.has(f.id) || f.nomeConfirmado !== undefined);
  return { ...t, segmentos, falantes };
}

/** Nomes (únicos) com ao menos um segmento confirmado e não ignorado. */
function nomesComFala(t: Transcricao): string[] {
  const nomePorId = new Map(t.falantes.map((f) => [f.id, f.nomeConfirmado]));
  const nomes: string[] = [];
  for (const s of t.segmentos) {
    const n = nomePorId.get(s.falanteId);
    if (n && !nomes.some((x) => mesmoNome(x, n))) nomes.push(n);
  }
  return nomes;
}

/** Convocados que falaram (com função/identificador) na ordem da convocação, depois "outras pessoas". */
export function calcularPresentes(t: Transcricao, convocados: Pessoa[]): Pessoa[] {
  const nomes = nomesComFala(t);
  const deConvocados = convocados.filter((c) => nomes.some((n) => mesmoNome(n, c.nome)));
  const outros = nomes
    .filter((n) => !convocados.some((c) => mesmoNome(c.nome, n)))
    .map((nome): Pessoa => ({ nome, funcao: '' }));
  return [...deConvocados, ...outros];
}

/** Convocados sem nenhum segmento confirmado. */
export function sugerirAusentes(t: Transcricao, convocados: Pessoa[]): Ausente[] {
  const nomes = nomesComFala(t);
  return convocados.filter((c) => !nomes.some((n) => mesmoNome(n, c.nome))).map((pessoa) => ({ pessoa, motivo: 'Ausente' }));
}

/** Todo falante tem nome confirmado ou foi ignorado. */
export function podeGerarAta(t: Transcricao): boolean {
  return t.falantes.length > 0 && t.falantes.every((f) => f.nomeConfirmado !== undefined);
}
