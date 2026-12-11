import { describe, it, expect } from 'vitest';
import { manifestoPwa } from '../src/pwa/manifesto';

describe('manifesto da PWA', () => {
  it('tem identidade e cores do app', () => {
    expect(manifestoPwa.name).toBe('Ata IFMA');
    expect(manifestoPwa.short_name).toBe('Ata IFMA');
    expect(manifestoPwa.lang).toBe('pt-BR');
    expect(manifestoPwa.theme_color).toBe('#2f9e41');
    expect(manifestoPwa.background_color).toBe('#ffffff');
    expect(manifestoPwa.display).toBe('standalone');
    expect(manifestoPwa.start_url).toBe('./');
    expect(manifestoPwa.scope).toBe('./');
  });

  it('declara ícones 192 e 512 e um maskable', () => {
    const tamanhos = manifestoPwa.icons.map((i) => i.sizes);
    expect(tamanhos).toContain('192x192');
    expect(tamanhos).toContain('512x512');
    expect(manifestoPwa.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const i of manifestoPwa.icons) expect(i.type).toBe('image/png');
  });
});
