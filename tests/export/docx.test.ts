import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { gerarDocx } from '../../src/export/docx';
import { montarAtaHtml } from '../../src/ata/montarAta';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';

async function documentoXml(blob: Blob): Promise<string> {
  const arquivos = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return strFromU8(arquivos['word/document.xml']);
}
const conta = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('gerarDocx', () => {
  it('converte tabela de 3 linhas mais cabeçalho em w:tbl com 4 w:tr', async () => {
    const html = '<p style="text-align:center;"><b>TÍTULO</b></p>'
      + '<table border="1"><tr><th>Nº</th><th>Nome</th></tr>'
      + '<tr><td>01</td><td>Ana</td></tr><tr><td>02</td><td>Beto</td></tr><tr><td>03</td><td>Carla</td></tr></table>'
      + '<p style="text-align:justify;">Texto <strong>forte</strong> normal.</p>';
    const blob = await gerarDocx(html);
    expect(blob).toBeInstanceOf(Blob);
    const xml = await documentoXml(blob);
    expect(conta(xml, /<w:tbl>/g)).toBe(1);
    expect(conta(xml, /<w:tr[ >]/g)).toBe(4);
    expect(xml).toContain('Carla');
    expect(xml).toContain('<w:b/>');
    expect(xml).toContain('w:val="center"');
    expect(xml).toContain('w:val="both"');
    expect(xml).toContain('TÍTULO');
  });

  it('converte a ata completa: duas tabelas e todo o texto', async () => {
    const rasc = { discussao: 'Primeiro parágrafo.\n\nSegundo parágrafo.', encaminhamentos: ['Fazer X'], naoRegistradas: [] };
    const xml = await documentoXml(await gerarDocx(montarAtaHtml(reuniaoExemplo, rasc)));
    expect(conta(xml, /<w:tbl>/g)).toBe(2);
    expect(conta(xml, /<w:tr[ >]/g)).toBe(1 + reuniaoExemplo.presentes.length + 1 + reuniaoExemplo.ausentes.length);
    expect(xml).toContain('Segundo parágrafo.');
    expect(xml).toContain('(assinado eletronicamente)');
  });
});
