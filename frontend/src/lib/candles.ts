import type { Candle, WireCandle } from './types';

export const MAX_CANDLES = 3000;

export function parseWireCandle(w: WireCandle): Candle | null {
  const c: Candle = { t: w?.t, o: Number(w?.o), h: Number(w?.h), l: Number(w?.l), c: Number(w?.c), v: Number(w?.v) };
  return [c.t, c.o, c.h, c.l, c.c, c.v].every((n) => typeof n === 'number' && Number.isFinite(n)) ? c : null;
}

export function parseWireCandles(list: unknown): Candle[] {
  if (!Array.isArray(list)) return [];
  const out: Candle[] = [];
  for (const w of list) {
    const c = parseWireCandle(w as WireCandle);
    if (c) out.push(c);
  }
  return out;
}

/** Sort ascending and drop duplicate buckets (the LAST occurrence wins). */
export function normalizeCandles(list: Candle[]): Candle[] {
  const byT = new Map<number, Candle>();
  for (const c of list) byT.set(c.t, c);
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

/**
 * Upsert `incoming` into the sorted `existing` array by bucket time and return a
 * NEW array. Live messages carry cumulative candle state, so a candle with the
 * same `t` simply replaces the old one - which makes duplicates and
 * re-deliveries idempotent. Out-of-order older candles are inserted in place.
 */
export function mergeCandles(existing: Candle[], incoming: Candle[], max = MAX_CANDLES): Candle[] {
  if (incoming.length === 0) return existing;
  const out = existing.slice();
  for (const c of normalizeCandles(incoming)) {
    const last = out[out.length - 1];
    if (!last || c.t > last.t) {
      out.push(c);
      continue;
    }
    // binary search for the first index with t >= c.t
    let lo = 0;
    let hi = out.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((out[mid] as Candle).t < c.t) lo = mid + 1;
      else hi = mid;
    }
    if ((out[lo] as Candle).t === c.t) out[lo] = c;
    else out.splice(lo, 0, c);
  }
  return out.length > max ? out.slice(out.length - max) : out;
}
