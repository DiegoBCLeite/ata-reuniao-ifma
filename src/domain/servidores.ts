import type { Pessoa } from './types';

/**
 * Servidores do campus (relações do SUAP de 25/11/2026, mais 2 docentes e 1 TAE informados pelo usuário), para escolher presidente, secretário(a) e convocados.
 * Docentes: "Docente - área", com a área da aba Base da planilha "Demanda 2027.1 - C.H"; afastados e quem não está na planilha ficam "Docente".
 * TAEs: o cargo dos servidores ligados ao ensino; os demais, "Técnico(a) Administrativo(a)".
 * Sem matrícula/SIAPE: o repositório é público (LGPD). Quem quiser, digita a matrícula na ficha.
 */
export type Servidor = { nome: string } & (
  | { categoria: 'docente'; /** área/disciplina; vazio enquanto não informada */ area: string }
  | { categoria: 'tae'; cargo: string });

export const SERVIDORES: Servidor[] = [
  { nome: "Alexsandro Ricardo da Silva", categoria: 'docente', area: 'Física' },
  { nome: "Alison Vilarinho Pereira da Costa", categoria: 'docente', area: 'Matemática' },
  { nome: "Ana Paula Miguel Landim", categoria: 'docente', area: 'Alimentos' },
  { nome: "Antonio Guanacuy Almeida Moura", categoria: 'docente', area: 'História' },
  { nome: "Aurinete Ferreira Costa", categoria: 'docente', area: 'Administração' },
  { nome: "Auxiliadora Cristina Correa Barata Lopes", categoria: 'docente', area: 'Alimentos' },
  { nome: "Carlos Eduardo de Sousa Galvao", categoria: 'docente', area: 'Administração' },
  { nome: "Carlos Henrique Amaral Rodrigues", categoria: 'docente', area: 'Economia' },
  { nome: "Cicero Pereira dos Santos", categoria: 'docente', area: 'Direito' },
  { nome: "Diego Botelho Campelo Leite", categoria: 'docente', area: 'Química' },
  { nome: "Diego Grosmann", categoria: 'docente', area: 'Informática' },
  { nome: "Diego Jorge Lobato Ferreira", categoria: 'docente', area: 'Vestuário' },
  { nome: "Edna Santos Silva", categoria: 'docente', area: 'História' },
  { nome: "Eduardo Miranda Santos", categoria: 'docente', area: 'Educação Física' },
  { nome: "Eva Rodrigues de Sousa", categoria: 'docente', area: 'Matemática' },
  { nome: "Fabiana Leal Nascimento Galvao", categoria: 'docente', area: 'Matemática' },
  { nome: "Francelio da Silva Ozorio", categoria: 'docente', area: 'Informática' },
  { nome: "Francilene de Abreu Silva", categoria: 'docente', area: 'Matemática' },
  { nome: "Francisco Pereira da Silva Junior", categoria: 'docente', area: 'Geografia' },
  { nome: "Gabrielly Nunes Saraiva", categoria: 'docente', area: 'Matemática' },
  { nome: "Gilvan Duarte dos Santos", categoria: 'docente', area: 'Contabilidade' },
  { nome: "Iran da Silva Guimaraes", categoria: 'docente', area: 'Química' },
  { nome: "Itamar Castelo Branco", categoria: 'docente', area: 'Administração' },
  { nome: "Jardel Lima Guimaraes", categoria: 'docente', area: 'Matemática' },
  { nome: "Jefferson da Silva Reis", categoria: 'docente', area: 'Informática' },
  { nome: "Julia Cerutti Dal Bosco", categoria: 'docente', area: 'Português / Inglês' },
  { nome: "Kariny de Cassia Ramos da Silva", categoria: 'docente', area: 'Educação' },
  { nome: "Laercio Jose Carvalho Pereira", categoria: 'docente', area: 'Sociologia' },
  { nome: "Leonardo de Lucena Martins Lima", categoria: 'docente', area: 'Contabilidade / Administração' },
  { nome: "Luiz Leonardo Duarte Garcia", categoria: 'docente', area: 'Matemática' },
  { nome: "Manoel Pereira dos Santos Neto", categoria: 'docente', area: 'Educação Física' },
  { nome: "Maraysa Cristina Ribeiro Albuquerque", categoria: 'docente', area: 'Biologia' },
  { nome: "Marcio Soares Lima", categoria: 'docente', area: 'Vestuário' },
  { nome: "Marcony Alisson Ferreira", categoria: 'docente', area: 'Administração' },
  { nome: "Marcos Paulo Lopes Pessoa", categoria: 'docente', area: 'Educação' },
  { nome: "Marcus Vinicius de Oliveira Lima", categoria: 'docente', area: 'Matemática' },
  { nome: "Maria Neyara Silva Ramos Sa", categoria: 'docente', area: 'Alimentos' },
  { nome: "Monsueto Cardoso da Rocha", categoria: 'docente', area: 'Física' },
  { nome: "Nadia Cristina Araujo Sousa", categoria: 'docente', area: 'Administração' },
  { nome: "Nazareno Nelito da Silva Leal", categoria: 'docente', area: 'Física' },
  { nome: "Neilson Pereira Ribeiro", categoria: 'docente', area: 'Informática' },
  { nome: "Nivia Maria Barros Vieira Santos", categoria: 'docente', area: 'Contabilidade' },
  { nome: "Phelyppe Antony de Paula Moreira", categoria: 'docente', area: 'Português / Libras' },
  { nome: "Pontyarelle Pacheco Guimaraes de Araujo", categoria: 'docente', area: 'Informática' },
  { nome: "Raimundo Nonato Marques do Nascimento", categoria: 'docente', area: 'Filosofia' },
  { nome: "Raquel de Oliveira Faria Lopes", categoria: 'docente', area: 'Biologia' },
  { nome: "Regina Helena Bernardes", categoria: 'docente', area: 'Engenharia Agronômica' },
  { nome: "Renato Darcio Noleto Silva", categoria: 'docente', area: 'Matemática' },
  { nome: "Sandra Maria de Sousa Caminha", categoria: 'docente', area: 'Educação' },
  { nome: "Sara Gabriela Carneiro Silva Vieira", categoria: 'docente', area: 'Português' },
  { nome: "Tercio Santana Silva Sousa", categoria: 'docente', area: 'Informática' },
  { nome: "Thiago Reis da Silva", categoria: 'docente', area: 'Informática' },
  { nome: "Tiago Ferreira de Sousa", categoria: 'docente', area: 'Inglês / Português' },
  { nome: "Tiago Sandes Costa", categoria: 'docente', area: 'Geografia' },
  { nome: "Vivian Maria Barbosa Saraiva Cipriano", categoria: 'docente', area: 'Matemática' },
  { nome: "Walter Rodrigues Marques", categoria: 'docente', area: 'Artes' },
  { nome: "Leonardo Bruno Vieira Santos", categoria: 'docente', area: 'Filosofia' },
  { nome: "Pedro Henrique Santana de Amorim", categoria: 'docente', area: 'Informática' },
  { nome: "Aluizio Jose Goncalves de Sousa", categoria: 'tae', cargo: "Psicólogo" },
  { nome: "Ana Cristina Gomes Albuquerque", categoria: 'tae', cargo: "Pedagoga" },
  { nome: "Ana Paula Brito Sousa", categoria: 'tae', cargo: "Pedagoga" },
  { nome: "Andre Fellipe Libanio Vieira", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Annanda Carvalho dos Santos Rosa", categoria: 'tae', cargo: "Chefe de Gabinete" },
  { nome: "Cicero Jose Silvestre", categoria: 'tae', cargo: "Técnico em Laboratório de Química" },
  { nome: "Claudionor Ramalho Santana", categoria: 'tae', cargo: "Assistente Administrativo" },
  { nome: "Denise Cristina Macedo de Medeiros", categoria: 'tae', cargo: "Técnica em Laboratório de Moda" },
  { nome: "Dheckson Pereira da Costa", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Diego Martins Vieira Ramos", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Edson dos Santos Silva", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Elizabeth Nascimento dos Santos", categoria: 'tae', cargo: "Assistente Administrativo" },
  { nome: "Francisco Alves da Silva", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Francisco Nilson Silva Almeida", categoria: 'tae', cargo: "Assistente de Aluno" },
  { nome: "Franklyn Brito Mourao de Oliveira", categoria: 'tae', cargo: "Técnico em Laboratório de Informática" },
  { nome: "Honorio Pereira da Silva Neto", categoria: 'tae', cargo: "Técnico em Laboratório de Física" },
  { nome: "Iago Viana Monteiro", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Ivone Angelica Santos de Anchieta", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Joelse Pereira dos Santos", categoria: 'tae', cargo: "Assistente de Aluno" },
  { nome: "Leandro Francisco de Almeida Teles Pinheiro", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Lucas Vieira de Sousa Oliveira", categoria: 'tae', cargo: "Assistente de Aluno" },
  { nome: "Marcela de Barros Santos", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Marcos Antonio Martins Oliveira", categoria: 'tae', cargo: "Assistente Administrativo" },
  { nome: "Maria Vania da Silva Mendes", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Natalia Azevedo Marques", categoria: 'tae', cargo: "Médica" },
  { nome: "Nilma Silva Rego", categoria: 'tae', cargo: "Assistente Social" },
  { nome: "Paulo Henrique Sandes da Silva", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
  { nome: "Rayane Leite dos Santos", categoria: 'tae', cargo: "Técnica em Assuntos Educacionais" },
  { nome: "Sergio dos Santos Silva", categoria: 'tae', cargo: "Bibliotecário" },
  { nome: "Sonayra Costa da Silva", categoria: 'tae', cargo: "Técnica em Enfermagem" },
  { nome: "Vagner Pereira Professor", categoria: 'tae', cargo: "Técnico em Assuntos Educacionais" },
  { nome: "Vilmara Alves e Sousa", categoria: 'tae', cargo: "Pedagoga" },
  { nome: "Wanderson de Souza Silva", categoria: 'tae', cargo: "Técnico(a) Administrativo(a)" },
];

export const funcaoDoServidor = (s: Servidor): string =>
  s.categoria === 'docente' ? (s.area.trim() ? `Docente - ${s.area.trim()}` : 'Docente') : s.cargo;

/** Pessoa da ficha preenchida a partir do servidor (nome e função). */
export const pessoaDoServidor = (s: Servidor): Pessoa =>
  ({ nome: s.nome, funcao: funcaoDoServidor(s) });

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Busca por nome ou função, sem diferenciar acentos e maiúsculas. */
export function filtrarServidores(termo: string, lista: Servidor[] = SERVIDORES): Servidor[] {
  const t = semAcento(termo.trim());
  if (!t) return lista;
  return lista.filter((s) => semAcento(`${s.nome} ${funcaoDoServidor(s)}`).includes(t));
}

export const servidorPorNome = (nome: string): Servidor | undefined =>
  SERVIDORES.find((s) => semAcento(s.nome) === semAcento(nome.trim()));
