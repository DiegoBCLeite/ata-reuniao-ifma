import type { DadosConselho, Ficha, ResultadoEstudante } from '../domain/types';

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

/** Pauta-modelo do Conselho de Classe Deliberativo; os itens de recurso são acrescentados pelo usuário. */
export const PAUTA_CONSELHO = [
  'Abertura, verificação do quórum e escolha do(a) secretário(a)',
  'Apresentação dos estudantes reprovados sem recurso ou sem prova final',
  'Recurso nº 01 – [estudante] – [disciplinas]',
  'Resultado final da deliberação por estudante',
  'Disciplinas que os estudantes retidos poderão cursar no próximo ano, se houver',
  'Informes e encerramento',
];

/** Limpa linhas vazias antes de salvar. */
export function limparConselho(c: DadosConselho | undefined): DadosConselho | undefined {
  if (!c) return undefined;
  return {
    semRecurso: c.semRecurso.filter((s) => s.estudante.trim()),
    resultado: c.resultado.filter((r) => r.estudante.trim()),
  };
}
