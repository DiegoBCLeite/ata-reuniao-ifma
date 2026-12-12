// Avalia o prompt de redação com o Gemini real, usando as fixtures de tests/fixtures/avaliacao.
// Uso: GEMINI_API_KEY=... [GEMINI_MODELO=...] npx tsx scripts/avaliar-prompts.ts
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { redigirAta } from '../src/ai/redigir';
import { avaliarVerificacoes, type Verificacao } from '../src/ai/avaliacao';
import type { Config, Ficha, Reuniao } from '../src/domain/types';
import { CONFIG_PADRAO } from '../src/storage/db';

const chave = process.env.GEMINI_API_KEY;
if (!chave) {
  console.error('Defina GEMINI_API_KEY (e, se quiser, GEMINI_MODELO).');
  process.exit(2);
}
const modelo = process.env.GEMINI_MODELO || CONFIG_PADRAO.modeloRedacao;
const cfg: Config = { geminiKey: chave, modeloTranscricao: '', modeloRedacao: modelo, modeloWhisper: '', padroes: {} };

type Fixture = {
  descricao: string;
  ficha: Partial<Ficha>;
  segmentos: Array<{ inicio: number; fim: number; falante: string; texto: string }>;
  verificacoes: Verificacao[];
};

function paraReuniao(f: Fixture, id: string): Reuniao {
  const nomes = [...new Set(f.segmentos.map((s) => s.falante))];
  const ficha: Ficha = {
    setor: 'Departamento de Ensino', sigla: 'DE-SJP', identificacao: { tipo: 'ata', numero: '1/2026' },
    modalidade: 'presencial', local: 'Sala de reuniões', data: '2026-10-13', horaInicio: '09:00',
    motivo: 'Reunião ordinária', presidente: { nome: 'Presidente', funcao: 'Chefe' }, secretario: { nome: 'Secretário', funcao: 'Servidor' },
    convocados: [], pauta: [], nomesCitaveis: [], opcoes: { incluirAusencias: true, discussaoEncaminhamentosJuntos: false },
    ...f.ficha,
  };
  return {
    id, criadaEm: 0, estado: 'conferida', ficha, presentes: [], ausentes: [], marcacoes: [], duracaoSeg: 0,
    transcricao: {
      origem: 'gemini',
      falantes: nomes.map((n, i) => ({ id: `F${i + 1}`, confianca: 'alta' as const, nomeConfirmado: n })),
      segmentos: f.segmentos.map((s, i) => ({
        id: `s${i + 1}`, inicio: s.inicio, fim: s.fim, texto: s.texto, falanteId: `F${nomes.indexOf(s.falante) + 1}`,
      })),
    },
  };
}

const dir = join(process.cwd(), 'tests', 'fixtures', 'avaliacao');
const arquivos = readdirSync(dir).filter((a) => a.endsWith('.json')).sort();
let total = 0;
let reprovadas = 0;

for (const arq of arquivos) {
  const f = JSON.parse(readFileSync(join(dir, arq), 'utf8')) as Fixture;
  console.log(`\n== ${arq}: ${f.descricao}`);
  try {
    const rascunho = await redigirAta(paraReuniao(f, arq), cfg);
    for (const r of avaliarVerificacoes(rascunho, f.verificacoes)) {
      total++;
      if (!r.aprovado) reprovadas++;
      console.log(`  ${r.aprovado ? 'APROVADO ' : 'REPROVADO'} ${JSON.stringify(r.verificacao)}`);
    }
    if (reprovadas) console.log('  --- rascunho ---\n' + JSON.stringify(rascunho, null, 2));
  } catch (e) {
    total += f.verificacoes.length;
    reprovadas += f.verificacoes.length;
    console.log(`  REPROVADO (erro): ${(e as Error).message}`);
  }
}

console.log(`\nResumo: ${total - reprovadas}/${total} verificações aprovadas (modelo ${modelo}).`);
process.exit(reprovadas ? 1 : 0);
