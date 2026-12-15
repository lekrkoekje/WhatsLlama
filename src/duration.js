const UNITS = { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3, w: 7 * 86400e3 };
const NAMES = [['day', UNITS.d], ['hour', UNITS.h], ['minute', UNITS.m], ['second', UNITS.s]];
const FOREVER = /^(perm|permanent|forever)$/i;
const MAX = 100 * 365 * UNITS.d;

export function parseDuration(text) {
  const input = String(text ?? '').toLowerCase();
  if (FOREVER.test(input)) return Infinity;
  if (!/^(\d+[smhdw])+$/.test(input)) return null;
  let total = 0;
  for (const [, amount, unit] of input.matchAll(/(\d+)([smhdw])/g)) total += Number(amount) * UNITS[unit];
  if (total <= 0) return null;
  return total > MAX ? Infinity : total;
}

export function formatDuration(ms) {
  if (ms === Infinity) return 'permanent';
  let rest = Math.max(1, Math.ceil(ms / 1000)) * 1000;
  const parts = [];
  for (const [name, size] of NAMES) {
    const amount = Math.floor(rest / size);
    if (!amount) continue;
    parts.push(`${amount} ${name}${amount === 1 ? '' : 's'}`);
    rest -= amount * size;
    if (parts.length === 2) break;
  }
  return parts.join(' ');
}
