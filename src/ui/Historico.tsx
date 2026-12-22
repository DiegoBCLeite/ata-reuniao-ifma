import { useEffect, useRef, useState } from 'preact/hooks';
import type { EstadoReuniao, Reuniao } from '../domain/types';
import {
  exportarGruposEConfig, exportarReuniao, importarGruposEConfig, importarReuniao,
} from '../export/zipReuniao';
import { excluirAudio, excluirReuniao, listarReunioes, salvarReuniao, tamanhoAudio } from '../storage/db';
import { navegar } from './router';
import { gravandoEmOutraAba, obterSessao } from './sessaoGravacao';

const ROTULO: Record<EstadoReuniao, string> = {
  ficha: 'Só a ficha', gravando: 'Gravando', pausada: 'Gravação pausada', gravada: 'Gravada',
  transcrita: 'Transcrita', conferida: 'Falantes conferidos', redigida: 'Ata redigida',
};
const MB = 1024 * 1024;
const mb = (bytes: number) => (bytes / MB).toFixed(1).replace('.', ',') + ' MB';
const dataBR = (iso: unknown) => (typeof iso === 'string' && iso ? iso.split('-').reverse().join('/') : '—');

function rotaDe(r: Reuniao): string {
  if (r.estado === 'gravada' || r.estado === 'transcrita') return `/reuniao/${r.id}/processar`;
  if (r.estado === 'conferida' || r.estado === 'redigida') return `/reuniao/${r.id}/resultado`;
  return `/reuniao/${r.id}/gravar`;
}

function nomeZip(r: Reuniao): string {
  let motivo = String(r.ficha?.motivo ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (motivo.length > 50) motivo = motivo.slice(0, 50).replace(/\s+\S*$/, '').trim() || motivo.slice(0, 50);
  return ['reuniao', typeof r.ficha?.data === 'string' ? r.ficha.data : '', motivo].filter(Boolean).join('-') + '.zip';
}

function baixar(blob: Blob, nome: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const mensagemDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Item = { reuniao: Reuniao; bytes: number };
type Aviso = { tipo: 'ok' | 'erro'; texto: string };

export function Historico() {
  const [itens, setItens] = useState<Item[] | null>(null);
  const [uso, setUso] = useState<{ usage: number; quota: number } | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [outraAba, setOutraAba] = useState<string[]>([]);
  const inputZip = useRef<HTMLInputElement>(null);
  const inputJson = useRef<HTMLInputElement>(null);

  const carregar = async () => {
    setOutraAba(await gravandoEmOutraAba());
    const todas = await listarReunioes();
    setItens(await Promise.all(todas.map(async (reuniao) => ({ reuniao, bytes: await tamanhoAudio(reuniao.id) }))));
    try {
      const est = await navigator.storage?.estimate?.();
      setUso(est && est.usage !== undefined && est.quota ? { usage: est.usage, quota: est.quota } : null);
    } catch { setUso(null); }
  };
  useEffect(() => { void carregar(); }, []);

  const tentar = async (acao: () => Promise<string | void>) => {
    try {
      const msg = await acao();
      if (msg) setAviso({ tipo: 'ok', texto: msg });
      await carregar();
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagemDe(e) });
    }
  };

  const reprocessar = (r: Reuniao) => {
    if (!confirm('Isso apaga a transcrição e a ata desta reunião e processa o áudio de novo. Continuar?')) return;
    void tentar(async () => {
      const limpa: Reuniao = {
        ...r, estado: 'gravada', presentes: [], ausentes: [],
        transcricao: undefined, transcricaoParcial: undefined, rascunho: undefined, ataHtmlEditada: undefined,
        falantesAlterados: undefined,
      };
      await salvarReuniao(limpa);
      navegar(`/reuniao/${r.id}/processar`);
    });
  };
  const apagarAudio = (r: Reuniao) => {
    if (!confirm('Apagar só o áudio desta reunião? A ata e a transcrição ficam guardadas.')) return;
    void tentar(async () => { await excluirAudio(r.id); return 'Áudio apagado.'; });
  };
  const excluir = (r: Reuniao) => {
    if (!confirm('Excluir esta reunião e o áudio? Não dá para desfazer.')) return;
    void tentar(async () => { await excluirReuniao(r.id); return 'Reunião excluída.'; });
  };
  const exportar = (r: Reuniao) => void tentar(async () => { baixar(await exportarReuniao(r.id), nomeZip(r)); });

  const aoEscolherZip = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const arquivo = input.files?.[0];
    input.value = '';
    if (!arquivo) return;
    void tentar(async () => { await importarReuniao(arquivo); return 'Reunião importada.'; });
  };
  const aoEscolherJson = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const arquivo = input.files?.[0];
    input.value = '';
    if (!arquivo) return;
    void tentar(async () => { await importarGruposEConfig(arquivo); return 'Grupos e configurações importados. Suas chaves de API foram mantidas.'; });
  };

  return (
    <main>
      <h1>Histórico</h1>
      <a href="#/">Voltar</a>
      {uso && <p class="dica">{`Usando ${mb(uso.usage)} de ${mb(uso.quota)}`}</p>}
      {aviso && <p class={aviso.tipo === 'erro' ? 'erros' : 'ok'} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>{aviso.texto}</p>}
      {itens === null && <p>Carregando…</p>}
      {itens?.length === 0 && <p>Nenhuma reunião guardada neste aparelho.</p>}
      {itens?.map(({ reuniao: r, bytes }) => {
        const ativa = !!obterSessao(r.id) || outraAba.includes(r.id);
        // sem ata, o áudio é a única fonte da reunião: apagá-lo perderia tudo
        const temAta = !!(r.rascunho || r.ataHtmlEditada);
        return (
          <section class="cartao" key={r.id}>
            <h2>{r.ficha?.motivo || 'Reunião sem motivo'}</h2>
            <p>
              <span>{dataBR(r.ficha?.data)}</span> · <span class="selo">{ROTULO[r.estado] ?? '—'}</span> ·{' '}
              <span>{bytes > 0 ? `Áudio: ${mb(bytes)}` : 'Sem áudio'}</span>
            </p>
            {ativa && <p class="dica">Gravação em andamento: abra a reunião para continuar.</p>}
            <div class="acoes">
              <button type="button" class="primario" onClick={() => navegar(rotaDe(r))}>Abrir</button>
              <button type="button" class="secundario" disabled={ativa || bytes === 0} onClick={() => reprocessar(r)}>Reprocessar</button>
              <button type="button" class="secundario" disabled={ativa || bytes === 0 || !temAta}
                title={!temAta && bytes > 0 ? 'Disponível depois que a ata for redigida: sem a ata, o áudio é o único registro da reunião.' : undefined}
                onClick={() => apagarAudio(r)}>Apagar só o áudio</button>
              <button type="button" class="secundario" onClick={() => exportar(r)}>Exportar</button>
              <button type="button" class="perigo" disabled={ativa} onClick={() => excluir(r)}>Excluir</button>
            </div>
          </section>
        );
      })}
      <div class="acoes">
        <button type="button" class="primario" onClick={() => inputZip.current?.click()}>Importar reunião</button>
        <input ref={inputZip} type="file" accept=".zip" hidden onChange={aoEscolherZip} />
      </div>
      <details class="dados-reuniao">
        <summary>Configurações e grupos</summary>
        <p class="dica">Leva seus grupos e padrões para outro aparelho. As chaves de API nunca são exportadas.</p>
        <div class="acoes">
          <button type="button" class="secundario"
            onClick={() => void tentar(async () => { baixar(await exportarGruposEConfig(), 'grupos-e-configuracoes.json'); })}>
            Exportar grupos e configurações
          </button>
          <button type="button" class="secundario" onClick={() => inputJson.current?.click()}>Importar grupos e configurações</button>
          <input ref={inputJson} type="file" accept=".json" hidden onChange={aoEscolherJson} />
        </div>
      </details>
    </main>
  );
}
