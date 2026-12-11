import { useEffect, useRef } from 'preact/hooks';
import { obterSegmentosAudio } from '../../storage/db';

type SegAudio = { inicioSeg: number; blob: Blob };

/** Toca trechos [inicio, fim] (s, tempo absoluto da reunião) do áudio guardado em segmentos. */
export function useTocadorTrecho(reuniaoId: string) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const segmentos = useRef<SegAudio[] | null>(null);
  const urls = useRef(new Map<SegAudio, string>());
  const fimAbs = useRef(0);
  const inicioSegAtual = useRef(0);

  useEffect(() => {
    const a = new Audio();
    audio.current = a;
    a.addEventListener('timeupdate', () => {
      if (a.currentTime >= fimAbs.current - inicioSegAtual.current) a.pause();
    });
    return () => {
      a.pause();
      audio.current = null;
      segmentos.current = null;
      urls.current.forEach((u) => URL.revokeObjectURL(u));
      urls.current.clear();
    };
  }, [reuniaoId]);

  return async (inicio: number, fim: number): Promise<void> => {
    const a = audio.current;
    if (!a) return;
    segmentos.current ??= (await obterSegmentosAudio(reuniaoId)).slice().sort((x, y) => x.inicioSeg - y.inicioSeg);
    const lista = segmentos.current;
    const seg = [...lista].reverse().find((s) => s.inicioSeg <= inicio) ?? lista[0];
    if (!seg) return;
    let url = urls.current.get(seg);
    if (!url) { url = URL.createObjectURL(seg.blob); urls.current.set(seg, url); }
    if (a.getAttribute('data-url') !== url) { a.src = url; a.setAttribute('data-url', url); }
    inicioSegAtual.current = seg.inicioSeg;
    fimAbs.current = fim;
    a.currentTime = Math.max(0, inicio - seg.inicioSeg);
    await a.play();
  };
}

export function BotaoTrecho({ inicio, fim, tocar }: { inicio: number; fim: number; tocar(i: number, f: number): Promise<void> }) {
  return (
    <button type="button" class="secundario" aria-label={`Ouvir trecho de ${Math.round(inicio)} s`}
      onClick={() => { void tocar(inicio, fim).catch(() => {}); }}>▶</button>
  );
}
