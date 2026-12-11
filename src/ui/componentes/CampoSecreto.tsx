import { useState } from 'preact/hooks';

export function CampoSecreto({ rotulo, valor, aoMudar }: { rotulo: string; valor: string; aoMudar(v: string): void }) {
  const [visivel, setVisivel] = useState(false);
  const id = `secreto-${rotulo.replace(/\s+/g, '-')}`;
  return (
    <div class="campo">
      <label for={id}>{rotulo}</label>
      <div class="linha">
        <input id={id} {...({ type: visivel ? 'text' : 'password' } as object)} value={valor} autocomplete="off"
          onInput={(e) => aoMudar((e.currentTarget as HTMLInputElement).value)} />
        <button type="button" class="secundario" aria-label={`${visivel ? 'Ocultar' : 'Mostrar'} ${rotulo}`}
          onClick={() => setVisivel(!visivel)}>
          {visivel ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
    </div>
  );
}
