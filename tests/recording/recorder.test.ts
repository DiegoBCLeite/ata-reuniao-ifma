import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gravador } from '../../src/recording/recorder';
import { listarMicrofones } from '../../src/recording/microfones';
import { fecharDb, obterSegmentosAudio, proximaPosicaoAudio, tamanhoAudio } from '../../src/storage/db';
import { FakeMediaRecorder, FakeStream, instalarMocks, type Ambiente } from './mocks';

const ID = 'r1';
const falhas = vi.hoisted(() => ({ restantes: 0 }));
vi.mock('../../src/storage/db', async (orig) => {
  const m = await orig<typeof import('../../src/storage/db')>();
  return {
    ...m,
    anexarBlocoAudio: vi.fn(async (...a: Parameters<typeof m.anexarBlocoAudio>) => {
      if (falhas.restantes > 0) { falhas.restantes--; throw new Error('quota'); }
      return m.anexarBlocoAudio(...a);
    }),
  };
});

let amb: Ambiente;
let eventos: string[];
let niveis: number[];

const novo = (extra: Partial<ConstructorParameters<typeof Gravador>[0]> = {}) =>
  new Gravador({ reuniaoId: ID, aoNivel: (n) => niveis.push(n), aoEvento: (e) => eventos.push(e), ...extra });
const bytes = (n: number) => new Uint8Array(n).fill(7);
const lerBlob = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
/** Bytes de todos os segmentos, em ordem (só para testes sem troca de segmento relevante). */
const todosBytes = async () => {
  const segs = await obterSegmentosAudio(ID);
  const partes = await Promise.all(segs.map((x) => lerBlob(x.blob)));
  return partes.flatMap((p) => Array.from(p));
};
const esperar = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res(); rq.onerror = () => rej(rq.error);
  });
  amb = instalarMocks();
  eventos = []; niveis = []; falhas.restantes = 0;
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
    expect(mr.startArgs).toEqual([5000]);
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
    expect((await todosBytes()).length).toBe(10);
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
    expect(await todosBytes()).toEqual([1, 2, 3, 4]);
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

  it('posicaoInicial continua índice, segmento e tempo após recarregar a página', async () => {
    // reunião já tinha 2 blocos (0 e 1) salvos por uma sessão anterior
    const antes = novo();
    await antes.iniciar();
    const m = FakeMediaRecorder.ultima(); m.pendente = 0;
    m.emitirBloco(new Uint8Array([10])); m.emitirBloco(new Uint8Array([11]));
    await antes.encerrar();
    const depois = novo({ posicaoInicial: await proximaPosicaoAudio(ID) });
    await depois.iniciar();
    const m2 = FakeMediaRecorder.ultima(); m2.pendente = 0;
    m2.emitirBloco(new Uint8Array([12]));
    await depois.encerrar();
    expect(await todosBytes()).toEqual([10, 11, 12]);
    const segs = await obterSegmentosAudio(ID);
    expect(segs.map((x) => x.segmento)).toEqual([0, 1]);
    expect(depois.duracaoSeg).toBe(0);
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

describe('Gravador - continuidade', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });
  const avancar = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it('microfone caiu: religa sozinho e segue na mesma reunião', async () => {
    const g = novo();
    await g.iniciar();
    amb.streams[0].track.desconectar();
    expect(g.religando).toBe(true);
    await avancar(1000);
    expect(g.estado).toBe('gravando');
    expect(g.religando).toBe(false);
    expect(eventos).toEqual(['microfone_desconectado', 'microfone_reconectado']);
    g.pausar();
  });

  it('o microfone escolhido sumiu: passa para o padrão do sistema', async () => {
    const g = novo({ deviceId: 'usb' });
    await g.iniciar();
    amb.getUserMedia.mockRejectedValueOnce(new Error('NotFoundError'));
    amb.streams[0].track.desconectar();
    await avancar(1000);
    expect(g.estado).toBe('gravando');
    expect(amb.getUserMedia.mock.calls.at(-1)![0].audio.deviceId).toBeUndefined();
    expect(eventos).not.toContain('erro');
    g.pausar();
  });

  it('sem nenhum microfone, continua tentando até um aparecer', async () => {
    const g = novo();
    await g.iniciar();
    const original = amb.getUserMedia.getMockImplementation()!;
    amb.getUserMedia.mockRejectedValue(new Error('NotFoundError'));
    amb.streams[0].track.desconectar();
    await avancar(60_000);
    expect(g.estado).toBe('pausada');
    expect(g.religando).toBe(true);
    amb.getUserMedia.mockImplementation(original);
    await avancar(10_000);
    expect(g.estado).toBe('gravando');
    g.pausar();
  });

  it('pausa pedida pelo usuário não é desfeita pela religação', async () => {
    const g = novo();
    await g.iniciar();
    amb.streams[0].track.desconectar();
    g.pausar();
    await avancar(60_000);
    expect(g.estado).toBe('pausada');
    expect(amb.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('o gravador do navegador parou sozinho: abre outro segmento no mesmo microfone', async () => {
    const g = novo();
    await g.iniciar();
    FakeMediaRecorder.ultima().stop();
    await avancar(0);
    expect(FakeMediaRecorder.instancias).toHaveLength(2);
    expect(FakeMediaRecorder.ultima().state).toBe('recording');
    expect(g.estado).toBe('gravando');
    expect(amb.getUserMedia).toHaveBeenCalledTimes(1);
    g.pausar();
  });

  it('captura travada (nenhum bloco por mais de 1 min): reabre o microfone', async () => {
    const g = novo();
    await g.iniciar();
    FakeMediaRecorder.ultima().emitirBloco(bytes(2));
    await avancar(59_000);
    expect(amb.getUserMedia).toHaveBeenCalledTimes(1);
    await avancar(4_000);
    expect(amb.getUserMedia).toHaveBeenCalledTimes(2);
    expect(g.estado).toBe('gravando');
    g.pausar();
  });

  it('microfone tomado por outro app avisa, e avisa quando volta, sem parar', async () => {
    const g = novo();
    await g.iniciar();
    amb.streams[0].track.dispatchEvent(new Event('mute'));
    amb.streams[0].track.dispatchEvent(new Event('unmute'));
    expect(eventos).toEqual(['microfone_mudo', 'microfone_reconectado']);
    expect(g.estado).toBe('gravando');
    g.pausar();
  });

  it('ao esconder ou fechar a página, entrega já o áudio que ainda não virou bloco', async () => {
    const g = novo();
    await g.iniciar();
    const pedir = vi.fn();
    (FakeMediaRecorder.ultima() as unknown as { requestData: unknown }).requestData = pedir;
    amb.definirVisibilidade('hidden');
    window.dispatchEvent(new Event('pagehide'));
    expect(pedir).toHaveBeenCalledTimes(2);
    g.pausar();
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

describe('Gravador - segmentos', () => {
  it('pausar+retomar grava em segmentos 0 e 1 com inicioSeg correto', async () => {
    let t = 5_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => t);
    const g = novo();
    await g.iniciar();
    FakeMediaRecorder.ultima().pendente = 0;
    t += 40_000;
    FakeMediaRecorder.ultima().emitirBloco(new Uint8Array([1]));
    t += 5_000;
    g.pausar();
    t += 100_000;
    await g.retomar();
    FakeMediaRecorder.ultima().pendente = 0;
    t += 20_000;
    FakeMediaRecorder.ultima().emitirBloco(new Uint8Array([2]));
    await g.encerrar();
    const segs = await obterSegmentosAudio(ID);
    expect(segs.map((x) => [x.segmento, x.inicioSeg, x.blob.size])).toEqual([[0, 0, 1], [1, 45, 1]]);
    expect(await proximaPosicaoAudio(ID)).toEqual({ indice: 2, segmento: 2, inicioSeg: 65 });
  });

  it('duracaoSeg parte de posicaoInicial.inicioSeg', async () => {
    let t = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => t);
    const g = novo({ posicaoInicial: { indice: 4, segmento: 3, inicioSeg: 100 } });
    expect(g.duracaoSeg).toBe(100);
    await g.iniciar();
    FakeMediaRecorder.ultima().pendente = 0;
    t += 10_000;
    FakeMediaRecorder.ultima().emitirBloco(new Uint8Array([1]));
    await g.encerrar();
    expect(await proximaPosicaoAudio(ID)).toEqual({ indice: 5, segmento: 4, inicioSeg: 110 });
  });
});

describe('Gravador - falha de gravação de bloco', () => {
  it('tenta de novo: falha uma vez e o bloco acaba salvo, na ordem', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima(); mr.pendente = 0;
    mr.emitirBloco(new Uint8Array([1]));
    falhas.restantes = 1;
    mr.emitirBloco(new Uint8Array([2]));
    mr.emitirBloco(new Uint8Array([3]));
    await g.encerrar();
    expect(await todosBytes()).toEqual([1, 2, 3]);
    expect(eventos).toEqual([]);
  });

  it('se continuar falhando, encerrar emite erro e rejeita', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima(); mr.pendente = 0;
    falhas.restantes = 1000;
    mr.emitirBloco(new Uint8Array([1]));
    await expect(g.encerrar()).rejects.toThrow();
    expect(eventos).toContain('erro');
  });

  it('bloco pendente é regravado quando o disco volta (próximo bloco)', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima(); mr.pendente = 0;
    falhas.restantes = 3; // esgota as 3 tentativas do primeiro bloco
    mr.emitirBloco(new Uint8Array([1]));
    await esperar(); await esperar();
    mr.emitirBloco(new Uint8Array([2]));
    await g.encerrar();
    expect(await todosBytes()).toEqual([1, 2]);
  });
});

describe('Gravador - concorrência e falhas de abertura', () => {
  it('retomar duplo cria um único MediaRecorder', async () => {
    const g = novo();
    await g.iniciar();
    g.pausar();
    const antes = FakeMediaRecorder.instancias.length;
    await Promise.all([g.retomar(), g.retomar()]);
    expect(FakeMediaRecorder.instancias.length).toBe(antes + 1);
    expect(amb.getUserMedia).toHaveBeenCalledTimes(2);
    await g.encerrar();
  });

  it('iniciar duplo cria um único MediaRecorder', async () => {
    const g = novo();
    await Promise.all([g.iniciar(), g.iniciar()]);
    expect(FakeMediaRecorder.instancias.length).toBe(1);
    await g.encerrar();
  });

  it('encerrar durante iniciar pendente não deixa gravação nem microfone abertos', async () => {
    let liberar!: () => void;
    amb.getUserMedia.mockImplementationOnce(() => new Promise((res) => {
      liberar = () => { const s = new FakeStream(); amb.streams.push(s); res(s); };
    }));
    const g = novo();
    const abrindo = g.iniciar();
    const encerrando = g.encerrar();
    liberar();
    await abrindo.catch(() => {});
    await encerrando;
    expect(g.estado).toBe('encerrado');
    expect(FakeMediaRecorder.instancias.every((r) => r.state === 'inactive')).toBe(true);
    expect(amb.streams[0].track.stop).toHaveBeenCalled();
  });

  it('start() lançando solta o microfone e encerrar não trava', async () => {
    vi.spyOn(FakeMediaRecorder.prototype, 'start').mockImplementationOnce(() => { throw new Error('boom'); });
    const g = novo();
    await expect(g.iniciar()).rejects.toThrow('boom');
    expect(amb.streams[0].track.stop).toHaveBeenCalled();
    expect(eventos).toEqual(['erro']);
    await expect(g.encerrar()).resolves.toEqual({ duracaoSeg: 0 });
  });
});

describe('listarMicrofones', () => {
  const enumerar = () => navigator.mediaDevices.enumerateDevices as ReturnType<typeof vi.fn>;

  it('devolve só entradas de áudio e separa o padrão do sistema', async () => {
    enumerar().mockResolvedValue([
      { kind: 'audioinput', deviceId: 'default', label: 'Padrão - Microfone (Realtek(R) Audio)' },
      { kind: 'audioinput', deviceId: 'communications', label: 'Comunicações - Headset (USB)' },
      { kind: 'audioinput', deviceId: 'a', label: 'Microfone (Realtek(R) Audio)' },
      { kind: 'videoinput', deviceId: 'v', label: 'Cam' },
      { kind: 'audioinput', deviceId: 'b', label: 'Headset (USB)' },
    ]);
    expect(await listarMicrofones()).toEqual({
      padrao: 'Microfone (Realtek(R) Audio)',
      microfones: [
        { deviceId: 'a', label: 'Microfone (Realtek(R) Audio)' },
        { deviceId: 'b', label: 'Headset (USB)' },
      ],
    });
  });

  it('sem nomes (permissão ainda não dada): pede o microfone uma vez, solta e lista de novo com os nomes', async () => {
    enumerar()
      .mockResolvedValueOnce([{ kind: 'audioinput', deviceId: 'a', label: '' }])
      .mockResolvedValueOnce([
        { kind: 'audioinput', deviceId: 'default', label: 'Default - Mic A' },
        { kind: 'audioinput', deviceId: 'a', label: 'Mic A' },
      ]);
    expect(await listarMicrofones()).toEqual({ padrao: 'Mic A', microfones: [{ deviceId: 'a', label: 'Mic A' }] });
    expect(amb.getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(amb.streams[0].track.stop).toHaveBeenCalled();
  });

  it('permissão negada: lista sem nomes, numerada', async () => {
    enumerar().mockResolvedValue([{ kind: 'audioinput', deviceId: 'a', label: '' }, { kind: 'audioinput', deviceId: 'b', label: '' }]);
    amb.getUserMedia.mockRejectedValueOnce(new Error('NotAllowedError'));
    expect(await listarMicrofones()).toEqual({ microfones: [{ deviceId: 'a', label: 'Microfone 1' }, { deviceId: 'b', label: 'Microfone 2' }] });
  });
});

describe('Gravador - rotação a cada 14 min', () => {
  const avancar = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('o padrão é 840 s', async () => {
    const { DURACAO_MAX_SEGMENTO_SEG } = await import('../../src/recording/recorder');
    expect(DURACAO_MAX_SEGMENTO_SEG).toBe(840);
  });

  it('após 840 s abre o segundo segmento; o antigo só para depois do novo iniciar', async () => {
    const g = novo({ duracaoMaxSegmentoSeg: 840 });
    await g.iniciar();
    const mr1 = FakeMediaRecorder.ultima(); mr1.pendente = 0;
    const ordem: string[] = [];
    const stop1 = mr1.stop.bind(mr1);
    mr1.stop = () => { ordem.push('stop1'); stop1(); };
    const origStart = FakeMediaRecorder.prototype.start;
    vi.spyOn(FakeMediaRecorder.prototype, 'start').mockImplementation(function (this: FakeMediaRecorder, ...a: unknown[]) {
      if (this !== mr1) ordem.push('start2');
      return origStart.apply(this, a);
    });
    await avancar(839_000);
    expect(FakeMediaRecorder.instancias).toHaveLength(1);
    mr1.emitirBloco(new Uint8Array([1]));
    await avancar(2_000);
    expect(FakeMediaRecorder.instancias).toHaveLength(2);
    expect(ordem).toEqual(['start2', 'stop1']);
    expect(amb.getUserMedia).toHaveBeenCalledTimes(1);
    expect(amb.wakeLockRequest).toHaveBeenCalledTimes(1);
    const mr2 = FakeMediaRecorder.ultima(); mr2.pendente = 0;
    mr2.emitirBloco(new Uint8Array([2]));
    await g.encerrar();
    const segs = await obterSegmentosAudio(ID);
    expect(segs.map((x) => [x.segmento, x.inicioSeg, x.blob.size])).toEqual([[0, 0, 1], [1, 840, 1]]);
  });

  it('pausa aos 600 s: o novo segmento só rotaciona após mais 840 s', async () => {
    const g = novo({ duracaoMaxSegmentoSeg: 840 });
    await g.iniciar();
    FakeMediaRecorder.ultima().pendente = 0;
    await avancar(600_000);
    g.pausar();
    await avancar(3_600_000);
    await g.retomar();
    expect(FakeMediaRecorder.instancias).toHaveLength(2);
    await avancar(830_000);
    expect(FakeMediaRecorder.instancias).toHaveLength(2);
    await avancar(11_000);
    expect(FakeMediaRecorder.instancias).toHaveLength(3);
    await g.encerrar();
  });

  it('encerrar logo após a rotação persiste o último bloco de ambos os segmentos', async () => {
    const g = novo({ duracaoMaxSegmentoSeg: 840 });
    await g.iniciar();
    const mr1 = FakeMediaRecorder.ultima(); mr1.pendente = 5; // flush no stop
    await avancar(841_000);
    const mr2 = FakeMediaRecorder.ultima();
    expect(mr2).not.toBe(mr1);
    mr2.pendente = 7;
    await g.encerrar();
    const segs = await obterSegmentosAudio(ID);
    expect(segs.map((x) => [x.segmento, x.blob.size])).toEqual([[0, 5], [1, 7]]);
    expect(FakeMediaRecorder.instancias.every((r) => r.state === 'inactive')).toBe(true);
  });

  it('microfone desconectado depois da rotação pausa e preserva o segmento corrente', async () => {
    const g = novo({ duracaoMaxSegmentoSeg: 840 });
    await g.iniciar();
    FakeMediaRecorder.ultima().pendente = 0;
    await avancar(841_000);
    const mr2 = FakeMediaRecorder.ultima(); mr2.pendente = 3;
    amb.streams[0].track.desconectar();
    expect(g.estado).toBe('pausada');
    await g.encerrar();
    expect((await obterSegmentosAudio(ID)).map((x) => [x.segmento, x.blob.size])).toEqual([[1, 3]]);
  });

  it('nenhum timer de rotação sobra depois de encerrar', async () => {
    const g = novo({ duracaoMaxSegmentoSeg: 840 });
    await g.iniciar();
    await g.encerrar();
    const n = FakeMediaRecorder.instancias.length;
    await avancar(2_000_000);
    expect(FakeMediaRecorder.instancias).toHaveLength(n);
  });
});

describe('Gravador - revisão final', () => {
  it('falha persistente de armazenamento avisa na hora (armazenamento_falhou), sem esperar o Encerrar', async () => {
    const g = novo();
    await g.iniciar();
    const mr = FakeMediaRecorder.ultima(); mr.pendente = 0;
    falhas.restantes = 3;
    mr.emitirBloco(new Uint8Array([1]));
    await esperar(); await esperar(); await esperar();
    expect(eventos).toEqual(['armazenamento_falhou']);
    expect(g.estado).toBe('gravando');
    mr.emitirBloco(new Uint8Array([2])); // disco voltou: o pendente é regravado junto
    await g.encerrar();
    expect(await todosBytes()).toEqual([1, 2]);
    expect(eventos).toEqual(['armazenamento_falhou']);
  });

  it('pede armazenamento persistente ao iniciar (melhor esforço; falha ignorada)', async () => {
    const persist = vi.fn(async () => { throw new Error('negado'); });
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist } });
    const g = novo();
    await g.iniciar();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(g.estado).toBe('gravando');
    await g.encerrar();
    Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined });
  });

  it('Encerrar espera o último bloco de um segmento pausado e retomado logo em seguida', async () => {
    const g = novo();
    await g.iniciar();
    const mr1 = FakeMediaRecorder.ultima(); mr1.pendente = 0;
    // este recorder entrega o último bloco e o "stop" com atraso
    mr1.stop = () => {
      mr1.state = 'inactive';
      setTimeout(() => { mr1.emitirBloco(new Uint8Array([1])); mr1.dispatchEvent(new Event('stop')); }, 30);
    };
    g.pausar();
    await g.retomar();
    const mr2 = FakeMediaRecorder.ultima(); mr2.pendente = 0;
    mr2.emitirBloco(new Uint8Array([2]));
    await g.encerrar();
    expect(await tamanhoAudio(ID)).toBe(2);
  });
});
