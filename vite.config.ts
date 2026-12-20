/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { manifestoPwa } from './src/pwa/manifesto';

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: manifestoPwa,
      workbox: {
        // Só o "casco" do app é pré-armazenado. Chamadas às APIs (Gemini, Groq)
        // nunca passam pelo cache.
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'],
        // A transcrição neste computador (thread do Whisper e o motor .wasm, ~28 MB) só é baixada
        // quando a opção é usada; depois fica guardada para funcionar sem internet.
        globIgnores: ['**/whisperWorker-*.js', '**/open-sans-{greek,greek-ext,cyrillic,cyrillic-ext,hebrew,vietnamese,math,symbols}-*.woff2'],
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/(whisperWorker-.*\.js|.*\.wasm)$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'transcricao-local', expiration: { maxEntries: 6 } },
        }],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/exemplo-ata\.html$/],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
