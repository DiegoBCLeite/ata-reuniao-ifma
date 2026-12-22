import { useEffect, useState } from 'preact/hooks';

export function caminhoAtual(): string {
  const h = window.location.hash.replace(/^#/, '');
  return h === '' ? '/' : h;
}

export function navegar(caminho: string): void {
  window.location.hash = '#' + caminho;
}

/** Troca a página atual sem deixá-la no histórico (o botão voltar não cai num desvio). */
export function substituir(caminho: string): void {
  window.location.replace('#' + caminho);
}

export function useCaminho(): string {
  const [caminho, setCaminho] = useState(caminhoAtual());
  useEffect(() => {
    const aoMudar = () => setCaminho(caminhoAtual());
    window.addEventListener('hashchange', aoMudar);
    aoMudar();
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);
  return caminho;
}
