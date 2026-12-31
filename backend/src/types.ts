/**
 * Internal domain types. All money/size values are INTEGERS to avoid floating
 * point drift:
 *   price -> ticks of 0.01   (6712345 == 67123.45)
 *   qty   -> units of 0.0001 (15000   == 1.5000)
 * They are converted to decimal strings only at the wire boundary (wire.ts).
 */
export type Tier = 'full' | 'degraded' | 'minimal';
export const TIERS: readonly Tier[] = ['full', 'degraded', 'minimal'];

export type Side = 'buy' | 'sell';

export interface Trade {
  /** Strictly increasing, gap-free sequence number: the unambiguous ordering id. */
  id: number;
  /** Epoch milliseconds. Non-decreasing with id. */
  ts: number;
  price: number;
  qty: number;
  side: Side;
}

export interface Candle {
  /** Bucket start, epoch ms. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/**
 * Order-book delta. `prevSeq -> seq` is a chain: a receiver holding book seq N
 * may apply a delta only if delta.prevSeq === N. Quantities are ABSOLUTE
 * (qty 0 == level removed), so a delta is idempotent.
 */
export interface BookDelta {
  prevSeq: number;
  seq: number;
  bids: Array<[price: number, qty: number]>;
  asks: Array<[price: number, qty: number]>;
}

export type IntervalId = '1s' | '5s' | '1m' | '5m';
export const INTERVALS: Record<IntervalId, number> = {
  '1s': 1_000,
  '5s': 5_000,
  '1m': 60_000,
  '5m': 300_000,
};
export function isIntervalId(v: unknown): v is IntervalId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(INTERVALS, v);
}
