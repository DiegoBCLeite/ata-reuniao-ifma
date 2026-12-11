/** Mede o nível de áudio (RMS 0–1) de um stream. Devolve a função que para a medição. */
export function iniciarMedidor(stream: MediaStream, aoNivel: (n: number) => void): () => void {
  const Ctx: typeof AudioContext | undefined = globalThis.AudioContext;
  if (!Ctx) return () => {};
  let ctx: AudioContext;
  let analisador: AnalyserNode;
  let origem: MediaStreamAudioSourceNode;
  try {
    ctx = new Ctx();
    origem = ctx.createMediaStreamSource(stream);
    analisador = ctx.createAnalyser();
    analisador.fftSize = 1024;
    origem.connect(analisador);
  } catch {
    return () => {};
  }
  const amostras = new Float32Array(analisador.fftSize);
  const timer = setInterval(() => {
    analisador.getFloatTimeDomainData(amostras);
    let soma = 0;
    for (const v of amostras) soma += v * v;
    aoNivel(Math.min(1, Math.sqrt(soma / amostras.length)));
  }, 100);
  return () => {
    clearInterval(timer);
    try { origem.disconnect(); } catch { /* ignora */ }
    void ctx.close().catch(() => {});
  };
}
