/** Insert thousands separators into a decimal string without touching its digits. */
export function withThousands(decimal: string): string {
  const [whole = '', frac] = decimal.split('.');
  const neg = whole.startsWith('-');
  const digits = neg ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${grouped}${frac !== undefined ? `.${frac}` : ''}`;
}

export function formatPriceNum(n: number, digits = 2): string {
  return withThousands(n.toFixed(digits));
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function formatClock(ms: number, withMillis = false): string {
  const d = new Date(ms);
  const base = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return withMillis ? `${base}.${pad(d.getMilliseconds(), 3)}` : base;
}

export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${formatClock(ms)}`;
}
