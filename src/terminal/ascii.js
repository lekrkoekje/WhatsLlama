import chalk from 'chalk';

export const green = chalk.hex('#25D366');

const WHATS = [
  '██╗    ██╗██╗  ██╗ █████╗ ████████╗███████╗',
  '██║    ██║██║  ██║██╔══██╗╚══██╔══╝██╔════╝',
  '██║ █╗ ██║███████║███████║   ██║   ███████╗',
  '██║███╗██║██╔══██║██╔══██║   ██║   ╚════██║',
  '╚███╔███╔╝██║  ██║██║  ██║   ██║   ███████║',
  ' ╚══╝╚══╝ ╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝   ╚══════╝',
];
const LLAMA = [
  '██╗     ██╗      █████╗ ███╗   ███╗ █████╗ ',
  '██║     ██║     ██╔══██╗████╗ ████║██╔══██╗',
  '██║     ██║     ███████║██╔████╔██║███████║',
  '██║     ██║     ██╔══██║██║╚██╔╝██║██╔══██║',
  '███████╗███████╗██║  ██║██║ ╚═╝ ██║██║  ██║',
  '╚══════╝╚══════╝╚═╝  ╚═╝╚═╝     ╚═╝╚═╝  ╚═╝',
];

export function banner(columns = 80, rows = 24) {
  const wide = WHATS.map((line, i) => line + LLAMA[i]);
  if (columns > wide[0].length && rows >= 20) return wide.map(line => green(line));
  if (columns > WHATS[0].length && rows >= 28) return [...WHATS, ...LLAMA].map(line => green(line));
  return [green.bold('WhatsLlama')];
}
