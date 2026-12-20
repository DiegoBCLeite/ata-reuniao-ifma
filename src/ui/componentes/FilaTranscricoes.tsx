import { useEffect, useState } from 'preact/hooks';
import { NOME_OPCAO } from '../../ai/motores';
import type { Config, OpcaoTranscricao } from '../../domain/types';
import { aoMudarFila, cancelar, dispensar, tentarDeNovo, trocarOpcao, type VistaItem } from '../../fila/fila';
import { obterConfig } from '../../storage/db';
import { navegar } from '../router';
import { Progresso } from './Progresso';
import { EscolhaTranscricao, comConfirmacao, faltaChave } from './EscolhaTranscricao';

function estado(i: VistaItem): string {
  switch (i.estado) {
    case 'na-fila': return 'Na fila';
    case 'transcrevendo': return 'Transcrevendo'; // o percentual fica na barra logo abaixo
    case 'pronta': return 'Pronta para conferir';
    case 'erro': return `Erro: ${i.erro ?? 'a transcrição falhou.'}`;
    case 'ja-transcrita': return 'Já transcrita no outro aparelho';
  }
}

/** Trocar a opção de um item com erro, ali mesmo na lista. */
function Troca({ item, aoFechar }: { item: VistaItem; aoFechar(): void }) {
  const [cfg, setCfg] = useState<Config | undefined>();
  const [opcao, setOpcao] = useState<OpcaoTranscricao>(item.opcao);
  useEffect(() => { void obterConfig().then(setCfg); }, []);
  if (!cfg) return null;
  const usar = async () => {
    const id = item.reuniaoId;
    if (await comConfirmacao(opcao, cfg, (a) => (a ? trocarOpcao(id, opcao, a) : trocarOpcao(id, opcao)))) aoFechar();
  };
  return (
    <div class="cartao">
      <EscolhaTranscricao cfg={cfg} valor={opcao} aoMudar={setOpcao} />
      <button type="button" class="primario" disabled={!!faltaChave(opcao, cfg)} onClick={usar}>Usar esta opção</button>
      <button type="button" class="secundario" onClick={aoFechar}>Fechar</button>
    </div>
  );
}

/** Seção "Transcrições" do início: a fila em segundo plano. */
export function FilaTranscricoes() {
  const [itens, setItens] = useState<VistaItem[]>([]);
  const [trocando, setTrocando] = useState<string | undefined>();
  useEffect(() => aoMudarFila(setItens), []);
  if (itens.length === 0) return null;
  const conferir = async (id: string) => { await dispensar(id); navegar(`/reuniao/${id}/processar`); };
  const tentar = async (i: VistaItem) => {
    const cfg = await obterConfig();
    await comConfirmacao(i.opcao, cfg, (a) => (a ? tentarDeNovo(i.reuniaoId, a) : tentarDeNovo(i.reuniaoId)));
  };
  return (
    <section class="cartao" aria-label="Transcrições">
      <h2>Transcrições</h2>
      {itens.map((i) => (
        <div class="banner-item" key={i.reuniaoId}>
          <span>{i.titulo} — {NOME_OPCAO[i.opcao]}</span>
          <strong>{estado(i)}</strong>
          {i.estado === 'transcrevendo' && <Progresso compacto pct={i.pct ?? 0} rotulo={i.etapa ?? 'Preparando…'} />}
          {(i.estado === 'na-fila' || i.estado === 'transcrevendo') && (
            <button type="button" class="secundario" onClick={() => void cancelar(i.reuniaoId)}>Cancelar</button>
          )}
          {i.estado === 'pronta' && <button type="button" class="primario" onClick={() => void conferir(i.reuniaoId)}>Conferir</button>}
          {i.estado === 'erro' && (
            <>
              <button type="button" class="primario" onClick={() => void tentar(i)}>Tentar de novo</button>
              <button type="button" class="secundario" onClick={() => setTrocando(i.reuniaoId)}>Trocar opção</button>
            </>
          )}
          {i.estado === 'ja-transcrita' && <button type="button" class="secundario" onClick={() => void dispensar(i.reuniaoId)}>Ok</button>}
          {trocando === i.reuniaoId && i.estado === 'erro' && <Troca item={i} aoFechar={() => setTrocando(undefined)} />}
        </div>
      ))}
    </section>
  );
}
