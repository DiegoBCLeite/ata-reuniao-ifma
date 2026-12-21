import type { Pessoa } from './types';

/**
 * Servidores do campus (relações do SUAP de 25/11/2026, mais 2 docentes e 1 TAE informados pelo usuário, sem matrícula), para escolher presidente, secretário(a) e convocados.
 * Docentes: "Docente - área", com a área da aba Base da planilha "Demanda 2027.1 - C.H"; afastados e quem não está na planilha ficam "Docente".
 * TAEs: o cargo dos servidores ligados ao ensino; os demais, "Técnico(a) Administrativo(a)".
 */
export type Servidor = { nome: string; /** vazio quando não consta na relação do SUAP */ matricula: string } & (
  | { categoria: 'docente'; /** área/disciplina; vazio enquanto não informada */ area: string }
  | { categoria: 'tae'; cargo: string });

export const SERVIDORES: Servidor[] = [
  { nome: "Alexsandro Ricardo da Silva", matricula: '1655263', categoria: 'docente', area: 'Física' },
  { nome: "Alison Vilarinho Pereira da Costa", matricula: '1321103', categoria: 'docente', area: 'Matemática' },
  { nome: "Ana Paula Miguel Landim", matricula: '2280154', categoria: 'docente', area: 'Alimentos' },
  { nome: "Antonio Guanacuy Almeida Moura", matricula: '1299110', categoria: 'docente', area: 'História' },
  { nome: "Aurinete Ferreira Costa", matricula: '1330873', categoria: 'docente', area: 'Administração' },
  { nome: "Auxiliadora Cristina Correa Barata Lopes", matricula: '1005384', categoria: 'docente', area: 'Alimentos' },
  { nome: "Carlos Eduardo de Sousa Galvao", matricula: '1846345', categoria: 'docente', area: 'Administração' },
  { nome: "Carlos Henrique Amaral Rodrigues", matricula: '2025760', categoria: 'docente', area: 'Economia' },
  { nome: "Cicero Pereira dos Santos", matricula: '1639136', categoria: 'docente', area: 'Direito' },
  { nome: "Diego Botelho Campelo Leite", matricula: '2271398', categoria: 'docente', area: 'Química' },
  { nome: "Diego Grosmann", matricula: '1899533', categoria: 'docente', area: 'Informática' },
  { nome: "Diego Jorge Lobato Ferreira", matricula: '1944896', categoria: 'docente', area: 'Vestuário' },
  { nome: "Edna Santos Silva", matricula: '2412930', categoria: 'docente', area: 'História' },
  { nome: "Eduardo Miranda Santos", matricula: '2890313', categoria: 'docente', area: 'Educação Física' },
  { nome: "Eva Rodrigues de Sousa", matricula: '3520523', categoria: 'docente', area: 'Matemática' },
  { nome: "Fabiana Leal Nascimento Galvao", matricula: '1901072', categoria: 'docente', area: 'Matemática' },
  { nome: "Francelio da Silva Ozorio", matricula: '1656248', categoria: 'docente', area: 'Informática' },
  { nome: "Francilene de Abreu Silva", matricula: '3507500', categoria: 'docente', area: 'Matemática' },
  { nome: "Francisco Pereira da Silva Junior", matricula: '2271369', categoria: 'docente', area: 'Geografia' },
  { nome: "Gabrielly Nunes Saraiva", matricula: '3158917', categoria: 'docente', area: 'Matemática' },
  { nome: "Gilvan Duarte dos Santos", matricula: '1121003', categoria: 'docente', area: 'Contabilidade' },
  { nome: "Iran da Silva Guimaraes", matricula: '1699466', categoria: 'docente', area: 'Química' },
  { nome: "Itamar Castelo Branco", matricula: '1315118', categoria: 'docente', area: 'Administração' },
  { nome: "Jardel Lima Guimaraes", matricula: '3507402', categoria: 'docente', area: 'Matemática' },
  { nome: "Jefferson da Silva Reis", matricula: '1019150', categoria: 'docente', area: 'Informática' },
  { nome: "Julia Cerutti Dal Bosco", matricula: '1333786', categoria: 'docente', area: 'Português / Inglês' },
  { nome: "Kariny de Cassia Ramos da Silva", matricula: '3261479', categoria: 'docente', area: 'Educação' },
  { nome: "Laercio Jose Carvalho Pereira", matricula: '4420445', categoria: 'docente', area: 'Sociologia' },
  { nome: "Leonardo de Lucena Martins Lima", matricula: '1082254', categoria: 'docente', area: 'Contabilidade / Administração' },
  { nome: "Luiz Leonardo Duarte Garcia", matricula: '2271506', categoria: 'docente', area: 'Matemática' },
  { nome: "Manoel Pereira dos Santos Neto", matricula: '1293661', categoria: 'docente', area: 'Educação Física' },
  { nome: "Maraysa Cristina Ribeiro Albuquerque", matricula: '3550908', categoria: 'docente', area: 'Biologia' },
  { nome: "Marcio Soares Lima", matricula: '1904089', categoria: 'docente', area: 'Vestuário' },
  { nome: "Marcony Alisson Ferreira", matricula: '1921456', categoria: 'docente', area: 'Administração' },
  { nome: "Marcos Paulo Lopes Pessoa", matricula: '3546219', categoria: 'docente', area: 'Educação' },
  { nome: "Marcus Vinicius de Oliveira Lima", matricula: '1193226', categoria: 'docente', area: 'Matemática' },
  { nome: "Maria Neyara Silva Ramos Sa", matricula: '3494587', categoria: 'docente', area: 'Alimentos' },
  { nome: "Monsueto Cardoso da Rocha", matricula: '3545194', categoria: 'docente', area: 'Física' },
  { nome: "Nadia Cristina Araujo Sousa", matricula: '3490601', categoria: 'docente', area: 'Administração' },
  { nome: "Nazareno Nelito da Silva Leal", matricula: '1278169', categoria: 'docente', area: 'Física' },
  { nome: "Neilson Pereira Ribeiro", matricula: '2333957', categoria: 'docente', area: 'Informática' },
  { nome: "Nivia Maria Barros Vieira Santos", matricula: '1882241', categoria: 'docente', area: 'Contabilidade' },
  { nome: "Phelyppe Antony de Paula Moreira", matricula: '1315679', categoria: 'docente', area: 'Português / Libras' },
  { nome: "Pontyarelle Pacheco Guimaraes de Araujo", matricula: '1227452', categoria: 'docente', area: 'Informática' },
  { nome: "Raimundo Nonato Marques do Nascimento", matricula: '1949817', categoria: 'docente', area: 'Filosofia' },
  { nome: "Raquel de Oliveira Faria Lopes", matricula: '3552228', categoria: 'docente', area: 'Biologia' },
  { nome: "Regina Helena Bernardes", matricula: '1917640', categoria: 'docente', area: 'Engenharia Agronômica' },
  { nome: "Renato Darcio Noleto Silva", matricula: '1654561', categoria: 'docente', area: 'Matemática' },
  { nome: "Sandra Maria de Sousa Caminha", matricula: '2272031', categoria: 'docente', area: 'Educação' },
  { nome: "Sara Gabriela Carneiro Silva Vieira", matricula: '1286222', categoria: 'docente', area: 'Português' },
  { nome: "Tercio Santana Silva Sousa", matricula: '2291855', categoria: 'docente', area: 'Informática' },
  { nome: "Thiago Reis da Silva", matricula: '2271622', categoria: 'docente', area: 'Informática' },
  { nome: "Tiago Ferreira de Sousa", matricula: '1228717', categoria: 'docente', area: 'Inglês / Português' },
  { nome: "Tiago Sandes Costa", matricula: '1888941', categoria: 'docente', area: 'Geografia' },
  { nome: "Vivian Maria Barbosa Saraiva Cipriano", matricula: '1904037', categoria: 'docente', area: 'Matemática' },
  { nome: "Walter Rodrigues Marques", matricula: '3545925', categoria: 'docente', area: 'Artes' },
  { nome: "Leonardo Bruno Vieira Santos", matricula: '', categoria: 'docente', area: 'Filosofia' },
  { nome: "Pedro Henrique Santana de Amorim", matricula: '', categoria: 'docente', area: 'Informática' },
  { nome: "Aluizio Jose Goncalves de Sousa", matricula: '2178116', categoria: 'tae', cargo: "Psicólogo" },
  { nome: "Ana Cristina Gomes Albuquerque", matricula: '1888656', categoria: 'tae', cargo: "Pedagoga" },
  { nome: "Ana Paula Brito Sousa", matricula: '2179744', categoria: 'tae', cargo: "Pedagoga" },
  { nome: "Andre Fellipe Libanio Vieira", matricula: '1311227', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Annanda Carvalho dos Santos Rosa", matricula: '3261856', categoria: 'tae', cargo: "Chefe de Gabinete" },
  { nome: "Cicero Jose Silvestre", matricula: '2171115', categoria: 'tae', cargo: "Técnico em Laboratório de Química" },
  { nome: "Claudionor Ramalho Santana", matricula: '1417427', categoria: 'tae', cargo: "Assistente Administrativo" },
  { nome: "Denise Cristina Macedo de Medeiros", matricula: '2394001', categoria: 'tae', cargo: "Técnica em Laboratório de Moda" },
  { nome: "Dheckson Pereira da Costa", matricula: '2225161', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Diego Martins Vieira Ramos", matricula: '2323314', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Edson dos Santos Silva", matricula: '1758395', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Elizabeth Nascimento dos Santos", matricula: '2180632', categoria: 'tae', cargo: "Assistente Administrativo" },
  { nome: "Francisco Alves da Silva", matricula: '2000524', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Francisco Nilson Silva Almeida", matricula: '1927902', categoria: 'tae', cargo: "Assistente de Aluno" },
  { nome: "Franklyn Brito Mourao de Oliveira", matricula: '3222917', categoria: 'tae', cargo: "Técnico em Laboratório de Informática" },
  { nome: "Honorio Pereira da Silva Neto", matricula: '3011079', categoria: 'tae', cargo: "Técnico em Laboratório de Física" },
  { nome: "Iago Viana Monteiro", matricula: '2178217', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Ivone Angelica Santos de Anchieta", matricula: '1351713', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Joelse Pereira dos Santos", matricula: '1171639', categoria: 'tae', cargo: "Assistente de Aluno" },
  { nome: "Leandro Francisco de Almeida Teles Pinheiro", matricula: '1821543', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Lucas Vieira de Sousa Oliveira", matricula: '2226687', categoria: 'tae', cargo: "Assistente de Aluno" },
  { nome: "Marcela de Barros Santos", matricula: '1836326', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Marcos Antonio Martins Oliveira", matricula: '1302130', categoria: 'tae', cargo: "Assistente Administrativo" },
  { nome: "Maria Vania da Silva Mendes", matricula: '2393822', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Natalia Azevedo Marques", matricula: '1396043', categoria: 'tae', cargo: "Médica" },
  { nome: "Nilma Silva Rego", matricula: '1871713', categoria: 'tae', cargo: "Assistente Social" },
  { nome: "Paulo Henrique Sandes da Silva", matricula: '2265973', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Rayane Leite dos Santos", matricula: '1325464', categoria: 'tae', cargo: "Técnica em Assuntos Educacionais" },
  { nome: "Sergio dos Santos Silva", matricula: '1927161', categoria: 'tae', cargo: "Bibliotecário" },
  { nome: "Sonayra Costa da Silva", matricula: '3133499', categoria: 'tae', cargo: "Técnica em Enfermagem" },
  { nome: "Vagner Pereira Professor", matricula: '1152522', categoria: 'tae', cargo: "Técnico em Assuntos Educacionais" },
  { nome: "Vilmara Alves e Sousa", matricula: '', categoria: 'tae', cargo: "Pedagoga" },
  { nome: "Wanderson de Souza Silva", matricula: '2324152', categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
];

export const funcaoDoServidor = (s: Servidor): string =>
  s.categoria === 'docente' ? (s.area.trim() ? `Docente - ${s.area.trim()}` : 'Docente') : s.cargo;

/** Pessoa da ficha preenchida a partir do servidor (nome, função e SIAPE/matrícula). */
export const pessoaDoServidor = (s: Servidor): Pessoa =>
  ({ nome: s.nome, funcao: funcaoDoServidor(s), ...(s.matricula ? { identificador: s.matricula } : {}) });

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Busca por nome, função ou matrícula, sem diferenciar acentos e maiúsculas. */
export function filtrarServidores(termo: string, lista: Servidor[] = SERVIDORES): Servidor[] {
  const t = semAcento(termo.trim());
  if (!t) return lista;
  return lista.filter((s) => semAcento(`${s.nome} ${funcaoDoServidor(s)} ${s.matricula}`).includes(t));
}

export const servidorPorNome = (nome: string): Servidor | undefined =>
  SERVIDORES.find((s) => semAcento(s.nome) === semAcento(nome.trim()));
