import { describe, it, expect } from 'vitest';
import { transcreverReuniao } from '../../src/ai/transcrever';
import type { Reuniao, Config } from '../../src/domain/types';

describe('transcreverReuniao (stub)', () => {
  it('rejeita até a estratégia ser definida', async () => {
    await expect(
      transcreverReuniao({} as Reuniao, {} as Config, () => {}, async () => {}),
    ).rejects.toThrow('Transcrição ainda não implementada (aguardando o teste de estratégia).');
  });
});
