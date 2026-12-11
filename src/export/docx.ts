import {
  AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';

type Estilo = { negrito?: boolean; italico?: boolean; sublinhado?: boolean };
type Filho = Paragraph | Table;

const ALINHAMENTOS: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED,
  left: AlignmentType.LEFT, start: AlignmentType.LEFT, end: AlignmentType.RIGHT,
};
const TITULOS = {
  H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3,
  H4: HeadingLevel.HEADING_4, H5: HeadingLevel.HEADING_5, H6: HeadingLevel.HEADING_6,
} as const;
const LINHA_CELULA = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const BORDAS = { top: LINHA_CELULA, bottom: LINHA_CELULA, left: LINHA_CELULA, right: LINHA_CELULA };

function alinhamento(el: Element) {
  const m = /text-align\s*:\s*([a-z]+)/i.exec(el.getAttribute('style') ?? '');
  return m ? ALINHAMENTOS[m[1].toLowerCase()] : undefined;
}

function runs(no: Node, estilo: Estilo = {}): TextRun[] {
  if (no.nodeType === 3) {
    const texto = (no.textContent ?? '').replace(/\s+/g, ' ');
    return texto ? [new TextRun({ text: texto, bold: estilo.negrito, italics: estilo.italico, underline: estilo.sublinhado ? {} : undefined })] : [];
  }
  if (no.nodeType !== 1) return [];
  const el = no as Element;
  const tag = el.tagName;
  if (tag === 'BR') return [new TextRun({ break: 1 })];
  const prox: Estilo = {
    negrito: estilo.negrito || tag === 'B' || tag === 'STRONG' || tag === 'TH',
    italico: estilo.italico || tag === 'I' || tag === 'EM',
    sublinhado: estilo.sublinhado || tag === 'U',
  };
  return Array.from(el.childNodes).flatMap((f) => runs(f, prox));
}

function paragrafo(el: Element, estilo: Estilo = {}, prefixo = ''): Paragraph {
  const filhos = runs(el, estilo);
  if (prefixo) filhos.unshift(new TextRun({ text: prefixo, bold: estilo.negrito }));
  const tag = el.tagName as keyof typeof TITULOS;
  return new Paragraph({
    children: filhos,
    alignment: alinhamento(el),
    heading: TITULOS[tag],
    spacing: { after: 120 },
  });
}

const BLOCOS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE']);

function celula(td: Element): TableCell {
  const negrito = td.tagName === 'TH';
  const filhos: Paragraph[] = [];
  const blocosInternos = Array.from(td.children).filter((c) => BLOCOS.has(c.tagName));
  if (blocosInternos.length) blocosInternos.forEach((b) => filhos.push(paragrafo(b, { negrito })));
  else filhos.push(paragrafo(td, { negrito }));
  return new TableCell({ children: filhos, borders: BORDAS, margins: { top: 40, bottom: 40, left: 80, right: 80 } });
}

function tabela(el: Element): Table {
  const linhas = Array.from(el.querySelectorAll('tr')).map((tr) =>
    new TableRow({ children: Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH').map(celula) }));
  return new Table({ rows: linhas, width: { size: 100, type: WidthType.PERCENTAGE } });
}

function converter(el: Element, saida: Filho[]): void {
  switch (el.tagName) {
    case 'TABLE':
      saida.push(tabela(el), new Paragraph({ children: [], spacing: { after: 120 } }));
      break;
    case 'UL':
    case 'OL':
      Array.from(el.children).forEach((li, i) =>
        saida.push(paragrafo(li, {}, el.tagName === 'OL' ? `${i + 1}. ` : '• ')));
      break;
    case 'DIV':
    case 'BLOCKQUOTE':
      if (Array.from(el.children).some((c) => BLOCOS.has(c.tagName))) Array.from(el.children).forEach((c) => converter(c, saida));
      else saida.push(paragrafo(el));
      break;
    default:
      saida.push(paragrafo(el));
  }
}

/** Converte o HTML da ata (parágrafos, títulos, negrito, listas e tabelas) em um arquivo .docx. */
export async function gerarDocx(html: string): Promise<Blob> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const filhos: Filho[] = [];
  Array.from(doc.body.children).forEach((el) => converter(el, filhos));
  if (!filhos.length) filhos.push(new Paragraph({ children: [] }));
  const arquivo = new Document({
    styles: { default: { document: { run: { font: 'Arial', size: 22 } } } },
    sections: [{ children: filhos }],
  });
  return Packer.toBlob(arquivo);
}
