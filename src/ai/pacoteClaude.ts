import { conferirCitacoes } from './citacoes';
import { instrucoesRedacao, formatarTranscricao, semFalantes } from './prompts';
import { marcarConferir } from './redigir';
import type { DadosConselho, NaoRegistrada, Rascunho, Reuniao, Transcricao } from '../domain/types';
import { ehConselho, normalizarConselho } from '../ata/conselho';

export class ErroFormato extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroFormato';
  }
}

const MOTIVOS: NaoRegistrada['motivo'][] = ['pedido_nao_registrar', 'fora_da_pauta', 'fora_da_pauta_duvida'];
const SECOES = ['DISCUSSÃO', 'ENCAMINHAMENTOS', 'FALAS NÃO REGISTRADAS'] as const;
/** Seções extras, só no Conselho de Classe (opcionais na leitura). */
const SECOES_CONSELHO = ['ESTUDANTES SEM RECURSO', 'RESULTADO FINAL'] as const;
const TODAS = [...SECOES, ...SECOES_CONSELHO] as const;
type Secao = (typeof TODAS)[number];
const SEM_NOME = '(falante não identificado)';

const FORMATO_CONSELHO = `
Como esta reunião é um Conselho de Classe, acrescente ao final, nesta ordem, as duas seções de quadros (extraídas da transcrição, como descrito em CONSELHO DE CLASSE DELIBERATIVO):

## ESTUDANTES SEM RECURSO
- Nome do estudante | sem-recurso ou sem-prova-final | Disciplina A; Disciplina B
(escreva "Nenhum" se não houver)

## RESULTADO FINAL
- Nome do estudante | disciplinas em que permanece reprovado, separadas por ponto e vírgula, ou "nenhuma"
(escreva "Nenhum" se não houver)
`;

function lerQuadros(sem?: string, res?: string): DadosConselho | undefined {
  if (sem === undefined && res === undefined) return undefined;
  const partes = (l: string) => l.split('|').map((p) => p.trim());
  const linhas = (c?: string) => (c === undefined || ehNenhum(c) ? [] : itens(c));
  return normalizarConselho({
    semRecurso: linhas(sem).map((l) => {
      const [estudante, situacao = '', ...d] = partes(l);
      const cod = situacao.toLowerCase().replace(/\s+/g, '-').replace(/_/g, '-');
      return { estudante, situacao: cod.includes('prova') ? 'sem-prova-final' : 'sem-recurso', disciplinas: d.join('; ') };
    }),
    resultado: linhas(res).map((l) => {
      const [estudante, ...d] = partes(l);
      return { estudante, disciplinas: d.join('; ') };
    }),
  });
}

export function montarPacoteClaude(r: Reuniao): string {
  if (!r.transcricao) throw new Error('A reunião ainda não tem a transcrição.');
  const t: Transcricao = {
    ...r.transcricao,
    falantes: r.transcricao.falantes.map((f) =>
      f.id === '?' && !f.nomeConfirmado && !f.nomeSugerido ? { ...f, nomeConfirmado: SEM_NOME } : f),
  };
  const semNomes = semFalantes(r.transcricao);
  return `${instrucoesRedacao(r.ficha)}

ATENÇÃO: nesta conversa, ignore a seção "SAÍDA (JSON)" acima e responda no formato Markdown descrito em "FORMATO DA RESPOSTA" abaixo, em vez de JSON.

IDENTIFICAÇÃO DOS FALANTES
${semNomes ? `A transcrição abaixo não identifica quem fala (aparece "${SEM_NOME}"). Infira o falante pelo contexto: apresentações, passagem de palavra pelo nome, funções e a lista de presentes; escreva [conferir] logo após o nome de cada pessoa a quem você atribuiu uma fala por dedução. Se não tiver certeza de quem falou, use uma forma genérica como "um docente" ou "um participante"; não adivinhe.
Presentes (marcados pelo usuário): ${r.presentes.length ? r.presentes.map((p) => `${p.nome} – ${p.funcao}`).join('; ') : '(não informados)'}`
    : 'A transcrição abaixo já traz, em cada linha, o nome de quem fala: atribua cada fala exatamente a esse nome.'}

FORMATO DA RESPOSTA
Responda com Markdown contendo exatamente estas três seções${ehConselho(r.ficha) ? " (mais as duas de quadros descritas no final)" : ""}, nesta ordem, sem texto antes ou depois:

## DISCUSSÃO
(parágrafos da discussão, separados por linha em branco)

## ENCAMINHAMENTOS
- (uma decisão ou providência por item, em uma frase; escreva "Nenhum" se não houver)

## FALAS NÃO REGISTRADAS
- [mm:ss–mm:ss] Nome | motivo | resumo | "trecho"
(um item por trecho filtrado; escreva "Nenhuma" se não houver)
${ehConselho(r.ficha) ? FORMATO_CONSELHO : ''}
Em cada item de FALAS NÃO REGISTRADAS:
- [mm:ss–mm:ss] são o início e o fim do trecho, copiados dos rótulos de tempo da transcrição (use hh:mm:ss a partir de uma hora);
- Nome é quem falou (ou "um docente"/"um participante");
- motivo é exatamente um destes: pedido_nao_registrar, fora_da_pauta ou fora_da_pauta_duvida;
- resumo é uma frase neutra que descreva o assunto sem reproduzi-lo em detalhe;
- "trecho" é a cópia LITERAL das palavras da transcrição, entre aspas, sem os rótulos de tempo e de nome.

TRANSCRIÇÃO DA REUNIÃO

${formatarTranscricao(t, false)}
`;
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Linha que é só o nome de uma seção. Aceita '## DISCUSSÃO' e também o que sobra quando a resposta
 * é copiada já formatada do Claude.ai: sem '##', em negrito, com dois-pontos, numerada ou sem acento.
 */
function tituloDeSecao(linha: string): Secao | undefined {
  const limpo = linha.trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(/[*_]/g, '')
    .replace(/^(\d+|[ivx]+)\s*[).:–—-]\s*/i, '')
    .replace(/[\s:#]+$/, '')
    .trim();
  const chave = semAcento(limpo).toUpperCase();
  return TODAS.find((s) => semAcento(s) === chave);
}

function dividirSecoes(txt: string): Record<Secao, string | undefined> {
  const out: Record<string, string | undefined> = {};
  let atual: string | undefined;
  let linhas: string[] = [];
  const fechar = () => { if (atual) out[atual] = linhas.join('\n').trim(); };
  for (const linha of txt.replace(/\r\n?/g, '\n').split('\n')) {
    const nome = tituloDeSecao(linha);
    if (nome) {
      fechar();
      atual = nome;
      linhas = [];
    } else if (atual) {
      linhas.push(linha);
    }
  }
  fechar();
  return out;
}

function ehNenhum(s: string): boolean {
  return /^(nenhum[ao]?|n\/a|-|—)\.?$/i.test(s.replace(/^[-*]\s*/, '').trim());
}

function itens(corpo: string): string[] {
  return corpo.split('\n').map((l) => l.trim()).filter(Boolean)
    .map((l) => l.replace(/^[-*•]\s*/, '').trim()).filter((l) => l && !ehNenhum(l));
}

function paraSegundos(s: string): number {
  const p = s.split(':').map(Number);
  return p.reduce((acc, n) => acc * 60 + n, 0);
}

const TEMPO = String.raw`\d{1,2}(?::\d{2}){1,2}`;
const ITEM = new RegExp(String.raw`^\[\s*(${TEMPO})\s*[–—-]\s*(${TEMPO})\s*\]\s*(.*)$`);

function capitalizar(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function lerNaoRegistrada(linha: string): NaoRegistrada {
  const m = linha.match(ITEM);
  const partes = m ? m[3].split('|').map((p) => p.trim()) : [];
  if (!m || partes.length < 4) {
    throw new ErroFormato(`Não consegui entender este item de "FALAS NÃO REGISTRADAS": "${linha}". Use o formato - [mm:ss–mm:ss] Nome | motivo | resumo | "trecho".`);
  }
  const [falante, motivo, resumo, ...resto] = partes;
  const trecho = resto.join(' | ').replace(/^["“”«]+|["“”»]+$/g, '').trim();
  const cod = motivo.toLowerCase().replace(/[\s`]+/g, '').replace(/-/g, '_');
  return {
    inicio: paraSegundos(m[1]),
    fim: paraSegundos(m[2]),
    falante: capitalizar(falante),
    motivo: (MOTIVOS as string[]).includes(cod) ? (cod as NaoRegistrada['motivo']) : 'fora_da_pauta_duvida',
    resumo,
    trechoOriginal: trecho,
  };
}

/** Interpreta a resposta em Markdown do Claude. Com a transcrição, marca "[conferir]" onde o trecho não confere. */
export function interpretarRespostaClaude(txt: string, transcricao?: Transcricao): Rascunho {
  const s = dividirSecoes(txt);
  for (const nome of SECOES) {
    if (s[nome] === undefined) throw new ErroFormato(`A resposta não tem a seção "## ${nome}". Copie a resposta inteira do assistente.`);
  }
  const corpoNr = s['FALAS NÃO REGISTRADAS']!;
  const nr = ehNenhum(corpoNr) ? [] : itens(corpoNr).map(lerNaoRegistrada);
  const rascunho: Rascunho = {
    discussao: transcricao ? conferirCitacoes(s['DISCUSSÃO']!, transcricao) : s['DISCUSSÃO']!,
    encaminhamentos: itens(s['ENCAMINHAMENTOS']!),
    naoRegistradas: transcricao ? marcarConferir(nr, transcricao) : nr,
  };
  const conselho = lerQuadros(s['ESTUDANTES SEM RECURSO'], s['RESULTADO FINAL']);
  if (conselho) rascunho.conselho = conselho;
  return rascunho;
}
