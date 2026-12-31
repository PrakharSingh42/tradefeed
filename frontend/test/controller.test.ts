import { describe, expect, it, vi } from 'vitest';
import { MarketController } from '@/lib/controller';
import type { MarketSocketLike, SocketHandlers } from '@/lib/marketSocket';
import { createMarketStore } from '@/store/marketStore';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const HELLO = {
  type: 'hello' as const, serverTime: 0, intervals: [], debug: true, defaultSymbol: 'BTC-USD',
  symbols: [{ symbol: 'BTC-USD', name: 'Bitcoin' }, { symbol: 'ETH-USD', name: 'Ethereum' }],
};
const resp = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
const wc = (t: number, c: string) => ({ t, o: c, h: c, l: c, c, v: '1.0000' });

function setup() {
  const store = createMarketStore();
  let handlers!: SocketHandlers;
  const sent: any[] = [];
  const socket: MarketSocketLike = {
    connect: () => {},
    send: (p) => (sent.push(p), true),
    reconnectNow: () => {},
    get isOpen() { return true; },
    dispose: () => {},
  };
  const pending: Array<{ url: string; d: ReturnType<typeof deferred<Response>> }> = [];
  const fetchFn = vi.fn((url: string) => {
    const d = deferred<Response>();
    pending.push({ url, d });
    return d.promise;
  }) as unknown as typeof fetch;
  const controller = new MarketController({
    store, apiUrl: 'http://api', fetchFn, doc: null, win: null,
    createSocket: (h) => ((handlers = h), socket),
  });
  const find = (part: string) => pending.filter((p) => p.url.includes(part));
  return { store, controller, handlers: () => handlers, sent, pending, find };
}

describe('MarketController', () => {
  it('ignores a candle history response that finishes after the interval was changed', async () => {
    const { store, controller, handlers, sent, find } = setup();
    controller.start();
    handlers().onMessage(HELLO);
    const oneMin = find('interval=1m')[0]!; // request for the default 1m interval (still in flight)

    controller.setInterval('5m');
    expect(sent.some((m) => m.type === 'subscribe' && m.interval === '5m')).toBe(true);
    const fiveMin = find('interval=5m')[0]!;

    fiveMin.d.resolve(resp({ candles: [wc(300_000, '500.00')] }));
    await vi.waitFor(() => expect(store.getState().candles).toHaveLength(1));

    oneMin.d.resolve(resp({ candles: [wc(60_000, '1.00'), wc(120_000, '2.00')] })); // LATE, for the old interval
    await new Promise((r) => setTimeout(r, 10));
    const s = store.getState();
    expect(s.interval).toBe('5m');
    expect(s.candles.map((c) => c.t)).toEqual([300_000]); // not overwritten by stale 1m data
    controller.dispose();
  });

  it('merges live candles that arrive during the history fetch and survives duplicates', async () => {
    const { store, controller, handlers, find } = setup();
    controller.start();
    handlers().onMessage(HELLO);
    // live update arrives BEFORE history resolves
    handlers().onMessage({ type: 'chart', symbol: 'BTC-USD', interval: '1m', tier: 'full', rateHz: 10, serverTime: 0, trades: [], candles: [wc(120_000, '3.00')] });
    expect(store.getState().candles).toHaveLength(0); // buffered

    find('interval=1m')[0]!.d.resolve(resp({ candles: [wc(60_000, '1.00'), wc(60_000, '1.50'), wc(120_000, '2.00')] })); // duplicate bucket
    await vi.waitFor(() => expect(store.getState().candlesStatus).toBe('ready'));
    expect(store.getState().candles.map((c) => [c.t, c.c])).toEqual([[60_000, 1.5], [120_000, 3]]);
    controller.dispose();
  });

  it('shows an explicit empty state for empty history and ignores chart messages for another interval', async () => {
    const { store, controller, handlers, find } = setup();
    controller.start();
    handlers().onMessage(HELLO);
    find('interval=1m')[0]!.d.resolve(resp({ candles: [] }));
    await vi.waitFor(() => expect(store.getState().candlesStatus).toBe('empty'));
    handlers().onMessage({ type: 'chart', symbol: 'BTC-USD', interval: '5m', tier: 'full', rateHz: 10, serverTime: 0, trades: [], candles: [wc(300_000, '9.00')] });
    expect(store.getState().candles).toHaveLength(0);
    controller.dispose();
  });

  it('recovers the order book: buffered deltas, gap detection and a fresh snapshot', async () => {
    const { store, controller, handlers, find } = setup();
    controller.start();
    handlers().onMessage(HELLO);
    const book = (prevSeq: number, seq: number, p: string, q: string) =>
      handlers().onMessage({ type: 'book', symbol: 'BTC-USD', prevSeq, seq, bids: [[p, q]], asks: [] });

    book(10, 11, '100.00', '2.0000'); // arrives during snapshot flight -> buffered
    find('/api/book')[0]!.d.resolve(resp({ seq: 10, bids: [['100.00', '1.0000']], asks: [['100.05', '1.0000']] }));
    await vi.waitFor(() => expect(store.getState().book.status).toBe('live'));
    expect(store.getState().book.bids[0]).toEqual(['100.00', '2.0000']);
    expect(store.getState().book.seq).toBe(11);

    book(15, 16, '100.00', '9.0000'); // 11 -> 15: updates missing
    expect(store.getState().book.status).toBe('syncing');
    const second = find('/api/book')[1]!;
    second.d.resolve(resp({ seq: 16, bids: [['100.00', '9.0000']], asks: [['100.05', '1.0000']] }));
    await vi.waitFor(() => expect(store.getState().book.status).toBe('live'));
    expect(store.getState().book.seq).toBe(16);
    expect(store.getState().book.resyncs).toBe(1);
    controller.dispose();
  });

  it('marks data stale on disconnect and resyncs everything after reconnect', async () => {
    const { store, controller, handlers, find } = setup();
    controller.start();
    handlers().onMessage(HELLO);
    expect(store.getState().connection).toBe('live');
    handlers().onClose();
    expect(store.getState().connection).toBe('reconnecting');
    expect(store.getState().book.status).toBe('idle');
    handlers().onMessage(HELLO);
    expect(store.getState().connection).toBe('live');
    expect(find('interval=1m').length).toBe(2); // history re-fetched
    expect(find('/api/book').length).toBe(2); // snapshot re-fetched
    controller.dispose();
  });

  it('switching symbols resets state, resubscribes, and ignores late responses/messages from the old symbol', async () => {
    const { store, controller, handlers, sent, find } = setup();
    controller.start();
    handlers().onMessage(HELLO);
    const btcCandles = find('symbol=BTC-USD&interval=1m')[0]!;

    controller.setSymbol('ETH-USD');
    expect(store.getState().symbol).toBe('ETH-USD');
    expect(store.getState().candles).toHaveLength(0);
    expect(sent.some((m) => m.type === 'subscribe' && m.symbol === 'ETH-USD')).toBe(true);

    find('symbol=ETH-USD&interval=1m')[0]!.d.resolve(resp({ candles: [wc(60_000, '3500.00')] }));
    await vi.waitFor(() => expect(store.getState().candles).toHaveLength(1));

    btcCandles.d.resolve(resp({ candles: [wc(60_000, '67000.00'), wc(120_000, '67001.00')] })); // late BTC response
    handlers().onMessage({ type: 'chart', symbol: 'BTC-USD', interval: '1m', tier: 'full', rateHz: 10, serverTime: 0, trades: [{ id: 1, ts: 1, price: '67000.00', qty: '1.0000', side: 'buy' }], candles: [wc(180_000, '67002.00')] });
    handlers().onMessage({ type: 'book', symbol: 'BTC-USD', prevSeq: 1, seq: 2, bids: [['1.00', '1.0000']], asks: [] });
    await new Promise((r) => setTimeout(r, 10));
    const s = store.getState();
    expect(s.candles.map((c) => c.c)).toEqual([3500]);
    expect(s.trades).toHaveLength(0);
    expect(s.lastPrice).toBeNull();
    controller.dispose();
  });

  it('fires a price alert once when a coalesced batch spikes through the level', () => {
    const { store, controller, handlers } = setup();
    controller.start();
    handlers().onMessage(HELLO);
    store.getState().setAlerts([{ id: 'a', symbol: 'BTC-USD', price: 100, dir: 'above', fired: false }]);
    const trade = (id: number, price: string) => ({ id, ts: id, price, qty: '1.0000', side: 'buy' as const });
    handlers().onMessage({ type: 'chart', symbol: 'BTC-USD', interval: '1m', tier: 'minimal', rateHz: 0.5, serverTime: 0, candles: [], trades: [trade(1, '99.00'), trade(2, '101.00'), trade(3, '98.00')] });
    expect(store.getState().alerts[0]!.fired).toBe(true);
    expect(store.getState().toasts.some((t) => t.text.includes('crossed above'))).toBe(true);
    const n = store.getState().toasts.length;
    handlers().onMessage({ type: 'chart', symbol: 'BTC-USD', interval: '1m', tier: 'minimal', rateHz: 0.5, serverTime: 0, candles: [], trades: [trade(4, '105.00')] });
    expect(store.getState().toasts.length).toBe(n); // already fired: no duplicate
    controller.dispose();
  });
});
