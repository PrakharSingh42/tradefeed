import { OrderBook } from './orderBook.js';
import { createRng, gaussian, poisson } from './prng.js';
import type { BookDelta, Side, Trade } from './types.js';

export interface SimConfig {
  seed: number;
  /** Starting price in ticks (0.01). */
  startPrice: number;
  /** Price grid spacing of book levels, in ticks. */
  levelStep: number;
  /** Levels maintained on each side (>= 10 required by the spec). */
  depth: number;
  /** Mean trades per step. */
  tradesPerStep: number;
  /** Per-step volatility of the fair price, in ticks. */
  volatility: number;
}

export const DEFAULT_SIM: SimConfig = {
  seed: 42,
  startPrice: 6_700_000, // 67,000.00
  levelStep: 5, // 0.05
  depth: 30,
  tradesPerStep: 3,
  volatility: 40,
};

export interface StepResult {
  trades: Trade[];
  delta: BookDelta | null;
}

/**
 * Deterministic market simulator: for a given seed and sequence of step()
 * timestamps the produced trades and book deltas are byte-for-byte identical.
 * Trades execute against the book (price == best bid/ask, size consumed), and
 * the book is replenished around a mean-reverting random-walk "fair" price.
 */
export class MarketSimulator {
  readonly book = new OrderBook();
  private readonly rng: () => number;
  private fair: number;
  private nextTradeId = 1;
  private lastSide: Side = 'buy';
  private lastTs = 0;
  private readonly cfg: SimConfig;

  constructor(cfg: Partial<SimConfig> = {}) {
    this.cfg = { ...DEFAULT_SIM, ...cfg };
    this.rng = createRng(this.cfg.seed);
    this.fair = this.cfg.startPrice;
    this.rebalance(); // initial book
    this.book.commit(); // initial state is the baseline (seq 1)
  }

  get lastTradeId(): number {
    return this.nextTradeId - 1;
  }

  step(ts: number, dtMs: number): StepResult {
    const { rng, cfg } = this;
    // 1) fair price: weak mean reversion + gaussian shock
    this.fair += (cfg.startPrice - this.fair) * 0.0002 + gaussian(rng) * cfg.volatility;

    // 2) trades hit the book
    const count = poisson(rng, cfg.tradesPerStep);
    const offsets: number[] = [];
    for (let i = 0; i < count; i++) offsets.push(Math.floor(rng() * dtMs));
    offsets.sort((a, b) => a - b);

    const trades: Trade[] = [];
    for (const off of offsets) {
      const side: Side = rng() < 0.5 + (this.lastSide === 'buy' ? 0.08 : -0.08) ? 'buy' : 'sell';
      this.lastSide = side;
      const level = side === 'buy' ? this.book.top('ask', 1)[0] : this.book.top('bid', 1)[0];
      if (!level) continue;
      const [price, avail] = level;
      const want = Math.max(10, Math.round(Math.exp(gaussian(rng)) * 1500));
      const qty = Math.min(want, avail);
      this.book.set(side === 'buy' ? 'ask' : 'bid', price, avail - qty);
      const tradeTs = Math.max(this.lastTs, ts - dtMs + off);
      this.lastTs = tradeTs;
      trades.push({ id: this.nextTradeId++, ts: tradeTs, price, qty, side });
    }

    // 3) replenish / churn the book around the new fair price
    this.rebalance();
    return { trades, delta: this.book.commit() };
  }

  private rebalance(): void {
    const { rng, cfg, book } = this;
    const step = cfg.levelStep;
    const half = step + Math.floor(rng() * step); // half-spread: 1..2 steps
    const askStart = Math.ceil((this.fair + half) / step) * step;
    const bidStart = Math.floor((this.fair - half) / step) * step;

    const apply = (side: 'bid' | 'ask'): void => {
      const map = side === 'bid' ? book.bids : book.asks;
      const sign = side === 'bid' ? -1 : 1;
      const start = side === 'bid' ? bidStart : askStart;
      const lo = Math.min(start, start + sign * step * (cfg.depth - 1));
      const hi = Math.max(start, start + sign * step * (cfg.depth - 1));
      // drop levels that fell outside the maintained window (incl. crossed ones)
      for (const p of [...map.keys()]) if (p < lo || p > hi) book.set(side, p, 0);
      for (let i = 0; i < cfg.depth; i++) {
        const p = start + sign * step * i;
        const cur = map.get(p);
        if (cur === undefined) {
          // the top 12 levels are always populated -> >= 10 levels per side
          if (i < 12 || rng() < 0.25) book.set(side, p, this.randomQty(i));
        } else if (rng() < 0.12) {
          book.set(side, p, Math.max(10, Math.round(cur * (0.6 + rng() * 0.8))));
        } else if (i >= 12 && rng() < 0.02) {
          book.set(side, p, 0);
        }
      }
    };
    apply('bid');
    apply('ask');
  }

  private randomQty(levelIndex: number): number {
    const base = 4000 + levelIndex * 600;
    return Math.max(10, Math.round(base * (0.3 + this.rng() * 1.7)));
  }
}
