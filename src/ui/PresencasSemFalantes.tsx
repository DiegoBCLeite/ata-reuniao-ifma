import { useState } from 'preact/hooks';
import type { Reuniao } from '../domain/types';
import { salvarReuniao } from '../storage/db';
import { MarcarPresencas, marcasIniciais, presencasDeMarcas, type Marca } from './componentes/MarcarPresencas';
import { navegar } from './router';

/** Depois de uma transcrição sem falantes (Groq ou computador): marcar presenças e seguir para a ata. */
export function PresencasSemFalantes({ reuniao }: { reuniao: Reuniao }) {
  const [marcas, setMarcas] = useState<Record<string, Marca>>(() => marcasIniciais(reuniao));
  const gerar = async () => {
    const { presentes, ausentes } = presencasDeMarcas(reuniao.ficha.convocados, marcas);
    if (reuniao.rascunho) {
      // a ata já existe: guarda o rascunho e avisa no Resultado que é preciso regenerar
      const mudou = JSON.stringify([reuniao.presentes, reuniao.ausentes]) !== JSON.stringify([presentes, ausentes]);
      await salvarReuniao({ ...reuniao, presentes, ausentes, estado: 'redigida',
        falantesAlterados: reuniao.falantesAlterados || mudou || undefined });
    } else {
      await salvarReuniao({ ...reuniao, presentes, ausentes, estado: 'conferida' });
    }
    navegar(`/reuniao/${reuniao.id}/resultado`);
  };
  return (
    <main>
      <h1>Presenças</h1>
      <p class="dica">A transcrição não identifica quem falou: marque quem esteve presente. A ata vai deduzir quem falou pelo contexto e marcar [conferir].</p>
      <section class="cartao">
        <MarcarPresencas convocados={reuniao.ficha.convocados} marcas={marcas} aoMudar={setMarcas} />
      </section>
      <button type="button" class="primario" onClick={gerar}>Gerar ata</button>
      <p><a href={`#/reuniao/${reuniao.id}/planob`}>Construir a ata em outro assistente</a></p>
    </main>
  );
}
