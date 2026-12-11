import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gravador } from '../../src/recording/recorder';
import { listarMicrofones } from '../../src/recording/microfones';
import { fecharDb, obterAudio, tamanhoAudio } from '../../src/storage/db';
import { FakeMediaRecorder, instalarMocks, type Ambiente } from './mocks';

const ID = 'r1';
let amb: Ambiente;
let eventos: string[];
let niveis: number[];

const novo = (extra: Partial<ConstructorParameters<typeof Gravador>[0]> = {}) =>
  new Gravador({ reuniaoId: ID, aoNivel: (n) => niveis.push(n), aoEvento: (e) => eventos.push(e), ...extra });
const bytes = (n: number) => new Uint8Array(n).fill(7);
const lerBlob = async (b: Blob | undefined) => new Uint8Array(await b!.arrayBuffer());
const esperar = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res(); rq.onerror = () => rej(rq.error);
  });
  amb = instalarMocks();
  eventos = []; niveis = [];
});
afterEach(() => { amb.limpar(); vi.restoreAllMocks(); });

describe('Gravador - configuração', () => {
  it('usa as opções de áudio e timeslice combinados', async () => {
    const g = novo({ deviceId: 'mic-1' });
    await g.iniciar();
    expect(amb.getUserMedia).toHaveBeenCalledWith({
      audio: { deviceId: { exact: 'mic-1' }, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const mr = FakeMediaRecorder.ultima();
    expect(mr.opts).toEqual({ mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32000 });
    expect(mr.startArgs).toEqual([30000]);
    expect(g.estado).toBe('gravando');
    await g.encerrar();
  });

  it('sem deviceId não restringe o dispositivo; cai para audio/webm se opus não é suportado', async () => {
    FakeMediaRecorder.suportados = new Set(['audio/webm']);
    const g = novo();
    await g.iniciar();
    expect(amb.getUserMedia).toHaveBeenCalledWith({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    expect(FakeMediaRecorder.ultima().opts.mimeType).toBe('audio/webm');
    await g.encerrar();
    FakeMediaRecorder.suportados = new Set(['audio/webm;codecs=opus', 'audio/webm']);
  });
});

describe('Gravador - blocos', () => {
  it('cada dataavailable vira um bloco no IndexedDB com índices 0,1,2', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima();
    mr.pendente = 0;
    mr.emitirBloco(bytes(3)); mr.emitirBloco(bytes(5)); mr.emitirBloco(bytes(2));
    await g.encerrar();
    expect(await tamanhoAudio(ID)).toBe(10);
    expect((await lerBlob(await obterAudio(ID))).length).toBe(10);
  });

  it('ignora blocos vazios', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima();
    mr.pendente = 0;
    mr.emitirBloco(new Uint8Array(0)); mr.emitirBloco(bytes(4));
    await g.encerrar();
    expect(await tamanhoAudio(ID)).toBe(4);
  });

  it('pausar + retomar com outro microfone continua a sequência (próximo índice 3)', async () => {
    const g = novo();
    await g.iniciar();
    const mr1 = FakeMediaRecorder.ultima();
    mr1.pendente = 0;
    mr1.emitirBloco(new Uint8Array([1])); mr1.emitirBloco(new Uint8Array([2])); mr1.emitirBloco(new Uint8Array([3]));
    g.pausar();
    expect(g.estado).toBe('pausada');
    await g.retomar('outro-mic');
    expect(amb.getUserMedia).toHaveBeenLastCalledWith({
      audio: { deviceId: { exact: 'outro-mic' }, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const mr2 = FakeMediaRecorder.ultima();
    expect(mr2).not.toBe(mr1);
    mr2.pendente = 0;
    mr2.emitirBloco(new Uint8Array([4]));
    await g.encerrar();
    expect(Array.from(await lerBlob(await obterAudio(ID)))).toEqual([1, 2, 3, 4]);
  });

  it('pausar descarrega o último bloco e libera o microfone', async () => {
    const g = novo();
    await g.iniciar();
    FakeMediaRecorder.ultima().pendente = 6;
    g.pausar();
    await g.encerrar();
    expect(await tamanhoAudio(ID)).toBe(6);
    expect(amb.streams[0].track.stop).toHaveBeenCalled();
  });

  it('indiceInicial continua a sequência após recarregar a página', async () => {
    // reunião já tinha 2 blocos (0 e 1) salvos por uma sessão anterior
    const antes = novo();
    await antes.iniciar();
    const m = FakeMediaRecorder.ultima(); m.pendente = 0;
    m.emitirBloco(new Uint8Array([10])); m.emitirBloco(new Uint8Array([11]));
    await antes.encerrar();
    const depois = novo({ indiceInicial: 2 });
    await depois.iniciar();
    const m2 = FakeMediaRecorder.ultima(); m2.pendente = 0;
    m2.emitirBloco(new Uint8Array([12]));
    await depois.encerrar();
    expect(Array.from(await lerBlob(await obterAudio(ID)))).toEqual([10, 11, 12]);
  });
});

describe('Gravador - Foco 2: microfone desconectado', () => {
  it('track ended pausa sozinho, avisa e preserva os blocos', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima();
    mr.pendente = 0;
    mr.emitirBloco(bytes(4)); mr.emitirBloco(bytes(4));
    amb.streams[0].track.desconectar();
    expect(eventos).toEqual(['microfone_desconectado']);
    expect(g.estado).toBe('pausada');
    expect(mr.state).toBe('inactive');
    await esperar();
    expect(await tamanhoAudio(ID)).toBe(8);
    // retoma na mesma reunião com outro microfone
    await g.retomar('usb-2');
    expect(g.estado).toBe('gravando');
    const mr2 = FakeMediaRecorder.ultima(); mr2.pendente = 0;
    mr2.emitirBloco(new Uint8Array([9]));
    await g.encerrar();
    expect(await tamanhoAudio(ID)).toBe(9);
  });
});

describe('Gravador - Foco 1: Wake Lock e segundo plano', () => {
  it('pede wake lock no iniciar e de novo ao voltar a ficar visível depois de solto', async () => {
    const g = novo();
    await g.iniciar();
    expect(amb.wakeLockRequest).toHaveBeenCalledTimes(1);
    expect(amb.wakeLockRequest).toHaveBeenCalledWith('screen');
    amb.definirVisibilidade('hidden');
    expect(eventos).toContain('wakelock_perdido');
    await amb.sentinelas[0].release(); // o sistema solta o lock quando a tela apaga
    amb.definirVisibilidade('visible');
    await esperar();
    expect(amb.wakeLockRequest).toHaveBeenCalledTimes(2);
    await g.encerrar();
  });

  it('os blocos já gravados nunca se perdem ao ir para segundo plano', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima(); mr.pendente = 0;
    mr.emitirBloco(bytes(5));
    amb.definirVisibilidade('hidden');
    amb.definirVisibilidade('visible');
    await g.encerrar();
    expect(await tamanhoAudio(ID)).toBe(5);
  });

  it('não pede wake lock de novo se o atual ainda está ativo', async () => {
    const g = novo();
    await g.iniciar();
    amb.definirVisibilidade('visible');
    await esperar();
    expect(amb.wakeLockRequest).toHaveBeenCalledTimes(1);
    await g.encerrar();
  });

  it('sem navigator.wakeLock segue gravando em silêncio', async () => {
    amb.limpar();
    amb = instalarMocks({ wakeLock: false });
    const g = novo();
    await g.iniciar();
    amb.definirVisibilidade('visible');
    await esperar();
    expect(g.estado).toBe('gravando');
    expect(eventos).toEqual([]);
    await g.encerrar();
  });

  it('solta o wake lock e remove os listeners ao encerrar', async () => {
    const g = novo();
    await g.iniciar();
    await g.encerrar();
    expect(amb.sentinelas[0].release).toHaveBeenCalled();
    eventos.length = 0;
    amb.definirVisibilidade('hidden');
    amb.definirVisibilidade('visible');
    await esperar();
    expect(eventos).toEqual([]);
    expect(amb.wakeLockRequest).toHaveBeenCalledTimes(1);
  });

  it('não avisa de wake lock quando está pausado', async () => {
    const g = novo();
    await g.iniciar();
    g.pausar();
    amb.definirVisibilidade('hidden');
    expect(eventos).toEqual([]);
    await g.encerrar();
  });
});

describe('Gravador - duração, erros e nível', () => {
  it('duracaoSeg conta só o tempo gravando, sem a pausa', async () => {
    let t = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => t);
    const g = novo();
    await g.iniciar();
    t += 10_000; expect(g.duracaoSeg).toBe(10);
    g.pausar();
    t += 50_000; expect(g.duracaoSeg).toBe(10);
    await g.retomar();
    t += 5_000; expect(g.duracaoSeg).toBe(15);
    expect(await g.encerrar()).toEqual({ duracaoSeg: 15 });
    expect(g.estado).toBe('encerrado');
  });

  it('erro de getUserMedia emite "erro" e relança', async () => {
    amb.getUserMedia.mockRejectedValueOnce(new Error('NotAllowedError'));
    const g = novo();
    await expect(g.iniciar()).rejects.toThrow('NotAllowedError');
    expect(eventos).toEqual(['erro']);
    expect(g.estado).toBe('parado');
  });

  it('erro em retomar emite "erro", relança e continua pausado', async () => {
    const g = novo();
    await g.iniciar();
    g.pausar();
    amb.getUserMedia.mockRejectedValueOnce(new Error('NotFoundError'));
    await expect(g.retomar('sumiu')).rejects.toThrow('NotFoundError');
    expect(eventos).toEqual(['erro']);
    expect(g.estado).toBe('pausada');
    await g.encerrar();
  });

  it('mede o nível (RMS 0–1) com AnalyserNode e fecha o AudioContext', async () => {
    const fechar = vi.fn(async () => {});
    class FakeAnalyser { fftSize = 0; getFloatTimeDomainData(a: Float32Array) { a.fill(0.5); } connect() {} }
    class FakeAudioContext {
      createMediaStreamSource() { return { connect() {} , disconnect() {} }; }
      createAnalyser() { return new FakeAnalyser(); }
      close = fechar;
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const g = novo();
    await g.iniciar();
    await new Promise((r) => setTimeout(r, 250));
    expect(niveis.length).toBeGreaterThan(0);
    expect(niveis[0]).toBeCloseTo(0.5, 5);
    g.pausar();
    expect(fechar).toHaveBeenCalledTimes(1);
    await g.encerrar();
  });
});

describe('listarMicrofones', () => {
  it('devolve só entradas de áudio', async () => {
    (navigator.mediaDevices.enumerateDevices as ReturnType<typeof vi.fn>).mockResolvedValue([
      { kind: 'audioinput', deviceId: 'a', label: 'Mic A' },
      { kind: 'videoinput', deviceId: 'v', label: 'Cam' },
      { kind: 'audioinput', deviceId: 'b', label: '' },
    ]);
    expect(await listarMicrofones()).toEqual([
      { deviceId: 'a', label: 'Mic A' },
      { deviceId: 'b', label: 'Microfone 2' },
    ]);
  });
});
