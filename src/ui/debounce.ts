/** Debounce com o último valor, que pode ser descarregado (disparado já) ou cancelado. */
export function criarDebounce<T>(fn: (valor: T) => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendente: { valor: T } | undefined;
  const disparar = () => {
    timer = undefined;
    const p = pendente;
    pendente = undefined;
    if (p) fn(p.valor);
  };
  return {
    chamar(valor: T) {
      pendente = { valor };
      if (timer) clearTimeout(timer);
      timer = setTimeout(disparar, ms);
    },
    descarregar() {
      if (timer) clearTimeout(timer);
      disparar();
    },
    cancelar() {
      if (timer) clearTimeout(timer);
      timer = undefined;
      pendente = undefined;
    },
  };
}
