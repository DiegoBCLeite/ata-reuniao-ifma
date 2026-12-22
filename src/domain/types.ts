export type Pessoa = { nome: string; funcao: string; identificador?: string };
export type TipoReuniao = 'geral' | 'conselho-classe';
/** Estudante reprovado sem recurso ou sem prova final (apresentado pelo coordenador antes dos recursos). */
export type EstudanteSemRecurso = { estudante: string; situacao: 'sem-recurso' | 'sem-prova-final'; disciplinas: string };
/** Linha do quadro de resultado final: as disciplinas em que o estudante permanece reprovado após as votações. */
export type ResultadoEstudante = { estudante: string; /** separadas por ponto e vírgula ou vírgula */ disciplinas: string; encaminhamento?: string };
export type DadosConselho = { semRecurso: EstudanteSemRecurso[]; resultado: ResultadoEstudante[] };
export type Ficha = {
  setor: string; sigla: string;
  identificacao: { tipo: 'ata' | 'documento'; numero: string };   // "6/2026" | "13885"
  modalidade: 'presencial' | 'webconferencia'; link?: string; local: string;
  data: string /* AAAA-MM-DD */; horaInicio?: string; horaFim?: string; // "HH:MM"
  motivo: string; presidente: Pessoa; secretario: Pessoa;
  convocados: Pessoa[]; pauta: string[]; nomesCitaveis: string[];
  opcoes: { incluirAusencias: boolean; discussaoEncaminhamentosJuntos: boolean };
  /** Ausente = 'geral'. 'conselho-classe' acrescenta as regras da Res. CONEPE/IFMA 3/2022 ao prompt e os quadros à ata. */
  tipoReuniao?: TipoReuniao;
  /** Quadros do conselho corrigidos pelo usuário em "Dados da reunião" (prevalecem sobre os extraídos pela IA). */
  conselho?: DadosConselho;
};
export type OpcaoTranscricao = 'gemini' | 'groq' | 'local';
/** Quem redige a ata: o Gemini pelo app (gasta a cota da chave) ou outro assistente, copiando e colando. */
export type OpcaoAta = 'gemini' | 'assistente';
export type ModeloLocal = 'turbo-leve' | 'turbo';
export type Segmento = { id: string; inicio: number; fim: number; falanteId: string; texto: string }; // segundos
export type Falante = { id: string; nomeSugerido?: string; confianca: 'alta' | 'media' | 'baixa'; nomeConfirmado?: string };
export type Transcricao = { segmentos: Segmento[]; falantes: Falante[]; origem: 'gemini' | 'groq' | 'local' };
export type NaoRegistrada = { inicio: number; fim: number; falante: string;
  motivo: 'pedido_nao_registrar' | 'fora_da_pauta' | 'fora_da_pauta_duvida'; resumo: string; trechoOriginal: string };
export type Rascunho = { discussao: string /* parágrafos separados por \n\n */; encaminhamentos: string[]; naoRegistradas: NaoRegistrada[];
  /** Conselho de Classe: quadros extraídos da transcrição pela IA. */
  conselho?: DadosConselho };
export type Ausente = { pessoa: Pessoa; motivo: string };  // padrão "Ausente"
export type EstadoReuniao = 'ficha' | 'gravando' | 'pausada' | 'gravada' | 'transcrita' | 'conferida' | 'redigida';
export type Reuniao = { id: string; criadaEm: number; estado: EstadoReuniao; ficha: Ficha;
  presentes: Pessoa[]; ausentes: Ausente[]; transcricao?: Transcricao; rascunho?: Rascunho;
  ataHtmlEditada?: string; marcacoes: number[]; duracaoSeg: number;
  /** Escolhida ao fim da gravação; ausente = perguntar antes de redigir. */
  opcaoAta?: OpcaoAta;
  /** A conferência de falantes mudou depois que a ata foi redigida: o texto precisa ser regenerado. */
  falantesAlterados?: boolean;
  /** Carimbo (ms) da última alteração, usado pela sincronização. */
  atualizadaEm?: number;
  /** Interno da sincronização: a versão guardada veio do outro aparelho. */
  origemRemota?: boolean;
  /** Interno da sincronização: uma tela salvou por cima da versão que veio de lá (a próxima rodada guarda a de lá como cópia). */
  sobrescreveuRemota?: boolean;
  transcricaoParcial?: { blocosConcluidos: number; dados: unknown } };  // retomada da Tarefa 7
export type Grupo = { id: string; nome: string; base: Partial<Ficha>; atualizadoEm?: number };
export type Config = { geminiKey?: string; groqKey?: string; modeloTranscricao: string;
  modeloRedacao: string; modeloWhisper: string; padroes: Partial<Ficha>;
  /** Carimbo (ms) da última mudança em padrões ou modelos (as chaves não contam). */
  padroesAtualizadosEm?: number;
  /** ID do cliente OAuth do Google (público), usado no login da sincronização. */
  googleClientId?: string;
  /** Deste aparelho (não sincroniza): opção de transcrição marcada por padrão. Ausente = gemini. */
  transcricaoPadrao?: OpcaoTranscricao;
  /** Deste aparelho (não sincroniza): modelo do Whisper no computador. Ausente = turbo-leve. */
  modeloLocal?: ModeloLocal };
export type Exclusao = { tipo: 'reuniao' | 'audio' | 'grupo'; id: string; em: number };
export type EstadoSyncItem = { chave: string; versao: number; arquivoId?: string };
export type EstadoItemFila = 'na-fila' | 'transcrevendo' | 'erro' | 'pronta' | 'ja-transcrita';
/** Item da fila de transcrição (só deste aparelho). */
export type ItemFila = { reuniaoId: string; opcao: OpcaoTranscricao; entrouEm: number; estado: EstadoItemFila; erro?: string;
  /** O usuário confirmou baixar este modelo do computador para este item. */
  downloadAutorizado?: ModeloLocal;
  /** Quantas vezes a execução foi retomada sem salvar nenhum trecho (app fechado ou travado). */
  retomadas?: number };
