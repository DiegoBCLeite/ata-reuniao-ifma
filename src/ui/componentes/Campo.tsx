interface Props {
  rotulo: string;
  valor: string;
  aoMudar(v: string): void;
  tipo?: 'text' | 'date';
  placeholder?: string;
}

export function Campo({ rotulo, valor, aoMudar, tipo = 'text', placeholder }: Props) {
  return (
    <label class="campo">
      <span>{rotulo}</span>
      <input {...({ type: tipo } as object)} value={valor} placeholder={placeholder}
        onInput={(e) => aoMudar((e.currentTarget as HTMLInputElement).value)} />
    </label>
  );
}

export function AreaTexto({ rotulo, valor, aoMudar, linhas = 4 }:
  { rotulo: string; valor: string; aoMudar(v: string): void; linhas?: number }) {
  return (
    <label class="campo">
      <span>{rotulo}</span>
      <textarea rows={linhas} value={valor}
        onInput={(e) => aoMudar((e.currentTarget as HTMLTextAreaElement).value)} />
    </label>
  );
}
