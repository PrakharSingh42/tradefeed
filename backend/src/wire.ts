import type { BookDelta, Candle, Trade } from './types.js';

/** Integer -> fixed-point decimal string, exact (no float division). */
function fixed(n: number, decimals: number): string {
  const neg = n < 0;
  const abs = Math.abs(Math.trunc(n));
  const scale = 10 ** decimals;
  const whole = Math.trunc(abs / scale);
  const frac = String(abs % scale).padStart(decimals, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export const fmtPrice = (ticks: number): string => fixed(ticks, 2);
export const fmtQty = (units: number): string => fixed(units, 4);

export interface WireTrade { id: number; ts: number; price: string; qty: string; side: 'buy' | 'sell' }
export interface WireCandle { t: number; o: string; h: string; l: string; c: string; v: string }
export interface WireDelta {
  prevSeq: number;
  seq: number;
  bids: Array<[string, string]>;
  asks: Array<[string, string]>;
}

export const wireTrade = (t: Trade): WireTrade => ({
  id: t.id, ts: t.ts, price: fmtPrice(t.price), qty: fmtQty(t.qty), side: t.side,
});

export const wireCandle = (c: Candle): WireCandle => ({
  t: c.t, o: fmtPrice(c.o), h: fmtPrice(c.h), l: fmtPrice(c.l), c: fmtPrice(c.c), v: fmtQty(c.v),
});

export const wireDelta = (d: BookDelta): WireDelta => ({
  prevSeq: d.prevSeq,
  seq: d.seq,
  bids: d.bids.map(([p, q]) => [fmtPrice(p), fmtQty(q)]),
  asks: d.asks.map(([p, q]) => [fmtPrice(p), fmtQty(q)]),
});
