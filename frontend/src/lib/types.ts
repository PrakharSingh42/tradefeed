export type Tier = 'full' | 'degraded' | 'minimal';
export type IntervalId = '1s' | '5s' | '1m' | '5m';
export const INTERVAL_OPTIONS: readonly IntervalId[] = ['1s', '5s', '1m', '5m'];

/**
 * Prices / quantities stay DECIMAL STRINGS end to end (order book, trades): the
 * server formats them from integer ticks, so nothing is ever re-rounded by
 * float math. Only the chart converts to Number, because it needs numbers to
 * draw and 2-decimal prices are exact enough for pixels.
 */
export interface Trade {
  id: number;
  ts: number;
  price: string;
  qty: string;
  side: 'buy' | 'sell';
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

export type Level = [price: string, qty: string];

export interface SymbolInfo { symbol: string; name: string }

/** Watchlist quote: rolling 1h stats + 60 one-minute closes for the sparkline. */
export interface Quote {
  symbol: string;
  name: string;
  last: string;
  open: string;
  high: string;
  low: string;
  volume: string;
  spark: number[];
}

export interface WireCandle { t: number; o: string; h: string; l: string; c: string; v: string }

export interface TierInfo {
  tier: Tier;
  auto: Tier;
  forced: Tier | null;
  reason: string;
  intervalMs: number;
  rateHz: number;
  simulated: { ms: number; jitterMs: number };
}

export type ServerMessage =
  | { type: 'hello'; symbols: SymbolInfo[]; defaultSymbol: string; serverTime: number; intervals: string[]; debug: boolean }
  | { type: 'subscribed'; symbol: string; interval: IntervalId }
  | { type: 'watchlist'; quotes: Quote[] }
  | { type: 'pong'; id: number; serverTime: number }
  | ({ type: 'tier' } & TierInfo)
  | { type: 'chart'; symbol: string; interval: IntervalId; tier: Tier; rateHz: number; candles: WireCandle[]; trades: Trade[]; serverTime: number }
  | { type: 'book'; symbol: string; prevSeq: number; seq: number; bids: Level[]; asks: Level[] }
  | { type: 'error'; code: string; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Strict-enough runtime validation; returns null for anything malformed. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  let m: unknown = raw;
  if (typeof raw === 'string') {
    try { m = JSON.parse(raw); } catch { return null; }
  }
  if (!isObj(m) || typeof m.type !== 'string') return null;
  switch (m.type) {
    case 'hello':
      return Array.isArray(m.symbols) ? (m as unknown as ServerMessage) : null;
    case 'watchlist':
      return Array.isArray(m.quotes) ? (m as unknown as ServerMessage) : null;
    case 'subscribed':
      return typeof m.interval === 'string' ? (m as unknown as ServerMessage) : null;
    case 'pong':
      return typeof m.id === 'number' ? (m as unknown as ServerMessage) : null;
    case 'tier':
      return typeof m.tier === 'string' && typeof m.rateHz === 'number' ? (m as unknown as ServerMessage) : null;
    case 'chart':
      return typeof m.symbol === 'string' && typeof m.interval === 'string' && Array.isArray(m.candles) && Array.isArray(m.trades)
        ? (m as unknown as ServerMessage)
        : null;
    case 'book':
      return typeof m.symbol === 'string' && typeof m.prevSeq === 'number' && typeof m.seq === 'number' && Array.isArray(m.bids) && Array.isArray(m.asks)
        ? (m as unknown as ServerMessage)
        : null;
    case 'error':
      return typeof m.message === 'string' ? (m as unknown as ServerMessage) : null;
    default:
      return null;
  }
}
