export type Microfone = { deviceId: string; label: string };
/** `padrao`: nome do microfone que o sistema usa como padrão (quando o navegador informa). */
export type ListaMicrofones = { padrao?: string; microfones: Microfone[] };

// entradas "virtuais" do Chrome que só repetem um aparelho real
const VIRTUAIS = ['default', 'communications'];

async function entradas(): Promise<MediaDeviceInfo[]> {
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
}

/**
 * Lista os microfones com o nome real. O navegador só revela os nomes depois da permissão do
 * microfone: se vierem sem nome, pede a permissão uma vez (abre e fecha o microfone) e lista de novo.
 */
export async function listarMicrofones(): Promise<ListaMicrofones> {
  let lista = await entradas();
  if (lista.length && lista.some((d) => !d.label)) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      lista = await entradas();
    } catch { /* permissão negada: segue sem nomes */ }
  }
  const padrao = lista.find((d) => d.deviceId === 'default')?.label.replace(/^(Padrão|Default)\s*-\s*/i, '').trim();
  const microfones = lista.filter((d) => !VIRTUAIS.includes(d.deviceId))
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microfone ${i + 1}` }));
  return padrao ? { padrao, microfones } : { microfones };
}
