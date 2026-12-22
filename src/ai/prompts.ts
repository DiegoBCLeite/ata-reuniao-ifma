import { romano } from '../ata/montarAta';
import type { Ficha, Pessoa, Transcricao } from '../domain/types';
import { LIMITE_DEPENDENCIA, SITUACAO_TEXTO, ehConselho, encaminhamentoDe, listaDisciplinas } from '../ata/conselho';

export const NOME_RUIDO = 'Ruído/fala não identificada';

function dois(n: number): string {
  return String(n).padStart(2, '0');
}

/** "mm:ss" (ou "hh:mm:ss" a partir de 1 h). */
export function formatarTempo(seg: number): string {
  const t = Math.max(0, Math.floor(seg));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h > 0 ? `${dois(h)}:${dois(m)}:${dois(s)}` : `${dois(m)}:${dois(s)}`;
}

/** Só o Gemini identifica quem fala; a Groq e o Whisper no computador não. */
export function semFalantes(t: Transcricao): boolean {
  return t.origem !== 'gemini';
}

/** Uma linha `[mm:ss] Nome: texto` por segmento, em ordem de tempo (`[mm:ss] texto` sem falantes identificados). */
export function formatarTranscricao(t: Transcricao, semNomes = semFalantes(t)): string {
  if (semNomes) {
    return [...t.segmentos].sort((a, b) => a.inicio - b.inicio).map((s) => `[${formatarTempo(s.inicio)}] ${s.texto}`).join('\n');
  }
  const nomes = new Map<string, string>();
  for (const f of t.falantes) {
    if (f.nomeConfirmado === '') nomes.set(f.id, NOME_RUIDO);
    else nomes.set(f.id, f.nomeConfirmado || f.nomeSugerido || f.id);
  }
  return [...t.segmentos]
    .sort((a, b) => a.inicio - b.inicio)
    .map((s) => `[${formatarTempo(s.inicio)}] ${nomes.get(s.falanteId) ?? s.falanteId}: ${s.texto}`)
    .join('\n');
}

/** Regras extras do Conselho de Classe Deliberativo (Res. CONEPE/IFMA nº 3/2022); vazio nas demais reuniões. */
export function regrasConselho(ficha: Ficha): string {
  if (!ehConselho(ficha)) return '';
  const corrigido = ficha.conselho;
  const linhaSem = (c: NonNullable<Ficha['conselho']>) => c.semRecurso.length
    ? c.semRecurso.map((s) => `  · ${s.estudante} – ${SITUACAO_TEXTO[s.situacao]} – ${listaDisciplinas(s.disciplinas).join('; ') || '(disciplinas não informadas)'}`).join('\n')
    : '  (nenhum)';
  const linhaRes = (c: NonNullable<Ficha['conselho']>) => c.resultado.length
    ? c.resultado.map((r) => {
      const d = listaDisciplinas(r.disciplinas);
      return `  · ${r.estudante} – reprovado(a) em: ${d.join('; ') || 'nenhuma'} (total ${d.length}) – ${encaminhamentoDe(r)}`;
    }).join('\n')
    : '  (nenhum)';
  const quadros = corrigido
    ? `QUADROS CORRIGIDOS PELO USUÁRIO (prevalecem sobre a transcrição; devolva-os iguais em "conselho" e, se a transcrição divergir, escreva [conferir] no ponto da divergência):
- Estudantes sem recurso ou sem prova final:
${linhaSem(corrigido)}
- Resultado final:
${linhaRes(corrigido)}`
    : `QUADROS (extraia da transcrição; o sistema monta as tabelas e calcula total e encaminhamento, não as escreva na discussão):
- "conselho.semRecurso": cada estudante que o coordenador apresentou como reprovado SEM recurso ou SEM prova final (reprovado por falta), com "situacao" "sem-recurso" ou "sem-prova-final" e "disciplinas" separadas por ponto e vírgula.
- "conselho.resultado": um item por estudante tratado na reunião (com ou sem recurso), com "disciplinas" = as disciplinas em que ele PERMANECE reprovado depois das votações, separadas por ponto e vírgula (vazio se foi aprovado em todas).
- Grafe os nomes como nos nomes citáveis; se o nome ou a disciplina não estiver claro, acrescente [conferir]. Não invente estudantes nem disciplinas; se a reunião não citar nenhum, devolva listas vazias.`;
  return `

CONSELHO DE CLASSE DELIBERATIVO (Resolução CONEPE/IFMA nº 3/2022)
Esta reunião é um Conselho de Classe Final Deliberativo de uma turma, que delibera em grau de recurso sobre a aprovação ou reprovação de estudantes após a recuperação final. Os recursos, estudantes e disciplinas NÃO foram informados antes da reunião: identifique-os pela transcrição. O rito é: apresentação dos estudantes reprovados sem recurso ou sem prova final; depois, recurso por recurso e disciplina por disciplina, leitura do recurso pelo coordenador, parecer do(s) professor(es) da disciplina, manifestações (assistência estudantil, NAPNE, docentes) e votação.
Na discussão:
- Abra um parágrafo para cada recurso ("Recurso nº 01, do(a) estudante Fulano, nas disciplinas…"), na ordem em que foram tratados, numerando os recursos nessa ordem se a reunião não os numerar.
- Resuma o pedido do estudante em uma frase; NÃO transcreva a leitura do recurso.
- Cite em discurso direto o essencial do parecer do docente de cada disciplina e das manifestações, com quem as fez, respeitado o sigilo abaixo.
- Sigilo (arts. 7º, VI, e 13, I): NÃO registre detalhes de saúde, deficiência, laudos, situação familiar, social ou financeira do estudante; essas partes nunca entram entre aspas; registre só a conclusão da manifestação, em narração (ex.: "a representante do NAPNE manifestou-se favoravelmente, considerando o acompanhamento realizado").
- Registre cada votação POR DISCIPLINA, com a contagem dita na reunião (votos favoráveis, contrários e abstenções) e o resultado. Se a contagem não for dita, escreva o resultado e [conferir] no lugar dos números; nunca invente números.
- Use exatamente a expressão "Aprovado(a) em Conselho de Classe" quando o estudante for aprovado na disciplina (art. 17); quando não, "mantida a reprovação".
- Em caso de empate, o estudante é considerado aprovado, desde que tenha a frequência mínima (art. 17, § 2º). Registre o empate.
- Os representantes de turma não participam da deliberação nem da votação (art. 15, parágrafo único): se a reunião mencionar a saída ou a abstenção deles, registre.
Nos encaminhamentos: uma frase por estudante com a situação final (disciplinas em que permanece reprovado e se segue para a série seguinte ou fica retido: até ${LIMITE_DEPENDENCIA} disciplinas reprovadas, segue para a série seguinte cursando-as no próximo ano; mais de ${LIMITE_DEPENDENCIA}, fica retido na mesma série), além das demais providências acordadas.
${quadros}`;
}

/** Instruções de redação (estilo + filtragem + dados da ficha). Reutilizado pelo pacote do Claude. */
export function instrucoesRedacao(ficha: Ficha, opts?: { semFalantes?: boolean; presentes?: Pessoa[] }): string {
  const pauta = ficha.pauta.length
    ? ficha.pauta.map((p, i) => `${romano(i + 1)} – ${p}`).join('\n')
    : '(pauta não informada)';
  const nomes = ficha.nomesCitaveis.length ? ficha.nomesCitaveis.join('; ') : '(nenhum)';
  const convocados = ficha.convocados.length
    ? ficha.convocados.map((p) => `  · ${p.nome} – ${p.funcao}`).join('\n')
    : '  (lista não informada)';
  const modalidade = ficha.modalidade === 'webconferencia' ? 'webconferência' : 'presencial';
  const presentes = opts?.presentes?.length ? opts.presentes.map((p) => `${p.nome} – ${p.funcao}`).join('; ') : '(não informados)';
  const formato = opts?.semFalantes
    ? `Esta transcrição NÃO identifica quem fala: cada linha é "[mm:ss] texto" (ou "[hh:mm:ss]" a partir de uma hora). Deduza quem falou pelo contexto (por exemplo, "vou passar a fala para a Auditora Rebeca", "obrigado, professora Rebeca"), entre os presentes listados abaixo, e escreva [conferir] logo após o nome de cada pessoa a quem você atribuiu uma fala por dedução. Na dúvida, cite sem nomear (por exemplo, "Um dos participantes afirmou: “…”"). Em "naoRegistradas", use "falante": "Não identificado".
- Presentes (marcados pelo usuário): ${presentes}`
    : `Cada linha é "[mm:ss] Nome: texto" (ou "[hh:mm:ss]" a partir de uma hora). Linhas com o nome "${NOME_RUIDO}" são ruído ou voz sem identificação: se não tiverem relevância para a ata, envie-as para as falas não registradas.`;

  return `Você redige atas de reunião do Instituto Federal de Educação, Ciência e Tecnologia do Maranhão (IFMA), Campus São João dos Patos, em português do Brasil, a partir da transcrição de uma reunião. Você escreve SOMENTE a seção DISCUSSÃO, a lista de ENCAMINHAMENTOS e a lista de falas não registradas. Cabeçalho, participantes, pauta, a frase de abertura (data, hora e local) e o fecho são gerados pelo sistema: não os escreva.

DADOS DA REUNIÃO
- Motivo: ${ficha.motivo}
- Modalidade: ${modalidade}
- Local: ${ficha.local}
- Presidente: ${ficha.presidente.nome} – ${ficha.presidente.funcao}
- Secretário(a): ${ficha.secretario.nome} – ${ficha.secretario.funcao}
- Pauta, na ordem:
${pauta}
- Nomes que podem ser citados na ata (grafia correta): ${nomes}
- Participantes convocados (nome – função):
${convocados}

FORMATO DA TRANSCRIÇÃO
${formato}

GUIA DE ESTILO DA DISCUSSÃO
- Registro formal, parágrafos corridos. Separe os parágrafos com uma linha em branco. O narrador escreve em terceira pessoa, no pretérito; as falas dos participantes vêm em DISCURSO DIRETO (veja a seção abaixo).
- NÃO escreva a frase de abertura com data, hora e local ("Aos … dias do mês de …, às …, reuniram-se…"): o sistema a coloca antes do seu texto, no mesmo parágrafo. Comece direto pelo andamento da reunião (ex.: "A Chefe do Departamento de Ensino, professora Helena Costa Barros, abriu os trabalhos e…").
- Na primeira menção, nome com cargo ou função ("o Chefe do Departamento de Ensino, professor Diego Botelho Campelo Leite"); use as funções da lista de participantes convocados. Se a função de quem fala não constar da lista, escreva o nome seguido de [conferir], sem adivinhar a função; depois, forma curta ("o professor Francisco Junior", "a Diretora", "o Coordenador").
- Verbos que introduzem a fala, seguidos de dois-pontos e aspas: informou, relatou, destacou, esclareceu, ponderou, propôs, solicitou, perguntou, respondeu, reforçou.
- Siga a ordem da pauta e as transições naturais ("Em seguida", "Na sequência", "Por fim").
- Registre decisões de forma explícita ("Não havendo manifestação contrária, ficou decidido que…").
- Seleção: a ata não é a transcrição inteira. De cada participante, cite os trechos que trazem informação, proposta, argumento, pergunta, resposta ou decisão; deixe de fora repetições, cumprimentos e falas sem conteúdo.
- Nunca invente. Em caso de dúvida sobre um número, nome ou data, marque [conferir] no texto. Pessoa citada que não esteja nos nomes citáveis nem entre os falantes deve receber [conferir] logo após o nome (ex.: "Fulano de Tal [conferir]").
- Não escreva o fecho ("Nada mais havendo a tratar…"); ele é gerado pelo sistema.

DISCURSO DIRETO (obrigatório)
- Apresente as manifestações dos participantes com as PRÓPRIAS PALAVRAS deles, entre aspas curvas “ ”, com a autoria antes da fala. Modelo: O professor Fulano de Tal afirmou: “…”. Em seguida, a pedagoga Beltrana respondeu: “…”.
- O discurso direto é a forma principal da discussão. NÃO use discurso indireto para relatar falas ("informou que…", "destacou que…", "propôs que…"): troque pela citação. A narração em terceira pessoa serve só para ligar as falas, situar o item da pauta e registrar votações, decisões e fatos sem fala (chegadas, saídas, apresentação de documentos).
- A citação é cópia LITERAL da transcrição. Só é permitido: retirar hesitações ("é…", "né", "hum") e palavras repetidas em seguida; ajustar pontuação e maiúsculas; cortar um trecho do meio, marcando o corte com […]. Não corrija a gramática, não troque palavras, não resuma dentro das aspas e não junte falas de pessoas diferentes.
- NUNCA crie uma fala. Se o conteúdo é relevante, mas a transcrição está truncada ou incompreensível, narre o fato sem aspas e escreva [conferir].
- Prefira citações de uma a três frases. Numa fala longa, cite as partes essenciais, ligadas por […] ou por uma nova introdução ("e acrescentou: “…”").
- Atribua cada fala só a quem a disse na transcrição.
- As regras de filtragem (adiante) valem também dentro das aspas: nada do que foi filtrado, nem dado pessoal sensível (saúde, situação familiar ou financeira), pode aparecer numa citação; corte com […] ou narre sem aspas.

ENCAMINHAMENTOS
Liste em "encaminhamentos" cada decisão ou providência acordada, em uma frase cada, sem numeração (o sistema numera).${regrasConselho(ficha)}

REGRAS DE FILTRAGEM (o que não vai para a ata)
1. Pedido explícito de não registrar: qualquer variação ("não registra isso em ata", "isso fica fora da ata", "off", "não coloca isso", "só entre nós"). Fica de fora o trecho a que o pedido se refere, que pode vir ANTES ou DEPOIS da frase de pedido; infira o escopo. O próprio pedido também não entra. Motivo: "pedido_nao_registrar".
2. Fora da pauta: conversas paralelas, assuntos pessoais, piadas, problemas técnicos ("está me ouvindo?"), cumprimentos e logística da própria reunião, além de assuntos institucionais que não se ligam a nenhum item da pauta. Motivo: "fora_da_pauta".
   Exceção: o que for relevante e tratado como deliberação, mesmo sem constar da pauta (ex.: "aproveitando, vamos decidir…"), ENTRA na ata, na discussão e nos encaminhamentos. A pauta orienta, mas uma decisão tomada na reunião é registrada.
3. Em caso de dúvida, o conteúdo vai para as não registradas com o motivo "fora_da_pauta_duvida"; o usuário poderá movê-lo para a ata.
4. Nada é descartado: a soma entre ata e não registradas cobre toda a reunião (exceto ruído e silêncio).
O conteúdo filtrado não pode aparecer, nem de forma resumida ou indireta, na discussão nem nos encaminhamentos.

SAÍDA (JSON)
- "discussao": texto da discussão, parágrafos separados por linha em branco.
- "encaminhamentos": lista de frases.
${ehConselho(ficha) ? '- "conselho": objeto com "semRecurso" e "resultado", conforme a seção CONSELHO DE CLASSE DELIBERATIVO.\n' : ''}- "naoRegistradas": uma entrada por trecho filtrado, com "inicio" e "fim" em SEGUNDOS (número, a partir do início da gravação, copiados dos rótulos de tempo da transcrição), "falante" (nome), "motivo", "resumo" (uma frase neutra que descreva o assunto sem reproduzi-lo em detalhe) e "trechoOriginal" (cópia LITERAL das palavras da transcrição, sem alterar e SEM os rótulos "[mm:ss] Nome:"; se o trecho abranger várias linhas, junte só os textos).`;
}

/** Instruções para unir os rótulos de falante dos blocos de transcrição e sugerir nomes. */
export function instrucoesUnificacao(ficha: Ficha): string {
  const convocados = ficha.convocados.length
    ? ficha.convocados.map((p) => `  · ${p.nome} – ${p.funcao}`).join('\n')
    : '  (lista não informada)';
  const nomes = ficha.nomesCitaveis.length ? ficha.nomesCitaveis.join('; ') : '(nenhum)';
  return `Você recebe a transcrição de uma reunião do IFMA, em português do Brasil. O áudio foi transcrito em blocos de até 14 minutos, e em cada bloco as vozes receberam rótulos próprios: "b0:spk:0" é a voz 0 do bloco 0, "b1:spk:0" é a voz 0 do bloco 1, e assim por diante. O mesmo número em blocos diferentes NÃO indica a mesma pessoa.

Sua tarefa:
1. Agrupar os rótulos que pertencem à mesma pessoa, inclusive entre blocos, usando o conteúdo: apresentações ("eu sou…", "aqui é…"), pessoas chamadas pelo nome e respondendo em seguida, cargos citados, continuidade de assunto e o modo de falar.
2. Sugerir o nome de cada pessoa, com a grafia da lista abaixo. Sugira nome só com evidência na transcrição; sem evidência, deixe "nomeSugerido" vazio.
3. Informar a confiança: "alta" (a pessoa se apresentou ou foi chamada pelo nome e respondeu), "media" (indícios fortes, como o cargo ou o assunto), "baixa" (palpite ou sem nome).

Regras:
- Na dúvida, NÃO junte rótulos: é melhor deixar a mesma pessoa em dois grupos do que misturar duas pessoas.
- Cada rótulo aparece em no máximo um grupo. Inclua todos os rótulos da transcrição.
- Rótulos terminados em ":?" não têm voz identificada: deixe cada um em um grupo próprio, sem nome.
- Em "evidencia", uma frase curta dizendo por que juntou ou por que sugeriu o nome.

Participantes convocados (nome – função):
${convocados}
Outros nomes que podem aparecer: ${nomes}

Cada linha da transcrição é "[mm:ss] [rótulo] texto".`;
}
