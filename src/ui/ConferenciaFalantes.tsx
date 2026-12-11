import { useState } from 'preact/hooks';
import type { Ausente, Pessoa, Reuniao, Transcricao } from '../domain/types';
import { salvarReuniao } from '../storage/db';
import { aplicarNome, calcularPresentes, podeGerarAta, reatribuirSegmento, sugerirAusentes } from './conferencia';
import { BotaoTrecho, useTocadorTrecho } from './componentes/TocadorTrecho';
import { navegar } from './router';

const OUTRA = '__outra__';
const IGNORAR = '__ignorar__';
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const SELO = { alta: 'Confiança alta', media: 'Confiança média', baixa: 'Confiança baixa' } as const;

function SeletorNome({ rotulo, valor, convocados, nomesExtras, aoEscolher }: {
  rotulo: string; valor: string | undefined; convocados: Pessoa[]; nomesExtras: string[];
  aoEscolher(nome: string | null): void;
}) {
  const atual = valor === undefined ? '' : valor === '' ? IGNORAR : valor;
  return (
    <select aria-label={rotulo} value={atual} onChange={(e) => {
      const v = (e.currentTarget as HTMLSelectElement).value;
      if (v === '') return;
      if (v === IGNORAR) return aoEscolher(null);
      if (v === OUTRA) {
        const nome = window.prompt('Nome da pessoa:')?.trim();
        if (nome) aoEscolher(nome);
        return;
      }
      aoEscolher(v);
    }}>
      <option value="">Escolher nome…</option>
      {convocados.map((c) => <option key={c.nome} value={c.nome}>{c.nome}</option>)}
      {nomesExtras.map((n) => <option key={n} value={n}>{n}</option>)}
      <option value={OUTRA}>Outra pessoa…</option>
      <option value={IGNORAR}>Ignorar ruído</option>
    </select>
  );
}

export function ConferenciaFalantes({ reuniao, transcricao }: { reuniao: Reuniao; transcricao: Transcricao }) {
  const [t, setT] = useState<Transcricao>(transcricao);
  const [aba, setAba] = useState<'falantes' | 'transcricao'>('falantes');
  const convocados = reuniao.ficha.convocados;
  // ao voltar da ata para corrigir, os motivos de ausência já informados são mantidos
  const [editadas, setEditadas] = useState<Record<string, Partial<Ausente> & { presente?: boolean }>>(
    () => Object.fromEntries(reuniao.ausentes.map((a) => [a.pessoa.nome, { motivo: a.motivo }])));
  const tocar = useTocadorTrecho(reuniao.id);

  const extras = [...new Set(t.falantes.map((f) => f.nomeConfirmado).filter((n): n is string => !!n))]
    .filter((n) => !convocados.some((c) => c.nome === n));

  const ausentesBase = sugerirAusentes(t, convocados);
  const ausentes: Ausente[] = ausentesBase
    .filter((a) => !editadas[a.pessoa.nome]?.presente)
    .map((a) => ({ pessoa: a.pessoa, motivo: editadas[a.pessoa.nome]?.motivo ?? a.motivo }));
  const marcadosPresentes = ausentesBase.filter((a) => editadas[a.pessoa.nome]?.presente).map((a) => a.pessoa);

  const gerar = async () => {
    const presentes = [...calcularPresentes(t, convocados), ...marcadosPresentes];
    if (reuniao.rascunho) {
      // a ata já existe: guarda o rascunho (e a edição manual) e avisa no Resultado que é preciso regenerar
      const mudou = JSON.stringify([reuniao.transcricao, reuniao.presentes, reuniao.ausentes])
        !== JSON.stringify([t, presentes, ausentes]);
      await salvarReuniao({
        ...reuniao, transcricao: t, presentes, ausentes, estado: 'redigida',
        falantesAlterados: reuniao.falantesAlterados || mudou || undefined,
      });
    } else {
      await salvarReuniao({ ...reuniao, transcricao: t, presentes, ausentes, estado: 'conferida' });
    }
    navegar(`/reuniao/${reuniao.id}/resultado`);
  };

  return (
    <main>
      <h1>Conferência de falantes</h1>
      <div class="abas" role="tablist">
        <button type="button" role="tab" class={aba === 'falantes' ? 'primario' : 'secundario'} aria-selected={aba === 'falantes'}
          onClick={() => setAba('falantes')}>Falantes</button>
        <button type="button" role="tab" class={aba === 'transcricao' ? 'primario' : 'secundario'} aria-selected={aba === 'transcricao'}
          onClick={() => setAba('transcricao')}>Transcrição</button>
      </div>

      {aba === 'falantes' && t.falantes.map((f) => {
        const trechos = t.segmentos.filter((s) => s.falanteId === f.id).slice(0, 2);
        return (
          <section class="cartao" key={f.id}>
            <h2>{f.id}{f.nomeSugerido ? ` — sugerido: ${f.nomeSugerido}` : ''}</h2>
            <span class={`selo selo-${f.confianca}`}>{SELO[f.confianca]}</span>
            {trechos.map((s) => (
              <p key={s.id} class="trecho"><BotaoTrecho inicio={s.inicio} fim={s.fim} tocar={tocar} /> {s.texto}</p>
            ))}
            <SeletorNome rotulo={`Nome do falante ${f.id}`} valor={f.nomeConfirmado} convocados={convocados} nomesExtras={extras}
              aoEscolher={(n) => setT((x) => aplicarNome(x, f.id, n))} />
          </section>
        );
      })}

      {aba === 'transcricao' && (
        <ol class="segmentos">
          {t.segmentos.map((s) => {
            const f = t.falantes.find((x) => x.id === s.falanteId);
            return (
              <li key={s.id}>
                <span class="dica">{fmt(s.inicio)}</span> <BotaoTrecho inicio={s.inicio} fim={s.fim} tocar={tocar} /> {s.texto}
                <SeletorNome rotulo={`Nome do trecho ${s.id}`} valor={f?.nomeConfirmado} convocados={convocados} nomesExtras={extras}
                  aoEscolher={(n) => setT((x) => reatribuirSegmento(x, s.id, n))} />
              </li>
            );
          })}
        </ol>
      )}

      <h2>Ausentes sugeridos</h2>
      {ausentesBase.length === 0 && <p class="dica">Todos os convocados falaram.</p>}
      {ausentesBase.map((a) => {
        const ed = editadas[a.pessoa.nome] ?? {};
        return (
          <div class="linha" key={a.pessoa.nome}>
            <strong>{a.pessoa.nome}</strong>
            <input aria-label={`Motivo da ausência de ${a.pessoa.nome}`} value={ed.motivo ?? a.motivo} disabled={!!ed.presente}
              onInput={(e) => setEditadas({ ...editadas, [a.pessoa.nome]: { ...ed, motivo: (e.currentTarget as HTMLInputElement).value } })} />
            <label class="marcar"><input type="checkbox" checked={!!ed.presente}
              onChange={(e) => setEditadas({ ...editadas, [a.pessoa.nome]: { ...ed, presente: (e.currentTarget as HTMLInputElement).checked } })} />
              Estava presente</label>
          </div>
        );
      })}

      {!podeGerarAta(t) && <p class="dica">Dê um nome (ou ignore) cada falante para liberar a ata.</p>}
      <button type="button" class="primario grande" disabled={!podeGerarAta(t)} onClick={() => { void gerar(); }}>Gerar ata</button>
    </main>
  );
}
