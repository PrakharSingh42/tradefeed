import type { StoreApi } from 'zustand/vanilla';
import type { MarketState } from '@/store/marketStore';
import { checkAlerts } from './alerts';
import { mergeCandles, normalizeCandles, parseWireCandles } from './candles';
import type { MarketSocketLike, SocketHandlers } from './marketSocket';
import { OrderBookSync } from './orderBookSync';
import type { Candle, IntervalId, ServerMessage, Tier } from './types';
import { withThousands } from './format';

export interface ControllerDeps {
  store: StoreApi<MarketState>;
  apiUrl: string;
  createSocket: (handlers: SocketHandlers) => MarketSocketLike;
  fetchFn?: typeof fetch;
  /** Injectable so tests need no DOM. */
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'> | null;
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
}

const RETRY_MS = 1500;
const RATE_WINDOW_MS = 5000;

/**
 * Orchestrates socket + REST + store. All "which response is still relevant?"
 * logic lives here:
 *
 *  - Every REST load takes a monotonically increasing token (and an
 *    AbortController). A response is applied only if its token is still the
 *    latest AND (for candles) the selected interval is unchanged, so slow
 *    responses from a previous interval/connection can never overwrite newer
 *    state.
 *  - SUBSCRIBE FIRST, THEN FETCH HISTORY. Live candle messages that arrive
 *    while history is in flight are buffered and merged afterwards; because live
 *    messages hold cumulative candle state, history ∪ live has no gaps and
 *    duplicates collapse by bucket time.
 *  - The order book uses OrderBookSync (snapshot + chained deltas).
 */
export class MarketController {
  private readonly store: StoreApi<MarketState>;
  private readonly socket: MarketSocketLike;
  private readonly book = new OrderBookSync();
  private readonly fetchFn: typeof fetch;

  private candleToken = 0;
  private bookToken = 0;
  private tradeToken = 0;
  private watchToken = 0;
  private candleAbort: AbortController | null = null;
  private bookAbort: AbortController | null = null;
  private pendingLive: Candle[] = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private rateTimer: ReturnType<typeof setInterval> | null = null;
  private chartMsgTimes: number[] = [];
  private disposed = false;
  private started = false;

  constructor(private readonly deps: ControllerDeps) {
    this.store = deps.store;
    this.fetchFn = deps.fetchFn ?? ((...a) => fetch(...a));
    this.socket = deps.createSocket({
      onOpen: () => { /* wait for hello: it proves the server session is ready */ },
      onClose: () => this.onClose(),
      onMessage: (m) => this.onMessage(m),
      onMalformed: () => this.store.getState().bumpMalformed(),
      onLatency: (rtt, l, j) => this.store.getState().setLatency(rtt, l, j),
    });
  }

  // ------------------------------------------------------------------ lifecycle

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.socket.connect();
    this.deps.doc?.addEventListener('visibilitychange', this.onVisibility);
    this.deps.win?.addEventListener('online', this.onOnline);
    this.rateTimer = setInterval(() => this.updateObservedRate(), 1000);
  }

  dispose(): void {
    this.disposed = true;
    this.deps.doc?.removeEventListener('visibilitychange', this.onVisibility);
    this.deps.win?.removeEventListener('online', this.onOnline);
    if (this.rateTimer) clearInterval(this.rateTimer);
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.candleAbort?.abort();
    this.bookAbort?.abort();
    this.socket.dispose();
  }

  // ------------------------------------------------------------------- user API

  setInterval(interval: IntervalId): void {
    if (this.store.getState().interval === interval) return;
    this.store.getState().setInterval(interval);
    this.pendingLive = [];
    this.socket.send({ type: 'subscribe', symbol: this.store.getState().symbol, interval }); // subscribe BEFORE fetching history
    void this.loadCandles();
  }

  /** Switch the main screen to another market. Everything symbol-specific is reset and re-fetched. */
  setSymbol(symbol: string): void {
    const s = this.store.getState();
    if (s.symbol === symbol || !s.symbols.some((x) => x.symbol === symbol)) return;
    s.setSymbol(symbol);
    this.book.reset();
    this.pendingLive = [];
    // invalidate anything in flight for the previous symbol
    this.candleToken++; this.bookToken++; this.tradeToken++;
    this.candleAbort?.abort();
    this.bookAbort?.abort();
    this.socket.send({ type: 'subscribe', symbol, interval: s.interval });
    void this.loadCandles();
    void this.loadBook();
    void this.loadTrades();
  }

  forceTier(tier: Tier | null): void { this.socket.send({ type: 'debug', action: 'forceTier', tier }); }
  simulateLatency(ms: number, jitterMs: number): void { this.socket.send({ type: 'debug', action: 'simulateLatency', ms, jitterMs }); }
  dropNextBookUpdate(): void { this.socket.send({ type: 'debug', action: 'dropNextBook' }); }
  forceDisconnect(): void { this.socket.send({ type: 'debug', action: 'disconnect' }); }
  retryCandles(): void { void this.loadCandles(); }

  // ------------------------------------------------------------------- socket events

  private onClose(): void {
    if (this.disposed) return;
    const s = this.store.getState();
    if (s.connection === 'live') s.pushToast('warn', 'Connection lost — showing stale data, reconnecting…');
    s.setConnection(s.everConnected ? 'reconnecting' : 'connecting');
    // invalidate everything in flight and mark the book untrusted; cached values stay on screen as STALE
    this.candleToken++; this.bookToken++; this.tradeToken++;
    this.candleAbort?.abort();
    this.bookAbort?.abort();
    this.book.invalidate();
    s.setBook({ status: 'idle' });
    this.chartMsgTimes = [];
    s.setObservedRate(0);
  }

  private onMessage(msg: ServerMessage): void {
    if (this.disposed) return;
    const s = this.store.getState();
    switch (msg.type) {
      case 'hello': {
        const wasReconnect = s.everConnected;
        s.onHello(msg.symbols, msg.debug, msg.defaultSymbol);
        const st = this.store.getState();
        this.socket.send({ type: 'subscribe', symbol: st.symbol, interval: st.interval });
        this.resyncAll();
        if (wasReconnect) st.pushToast('success', 'Reconnected — market data resynced');
        if (this.deps.doc?.visibilityState === 'hidden') this.socket.send({ type: 'pause' });
        return;
      }
      case 'watchlist':
        s.setQuotes(msg.quotes);
        return;
      case 'tier': {
        const { type: _t, ...info } = msg;
        if (s.tier && s.tier.tier !== info.tier) {
          s.pushToast(info.tier === 'full' ? 'success' : 'warn', `Chart delivery ${info.forced ? 'forced to' : 'switched to'} ${info.tier.toUpperCase()} (${info.rateHz} Hz)`);
        }
        s.setTier(info);
        return;
      }
      case 'chart': {
        if (msg.symbol !== s.symbol || msg.interval !== s.interval) return; // late message for a previous symbol/interval
        this.chartMsgTimes.push(Date.now());
        const candles = parseWireCandles(msg.candles);
        if (s.candlesStatus === 'loading' && s.candles.length === 0) this.pendingLive = mergeCandles(this.pendingLive, candles);
        else s.mergeLiveCandles(candles);
        s.mergeTrades(msg.trades);
        this.evaluateAlerts(msg.trades.map((t) => Number(t.price)).filter(Number.isFinite));
        return;
      }
      case 'book': {
        if (msg.symbol !== s.symbol) return;
        const res = this.book.onDelta(msg);
        if (res === 'applied') this.publishBook();
        else if (res === 'gap') {
          console.warn('[book] gap detected, requesting fresh snapshot');
          s.pushToast('warn', 'Order book update missed — resyncing from a fresh snapshot');
          void this.loadBook();
        }
        return;
      }
      case 'error':
        s.setError(`${msg.code}: ${msg.message}`);
        return;
      default:
        return;
    }
  }

  // ------------------------------------------------------------------- REST loads

  private resyncAll(): void {
    this.pendingLive = [];
    void this.loadCandles();
    void this.loadBook();
    void this.loadTrades();
    void this.loadWatchlist();
  }

  private async getJson(path: string, signal?: AbortSignal): Promise<unknown> {
    const res = await this.fetchFn(`${this.deps.apiUrl}${path}`, { signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
    return res.json();
  }

  private later(fn: () => void, ms: number): void {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.disposed) fn(); }, ms);
    this.timers.add(t);
  }

  async loadCandles(): Promise<void> {
    const token = ++this.candleToken;
    const { interval, symbol } = this.store.getState();
    this.candleAbort?.abort();
    const abort = (this.candleAbort = new AbortController());
    this.store.getState().setCandlesLoading();
    try {
      const body = (await this.getJson(`/api/candles?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=500`, abort.signal)) as { candles?: unknown };
      const s = this.store.getState();
      // late response: user switched interval, or the connection was reset, meanwhile
      if (this.disposed || token !== this.candleToken || s.interval !== interval || s.symbol !== symbol) return;
      const history = normalizeCandles(parseWireCandles(body?.candles)); // tolerates junk + duplicate buckets
      // keep live candles that are NEWER than anything the history contains
      const lastHistT = history.length ? (history[history.length - 1] as Candle).t : -Infinity;
      const newerLive = s.candles.filter((c) => c.t > lastHistT);
      const merged = mergeCandles(mergeCandles(history, this.pendingLive), newerLive);
      this.pendingLive = [];
      s.setHistory(merged); // empty -> status 'empty' (UI explains it); live data will fill it in
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || token !== this.candleToken || this.disposed) return;
      this.store.getState().setCandlesError();
      this.later(() => { if (token === this.candleToken) void this.loadCandles(); }, RETRY_MS);
    }
  }

  async loadBook(): Promise<void> {
    const token = ++this.bookToken;
    const symbol = this.store.getState().symbol;
    this.bookAbort?.abort();
    const abort = (this.bookAbort = new AbortController());
    this.book.startSync(); // from now on deltas are buffered until the snapshot lands
    this.store.getState().setBook({ status: 'syncing', resyncs: this.book.resyncs });
    try {
      const snap = (await this.getJson(`/api/book?symbol=${encodeURIComponent(symbol)}&depth=50`, abort.signal)) as { seq?: number; bids?: unknown; asks?: unknown };
      if (this.disposed || token !== this.bookToken) return;
      if (typeof snap?.seq !== 'number' || !Array.isArray(snap.bids) || !Array.isArray(snap.asks)) throw new Error('bad snapshot');
      const result = this.book.applySnapshot({ seq: snap.seq, bids: snap.bids as [string, string][], asks: snap.asks as [string, string][] });
      if (result === 'live') this.publishBook();
      else this.later(() => { if (token === this.bookToken) void this.loadBook(); }, 100);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || token !== this.bookToken || this.disposed) return;
      this.later(() => { if (token === this.bookToken) void this.loadBook(); }, RETRY_MS);
    }
  }

  private async loadTrades(): Promise<void> {
    const token = ++this.tradeToken;
    const symbol = this.store.getState().symbol;
    try {
      const body = (await this.getJson(`/api/trades?symbol=${encodeURIComponent(symbol)}&limit=40`)) as { trades?: unknown };
      if (this.disposed || token !== this.tradeToken || !Array.isArray(body?.trades)) return;
      this.store.getState().mergeTrades(body.trades as never);
    } catch { /* live trades will populate the list */ }
  }

  private async loadWatchlist(): Promise<void> {
    const token = ++this.watchToken;
    try {
      const body = (await this.getJson('/api/watchlist')) as { quotes?: unknown };
      if (this.disposed || token !== this.watchToken || !Array.isArray(body?.quotes)) return;
      this.store.getState().setQuotes(body.quotes as never);
    } catch { /* the 1 Hz watchlist push will fill it in */ }
  }

  private evaluateAlerts(prices: number[]): void {
    const s = this.store.getState();
    if (s.alerts.length === 0) return;
    const { alerts, fired } = checkAlerts(s.alerts, s.symbol, prices);
    if (fired.length === 0) return;
    s.setAlerts(alerts);
    for (const a of fired) s.pushToast('info', `🔔 ${a.symbol} crossed ${a.dir} ${withThousands(a.price.toFixed(2))}`);
  }

  private publishBook(): void {
    const { bids, asks } = this.book.top(10);
    this.store.getState().setBook({ bids, asks, status: this.book.state === 'live' ? 'live' : 'syncing', seq: this.book.seq, resyncs: this.book.resyncs });
  }

  // ------------------------------------------------------------------- browser lifecycle

  private onVisibility = (): void => {
    if (this.disposed) return;
    if (this.deps.doc?.visibilityState === 'hidden') {
      // stop the firehose for background tabs; the socket + heartbeat stay up
      this.socket.send({ type: 'pause' });
    } else if (this.socket.isOpen) {
      this.socket.send({ type: 'resume' });
      this.resyncAll(); // whatever we missed while hidden is re-fetched, not guessed
    }
  };

  private onOnline = (): void => { this.socket.reconnectNow(); };

  private updateObservedRate(): void {
    const cutoff = Date.now() - RATE_WINDOW_MS;
    this.chartMsgTimes = this.chartMsgTimes.filter((t) => t >= cutoff);
    const hz = Math.round((this.chartMsgTimes.length / (RATE_WINDOW_MS / 1000)) * 10) / 10;
    if (this.store.getState().observedRateHz !== hz) this.store.getState().setObservedRate(hz);
  }
}
