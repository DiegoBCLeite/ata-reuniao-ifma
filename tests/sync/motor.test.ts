import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  anexarBlocoAudio, excluirAudio, excluirReuniao, fecharDb, listarGrupos, listarReunioes, obterConfig,
  obterReuniao, obterSegmentosAudio, salvarConfig, salvarEstadoSync, salvarGrupo, salvarReuniao,
} from '../../src/storage/db';
import { decidir, sincronizar } from '../../src/sync/motor';
import type { ArquivoDrive, Drive } from '../../src/sync/drive';
import { reuniaoExemplo } from '../fixtures/reuniaoExemplo';
import type { Reuniao } from '../../src/domain/types';

type Guardado = { nome: string; conteudo: string | ArrayBuffer; versao: number; props: Record<string, string> };

/** Drive em memória com a mesma interface do cliente real. */
function driveFalso() {
  const arquivos = new Map<string, Guardado>();
  let n = 0;
  const info = (id: string, a: Guardado): ArquivoDrive => ({
    id, nome: a.nome, versao: a.versao, props: { versao: String(a.versao), ...a.props },
    tamanho: typeof a.conteudo === 'string' ? a.conteudo.length : a.conteudo.byteLength,
  });
  const drive: Drive = {
    async listar() { return [...arquivos].map(([id, a]) => info(id, a)); },
    async baixarTexto(id) { return arquivos.get(id)!.conteudo as string; },
    async baixarBinario(id) { return arquivos.get(id)!.conteudo as ArrayBuffer; },
    async enviar(nome, conteudo, _mime, versao, id, props = {}) {
      const c = typeof conteudo === 'string' ? conteudo : await conteudo.arrayBuffer();
      const novoId = id ?? `f${++n}`;
      arquivos.set(novoId, { nome, conteudo: c, versao, props });
      return info(novoId, arquivos.get(novoId)!);
    },
    async apagar(id) { arquivos.delete(id); },
  };
  const porNome = (nome: string) => [...arquivos.values()].find((a) => a.nome === nome);
  /** Simula o outro aparelho gravando um arquivo. */
  const doOutro = (nome: string, conteudo: string | ArrayBuffer, versao: number, props: Record<string, string> = {}) => {
    const existente = [...arquivos].find(([, a]) => a.nome === nome)?.[0];
    arquivos.set(existente ?? `o${++n}`, { nome, conteudo, versao, props });
  };
  return { drive, arquivos, porNome, doOutro };
}

const r = (id: string, extra: Partial<Reuniao> = {}): Reuniao => ({ ...reuniaoExemplo, id, transcricaoParcial: undefined, ...extra });
const bytes = (...v: number[]) => new Uint8Array(v).buffer;

let d: ReturnType<typeof driveFalso>;
beforeEach(async () => {
  await fecharDb();
  await new Promise<void>((res, rej) => {
    const rq = indexedDB.deleteDatabase('ata-ifma');
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  });
  d = driveFalso();
});

describe('decidir', () => {
  it('cobre a tabela de versões', () => {
    expect(decidir(undefined, undefined, undefined)).toBe('nada');
    expect(decidir(5, undefined, undefined)).toBe('enviar');
    expect(decidir(undefined, 5, undefined)).toBe('baixar');
    expect(decidir(5, 5, undefined)).toBe('nada');
    expect(decidir(6, 5, undefined)).toBe('conflito-local');
    expect(decidir(5, 6, undefined)).toBe('conflito-remoto');
    expect(decidir(7, 5, 5)).toBe('enviar');
    expect(decidir(5, 7, 5)).toBe('baixar');
    expect(decidir(8, 7, 5)).toBe('conflito-local');
    expect(decidir(7, 8, 5)).toBe('conflito-remoto');
  });
});

describe('sincronizar — reuniões', () => {
  it('reunião só local: envia sem transcricaoParcial', async () => {
    await salvarReuniao(r('a', { transcricaoParcial: { blocosConcluidos: 1, dados: {} } }));
    await sincronizar(d.drive);
    const remoto = d.porNome('reuniao-a.json')!;
    const conteudo = JSON.parse(remoto.conteudo as string);
    expect(conteudo.id).toBe('a');
    expect(conteudo.transcricaoParcial).toBeUndefined();
    expect(remoto.versao).toBe((await obterReuniao('a'))!.atualizadaEm);
  });

  it('reunião só remota: aparece localmente com o mesmo atualizadaEm', async () => {
    d.doOutro('reuniao-b.json', JSON.stringify(r('b', { atualizadaEm: 50 })), 50);
    await sincronizar(d.drive);
    expect((await obterReuniao('b'))!.atualizadaEm).toBe(50);
  });

  it('mudou só aqui: envia; numa segunda rodada nada muda', async () => {
    await salvarReuniao(r('a', { atualizadaEm: 10 }), { remota: true });
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 10 })), 10);
    await salvarEstadoSync({ chave: 'reuniao-a.json', versao: 10 });
    await salvarReuniao({ ...r('a'), ficha: { ...reuniaoExemplo.ficha, motivo: 'novo' } });
    await sincronizar(d.drive);
    expect(JSON.parse(d.porNome('reuniao-a.json')!.conteudo as string).ficha.motivo).toBe('novo');
    const { avisos } = await sincronizar(d.drive);
    expect(avisos).toEqual([]);
  });

  it('mudou nos dois: fica a mais nova, a outra vira conflito-… e há aviso', async () => {
    await salvarReuniao(r('a', { atualizadaEm: 10 }), { remota: true });
    await salvarEstadoSync({ chave: 'reuniao-a.json', versao: 10 });
    await salvarReuniao(r('a', { atualizadaEm: 20, ficha: { ...reuniaoExemplo.ficha, motivo: 'daqui' } }), { remota: true });
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 30, ficha: { ...reuniaoExemplo.ficha, motivo: 'de lá' } })), 30);
    const { avisos } = await sincronizar(d.drive);
    expect((await obterReuniao('a'))!.ficha.motivo).toBe('de lá');
    const conflito = [...d.arquivos.values()].find((a) => a.nome.startsWith('conflito-reuniao-a-'))!;
    expect(JSON.parse(conflito.conteudo as string).ficha.motivo).toBe('daqui');
    expect(avisos).toEqual([{ reuniaoId: 'a', titulo: 'de lá', ficou: 'do outro aparelho', em: 30, copiaId: [...d.arquivos].find(([, x]) => x === conflito)![0] }]);
  });

  it('primeira sincronização com versões diferentes nos dois lados conta como conflito', async () => {
    await salvarReuniao(r('a', { atualizadaEm: 40, ficha: { ...reuniaoExemplo.ficha, motivo: 'daqui' } }), { remota: true });
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 30, ficha: { ...reuniaoExemplo.ficha, motivo: 'de lá' } })), 30);
    const { avisos } = await sincronizar(d.drive);
    expect(JSON.parse(d.porNome('reuniao-a.json')!.conteudo as string).ficha.motivo).toBe('daqui');
    expect([...d.arquivos.values()].some((a) => a.nome.startsWith('conflito-reuniao-a-'))).toBe(true);
    expect(avisos[0]).toMatchObject({ reuniaoId: 'a', ficou: 'deste aparelho' });
  });

  it('reunião gravando aqui não é sobrescrita e o último trecho não sobe', async () => {
    await salvarReuniao(r('g', { estado: 'gravando', atualizadaEm: 10 }), { remota: true });
    await salvarEstadoSync({ chave: 'reuniao-g.json', versao: 10 });
    d.doOutro('reuniao-g.json', JSON.stringify(r('g', { estado: 'gravada', atualizadaEm: 99 })), 99);
    await anexarBlocoAudio('g', 0, new Blob([new Uint8Array([1])]), 0, 0, 840);
    await anexarBlocoAudio('g', 1, new Blob([new Uint8Array([2])]), 1, 840, 900);
    await sincronizar(d.drive);
    expect((await obterReuniao('g'))!.estado).toBe('gravando');
    expect(d.porNome('audio-g-0.webm')).toBeDefined();
    expect(d.porNome('audio-g-1.webm')).toBeUndefined();
  });
});

describe('sincronizar — reunião gravando no outro aparelho', () => {
  it('não desce enquanto lá estiver gravando (não aparece como gravação interrompida aqui)', async () => {
    d.doOutro('reuniao-x.json', JSON.stringify(r('x', { estado: 'gravando', atualizadaEm: 5 })), 5);
    await sincronizar(d.drive);
    expect(await obterReuniao('x')).toBeUndefined();
    d.doOutro('reuniao-x.json', JSON.stringify(r('x', { estado: 'gravada', atualizadaEm: 6 })), 6);
    await sincronizar(d.drive);
    expect((await obterReuniao('x'))!.estado).toBe('gravada');
  });
});

describe('sincronizar — áudio', () => {
  it('trechos fechados sobem com início e fim; trechos remotos descem', async () => {
    await salvarReuniao(r('a', { estado: 'gravada' }));
    await anexarBlocoAudio('a', 0, new Blob([new Uint8Array([1, 1])]), 0, 0, 840);
    await anexarBlocoAudio('a', 1, new Blob([new Uint8Array([2])]), 1, 840, 900);
    await sincronizar(d.drive);
    expect(d.porNome('audio-a-1.webm')!.props).toEqual({ inicio: '840', fim: '900' });

    d.doOutro('reuniao-b.json', JSON.stringify(r('b', { estado: 'gravada', atualizadaEm: 5 })), 5);
    d.doOutro('audio-b-0.webm', bytes(7, 7, 7), 840, { inicio: '0', fim: '840' });
    d.doOutro('audio-b-1.webm', bytes(8), 1000, { inicio: '840', fim: '1000' });
    await sincronizar(d.drive);
    const segs = await obterSegmentosAudio('b');
    expect(segs.map((s) => [s.segmento, s.inicioSeg, s.fimSeg, s.blob.size])).toEqual([[0, 0, 840, 3], [1, 840, 1000, 1]]);
  });

  it('áudio apagado aqui: some do Drive e não volta', async () => {
    await salvarReuniao(r('a', { estado: 'gravada' }));
    await anexarBlocoAudio('a', 0, new Blob([new Uint8Array([1])]), 0, 0, 840);
    await sincronizar(d.drive);
    await excluirAudio('a');
    await sincronizar(d.drive);
    expect(d.porNome('audio-a-0.webm')).toBeUndefined();
    d.doOutro('audio-a-0.webm', bytes(1), 840, { inicio: '0', fim: '840' });
    await sincronizar(d.drive);
    expect(await obterSegmentosAudio('a')).toEqual([]);
  });
});

describe('sincronizar — exclusões, grupos e padrões', () => {
  it('reunião excluída aqui: some do Drive e não volta', async () => {
    await salvarReuniao(r('a'));
    await sincronizar(d.drive);
    await excluirReuniao('a');
    await sincronizar(d.drive);
    expect(d.porNome('reuniao-a.json')).toBeUndefined();
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 1 })), 1);
    await sincronizar(d.drive);
    expect(await obterReuniao('a')).toBeUndefined();
  });

  it('reunião excluída no outro aparelho some daqui', async () => {
    await salvarReuniao(r('a'));
    const em = Date.now() + 1000; // excluída lá depois da última alteração daqui
    d.doOutro('excluidos.json', JSON.stringify([{ tipo: 'reuniao', id: 'a', em }]), em);
    await sincronizar(d.drive);
    expect(await listarReunioes()).toEqual([]);
  });

  it('grupos dos dois lados são unidos, fica o mais novo de cada', async () => {
    await salvarGrupo({ id: 'g1', nome: 'Daqui', base: {}, atualizadoEm: 5 }, { remota: true });
    await salvarGrupo({ id: 'g2', nome: 'Velho', base: {}, atualizadoEm: 1 }, { remota: true });
    d.doOutro('grupos.json', JSON.stringify([
      { id: 'g2', nome: 'Novo', base: {}, atualizadoEm: 9 },
      { id: 'g3', nome: 'De lá', base: {}, atualizadoEm: 2 },
    ]), 9);
    await sincronizar(d.drive);
    expect((await listarGrupos()).map((g) => g.nome).sort()).toEqual(['Daqui', 'De lá', 'Novo']);
    expect(JSON.parse(d.porNome('grupos.json')!.conteudo as string).map((g: any) => g.id).sort()).toEqual(['g1', 'g2', 'g3']);
  });

  it('padrões mais novos do outro aparelho entram e as chaves daqui ficam', async () => {
    await salvarConfig({ ...(await obterConfig()), geminiKey: 'MINHA', padroes: { setor: 'velho' }, padroesAtualizadosEm: 1 }, { remota: true });
    d.doOutro('padroes.json', JSON.stringify({ padroes: { setor: 'novo' }, modeloTranscricao: 't', modeloRedacao: 'r', modeloWhisper: 'w', padroesAtualizadosEm: 9 }), 9);
    await sincronizar(d.drive);
    const cfg = await obterConfig();
    expect(cfg.padroes.setor).toBe('novo');
    expect(cfg.modeloRedacao).toBe('r');
    expect(cfg.geminiKey).toBe('MINHA');
  });

  it('padrões daqui sobem sem as chaves', async () => {
    await salvarConfig({ ...(await obterConfig()), geminiKey: 'SEGREDO', groqKey: 'G', padroes: { setor: 'DE' } });
    await sincronizar(d.drive);
    const txt = d.porNome('padroes.json')!.conteudo as string;
    expect(JSON.parse(txt).padroes.setor).toBe('DE');
    expect(txt).not.toContain('SEGREDO');
    expect(txt).not.toContain('"G"');
  });

  it('transcricaoPadrao e modeloLocal não vão para padroes.json', async () => {
    await salvarConfig({ ...(await obterConfig()), padroes: { sigla: 'X' }, transcricaoPadrao: 'local', modeloLocal: 'turbo' });
    await sincronizar(d.drive);
    const json = JSON.parse(d.porNome('padroes.json')!.conteudo as string);
    expect(json).not.toHaveProperty('transcricaoPadrao');
    expect(json).not.toHaveProperty('modeloLocal');
  });

  it('mudar só a transcrição padrão não carimba padroesAtualizadosEm', async () => {
    await salvarConfig({ ...(await obterConfig()), padroes: { sigla: 'X' } });
    const antes = (await obterConfig()).padroesAtualizadosEm;
    await new Promise((res) => setTimeout(res, 5));
    await salvarConfig({ ...(await obterConfig()), transcricaoPadrao: 'groq', modeloLocal: 'turbo' });
    expect((await obterConfig()).padroesAtualizadosEm).toBe(antes);
  });
});

/** Drive que executa `antes` na primeira vez que o arquivo `nome` é baixado (simula o usuário mexendo no meio da rodada). */
function comGancho(base: Drive, nome: string, antes: () => Promise<void>): Drive {
  let feito = false;
  return {
    ...base,
    async baixarTexto(id) {
      const a = (await base.listar()).find((x) => x.id === id);
      if (!feito && a?.nome === nome) { feito = true; await antes(); }
      return base.baixarTexto(id);
    },
  };
}

describe('revisão — alterações durante a sincronização', () => {
  it('edição feita aqui durante a rodada não é sobrescrita pela versão de lá', async () => {
    await salvarReuniao(r('a', { atualizadaEm: 10 }), { remota: true });
    await salvarEstadoSync({ chave: 'reuniao-a.json', versao: 10 });
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 30, ficha: { ...reuniaoExemplo.ficha, motivo: 'de lá' } })), 30);
    const drive = comGancho(d.drive, 'reuniao-a.json', async () => {
      const atual = (await obterReuniao('a'))!;
      await salvarReuniao({ ...atual, ficha: { ...atual.ficha, motivo: 'editado aqui' } });
    });
    const res = await sincronizar(drive);
    expect((await obterReuniao('a'))!.ficha.motivo).toBe('editado aqui');
    expect(res.pendente).toBe(true);
    // a rodada seguinte vê os dois lados alterados: conflito com cópia, nada some
    const { avisos } = await sincronizar(d.drive);
    expect(avisos).toHaveLength(1);
    expect([...d.arquivos.values()].some((x) => x.nome.startsWith('conflito-reuniao-a-'))).toBe(true);
  });

  it('gravação iniciada aqui durante a rodada não é sobrescrita', async () => {
    await salvarReuniao(r('a', { estado: 'ficha', atualizadaEm: 10 }), { remota: true });
    await salvarEstadoSync({ chave: 'reuniao-a.json', versao: 10 });
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { estado: 'ficha', atualizadaEm: 30 })), 30);
    const drive = comGancho(d.drive, 'reuniao-a.json', async () => {
      await salvarReuniao({ ...(await obterReuniao('a'))!, estado: 'gravando' });
    });
    await sincronizar(drive);
    expect((await obterReuniao('a'))!.estado).toBe('gravando');
  });

  it('tela aberta com cópia antiga: salvar por cima do que veio de lá vira conflito com cópia', async () => {
    await salvarReuniao(r('a', { atualizadaEm: 10 }), { remota: true });
    await salvarEstadoSync({ chave: 'reuniao-a.json', versao: 10 });
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 10 })), 10);
    const tela = (await obterReuniao('a'))!;
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 30, ficha: { ...reuniaoExemplo.ficha, motivo: 'de lá' } })), 30);
    await sincronizar(d.drive);
    await salvarReuniao({ ...tela, ficha: { ...tela.ficha, motivo: 'tela' } });
    const { avisos } = await sincronizar(d.drive);
    const copia = [...d.arquivos.values()].find((x) => x.nome.startsWith('conflito-reuniao-a-'))!;
    expect(JSON.parse(copia.conteudo as string).ficha.motivo).toBe('de lá');
    expect(avisos[0]).toMatchObject({ reuniaoId: 'a', ficou: 'deste aparelho' });
    expect(JSON.parse(d.porNome('reuniao-a.json')!.conteudo as string).origemRemota).toBeUndefined();
  });

  it('tela que recarregou depois do download salva sem conflito', async () => {
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 30 })), 30);
    await sincronizar(d.drive);
    const tela = (await obterReuniao('a'))!;
    await salvarReuniao({ ...tela, ficha: { ...tela.ficha, motivo: 'novo' } });
    const { avisos } = await sincronizar(d.drive);
    expect(avisos).toEqual([]);
    expect([...d.arquivos.values()].some((x) => x.nome.startsWith('conflito-'))).toBe(false);
  });
});

describe('revisão — exclusões', () => {
  it('reunião reimportada depois de excluída volta a existir (exclusão mais antiga que a versão)', async () => {
    await salvarReuniao(r('a'));
    await sincronizar(d.drive);
    await excluirReuniao('a');
    await sincronizar(d.drive);
    await new Promise((res) => setTimeout(res, 5));
    await salvarReuniao(r('a', { ficha: { ...reuniaoExemplo.ficha, motivo: 'reimportada' } }));
    await sincronizar(d.drive);
    expect((await obterReuniao('a'))!.ficha.motivo).toBe('reimportada');
    expect(d.porNome('reuniao-a.json')).toBeDefined();
    expect(JSON.parse(d.porNome('excluidos.json')!.conteudo as string)).toEqual([]);
  });

  it('exclusão vinda de lá não apaga reunião que está gravando aqui', async () => {
    await salvarReuniao(r('g', { estado: 'gravando', atualizadaEm: 10 }), { remota: true });
    await anexarBlocoAudio('g', 0, new Blob([new Uint8Array([1])]), 0, 0, 30);
    d.doOutro('excluidos.json', JSON.stringify([{ tipo: 'reuniao', id: 'g', em: 20 }, { tipo: 'audio', id: 'g', em: 20 }]), 20);
    await sincronizar(d.drive);
    expect((await obterReuniao('g'))?.estado).toBe('gravando');
    expect(await obterSegmentosAudio('g')).toHaveLength(1);
  });
});

describe('revisão — falhas por item e recuperação', () => {
  it('um arquivo com defeito não impede o resto', async () => {
    d.doOutro('reuniao-ruim.json', '{ quebrado', 5);
    d.doOutro('reuniao-boa.json', JSON.stringify(r('boa', { atualizadaEm: 5 })), 5);
    d.doOutro('grupos.json', JSON.stringify([{ id: 'g1', nome: 'G', base: {}, atualizadaEm: 1 }]), 1);
    const res = await sincronizar(d.drive);
    expect(await obterReuniao('boa')).toBeDefined();
    expect((await listarGrupos()).map((g) => g.id)).toEqual(['g1']);
    expect(res.erros).toHaveLength(1);
  });

  it('o aviso de conflito traz a cópia, que pode ser recuperada como uma reunião nova', async () => {
    await salvarReuniao(r('a', { atualizadaEm: 40, ficha: { ...reuniaoExemplo.ficha, motivo: 'daqui' } }), { remota: true });
    d.doOutro('reuniao-a.json', JSON.stringify(r('a', { atualizadaEm: 30, ficha: { ...reuniaoExemplo.ficha, motivo: 'de lá' } })), 30);
    const { avisos } = await sincronizar(d.drive);
    expect(avisos[0].copiaId).toBeTruthy();
    const { recuperarCopiaConflito } = await import('../../src/sync/motor');
    const nova = await recuperarCopiaConflito(d.drive, avisos[0].copiaId!);
    expect(nova.id).not.toBe('a');
    expect(nova.ficha.motivo).toBe('de lá (versão recuperada)');
    expect((await obterReuniao(nova.id))!.ficha.motivo).toBe('de lá (versão recuperada)');
  });
});
