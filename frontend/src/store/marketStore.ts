import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { PriceAlert } from '@/lib/alerts';
import { MAX_CANDLES, mergeCandles, normalizeCandles } from '@/lib/candles';
import type { Prefs } from '@/lib/prefs';
import type { Candle, IntervalId, Level, Quote, SymbolInfo, TierInfo, Trade } from '@/lib/types';
import { reconcileOrder } from '@/lib/watchlist';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting';
export type CandlesStatus = 'loading' | 'ready' | 'empty' | 'error';
export type Theme = 'dark' | 'light';

export interface BookView {
  bids: Level[];
  asks: Level[];
  status: 'idle' | 'syncing' | 'live';
  seq: number;
  resyncs: number;
}

export interface Toast { id: number; kind: 'info' | 'success' | 'warn' | 'error'; text: string }

export interface MarketState {
  symbol: string;
  symbols: SymbolInfo[];
  quotes: Record<string, Quote>;
  watchOrder: string[];
  connection: ConnectionStatus;
  everConnected: boolean;
  debugEnabled: boolean;

  interval: IntervalId;
  candles: Candle[];
  /** Bumps whenever the chart must do a full setData (history load / interval or symbol switch). */
  candlesEpoch: number;
  candlesStatus: CandlesStatus;
  hoverT: number | null;
  pinnedT: number | null;

  trades: Trade[];
  lastPrice: string | null;
  priceDir: 'up' | 'down' | 'flat';

  book: BookView;

  tier: TierInfo | null;
  observedRateHz: number;
  rtt: number | null;
  latency: number | null;
  jitter: number | null;
  malformedCount: number;
  lastError: string | null;

  theme: Theme;
  alerts: PriceAlert[];
  toasts: Toast[];
  helpOpen: boolean;
  devOpen: boolean;
  hydrated: boolean;
  /** Global market search (top bar) that filters the market table. */
  query: string;

  // actions
  setConnection(s: ConnectionStatus): void;
  onHello(symbols: SymbolInfo[], debug: boolean, defaultSymbol: string): void;
  setSymbol(symbol: string): void;
  setInterval(i: IntervalId): void;
  setCandlesLoading(): void;
  setHistory(candles: Candle[]): void;
  setCandlesError(): void;
  mergeLiveCandles(candles: Candle[]): void;
  mergeTrades(trades: Trade[]): void;
  setQuotes(q: Quote[]): void;
  setWatchOrder(order: string[]): void;
  setBook(b: Partial<BookView>): void;
  setTier(t: TierInfo): void;
  setObservedRate(hz: number): void;
  setLatency(rtt: number, latency: number, jitter: number): void;
  bumpMalformed(): void;
  setError(msg: string | null): void;
  setHover(t: number | null): void;
  setPinned(t: number | null): void;
  setTheme(t: Theme): void;
  setAlerts(a: PriceAlert[]): void;
  pushToast(kind: Toast['kind'], text: string): void;
  dismissToast(id: number): void;
  setHelpOpen(v: boolean): void;
  setDevOpen(v: boolean): void;
  setQuery(q: string): void;
  hydrate(p: Prefs): void;
}

export const MAX_TRADES = 60;
let toastSeq = 0;

export function mergeTradeLists(existing: Trade[], incoming: Trade[]): Trade[] {
  if (incoming.length === 0) return existing;
  const byId = new Map<number, Trade>();
  for (const t of existing) byId.set(t.id, t);
  for (const t of incoming) {
    if (typeof t?.id === 'number' && typeof t.price === 'string' && typeof t.qty === 'string') byId.set(t.id, t);
  }
  return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, MAX_TRADES); // newest first
}

const EMPTY_BOOK: BookView = { bids: [], asks: [], status: 'idle', seq: 0, resyncs: 0 };

export function createMarketStore(): StoreApi<MarketState> {
  return createStore<MarketState>((set, get) => ({
    symbol: 'BTC-USD',
    symbols: [],
    quotes: {},
    watchOrder: [],
    connection: 'connecting',
    everConnected: false,
    debugEnabled: false,

    interval: '1m',
    candles: [],
    candlesEpoch: 0,
    candlesStatus: 'loading',
    hoverT: null,
    pinnedT: null,

    trades: [],
    lastPrice: null,
    priceDir: 'flat',

    book: EMPTY_BOOK,

    tier: null,
    observedRateHz: 0,
    rtt: null,
    latency: null,
    jitter: null,
    malformedCount: 0,
    lastError: null,

    theme: 'dark',
    alerts: [],
    toasts: [],
    helpOpen: false,
    devOpen: true,
    hydrated: false,
    query: '',

    setConnection: (connection) => set({ connection }),
    onHello: (symbols, debug, defaultSymbol) =>
      set((s) => {
        const names = symbols.map((x) => x.symbol);
        return {
          symbols,
          debugEnabled: debug,
          connection: 'live',
          everConnected: true,
          lastError: null,
          watchOrder: reconcileOrder(s.watchOrder, names),
          symbol: names.includes(s.symbol) ? s.symbol : defaultSymbol,
        };
      }),

    setSymbol: (symbol) =>
      set((s) => ({
        symbol,
        candles: [],
        candlesStatus: 'loading',
        candlesEpoch: s.candlesEpoch + 1,
        hoverT: null,
        pinnedT: null,
        trades: [],
        lastPrice: null,
        priceDir: 'flat',
        book: { ...EMPTY_BOOK, resyncs: 0 },
      })),
    setInterval: (interval) =>
      set((s) => ({ interval, candles: [], candlesStatus: 'loading', candlesEpoch: s.candlesEpoch + 1, hoverT: null, pinnedT: null })),
    setCandlesLoading: () => set((s) => (s.candles.length === 0 ? { candlesStatus: 'loading' } : {})),
    setHistory: (candles) =>
      set((s) => {
        const list = normalizeCandles(candles).slice(-MAX_CANDLES);
        return { candles: list, candlesStatus: list.length ? 'ready' : 'empty', candlesEpoch: s.candlesEpoch + 1 };
      }),
    setCandlesError: () => set((s) => (s.candles.length === 0 ? { candlesStatus: 'error' } : {})),
    mergeLiveCandles: (incoming) =>
      set((s) => {
        const candles = mergeCandles(s.candles, incoming);
        return candles === s.candles ? {} : { candles, candlesStatus: 'ready' };
      }),

    mergeTrades: (incoming) =>
      set((s) => {
        const trades = mergeTradeLists(s.trades, incoming);
        if (trades === s.trades) return {};
        const newest = trades[0];
        let lastPrice = s.lastPrice;
        let priceDir = s.priceDir;
        if (newest && newest.price !== s.lastPrice) {
          if (s.lastPrice !== null) priceDir = Number(newest.price) > Number(s.lastPrice) ? 'up' : 'down';
          lastPrice = newest.price;
        }
        return { trades, lastPrice, priceDir };
      }),
    setQuotes: (list) =>
      set(() => {
        const quotes: Record<string, Quote> = {};
        for (const q of list) if (q && typeof q.symbol === 'string' && typeof q.last === 'string') quotes[q.symbol] = q;
        return { quotes };
      }),
    setWatchOrder: (watchOrder) => set({ watchOrder }),
    setBook: (b) => set((s) => ({ book: { ...s.book, ...b } })),
    setTier: (tier) => set({ tier }),
    setObservedRate: (observedRateHz) => set({ observedRateHz }),
    setLatency: (rtt, latency, jitter) => set({ rtt, latency, jitter }),
    bumpMalformed: () => set((s) => ({ malformedCount: s.malformedCount + 1 })),
    setError: (lastError) => set({ lastError }),
    setHover: (hoverT) => { if (get().hoverT !== hoverT) set({ hoverT }); },
    setPinned: (pinnedT) => set({ pinnedT }),
    setTheme: (theme) => set({ theme }),
    setAlerts: (alerts) => set({ alerts }),
    pushToast: (kind, text) =>
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id: ++toastSeq, kind, text }] })),
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    setHelpOpen: (helpOpen) => set({ helpOpen }),
    setDevOpen: (devOpen) => set({ devOpen }),
    setQuery: (query) => set({ query }),
    hydrate: (p) =>
      set((s) => ({
        hydrated: true,
        theme: p.theme === 'light' ? 'light' : 'dark',
        interval: p.interval && ['1s', '5s', '1m', '5m'].includes(p.interval) ? p.interval : s.interval,
        symbol: typeof p.symbol === 'string' ? p.symbol : s.symbol,
        watchOrder: Array.isArray(p.order) ? p.order.filter((x) => typeof x === 'string') : s.watchOrder,
        alerts: Array.isArray(p.alerts) ? p.alerts : s.alerts,
        devOpen: p.devOpen === undefined ? true : !!p.devOpen,
      })),
  }));
}

export const marketStore = createMarketStore();
export function useMarketStore<T>(selector: (s: MarketState) => T): T {
  return useStore(marketStore, selector);
}
