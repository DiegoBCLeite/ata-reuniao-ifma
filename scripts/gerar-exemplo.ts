// Gera public/exemplo-ata.html: página estática para testar a colagem da ata no SUAP.
// Uso: npx tsx scripts/gerar-exemplo.ts
import { writeFileSync } from 'node:fs';
import { montarAtaHtml, montarAtaTexto } from '../src/ata/montarAta';
import { reuniaoExemplo, rascunhoExemplo } from '../tests/fixtures/reuniaoExemplo';

const ataHtml = montarAtaHtml(reuniaoExemplo, rascunhoExemplo);
const ataTexto = montarAtaTexto(reuniaoExemplo, rascunhoExemplo);

// JSON seguro para embutir em <script>
const emScript = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c');

const pagina = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Exemplo de ata (dados fictícios)</title>
<style>
  body { font-family: Arial, sans-serif; max-width: 900px; margin: 1rem auto; padding: 0 1rem; }
  .barra { background: #eef5ee; border: 1px solid #9bbf9b; padding: .75rem; margin-bottom: 1rem; }
  button { font-size: 1rem; padding: .5rem 1rem; }
</style>
</head>
<body>
<div class="barra">
  <p>Clique em <b>Copiar</b> e cole (Ctrl+V) num documento rascunho do SUAP para conferir se tabelas e negrito foram mantidos. Dados fictícios.</p>
  <button id="copiar" type="button">Copiar</button> <span id="aviso" role="status"></span>
</div>
<div id="ata">
${ataHtml}
</div>
<script>
const html = ${emScript(ataHtml)};
const texto = ${emScript(ataTexto)};
document.getElementById('copiar').addEventListener('click', async () => {
  const aviso = document.getElementById('aviso');
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([texto], { type: 'text/plain' }),
    })]);
    aviso.textContent = 'Copiado!';
  } catch (e) {
    aviso.textContent = 'Não foi possível copiar: ' + e;
  }
});
</script>
</body>
</html>
`;

writeFileSync('public/exemplo-ata.html', pagina, 'utf8');
console.log('public/exemplo-ata.html gerado');
