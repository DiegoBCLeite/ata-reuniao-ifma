import type { Reuniao, Rascunho, Pessoa } from '../domain/types';
import { horaPorExtenso } from '../domain/extenso';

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

  const paragrafos = rasc.discussao.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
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

  const hora = f.horaFim ? horaPorExtenso(f.horaFim) : '[conferir]';
  linha([{ texto: `Nada mais havendo a tratar, a reunião foi encerrada às ${hora}, e eu, ${f.secretario.nome}, ${f.secretario.funcao}, lavrei a presente ata, que, após lida e aprovada, será assinada por mim e pelos demais participantes.` }], { justificado: true });
  linha([{ texto: '(assinado eletronicamente)' }], { centro: true });
  return out;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
    const interno = b.trechos.map(t => (t.negrito ? `<b>${esc(t.texto)}</b>` : esc(t.texto))).join('');
    return `<p style="${alinh}">${interno}</p>`;
  }).join('\n');
}

export function montarAtaTexto(r: Reuniao, rasc: Rascunho): string {
  return blocos(r, rasc).map(b => {
    if (b.tipo === 'tabela') return [b.cabecalho, ...b.linhas].map(l => l.join(' | ')).join('\n');
    return b.trechos.map(t => t.texto).join('');
  }).join('\n\n');
}
