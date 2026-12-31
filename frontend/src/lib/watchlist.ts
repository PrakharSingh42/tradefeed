/** Pure helpers for the reorderable watchlist (unit tested). */

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return list.slice();
  const out = list.slice();
  const [item] = out.splice(from, 1);
  const target = Math.max(0, Math.min(out.length, to));
  out.splice(target, 0, item as T);
  return out;
}

/**
 * Move `symbol` next to `overSymbol`. `after` places it after the target.
 * Returns the same order when nothing would change.
 */
export function reorderRelative(order: readonly string[], symbol: string, overSymbol: string, after: boolean): string[] {
  if (symbol === overSymbol) return order.slice();
  const without = order.filter((s) => s !== symbol);
  const idx = without.indexOf(overSymbol);
  if (idx === -1 || !order.includes(symbol)) return order.slice();
  without.splice(after ? idx + 1 : idx, 0, symbol);
  return without;
}

/**
 * Reconcile a persisted order with the symbols the server actually offers:
 * keep saved order for known symbols, drop unknown ones, append new ones.
 */
export function reconcileOrder(saved: readonly string[] | undefined, available: readonly string[]): string[] {
  const set = new Set(available);
  const kept = (saved ?? []).filter((s, i, a) => set.has(s) && a.indexOf(s) === i);
  const rest = available.filter((s) => !kept.includes(s));
  return [...kept, ...rest];
}

// ───────── market table ranking (tabs: My list / Top gainers / Top losers / Volume) ─────────

export type MarketTab = 'mine' | 'gainers' | 'losers' | 'volume';
export interface QuoteLike { last: string; open: string; volume: string }

/** 1h change in percent, or null when there is no usable open price. */
export function changePct(q: QuoteLike | undefined): number | null {
  if (!q) return null;
  const open = Number(q.open);
  const last = Number(q.last);
  return open > 0 && Number.isFinite(last) ? ((last - open) / open) * 100 : null;
}

/** 1h turnover in quote currency (size * price) so markets are comparable. */
export function turnover(q: QuoteLike | undefined): number {
  if (!q) return 0;
  const v = Number(q.volume) * Number(q.last);
  return Number.isFinite(v) ? v : 0;
}

/** Order `symbols` for a tab. "mine" keeps the user's order; others sort (missing data last). */
export function rankSymbols(symbols: readonly string[], quotes: Record<string, QuoteLike | undefined>, tab: MarketTab): string[] {
  if (tab === 'mine') return symbols.slice();
  const key = (s: string): number | null => {
    const q = quotes[s];
    if (!q) return null;
    if (tab === 'volume') return turnover(q);
    const c = changePct(q);
    return c === null ? null : tab === 'gainers' ? c : -c;
  };
  return symbols
    .map((s, i) => ({ s, i, k: key(s) }))
    .sort((a, b) => (a.k === null ? 1 : 0) - (b.k === null ? 1 : 0) || (b.k ?? 0) - (a.k ?? 0) || a.i - b.i)
    .map((x) => x.s);
}

/**
 * Each symbol's share (0..1) of total 1h trade VOLUME (in each market's own units, i.e. activity).
 * Not weighted by price: with similar simulated sizes a $67k coin would otherwise swamp every other bar.
 * Empty when nothing traded.
 */
export function volumeShares(symbols: readonly string[], quotes: Record<string, QuoteLike | undefined>): Array<{ symbol: string; share: number }> {
  const parts = symbols.map((symbol) => {
    const v = Number(quotes[symbol]?.volume);
    return { symbol, v: Number.isFinite(v) && v > 0 ? v : 0 };
  });
  const total = parts.reduce((a, p) => a + p.v, 0);
  return total > 0 ? parts.map((p) => ({ symbol: p.symbol, share: p.v / total })) : [];
}
