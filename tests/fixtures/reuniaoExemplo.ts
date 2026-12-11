import type { Reuniao, Rascunho, Pessoa } from '../../src/domain/types';

// Dados FICTÍCIOS (a página pública de exemplo é gerada a partir daqui).
const nomes: Array<[string, string, string?]> = [
  ['Helena Costa Barros', 'Chefe do Departamento de Ensino', '1000001'],
  ['Maria das Graças Silva', 'Pedagoga', '1000002'],
  ['Carlos Eduardo Lima', 'Coordenador do Curso de Informática', '1000003'],
  ['Josefa Almeida Sousa', 'Coordenadora do Curso de Agropecuária', '1000004'],
  ['Roberto Nunes Pereira', 'Professor', '1000005'],
  ['Fernanda Ribeiro Matos', 'Professora', '1000006'],
  ['Antônio Carlos Ferreira', 'Professor', '1000007'],
  ['Luciana Moura Pinto', 'Assistente Social', '1000008'],
  ['Paulo Henrique Duarte', 'Técnico em Assuntos Educacionais', '1000009'],
  ['Sandra Regina Oliveira', 'Psicóloga', '1000010'],
  ['Marcos Vinícius Teixeira', 'Bibliotecário', '1000011'],
  ['Patrícia Gomes Cardoso', 'Professora', '1000012'],
  ['João Pedro Santos', 'Representante discente', '20260001'],
];

export const presentes: Pessoa[] = nomes.map(([nome, funcao, identificador]) => ({ nome, funcao, identificador }));

export const reuniaoExemplo: Reuniao = {
  id: 'exemplo',
  criadaEm: 0,
  estado: 'redigida',
  ficha: {
    setor: 'Departamento de Ensino',
    sigla: 'DE-SJP',
    identificacao: { tipo: 'ata', numero: '6/2026' },
    modalidade: 'presencial',
    local: 'Sala de reuniões do Departamento de Ensino',
    data: '2026-10-13',
    horaInicio: '11:39',
    horaFim: '12:35',
    motivo: 'Reunião ordinária do Departamento de Ensino',
    presidente: { nome: 'Helena Costa Barros', funcao: 'Chefe do Departamento de Ensino' },
    secretario: { nome: 'Maria das Graças Silva', funcao: 'Pedagoga' },
    convocados: presentes,
    pauta: [
      'Manifestação da representação discente',
      'Calendário de avaliações do segundo semestre',
      'Organização da semana de ensino, pesquisa e extensão',
      'Acompanhamento de estudantes com baixo rendimento',
      'Assuntos gerais',
    ],
    nomesCitaveis: [],
    opcoes: { incluirAusencias: true, discussaoEncaminhamentosJuntos: false },
  },
  presentes,
  ausentes: [
    { pessoa: { nome: 'Rita de Cássia Moreira', funcao: 'Professora' }, motivo: 'Férias' },
    { pessoa: { nome: 'Edson Barbosa Leal', funcao: 'Professor' }, motivo: 'Atestado' },
    { pessoa: { nome: 'Vera Lúcia Campos', funcao: 'Professora' }, motivo: 'Ausente' },
    { pessoa: { nome: 'Gilberto Rocha Neto', funcao: 'Técnico de Laboratório' }, motivo: 'Ausente' },
    { pessoa: { nome: 'Clara Beatriz Andrade', funcao: 'Professora' }, motivo: 'Licença' },
  ],
  marcacoes: [],
  duracaoSeg: 3360,
};

export const rascunhoExemplo: Rascunho = {
  discussao: [
    'Aos treze dias do mês de outubro do ano de dois mil e vinte e seis, às onze horas e trinta e nove minutos, no Instituto Federal de Educação, Ciência e Tecnologia do Maranhão (IFMA), Campus São João dos Patos, reuniram-se os servidores e representantes listados nesta ata para tratar da pauta. A Chefe do Departamento de Ensino, professora Helena Costa Barros, abriu os trabalhos e passou a palavra ao representante discente.',
    'O estudante João Pedro Santos relatou dificuldades de acesso ao laboratório de informática no período noturno e solicitou a ampliação do horário. A Chefe esclareceu que o pedido será avaliado junto à Direção.',
    'Em seguida, a professora Fernanda Ribeiro Matos propôs que as avaliações do segundo semestre fossem concentradas em duas semanas. Não havendo manifestação contrária, ficou decidido que o calendário será divulgado até o dia [conferir].',
  ].join('\n\n'),
  encaminhamentos: [
    'Avaliar junto à Direção a ampliação do horário do laboratório de informática',
    'Divulgar o calendário de avaliações do segundo semestre',
  ],
  naoRegistradas: [],
};
