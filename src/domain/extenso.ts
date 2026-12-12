const UNIDADES = [
  'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
  'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
];
const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

/** Número de 0 a 99 por extenso (masculino). */
function ate99(n: number): string {
  if (n < 20) return UNIDADES[n];
  const dezenas = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const d = Math.floor(n / 10);
  const u = n % 10;
  return u === 0 ? dezenas[d] : `${dezenas[d]} e ${UNIDADES[u]}`;
}

/** Ano de 2000 a 2199 por extenso. */
function anoPorExtenso(ano: number): string {
  const resto = ano - 2000 * Math.floor(ano / 2000);
  const milhar = ano >= 2000 ? 'dois mil' : '';
  if (resto === 0) return milhar;
  if (resto === 100) return `${milhar} e cem`;
  if (resto < 100) return `${milhar} e ${ate99(resto)}`;
  const centenas = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  const c = Math.floor(resto / 100);
  const r = resto % 100;
  return r === 0 ? `${milhar} e ${centenas[c]}` : `${milhar} ${centenas[c]} e ${ate99(r)}`;
}

export function dataPorExtenso(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  const mes = MESES[m - 1];
  const ano = anoPorExtenso(a);
  const dia = d === 1 ? 'ao primeiro dia' : `aos ${ate99(d)} dias`;
  return `${dia} do mês de ${mes} do ano de ${ano}`;
}

/** Horas usam o feminino ("uma", "duas"); minutos, o masculino. */
function horasFeminino(h: number): string {
  if (h === 1) return 'uma';
  if (h === 2) return 'duas';
  if (h > 20 && h % 10 === 1) return `${ate99(h - 1)} e uma`;
  if (h > 20 && h % 10 === 2) return `${ate99(h - 2)} e duas`;
  return ate99(h);
}

export function horaPorExtenso(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const horas = `${horasFeminino(h)} ${h <= 1 ? 'hora' : 'horas'}`;
  if (m === 0) return horas;
  return `${horas} e ${ate99(m)} ${m === 1 ? 'minuto' : 'minutos'}`;
}
