import type { Candle, Trade } from './types.js';

/** OHLCV series for one interval, built from the *complete* trade stream. */
export class CandleSeries {
  private candles: Candle[] = [];

  constructor(
    readonly intervalMs: number,
    private readonly maxCandles = 3000,
  ) {}

  add(trade: Trade): void {
    const t = Math.floor(trade.ts / this.intervalMs) * this.intervalMs;
    const last = this.candles[this.candles.length - 1];
    if (last && last.t === t) {
      if (trade.price > last.h) last.h = trade.price;
      if (trade.price < last.l) last.l = trade.price;
      last.c = trade.price;
      last.v += trade.qty;
    } else if (!last || t > last.t) {
      this.candles.push({ t, o: trade.price, h: trade.price, l: trade.price, c: trade.price, v: trade.qty });
      if (this.candles.length > this.maxCandles) this.candles.shift();
    }
    // trades older than the active bucket cannot occur (ids/ts are monotone); ignore defensively
  }

  get last(): Candle | undefined {
    return this.candles[this.candles.length - 1];
  }

  /** Most recent `limit` candles, oldest first (copies). */
  recent(limit: number): Candle[] {
    return this.candles.slice(-limit).map((c) => ({ ...c }));
  }

  /** All candles with bucket start >= t, oldest first (copies). */
  since(t: number): Candle[] {
    let i = this.candles.length;
    while (i > 0 && (this.candles[i - 1] as Candle).t >= t) i--;
    return this.candles.slice(i).map((c) => ({ ...c }));
  }
}
