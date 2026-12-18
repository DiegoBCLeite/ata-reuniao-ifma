import type { Ausente, Pessoa, Reuniao } from '../../domain/types';

export type Marca = { presente: boolean; motivo: string };

/** Lista de convocados para marcar presença; parte do que já está salvo, se houver. */
export function marcasIniciais(r: Reuniao): Record<string, Marca> {
  const marcas: Record<string, Marca> = {};
  for (const c of r.ficha.convocados) {
    const ausente = r.ausentes.find((a) => a.pessoa.nome === c.nome);
    marcas[c.nome] = { presente: !ausente, motivo: ausente?.motivo ?? 'Ausente' };
  }
  return marcas;
}

export function presencasDeMarcas(convocados: Pessoa[], m: Record<string, Marca>): { presentes: Pessoa[]; ausentes: Ausente[] } {
  return {
    presentes: convocados.filter((c) => m[c.nome]?.presente ?? true),
    ausentes: convocados.filter((c) => !(m[c.nome]?.presente ?? true))
      .map((pessoa) => ({ pessoa, motivo: m[pessoa.nome]?.motivo.trim() || 'Ausente' })),
  };
}

/** Uma caixa "presente" por convocado; quem falta ganha o campo do motivo. */
export function MarcarPresencas({ convocados, marcas, aoMudar }: {
  convocados: Pessoa[]; marcas: Record<string, Marca>; aoMudar(m: Record<string, Marca>): void;
}) {
  const marcar = (nome: string, m: Partial<Marca>) =>
    aoMudar({ ...marcas, [nome]: { ...(marcas[nome] ?? { presente: true, motivo: 'Ausente' }), ...m } });
  return (
    <>
      {convocados.map((c) => {
        const m = marcas[c.nome] ?? { presente: true, motivo: 'Ausente' };
        return (
          <div class="linha" key={c.nome}>
            <label class="marcar"><input type="checkbox" checked={m.presente}
              onChange={(e) => marcar(c.nome, { presente: (e.currentTarget as HTMLInputElement).checked })} />
              {c.nome} — presente</label>
            {!m.presente && (
              <input aria-label={`Motivo da ausência de ${c.nome}`} value={m.motivo}
                onInput={(e) => marcar(c.nome, { motivo: (e.currentTarget as HTMLInputElement).value })} />
            )}
          </div>
        );
      })}
    </>
  );
}
