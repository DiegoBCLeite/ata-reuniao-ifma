import type { NaoRegistrada, Reuniao } from '../domain/types';

export const CONFIRMA_DESCARTE = 'Isso descarta as edições manuais da ata. Continuar?';

const MOTIVOS: Record<NaoRegistrada['motivo'], string> = {
  pedido_nao_registrar: 'Pedido para não registrar',
  fora_da_pauta: 'Fora da pauta',
  fora_da_pauta_duvida: 'Fora da pauta (dúvida)',
};
export const rotuloMotivo = (m: NaoRegistrada['motivo']): string => MOTIVOS[m] ?? m;

const mm = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const tempo = (inicio: number, fim: number): string => `${mm(inicio)}–${mm(fim)}`;

/** Tira a fala de naoRegistradas e a acrescenta, como parágrafo, ao fim da discussão. Descarta a edição manual. */
export function moverParaAta(r: Reuniao, idx: number): Reuniao {
  const rasc = r.rascunho;
  const fala = rasc?.naoRegistradas[idx];
  if (!rasc || !fala) return r;
  const { ataHtmlEditada: _descartada, ...resto } = r;
  const paragrafo = `${fala.falante} ${fala.resumo}`.trim();
  return {
    ...resto,
    rascunho: {
      ...rasc,
      discussao: [rasc.discussao.trim(), paragrafo].filter(Boolean).join('\n\n'),
      naoRegistradas: rasc.naoRegistradas.filter((_, i) => i !== idx),
    },
  };
}

/** "Ata - <motivo resumido> - dd-mm-aaaa.docx", sem caracteres inválidos em nomes de arquivo. */
export function nomeArquivoDocx(r: Reuniao): string {
  let motivo = r.ficha.motivo.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (motivo.length > 50) motivo = motivo.slice(0, 50).replace(/\s+\S*$/, '').trim() || motivo.slice(0, 50);
  const [a, m, d] = r.ficha.data.split('-');
  return ['Ata', motivo, `${d}-${m}-${a}`].filter(Boolean).join(' - ') + '.docx';
}

/** Texto simples do HTML da ata: parágrafos separados por linha em branco, tabelas com " | ". */
export function htmlParaTexto(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const blocos: string[] = [];
  for (const el of Array.from(doc.body.children)) {
    if (el.tagName === 'TABLE') {
      const linhas = Array.from(el.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.children).map((c) => (c.textContent ?? '').trim()).join(' | '));
      blocos.push(linhas.join('\n'));
    } else {
      const t = (el.textContent ?? '').trim();
      if (t) blocos.push(t);
    }
  }
  return blocos.join('\n\n');
}
