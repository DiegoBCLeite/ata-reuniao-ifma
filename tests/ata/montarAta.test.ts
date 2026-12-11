import { describe, it, expect } from 'vitest';
import { montarAtaHtml, montarAtaTexto } from '../../src/ata/montarAta';
import { reuniaoExemplo, rascunhoExemplo } from '../fixtures/reuniaoExemplo';
import type { Reuniao } from '../../src/domain/types';

const html = (r: Reuniao = reuniaoExemplo) => montarAtaHtml(r, rascunhoExemplo);

describe('montarAtaHtml', () => {
  it('traz cabeçalho, modalidade e pauta em romanos', () => {
    const h = html();
    expect(h).toContain('CAMPUS SÃO JOÃO DOS PATOS');
    expect(h).toContain('Departamento de Ensino - Campus São João dos Patos - DE-SJP');
    expect(h).toContain('Ata N° 6/2026');
    expect(h).toContain('( X ) PRESENCIAL');
    expect(h).toContain('<b>3) PAUTA</b>');
    expect(h).toContain('I – Manifestação da representação discente; II –');
    expect(h).toContain('V – Assuntos gerais.');
  });

  it('marca webconferência e usa "Documento" quando for o caso', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, modalidade: 'webconferencia', link: 'https://meet.example/abc',
      identificacao: { tipo: 'documento', numero: '13885' } } };
    const h = html(r);
    expect(h).toContain('(&nbsp;&nbsp;&nbsp;) PRESENCIAL');
    expect(h).toContain('( X ) WEBCONFERÊNCIA');
    expect(h).toContain('Documento 13885');
    expect(h).toContain('https://meet.example/abc');
  });

  it('tabela de participantes tem 13 linhas de dados, a primeira com "01"', () => {
    const h = html();
    const trecho = h.split('<b>1) PARTICIPANTES</b>')[1].split('<b>2)')[0];
    const linhas = trecho.match(/<tr>/g) ?? [];
    expect(linhas.length).toBe(14); // cabeçalho + 13
    expect(trecho).toContain('<td style="border:1px solid #000;padding:4px;">01</td>');
    expect(trecho).toContain('SIAPE/Matrícula');
  });

  it('omite a coluna de identificador quando ninguém tem', () => {
    const r: Reuniao = { ...reuniaoExemplo, presentes: reuniaoExemplo.presentes.map(p => ({ ...p, identificador: undefined })) };
    expect(html(r)).not.toContain('SIAPE/Matrícula');
  });

  it('sem ausentes: "Não se aplica"', () => {
    expect(html({ ...reuniaoExemplo, ausentes: [] })).toContain('Não se aplica');
  });

  it('com ausentes: tabela Nº | Nome | Motivo com 5 linhas', () => {
    const trecho = html().split('<b>2) REGISTRO DE AUSÊNCIA</b>')[1].split('<b>3)')[0];
    expect((trecho.match(/<tr>/g) ?? []).length).toBe(6);
    expect(trecho).toContain('Motivo');
    expect(trecho).toContain('Férias');
  });

  it('incluirAusencias=false omite a seção e renumera', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, opcoes: { incluirAusencias: false, discussaoEncaminhamentosJuntos: false } } };
    const h = html(r);
    expect(h).not.toContain('REGISTRO DE AUSÊNCIA');
    expect(h).toContain('<b>2) PAUTA</b>');
    expect(h).toContain('<b>3) DISCUSSÃO</b>');
    expect(h).toContain('<b>4) ENCAMINHAMENTOS</b>');
  });

  it('discussaoEncaminhamentosJuntos gera seção única', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, opcoes: { incluirAusencias: true, discussaoEncaminhamentosJuntos: true } } };
    const h = html(r);
    expect(h).toContain('<b>4) DISCUSSÃO E ENCAMINHAMENTOS</b>');
    expect(h).not.toContain('5) ENCAMINHAMENTOS');
    expect(h).toContain('I – Avaliar junto à Direção');
  });

  it('renderiza a discussão em parágrafos e os encaminhamentos em romanos', () => {
    const h = html();
    expect((h.match(/<p style="text-align:justify;">Aos treze dias/g) ?? []).length).toBe(1);
    expect(h).toContain('Em seguida, a professora Fernanda');
    expect(h).toContain('II – Divulgar o calendário de avaliações do segundo semestre.');
  });

  it('fecho gerado pelo código e assinatura', () => {
    const h = html();
    expect(h).toContain('encerrada às doze horas e trinta e cinco minutos, e eu, Maria das Graças Silva, Pedagoga');
    expect(h).toContain('lavrei a presente ata, que, após lida e aprovada, será assinada por mim e pelos demais participantes.');
    expect(h.trim().endsWith('(assinado eletronicamente)</p>')).toBe(true);
  });

  it('sem horaFim usa [conferir] no fecho', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, horaFim: undefined } };
    expect(html(r)).toContain('encerrada às [conferir], e eu,');
  });

  it('escapa caracteres especiais de HTML', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, motivo: 'A <b>&</b> B' } };
    const h = montarAtaHtml(r, { ...rascunhoExemplo, discussao: 'Fulano disse <script>x</script>.' });
    expect(h).toContain('A &lt;b&gt;&amp;&lt;/b&gt; B');
    expect(h).toContain('&lt;script&gt;');
    expect(h).not.toContain('<script>');
  });
});

describe('montarAta - revisão final', () => {
  it('abertura gerada da ficha, no mesmo parágrafo do início da discussão', () => {
    const h = html();
    expect(h).toContain('<p style="text-align:justify;">Aos treze dias do mês de outubro do ano de dois mil e vinte e seis, às onze horas e trinta e nove minutos, no Instituto Federal de Educação, Ciência e Tecnologia do Maranhão (IFMA), Campus São João dos Patos, reuniram-se os participantes listados nesta ata para tratar da pauta. A Chefe do Departamento de Ensino');
  });

  it('mudar o horário inicial muda a abertura', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, horaInicio: '14:05' } };
    expect(html(r)).toContain('às quatorze horas e cinco minutos, no Instituto Federal');
    expect(html({ ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, horaInicio: undefined } })).toContain('às [conferir], no Instituto');
  });

  it('webconferência na abertura', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, modalidade: 'webconferencia' } };
    expect(html(r)).toContain('minutos, por webconferência, no âmbito do Instituto Federal');
  });

  it('abertura escrita pela IA (rascunho antigo) não é duplicada', () => {
    const antigo = { ...rascunhoExemplo, discussao: 'Aos treze dias do mês de outubro do ano de dois mil e vinte e seis, às nove horas, no Instituto Federal de Educação, Ciência e Tecnologia do Maranhão (IFMA), Campus São João dos Patos, reuniram-se os servidores para tratar da pauta. A Chefe abriu.\n\nDepois.' };
    const h = montarAtaHtml(reuniaoExemplo, antigo);
    expect((h.match(/Aos treze dias/g) ?? []).length).toBe(1);
    expect(h).not.toContain('nove horas');
    expect(h).toContain('para tratar da pauta. A Chefe abriu.</p>');
  });

  it('discussão vazia ainda traz a abertura', () => {
    expect(montarAtaHtml(reuniaoExemplo, { ...rascunhoExemplo, discussao: '' })).toContain('reuniram-se os participantes listados nesta ata para tratar da pauta.</p>');
  });

  it('fecho sem função ou sem nome do secretário omite as partes vazias', () => {
    const semFuncao: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, secretario: { nome: 'Maria', funcao: '' } } };
    expect(html(semFuncao)).toContain('e eu, Maria, lavrei a presente ata');
    const vazio: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, secretario: { nome: '', funcao: '' } } };
    expect(html(vazio)).toContain('e eu lavrei a presente ata');
    expect(html(vazio)).not.toContain(', ,');
  });

  it('o texto simples mantém os espaços do "(   )"', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, modalidade: 'webconferencia' } };
    expect(montarAtaTexto(r, rascunhoExemplo)).toContain('(   ) PRESENCIAL');
  });
});

describe('montarAtaTexto', () => {
  const t = montarAtaTexto(reuniaoExemplo, rascunhoExemplo);
  it('não contém tags HTML', () => {
    expect(t).not.toContain('<');
  });
  it('mantém o conteúdo principal', () => {
    expect(t).toContain('CAMPUS SÃO JOÃO DOS PATOS');
    expect(t).toContain('3) PAUTA');
    expect(t).toContain('01');
    expect(t).toContain('Maria das Graças Silva, Pedagoga');
    expect(t.trim().endsWith('(assinado eletronicamente)')).toBe(true);
  });
  it('desfaz o escape de entidades', () => {
    const r: Reuniao = { ...reuniaoExemplo, ficha: { ...reuniaoExemplo.ficha, motivo: 'A & B' } };
    expect(montarAtaTexto(r, rascunhoExemplo)).toContain('A & B');
  });
});
