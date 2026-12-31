import { EventEmitter } from 'node:events';
import { CandleSeries } from './candles.js';
import { mergeDeltas } from './orderBook.js';
import { MarketSimulator, type SimConfig } from './simulator.js';
import { INTERVALS, type BookDelta, type IntervalId, type Trade } from './types.js';
import { fmtPrice, fmtQty } from './wire.js';

export const TICK_MS = 100;
export const BOOK_FLUSH_MS = 250;

export interface TickEvent {
  symbol: string;
  now: number;
  trades: Trade[];
}

/**
 * Owns the simulator, the candle series for every interval and the recent
 * trade ring. Emits:
 *   'tick' (TickEvent)  every TICK_MS with the trades generated in that tick
 *   'book' (BookDelta)  every BOOK_FLUSH_MS with merged, chained deltas
 * The engine ALWAYS processes every trade into every candle series, whatever
 * any client's tier is.
 */
export class FeedEngine extends EventEmitter {
  readonly sim: MarketSimulator;
  readonly series = new Map<IntervalId, CandleSeries>();
  private recent: Trade[] = [];
  private pendingDeltas: BookDelta[] = [];
  private lastBookFlush = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly symbol: string = 'BTC-USD',
    simConfig: Partial<SimConfig> = {},
  ) {
    super();
    this.sim = new MarketSimulator(simConfig);
    for (const [id, ms] of Object.entries(INTERVALS)) this.series.set(id as IntervalId, new CandleSeries(ms));
  }

  /** Pre-generate history ending at `endTs` using virtual time (no events emitted). */
  warmup(endTs: number, durationMs: number): void {
    const start = endTs - durationMs;
    for (let ts = start + TICK_MS; ts <= endTs; ts += TICK_MS) this.process(ts, false);
    this.pendingDeltas = [];
    this.lastBookFlush = endTs;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(Date.now()), TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Advance the market to `now`. Public so tests can drive virtual time. */
  tick(now: number): void {
    this.process(now, true);
  }

  private process(now: number, emit: boolean): void {
    const { trades, delta } = this.sim.step(now, TICK_MS);
    for (const t of trades) {
      for (const s of this.series.values()) s.add(t);
      this.recent.push(t);
    }
    if (this.recent.length > 1000) this.recent.splice(0, this.recent.length - 1000);
    if (delta) this.pendingDeltas.push(delta);
    if (!emit) return;

    this.emit('tick', { symbol: this.symbol, now, trades } satisfies TickEvent);
    if (now - this.lastBookFlush >= BOOK_FLUSH_MS - TICK_MS / 2) {
      const merged = mergeDeltas(this.pendingDeltas);
      this.pendingDeltas = [];
      this.lastBookFlush = now;
      if (merged) this.emit('book', merged);
    }
  }

  /** Rolling-window stats from the 1m candles (open = first candle's open in the window). */
  windowStats(now: number, windowMs: number) {
    const candles = this.series.get('1m')?.since(Math.floor((now - windowMs) / 60_000) * 60_000) ?? [];
    const first = candles[0];
    const last = candles[candles.length - 1];
    if (!first || !last) return { last: 0, open: 0, high: 0, low: 0, volume: 0 };
    let high = first.h;
    let low = first.l;
    let volume = 0;
    for (const c of candles) {
      if (c.h > high) high = c.h;
      if (c.l < low) low = c.l;
      volume += c.v;
    }
    return { last: last.c, open: first.o, high, low, volume };
  }

  /** Wire-format quote for the watchlist: 1h rolling stats + 60 one-minute closes for a sparkline. */
  quote(now: number = Date.now()) {
    const w = this.windowStats(now, 3_600_000);
    const spark = (this.series.get('1m')?.recent(60) ?? []).map((c) => c.c / 100);
    return {
      symbol: this.symbol,
      last: fmtPrice(w.last),
      open: fmtPrice(w.open),
      high: fmtPrice(w.high),
      low: fmtPrice(w.low),
      volume: fmtQty(w.volume),
      spark,
    };
  }

  recentTrades(limit: number): Trade[] {
    return this.recent.slice(-limit);
  }

  snapshot(depth: number) {
    return {
      seq: this.sim.book.seq,
      bids: this.sim.book.top('bid', depth),
      asks: this.sim.book.top('ask', depth),
    };
  }
}
