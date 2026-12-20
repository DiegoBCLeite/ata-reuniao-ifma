/** Ícones de traço, desenhados para o app (24×24, traço 1,75). */
const TRACOS = {
  inicio: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z',
  nova: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  historico: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4v4h4M12 7.5V12l3 2',
  grupos: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8',
  config: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-1.9 1.1l-.3 2h-3.8l-.3-2a7 7 0 0 1-1.9-1.1l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-3l-1.6-1.2 2-3.4 1.9.7a7 7 0 0 1 1.9-1.1l.3-2h3.8l.3 2a7 7 0 0 1 1.9 1.1l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 3z',
  seta: 'M9 5l7 7-7 7',
  voltar: 'M15 5l-7 7 7 7',
} as const;

export type NomeIcone = keyof typeof TRACOS;

export function Icone({ nome, class: classe }: { nome: NomeIcone; class?: string }) {
  return (
    <svg class={classe ?? 'icone'} viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
      stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <path d={TRACOS[nome]} />
    </svg>
  );
}

/** Só o símbolo da marca IF (grade de quadrados e círculo), sem o nome. */
export function SimboloIF({ class: classe }: { class?: string }) {
  const q = [[28, 4], [52, 4], [4, 28], [28, 28], [4, 52], [28, 52], [52, 52], [4, 76], [28, 76]];
  return (
    <svg class={classe} viewBox="0 0 76 100" aria-hidden="true" focusable="false">
      <g fill="#2f9e41">{q.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="20" height="20" rx="2" />)}</g>
      <circle cx="14" cy="14" r="11" fill="#cd191e" />
    </svg>
  );
}
