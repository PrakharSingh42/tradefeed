import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { TICK_MS, type FeedEngine } from './engine.js';
import { ClientSession } from './session.js';
import { DEFAULT_SYMBOL, SYMBOLS } from './symbols.js';
import { DEFAULT_TIER_CONFIG, TIER_RATES } from './tier.js';
import { INTERVALS, isIntervalId } from './types.js';
import { fmtPrice, fmtQty, wireCandle, wireTrade } from './wire.js';

export interface ServerOptions {
  engines: ReadonlyMap<string, FeedEngine>;
  corsOrigin: string;
  debug: boolean;
}

const NAMES = new Map(SYMBOLS.map((s) => [s.symbol, s.name]));

function clampInt(raw: string | null, def: number, min: number, max: number): number {
  const n = raw === null ? def : Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

export function buildWatchlist(engines: ReadonlyMap<string, FeedEngine>, now = Date.now()) {
  return [...engines.values()].map((e) => ({ name: NAMES.get(e.symbol) ?? e.symbol, ...e.quote(now) }));
}

export function createFeedServer(opts: ServerOptions): { server: Server; close: () => Promise<void> } {
  const { engines } = opts;
  const sessions = new Set<ClientSession>();

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': opts.corsOrigin,
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  };

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': opts.corsOrigin,
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
      });
      return res.end();
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'method_not_allowed' });
    const url = new URL(req.url ?? '/', 'http://localhost');
    const symbol = url.searchParams.get('symbol') ?? DEFAULT_SYMBOL;
    const engine = engines.get(symbol);
    const needEngine = (): FeedEngine | null => {
      if (!engine) json(res, 400, { error: 'bad_symbol', allowed: [...engines.keys()] });
      return engine ?? null;
    };

    switch (url.pathname) {
      case '/health':
        return json(res, 200, { ok: true, clients: sessions.size, symbols: engines.size });
      case '/api/meta':
        return json(res, 200, {
          defaultSymbol: DEFAULT_SYMBOL,
          symbols: [...engines.keys()].map((s) => ({ symbol: s, name: NAMES.get(s) ?? s })),
          tickSize: '0.01',
          qtyStep: '0.0001',
          tickMs: TICK_MS,
          intervals: Object.keys(INTERVALS),
          tiers: { rates: TIER_RATES, config: DEFAULT_TIER_CONFIG },
          debug: opts.debug,
        });
      case '/api/watchlist':
        return json(res, 200, { quotes: buildWatchlist(engines) });
      case '/api/candles': {
        const e = needEngine();
        if (!e) return;
        const interval = url.searchParams.get('interval') ?? '1m';
        if (!isIntervalId(interval)) return json(res, 400, { error: 'bad_interval', allowed: Object.keys(INTERVALS) });
        const limit = clampInt(url.searchParams.get('limit'), 500, 1, 3000);
        const candles = e.series.get(interval)?.recent(limit) ?? [];
        return json(res, 200, { symbol: e.symbol, interval, candles: candles.map(wireCandle) });
      }
      case '/api/book': {
        const e = needEngine();
        if (!e) return;
        const depth = clampInt(url.searchParams.get('depth'), 50, 10, 200);
        const snap = e.snapshot(depth);
        const wire = (l: Array<[number, number]>) => l.map(([p, q]) => [fmtPrice(p), fmtQty(q)]);
        return json(res, 200, { symbol: e.symbol, seq: snap.seq, bids: wire(snap.bids), asks: wire(snap.asks), serverTime: Date.now() });
      }
      case '/api/trades': {
        const e = needEngine();
        if (!e) return;
        const limit = clampInt(url.searchParams.get('limit'), 50, 1, 500);
        return json(res, 200, { symbol: e.symbol, trades: e.recentTrades(limit).reverse().map(wireTrade) }); // newest first
      }
      case '/api/ticker': {
        const e = needEngine();
        if (!e) return;
        const w = e.windowStats(Date.now(), 3_600_000);
        return json(res, 200, {
          symbol: e.symbol, window: '1h',
          last: fmtPrice(w.last), open: fmtPrice(w.open), high: fmtPrice(w.high), low: fmtPrice(w.low), volume: fmtQty(w.volume),
          serverTime: Date.now(),
        });
      }
      default:
        return json(res, 404, { error: 'not_found' });
    }
  };

  const server = createServer(handler);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (ws) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    const session = new ClientSession(
      {
        send: (d) => ws.send(d),
        close: (c, r) => ws.close(c, r),
        get open() { return ws.readyState === WebSocket.OPEN; },
        get bufferedAmount() { return ws.bufferedAmount; },
      },
      engines,
      { debug: opts.debug },
    );
    sessions.add(session);
    ws.on('message', (data) => session.handleMessage(data.toString()));
    const cleanup = () => { session.dispose(); sessions.delete(session); };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  for (const engine of engines.values()) {
    engine.on('tick', (ev) => { for (const s of sessions) s.onTick(ev); });
    engine.on('book', (d) => { for (const s of sessions) s.onBook(engine.symbol, d); });
  }

  // watchlist quotes: computed once per second, each session applies its own tier cadence
  const watch = setInterval(() => {
    if (sessions.size === 0) return;
    const now = Date.now();
    const quotes = buildWatchlist(engines, now);
    for (const s of sessions) s.onWatchlist(quotes, now);
  }, 1000);

  // transport-level liveness: terminate sockets that stopped answering ws pings
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) { ws.terminate(); continue; }
      alive.set(ws, false);
      ws.ping();
    }
  }, 15_000);

  return {
    server,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        clearInterval(watch);
        for (const ws of wss.clients) ws.terminate();
        wss.close(() => server.close(() => resolve()));
      }),
  };
}
