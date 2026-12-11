export const manifestoPwa = {
  name: 'Ata IFMA',
  short_name: 'Ata IFMA',
  description:
    'Grava reuniões do IFMA, transcreve e gera o rascunho da ata no padrão do SUAP.',
  lang: 'pt-BR',
  theme_color: '#2f9e41',
  background_color: '#ffffff',
  display: 'standalone' as const,
  start_url: './',
  scope: './',
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
