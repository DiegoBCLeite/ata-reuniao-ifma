/** Mantém a tela acesa (Wake Lock). Sem suporte no navegador, não faz nada. */
export class TelaAcesa {
  private sentinela: WakeLockSentinel | null = null;

  get ativa(): boolean { return this.sentinela !== null; }

  /** Pede o lock se ainda não houver um ativo. */
  async adquirir(): Promise<void> {
    if (this.sentinela || !navigator.wakeLock) return;
    try {
      const s = await navigator.wakeLock.request('screen');
      s.addEventListener('release', () => { if (this.sentinela === s) this.sentinela = null; });
      this.sentinela = s;
    } catch { /* negado (ex.: bateria baixa): a gravação segue */ }
  }

  async liberar(): Promise<void> {
    const s = this.sentinela;
    this.sentinela = null;
    try { await s?.release(); } catch { /* ignora */ }
  }
}
