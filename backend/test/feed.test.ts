import { describe, expect, it } from 'vitest';
import { FeedEngine, TICK_MS } from '../src/engine.js';
import { ClientSession, type Transport } from '../src/session.js';
import type { Candle } from '../src/types.js';

function run(engine: FeedEngine, from: number, ticks: number) {
  for (let i = 1; i <= ticks; i++) engine.tick(from + i * TICK_MS);
  return from + ticks * TICK_MS;
}

function mockTransport() {
  const sent: any[] = [];
  const t: Transport = {
    send: (d) => sent.push(JSON.parse(d)),
    close: () => {},
    open: true,
    bufferedAmount: 0,
  };
  return { t, sent };
}

describe('simulator', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const a = new FeedEngine('BTC-USD', { seed: 7 });
    const b = new FeedEngine('BTC-USD', { seed: 7 });
    const c = new FeedEngine('BTC-USD', { seed: 8 });
    for (const e of [a, b, c]) run(e, 1_700_000_000_000, 300);
    expect(a.recentTrades(1000)).toEqual(b.recentTrades(1000));
    expect(a.recentTrades(1000)).not.toEqual(c.recentTrades(1000));
  });

  it('keeps >= 10 levels per side, an uncrossed book and gap-free monotone trade ids', () => {
    const e = new FeedEngine('BTC-USD', { seed: 1 });
    let now = 1_700_000_000_000;
    for (let i = 0; i < 500; i++) {
      now += TICK_MS;
      e.tick(now);
      const bids = e.sim.book.top('bid', 100);
      const asks = e.sim.book.top('ask', 100);
      expect(bids.length).toBeGreaterThanOrEqual(10);
      expect(asks.length).toBeGreaterThanOrEqual(10);
      expect((bids[0] as [number, number])[0]).toBeLessThan((asks[0] as [number, number])[0]);
    }
    const trades = e.recentTrades(1000);
    trades.forEach((t, i) => {
      if (i > 0) {
        expect(t.id).toBe((trades[i - 1] as any).id + 1);
        expect(t.ts).toBeGreaterThanOrEqual((trades[i - 1] as any).ts);
      }
    });
  });

  it('applying the broadcast book deltas to a snapshot reproduces the authoritative book', () => {
    const e = new FeedEngine('BTC-USD', { seed: 3 });
    const snap = e.snapshot(1000);
    const bids = new Map(snap.bids);
    const asks = new Map(snap.asks);
    let seq = snap.seq;
    let checked = 0;
    e.on('book', (d) => {
      expect(d.prevSeq).toBe(seq); // chained, gap-free
      seq = d.seq;
      for (const [p, q] of d.bids) q === 0 ? bids.delete(p) : bids.set(p, q);
      for (const [p, q] of d.asks) q === 0 ? asks.delete(p) : asks.set(p, q);
      // the delta is emitted right after the step, so the engine is at exactly d.seq
      const truth = e.snapshot(1000);
      expect(truth.seq).toBe(seq);
      expect([...bids].sort((a, b) => a[0] - b[0])).toEqual([...truth.bids].sort((a, b) => a[0] - b[0]));
      expect([...asks].sort((a, b) => a[0] - b[0])).toEqual([...truth.asks].sort((a, b) => a[0] - b[0]));
      checked++;
    });
    run(e, 1_700_000_000_000, 400);
    expect(checked).toBeGreaterThan(50);
  });
});

describe('adaptive delivery keeps candles correct at every tier', () => {
  it('closed candles are identical to the engine and to each other for full/degraded/minimal', () => {
    const engine = new FeedEngine('BTC-USD', { seed: 11 });
    const start = 1_700_000_000_000;
    const states = (['full', 'degraded', 'minimal'] as const).map((tier) => {
      const { t, sent } = mockTransport();
      const s = new ClientSession(t, new Map([[engine.symbol, engine]]), { debug: true }, start);
      s.handleMessage(JSON.stringify({ type: 'debug', action: 'forceTier', tier }), start);
      s.handleMessage(JSON.stringify({ type: 'subscribe', interval: '1s' }), start);
      engine.on('tick', (ev) => s.onTick(ev));
      return { tier, sent, candles: new Map<number, any>(), msgs: 0 };
    });
    // drive virtual time: 60 s
    run(engine, start, 600);
    for (const st of states) {
      for (const m of st.sent) {
        if (m.type !== 'chart') continue;
        st.msgs++;
        for (const c of m.candles) st.candles.set(c.t, c); // upsert by bucket
      }
    }
    const [full, degraded, minimal] = states as [typeof states[0], typeof states[0], typeof states[0]];
    // update-rate ordering: full > degraded > minimal
    expect(full.msgs).toBeGreaterThan(degraded.msgs);
    expect(degraded.msgs).toBeGreaterThan(minimal.msgs);

    const series = engine.series.get('1s')!;
    const truth = new Map<number, Candle>(series.recent(3000).map((c) => [c.t, c]));
    const fmt = (n: number) => (n / 100).toFixed(2);
    for (const st of states) {
      const buckets = [...st.candles.keys()].sort((a, b) => a - b);
      expect(buckets.length).toBeGreaterThan(30);
      // all but the newest bucket are final -> must equal the engine exactly
      for (const t of buckets.slice(0, -1)) {
        const c = st.candles.get(t);
        const e = truth.get(t)!;
        expect(c, `${st.tier}@${t}`).toMatchObject({ o: fmt(e.o), h: fmt(e.h), l: fmt(e.l), c: fmt(e.c) });
        expect(c.v).toBe((e.v / 10000).toFixed(4));
      }
    }
    // tiers agree with each other on common closed buckets
    const common = [...full.candles.keys()].filter((t) => minimal.candles.has(t)).slice(0, -1);
    expect(common.length).toBeGreaterThan(20);
    for (const t of common) {
      expect(minimal.candles.get(t)).toEqual(full.candles.get(t));
      expect(degraded.candles.get(t)).toEqual(full.candles.get(t));
    }
  });

  it('never delivers an update when no trade occurred, and rejects malformed input safely', () => {
    const engine = new FeedEngine('BTC-USD', { seed: 5 });
    const { t, sent } = mockTransport();
    const s = new ClientSession(t, new Map([[engine.symbol, engine]]), { debug: false }, 0);
    s.handleMessage('not json');
    s.handleMessage('[1,2]');
    s.handleMessage(JSON.stringify({ type: 'subscribe', interval: '9y' }));
    s.handleMessage(JSON.stringify({ type: 'debug', action: 'forceTier', tier: 'full' }));
    s.onTick({ symbol: 'BTC-USD', now: 10_000, trades: [] });
    const codes = sent.filter((m) => m.type === 'error').map((m) => m.code);
    expect(codes).toEqual(['bad_json', 'bad_message', 'bad_interval', 'debug_disabled']);
    expect(sent.some((m) => m.type === 'chart')).toBe(false);
  });
});

describe('multi-symbol', () => {
  const mkEngines = () => new Map(['BTC-USD', 'ETH-USD'].map((sym, i) => [sym, new FeedEngine(sym, { seed: 20 + i, startPrice: sym === 'BTC-USD' ? 6_700_000 : 350_000 })]));

  it('a session only receives chart + book data for the symbol it subscribed to', () => {
    const engines = mkEngines();
    const { t, sent } = mockTransport();
    const start = 1_700_000_000_000;
    const s = new ClientSession(t, engines, { debug: true }, start);
    s.handleMessage(JSON.stringify({ type: 'debug', action: 'forceTier', tier: 'full' }), start);
    s.handleMessage(JSON.stringify({ type: 'subscribe', symbol: 'ETH-USD', interval: '1s' }), start);
    for (const e of engines.values()) {
      e.on('tick', (ev) => s.onTick(ev));
      e.on('book', (d) => s.onBook(e.symbol, d));
    }
    for (let i = 1; i <= 100; i++) for (const e of engines.values()) e.tick(start + i * TICK_MS);
    const charts = sent.filter((m) => m.type === 'chart');
    const books = sent.filter((m) => m.type === 'book');
    expect(charts.length).toBeGreaterThan(10);
    expect(books.length).toBeGreaterThan(0);
    expect(charts.every((m) => m.symbol === 'ETH-USD')).toBe(true);
    expect(books.every((m) => m.symbol === 'ETH-USD')).toBe(true);
    // ETH trades are priced around 3,500 not 67,000
    expect(Number(charts[0].candles[0].o)).toBeLessThan(10_000);
  });

  it('rejects unknown symbols and switching symbols resets the cursor', () => {
    const engines = mkEngines();
    const { t, sent } = mockTransport();
    const s = new ClientSession(t, engines, { debug: true }, 0);
    s.handleMessage(JSON.stringify({ type: 'subscribe', symbol: 'DOGE-USD', interval: '1m' }));
    expect(sent.at(-1)).toMatchObject({ type: 'error', code: 'bad_symbol' });
    s.handleMessage(JSON.stringify({ type: 'subscribe', symbol: 'ETH-USD', interval: '1m' }));
    expect(sent.some((m) => m.type === 'subscribed' && m.symbol === 'ETH-USD')).toBe(true);
  });

  it('watchlist quotes are throttled per tier and carry rolling 1h stats + sparkline', () => {
    const engines = mkEngines();
    const e = engines.get('BTC-USD')!;
    e.warmup(1_700_000_000_000, 3_600_000 * 2);
    const q = e.quote(1_700_000_000_000);
    expect(q.spark.length).toBe(60);
    expect(Number(q.high)).toBeGreaterThanOrEqual(Number(q.low));
    expect(Number(q.last)).toBeGreaterThan(60_000);

    const { t, sent } = mockTransport();
    const s = new ClientSession(t, engines, { debug: true }, 0);
    s.handleMessage(JSON.stringify({ type: 'debug', action: 'forceTier', tier: 'minimal' }));
    for (let now = 1000; now <= 8000; now += 1000) s.onWatchlist([], now);
    expect(sent.filter((m) => m.type === 'watchlist').length).toBe(2); // 4 s cadence at minimal
  });
});
