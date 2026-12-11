/**
 * O Tiptap embrulha o texto de cada célula num <p>, que no SUAP vira margem extra dentro da tabela.
 * Desembrulha a célula que tem um único parágrafo.
 */
export function celulasSemParagrafo(html: string): string {
  return html.replace(
    /<(td|th)(\s[^>]*)?>\s*<p(?:\s[^>]*)?>((?:(?!<p[\s>]|<\/p>)[\s\S])*)<\/p>\s*<\/\1>/gi,
    (_m, tag: string, attrs = '', interno: string) => `<${tag}${attrs}>${interno}</${tag}>`,
  );
}

/**
 * Copia a ata para a área de transferência com HTML (tabelas e negrito) e texto simples.
 * Devolve 'html' quando copiou com formatação e 'texto' quando só foi possível copiar o texto.
 */
export async function copiarParaSuap(html: string, texto: string): Promise<'html' | 'texto'> {
  const area = navigator.clipboard;
  if (typeof ClipboardItem !== 'undefined' && typeof area?.write === 'function') {
    try {
      await area.write([new ClipboardItem({
        'text/html': new Blob([celulasSemParagrafo(html)], { type: 'text/html' }),
        'text/plain': new Blob([texto], { type: 'text/plain' }),
      })]);
      return 'html';
    } catch {
      // cai para texto simples abaixo
    }
  }
  await area.writeText(texto);
  return 'texto';
}
