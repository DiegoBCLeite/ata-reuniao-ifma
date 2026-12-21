import type { DadosConselho, EstudanteSemRecurso, Ficha, Rascunho, ResultadoEstudante } from '../domain/types';

/** Até este número de disciplinas reprovadas o estudante segue para a série seguinte (regra do rito do campus). */
export const LIMITE_DEPENDENCIA = 3;

export const ehConselho = (f: Pick<Ficha, 'tipoReuniao'>): boolean => f.tipoReuniao === 'conselho-classe';

export const conselhoVazio = (): DadosConselho => ({ semRecurso: [], resultado: [] });

/** "Física I; Matemática I" ou "Física I, Matemática I" → lista sem itens vazios. */
export function listaDisciplinas(texto: string): string[] {
  return texto.split(/[;,\n]/).map((d) => d.trim()).filter(Boolean);
}

/** Encaminhamento calculado pelo total de disciplinas em que o estudante permanece reprovado. */
export function encaminhamentoPadrao(total: number): string {
  if (total === 0) return 'Aprovado(a) em Conselho de Classe';
  if (total <= LIMITE_DEPENDENCIA) return 'Segue para a série seguinte, cursando as disciplinas reprovadas no próximo ano';
  return 'Retido(a) na mesma série';
}

export function encaminhamentoDe(r: ResultadoEstudante): string {
  return r.encaminhamento?.trim() || encaminhamentoPadrao(listaDisciplinas(r.disciplinas).length);
}

export const SITUACAO_TEXTO = {
  'sem-recurso': 'Sem recurso apresentado',
  'sem-prova-final': 'Sem prova final (reprovado por falta)',
} as const;

/**
 * Motivo proposto para o Conselho de Classe Final Deliberativo (Res. CONEPE/IFMA nº 3/2022: o conselho delibera,
 * em grau de recurso, sobre a aprovação ou reprovação dos estudantes após a recuperação final). O usuário completa turma e curso.
 */
export const MOTIVO_CONSELHO =
  'Reunião do Conselho de Classe Final Deliberativo da turma [turma], do Curso Técnico em [curso] Integrado ao Ensino Médio, ' +
  'para deliberar, em grau de recurso, sobre a aprovação ou a reprovação dos estudantes após a recuperação final, ' +
  'nos termos da Resolução CONEPE/IFMA nº 3/2022.';

/** Pauta-modelo do Conselho de Classe Deliberativo; os itens de recurso são acrescentados pelo usuário. */
export const PAUTA_CONSELHO = [
  'Abertura, verificação do quórum e escolha do(a) secretário(a)',
  'Apresentação dos estudantes reprovados sem recurso ou sem prova final',
  'Análise dos recursos, recurso por recurso e disciplina por disciplina: leitura do recurso, parecer dos professores, manifestações e votação',
  'Resultado final da deliberação por estudante',
  'Disciplinas que os estudantes retidos poderão cursar no próximo ano, se houver',
  'Informes e encerramento',
];

/** Quadros da ata: a correção do usuário prevalece; sem ela, os extraídos da transcrição. */
export function quadrosConselho(f: Ficha, rasc?: Rascunho): DadosConselho | undefined {
  if (!ehConselho(f)) return undefined;
  return f.conselho ?? rasc?.conselho;
}

const SITUACOES: EstudanteSemRecurso['situacao'][] = ['sem-recurso', 'sem-prova-final'];

/** Normaliza os quadros vindos da IA (JSON ou Markdown): tipos, situação válida, sem linhas vazias. */
export function normalizarConselho(bruto: unknown): DadosConselho {
  const o = (bruto ?? {}) as { semRecurso?: unknown; resultado?: unknown };
  const lista = (x: unknown): any[] => (Array.isArray(x) ? x : []);
  const disc = (x: unknown) => (Array.isArray(x) ? x.map(String).join('; ') : String(x ?? '')).trim();
  return limparConselho({
    semRecurso: lista(o.semRecurso).map((s) => ({
      estudante: String(s?.estudante ?? '').trim(),
      situacao: SITUACOES.includes(s?.situacao) ? s.situacao : 'sem-recurso',
      disciplinas: disc(s?.disciplinas),
    })),
    resultado: lista(o.resultado).map((r) => ({
      estudante: String(r?.estudante ?? '').trim(),
      disciplinas: /^nenhuma\.?$/i.test(disc(r?.disciplinas)) ? '' : disc(r?.disciplinas),
    })),
  })!;
}

/** Limpa linhas vazias antes de salvar. */
export function limparConselho(c: DadosConselho | undefined): DadosConselho | undefined {
  if (!c) return undefined;
  return {
    semRecurso: c.semRecurso.filter((s) => s.estudante.trim()),
    resultado: c.resultado.filter((r) => r.estudante.trim()),
  };
}
