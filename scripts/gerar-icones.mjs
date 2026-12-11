// Gera os ícones PNG da PWA em public/icons/ sem dependências (só Node).
// Uso: node scripts/gerar-icones.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const VERDE = [0x2f, 0x9e, 0x41];
const BRANCO = [255, 255, 255];

const tabelaCrc = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = tabelaCrc[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloco(tipo, dados) {
  const t = Buffer.from(tipo, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(dados.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, dados])));
  return Buffer.concat([len, t, dados, crc]);
}
function codificarPng(tam, rgb) {
  const linhas = Buffer.alloc(tam * (tam * 3 + 1));
  for (let y = 0; y < tam; y++) {
    const o = y * (tam * 3 + 1);
    linhas[o] = 0; // filtro "nenhum"
    rgb.copy(linhas, o + 1, y * tam * 3, (y + 1) * tam * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tam, 0);
  ihdr.writeUInt32BE(tam, 4);
  ihdr[8] = 8; // 8 bits
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr),
    bloco('IDAT', deflateSync(linhas)),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

// Desenha fundo verde + um documento branco com linhas de texto verdes.
// `escala` = fração do lado ocupada pelo documento (menor no maskable,
// para ficar dentro da zona segura de 80%).
function desenhar(tam, escala) {
  const px = Buffer.alloc(tam * tam * 3);
  const set = (x, y, cor) => {
    const i = (y * tam + x) * 3;
    px[i] = cor[0];
    px[i + 1] = cor[1];
    px[i + 2] = cor[2];
  };
  for (let y = 0; y < tam; y++) for (let x = 0; x < tam; x++) set(x, y, VERDE);

  const larg = Math.round(tam * escala * 0.78);
  const alt = Math.round(tam * escala);
  const x0 = Math.round((tam - larg) / 2);
  const y0 = Math.round((tam - alt) / 2);
  const dobra = Math.round(larg * 0.28); // canto superior direito cortado
  const raio = Math.round(tam * 0.02);
  for (let y = y0; y < y0 + alt; y++) {
    for (let x = x0; x < x0 + larg; x++) {
      const dx = x - x0;
      const dy = y - y0;
      if (dx + dy < 0) continue;
      if (larg - dx + dy < dobra && dy < dobra) continue; // canto cortado
      const nasQuinas =
        (dx < raio && dy > alt - raio && Math.hypot(raio - dx, dy - (alt - raio)) > raio) ||
        (dx > larg - raio && dy > alt - raio && Math.hypot(dx - (larg - raio), dy - (alt - raio)) > raio);
      if (nasQuinas) continue;
      set(x, y, BRANCO);
    }
  }
  // linhas de "texto" (verdes) dentro do documento
  const margem = Math.round(larg * 0.16);
  const espessura = Math.max(2, Math.round(tam * 0.035));
  const base = y0 + Math.round(alt * 0.4);
  const passo = Math.round(alt * 0.14);
  for (let n = 0; n < 4; n++) {
    const comp = n === 3 ? Math.round((larg - 2 * margem) * 0.6) : larg - 2 * margem;
    const yy = base + n * passo;
    for (let y = yy; y < yy + espessura; y++)
      for (let x = x0 + margem; x < x0 + margem + comp; x++) set(x, y, VERDE);
  }
  // tarja de título
  const yt = y0 + Math.round(alt * 0.17);
  for (let y = yt; y < yt + espessura * 2; y++)
    for (let x = x0 + margem; x < x0 + margem + Math.round((larg - 2 * margem) * 0.55); x++) set(x, y, VERDE);
  return px;
}

mkdirSync('public/icons', { recursive: true });
const saidas = [
  ['icon-192.png', 192, 0.62],
  ['icon-512.png', 512, 0.62],
  ['icon-512-maskable.png', 512, 0.48],
];
for (const [nome, tam, escala] of saidas) {
  writeFileSync(`public/icons/${nome}`, codificarPng(tam, desenhar(tam, escala)));
  console.log('gerado', nome);
}
