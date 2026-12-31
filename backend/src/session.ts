import type { FeedEngine, TickEvent } from './engine.js';
import { DEFAULT_SYMBOL, SYMBOLS } from './symbols.js';
import { DEFAULT_TIER_CONFIG, TierController, type TierConfig } from './tier.js';
import { INTERVALS, TIERS, isIntervalId, type BookDelta, type IntervalId, type Tier, type Trade } from './types.js';
import { wireCandle, wireDelta, wireTrade } from './wire.js';

export interface Transport {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readonly open: boolean;
  readonly bufferedAmount: number;
}

export interface SessionOptions {
  debug: boolean;
  tierConfig?: TierConfig;
  /** Skip chart flushes while the socket buffer is above this many bytes. */
  maxBufferedBytes?: number;
  /** Test seam for delayed pongs. */
  setTimeoutFn?: (fn: () => void, ms: number) => unknown;
}

/**
 * One per WebSocket connection. Owns that client's tier state machine and
 * decides, per feed tick, whether a coalesced chart update is due.
 *
 * Correctness argument for slower tiers: chart messages carry the CUMULATIVE
 * state of every candle touched since the last flush (the previously-sent
 * candle in its final form plus every newer candle) and the batch of all trades
 * since the last flush. Nothing is dropped, so O/H/L/C/V are identical at every
 * tier; only the delivery cadence differs.
 */
export class ClientSession {
  private readonly tier: TierController;
  private symbol: string = DEFAULT_SYMBOL;
  private interval: IntervalId | null = null;
  private lastWatchAt = 0;
  private lastSentBucket = 0;
  private pendingTrades: Trade[] = [];
  private lastFlushAt = 0;
  private paused = false;
  private dropNextBook = false;
  private simLatency = { ms: 0, jitterMs: 0 };
  private disposed = false;

  constructor(
    private readonly transport: Transport,
    private readonly engines: ReadonlyMap<string, FeedEngine>,
    private readonly opts: SessionOptions,
    now: number = Date.now(),
  ) {
    this.tier = new TierController(opts.tierConfig ?? DEFAULT_TIER_CONFIG, now);
    this.send({
      type: 'hello',
      symbols: [...engines.keys()].map((sym) => ({ symbol: sym, name: SYMBOLS.find((d) => d.symbol === sym)?.name ?? sym })),
      defaultSymbol: DEFAULT_SYMBOL,
      serverTime: now,
      intervals: Object.keys(INTERVALS),
      debug: opts.debug,
    });
    this.sendTier();
  }

  // ---------------------------------------------------------------- inbound

  handleMessage(raw: string, now: number = Date.now()): void {
    if (this.disposed) return;
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return this.error('bad_json', 'Message is not valid JSON');
    }
    if (typeof msg !== 'object' || msg === null || typeof (msg as { type?: unknown }).type !== 'string') {
      return this.error('bad_message', 'Message must be an object with a string "type"');
    }
    const m = msg as Record<string, unknown>;
    switch (m.type) {
      case 'subscribe': return this.onSubscribe(m, now);
      case 'ping': return this.onPing(m);
      case 'report': return this.onReport(m, now);
      case 'pause': this.paused = true; return;
      case 'resume': return this.onResume(now);
      case 'debug': return this.onDebug(m);
      default: return this.error('unknown_type', `Unknown message type "${String(m.type)}"`);
    }
  }

  private get engine(): FeedEngine | undefined {
    return this.engines.get(this.symbol);
  }

  private onSubscribe(m: Record<string, unknown>, now: number): void {
    if (!isIntervalId(m.interval)) return this.error('bad_interval', 'Unknown interval');
    const symbol = m.symbol === undefined ? this.symbol : m.symbol;
    if (typeof symbol !== 'string' || !this.engines.has(symbol)) return this.error('bad_symbol', 'Unknown symbol');
    this.symbol = symbol;
    this.interval = m.interval;
    this.pendingTrades = [];
    this.paused = false;
    // Remember the bucket live at subscribe time; the client fetches history
    // AFTER subscribing, so history ∪ live covers every candle with no gap.
    this.lastSentBucket = this.engine?.series.get(m.interval)?.last?.t ?? 0;
    this.lastFlushAt = now;
    this.send({ type: 'subscribed', symbol, interval: m.interval });
    this.sendTier();
  }

  private onPing(m: Record<string, unknown>): void {
    if (typeof m.id !== 'number') return this.error('bad_ping', 'ping needs numeric id');
    const { ms, jitterMs } = this.simLatency;
    const delay = ms > 0 || jitterMs > 0 ? Math.max(0, ms + (Math.random() * 2 - 1) * jitterMs) : 0;
    const reply = () => this.send({ type: 'pong', id: m.id, serverTime: Date.now() });
    if (delay > 0) (this.opts.setTimeoutFn ?? setTimeout)(reply, delay);
    else reply();
  }

  private onReport(m: Record<string, unknown>, now: number): void {
    if (typeof m.latency !== 'number' || typeof m.jitter !== 'number') {
      return this.error('bad_report', 'report needs numeric latency and jitter (ms)');
    }
    if (this.tier.report(m.latency, m.jitter, now)) this.sendTier();
  }

  private onResume(now: number): void {
    this.paused = false;
    this.pendingTrades = [];
    if (this.interval) this.lastSentBucket = this.engine?.series.get(this.interval)?.last?.t ?? 0;
    this.lastFlushAt = now;
    this.sendTier();
  }

  private onDebug(m: Record<string, unknown>): void {
    if (!this.opts.debug) return this.error('debug_disabled', 'Debug controls are disabled on this server');
    switch (m.action) {
      case 'forceTier': {
        const t = m.tier;
        if (t !== null && !(typeof t === 'string' && (TIERS as readonly string[]).includes(t))) {
          return this.error('bad_tier', 'tier must be full | degraded | minimal | null');
        }
        this.tier.force(t as Tier | null);
        return this.sendTier();
      }
      case 'simulateLatency': {
        const clamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(5000, Math.max(0, v)) : 0);
        this.simLatency = { ms: clamp(m.ms), jitterMs: clamp(m.jitterMs) };
        return this.sendTier();
      }
      case 'dropNextBook':
        this.dropNextBook = true;
        return;
      case 'disconnect':
        this.transport.close(1000, 'debug disconnect');
        return;
      default:
        return this.error('bad_debug', 'Unknown debug action');
    }
  }

  // --------------------------------------------------------------- outbound

  /** Called by the server on every feed tick. */
  onTick(ev: TickEvent): void {
    if (this.disposed) return;
    if (this.tier.tick(ev.now)) this.sendTier();
    if (ev.symbol !== this.symbol || !this.interval || this.paused) return;
    for (const t of ev.trades) this.pendingTrades.push(t);
    const { intervalMs } = this.tier.state();
    // 5 ms slack: setInterval jitter must not skip a due flush for a whole tick
    if (ev.now - this.lastFlushAt >= intervalMs - 5) this.flush(ev.now);
  }

  /** Watchlist quotes: at most once per second, slower on slower tiers. */
  onWatchlist(quotes: unknown[], now: number): void {
    if (this.disposed || this.paused) return;
    const every = this.tier.tier === 'full' ? 1000 : this.tier.tier === 'degraded' ? 2000 : 4000;
    if (now - this.lastWatchAt < every - 50) return;
    this.lastWatchAt = now;
    this.send({ type: 'watchlist', quotes });
  }

  onBook(symbol: string, delta: BookDelta): void {
    if (this.disposed || this.paused || symbol !== this.symbol) return;
    if (this.dropNextBook) {
      this.dropNextBook = false; // client will see a seq gap on the NEXT batch and resync
      return;
    }
    this.send({ type: 'book', symbol, ...wireDelta(delta) });
  }

  private flush(now: number): void {
    if (!this.interval) return;
    // never invent updates when nothing happened
    if (this.pendingTrades.length === 0) return;
    // slow consumer: keep accumulating (cumulative state => nothing lost)
    if (this.transport.bufferedAmount > (this.opts.maxBufferedBytes ?? 1_000_000)) return;

    const series = this.engine?.series.get(this.interval);
    if (!series) return;
    const candles = series.since(this.lastSentBucket || (series.last?.t ?? 0)).map(wireCandle);
    const trades = this.pendingTrades.map(wireTrade);
    const lastCandle = series.last;
    if (lastCandle) this.lastSentBucket = lastCandle.t;
    this.pendingTrades = [];
    this.lastFlushAt = now;
    const { tier, rateHz } = this.tier.state();
    this.send({ type: 'chart', symbol: this.symbol, interval: this.interval, tier, rateHz, candles, trades, serverTime: now });
  }

  private sendTier(): void {
    const s = this.tier.state();
    this.send({
      type: 'tier',
      tier: s.tier,
      auto: s.auto,
      forced: s.forced,
      reason: s.reason,
      intervalMs: s.intervalMs,
      rateHz: s.rateHz,
      simulated: this.simLatency,
    });
  }

  private error(code: string, message: string): void {
    this.send({ type: 'error', code, message });
  }

  private send(payload: Record<string, unknown>): void {
    if (this.disposed || !this.transport.open) return;
    try {
      this.transport.send(JSON.stringify(payload));
    } catch {
      /* socket died between the check and the send; close handler disposes */
    }
  }

  dispose(): void {
    this.disposed = true;
    this.pendingTrades = [];
  }
}
