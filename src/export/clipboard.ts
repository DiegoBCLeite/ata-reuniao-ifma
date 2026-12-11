/**
 * Copia a ata para a área de transferência com HTML (tabelas e negrito) e texto simples.
 * Devolve 'html' quando copiou com formatação e 'texto' quando só foi possível copiar o texto.
 */
export async function copiarParaSuap(html: string, texto: string): Promise<'html' | 'texto'> {
  const area = navigator.clipboard;
  if (typeof ClipboardItem !== 'undefined' && typeof area?.write === 'function') {
    try {
      await area.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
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
