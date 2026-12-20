import type { Reuniao, Rascunho, Pessoa } from '../domain/types';
import { dataPorExtenso, horaPorExtenso } from '../domain/extenso';
import { SITUACAO_TEXTO, ehConselho, encaminhamentoDe, listaDisciplinas } from './conselho';

/** Blocos intermediários: o mesmo conteúdo é renderizado em HTML e em texto. */
type Trecho = { negrito?: boolean; texto: string };
type Bloco =
  | { tipo: 'linha'; trechos: Trecho[]; centro?: boolean; justificado?: boolean }
  | { tipo: 'tabela'; cabecalho: string[]; linhas: string[][] };

const ROMANOS: Array<[number, string]> = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

export function romano(n: number): string {
  let resto = n;
  let saida = '';
  for (const [valor, letra] of ROMANOS) {
    while (resto >= valor) { saida += letra; resto -= valor; }
  }
  return saida;
}

/** "I – a; II – b." */
function listaRomana(itens: string[]): string {
  return itens.map((item, i) => `${romano(i + 1)} – ${item.trim().replace(/[;.]+$/, '')}`).join('; ') + '.';
}

function dataBr(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

function pessoaComFuncao(p: Pessoa): string {
  return p.funcao ? `${p.nome} – ${p.funcao}` : p.nome;
}

const INSTITUICAO = 'Instituto Federal de Educação, Ciência e Tecnologia do Maranhão (IFMA), Campus São João dos Patos';

/** Frase de abertura gerada a partir da ficha: muda junto com a data e o horário inicial. */
export function aberturaAta(f: Reuniao['ficha']): string {
  const data = f.data ? dataPorExtenso(f.data) : 'aos [conferir]';
  const hora = f.horaInicio ? horaPorExtenso(f.horaInicio) : '[conferir]';
  const onde = f.modalidade === 'webconferencia' ? `por webconferência, no âmbito do ${INSTITUICAO}` : `no ${INSTITUICAO}`;
  const frase = `${data}, às ${hora}, ${onde}, reuniram-se os participantes listados nesta ata para tratar da pauta.`;
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

/**
 * Tira do início da discussão uma abertura com data/hora escrita pela IA (rascunhos antigos ou
 * modelo que não seguiu a instrução), para não duplicar a abertura gerada pelo sistema.
 */
function semAberturaDaIA(paragrafo: string): string {
  return paragrafo.replace(/^\s*Aos?\s[^.]*?\bdo ano de\b[^.]*?\b(?:reuniram-se|realizou-se)\b[^.]*\.\s*/i, '');
}

/** "Fulano, Função": partes vazias ficam de fora. */
function nomeEFuncao(p: Pessoa): string {
  return [p.nome, p.funcao].map((s) => s?.trim()).filter(Boolean).join(', ');
}

function numero(i: number): string {
  return String(i + 1).padStart(2, '0');
}

function blocos(r: Reuniao, rasc: Rascunho): Bloco[] {
  const f = r.ficha;
  const out: Bloco[] = [];
  const linha = (trechos: Trecho[], opc: { centro?: boolean; justificado?: boolean } = {}) =>
    out.push({ tipo: 'linha', trechos, ...opc });
  const titulo = (t: string) => linha([{ negrito: true, texto: t }]);

  linha([{ negrito: true, texto: 'CAMPUS SÃO JOÃO DOS PATOS' }], { centro: true });
  linha([{ negrito: true, texto: `${f.setor} - Campus São João dos Patos - ${f.sigla}` }], { centro: true });
  linha([{ negrito: true, texto: f.identificacao.tipo === 'ata' ? `Ata N° ${f.identificacao.numero}` : `Documento ${f.identificacao.numero}` }], { centro: true });

  const presencial = f.modalidade === 'presencial';
  linha([{ negrito: true, texto: 'DADOS DA REUNIÃO:' }, { texto: f.link && !presencial ? ` ${f.link}` : '' }]);
  linha([{ negrito: true, texto: 'TIPO:' }, { texto: ` ${presencial ? '( X )' : '(   )'} PRESENCIAL ${presencial ? '(   )' : '( X )'} WEBCONFERÊNCIA` }]);
  linha([{ negrito: true, texto: 'LOCAL:' }, { texto: ` ${f.local}` }]);
  linha([
    { negrito: true, texto: 'DATA:' }, { texto: ` ${dataBr(f.data)} ` },
    { negrito: true, texto: 'HORÁRIO INICIAL:' }, { texto: ` ${f.horaInicio ?? '[conferir]'} ` },
    { negrito: true, texto: 'HORÁRIO FINAL:' }, { texto: ` ${f.horaFim ?? '[conferir]'}` },
  ]);
  linha([{ negrito: true, texto: 'MOTIVO DA REUNIÃO:' }, { texto: ` ${f.motivo}` }]);
  linha([{ negrito: true, texto: 'Presidente:' }, { texto: ` ${pessoaComFuncao(f.presidente)}` }]);
  linha([{ negrito: true, texto: 'Secretário(a):' }, { texto: ` ${pessoaComFuncao(f.secretario)}` }]);

  let n = 1;
  titulo(`${n++}) PARTICIPANTES`);
  const comId = r.presentes.some(p => p.identificador);
  out.push({
    tipo: 'tabela',
    cabecalho: ['Nº', 'Nome', 'Função', ...(comId ? ['SIAPE/Matrícula'] : [])],
    linhas: r.presentes.map((p, i) => [numero(i), p.nome, p.funcao, ...(comId ? [p.identificador ?? ''] : [])]),
  });

  if (f.opcoes.incluirAusencias) {
    titulo(`${n++}) REGISTRO DE AUSÊNCIA`);
    if (r.ausentes.length === 0) linha([{ texto: 'Não se aplica' }]);
    else out.push({
      tipo: 'tabela',
      cabecalho: ['Nº', 'Nome', 'Motivo'],
      linhas: r.ausentes.map((a, i) => [numero(i), a.pessoa.nome, a.motivo]),
    });
  }

  titulo(`${n++}) PAUTA`);
  linha([{ texto: listaRomana(f.pauta) }], { justificado: true });

  const conselho = ehConselho(f) ? f.conselho : undefined;
  const semRecurso = conselho?.semRecurso.filter((s) => s.estudante.trim()) ?? [];
  if (semRecurso.length) {
    titulo(`${n++}) ESTUDANTES SEM RECURSO OU SEM PROVA FINAL`);
    out.push({
      tipo: 'tabela',
      cabecalho: ['Nº', 'Estudante', 'Situação', 'Disciplinas'],
      linhas: semRecurso.map((s, i) => [numero(i), s.estudante, SITUACAO_TEXTO[s.situacao], listaDisciplinas(s.disciplinas).join('; ')]),
    });
  }

  const paragrafos = rasc.discussao.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
  // a abertura entra no mesmo parágrafo que o início da discussão, como nas atas reais
  const primeiro = paragrafos.length ? semAberturaDaIA(paragrafos[0]) : '';
  paragrafos.splice(0, paragrafos.length ? 1 : 0, [aberturaAta(f), primeiro].filter(Boolean).join(' '));
  if (f.opcoes.discussaoEncaminhamentosJuntos) {
    titulo(`${n++}) DISCUSSÃO E ENCAMINHAMENTOS`);
    paragrafos.forEach(p => linha([{ texto: p }], { justificado: true }));
    if (rasc.encaminhamentos.length) linha([{ texto: listaRomana(rasc.encaminhamentos) }], { justificado: true });
  } else {
    titulo(`${n++}) DISCUSSÃO`);
    paragrafos.forEach(p => linha([{ texto: p }], { justificado: true }));
    titulo(`${n++}) ENCAMINHAMENTOS`);
    if (rasc.encaminhamentos.length) linha([{ texto: listaRomana(rasc.encaminhamentos) }], { justificado: true });
  }

  const resultado = conselho?.resultado.filter((r) => r.estudante.trim()) ?? [];
  if (resultado.length) {
    titulo(`${n++}) RESULTADO FINAL DA DELIBERAÇÃO`);
    out.push({
      tipo: 'tabela',
      cabecalho: ['Nº', 'Estudante', 'Disciplinas reprovadas', 'Total', 'Encaminhamento'],
      linhas: resultado.map((r, i) => {
        const d = listaDisciplinas(r.disciplinas);
        return [numero(i), r.estudante, d.length ? d.join('; ') : 'Nenhuma', String(d.length), encaminhamentoDe(r)];
      }),
    });
  }

  const hora = f.horaFim ? horaPorExtenso(f.horaFim) : '[conferir]';
  const secretario = nomeEFuncao(f.secretario);
  linha([{ texto: `Nada mais havendo a tratar, a reunião foi encerrada às ${hora}, e eu${secretario ? `, ${secretario},` : ''} lavrei a presente ata, que, após lida e aprovada, será assinada por mim e pelos demais participantes.` }], { justificado: true });
  linha([{ texto: '(assinado eletronicamente)' }], { centro: true });
  return out;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Escapa e preserva espaços seguidos (o "(   )" da modalidade não pode colapsar no HTML). */
function escTexto(s: string): string {
  return esc(s).replace(/ {2,}/g, (m) => '&nbsp;'.repeat(m.length));
}

const CELULA = 'border:1px solid #000;padding:4px;';

function tabelaHtml(cabecalho: string[], linhas: string[][]): string {
  const ths = cabecalho.map(c => `<th style="${CELULA}text-align:left;">${esc(c)}</th>`).join('');
  const trs = linhas.map(l => `<tr>${l.map(c => `<td style="${CELULA}">${esc(c)}</td>`).join('')}</tr>`).join('');
  return `<table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse;width:100%;"><tr>${ths}</tr>${trs}</table>`;
}

export function montarAtaHtml(r: Reuniao, rasc: Rascunho): string {
  return blocos(r, rasc).map(b => {
    if (b.tipo === 'tabela') return tabelaHtml(b.cabecalho, b.linhas);
    const alinh = b.centro ? 'text-align:center;' : b.justificado ? 'text-align:justify;' : '';
    const interno = b.trechos.map(t => (t.negrito ? `<b>${escTexto(t.texto)}</b>` : escTexto(t.texto))).join('');
    return `<p style="${alinh}">${interno}</p>`;
  }).join('\n');
}

export function montarAtaTexto(r: Reuniao, rasc: Rascunho): string {
  return blocos(r, rasc).map(b => {
    if (b.tipo === 'tabela') return [b.cabecalho, ...b.linhas].map(l => l.join(' | ')).join('\n');
    return b.trechos.map(t => t.texto).join('');
  }).join('\n\n');
}
