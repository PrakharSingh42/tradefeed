import { describe, expect, it } from 'vitest';
import { mergeCandles, normalizeCandles, parseWireCandles } from '@/lib/candles';
import { LatencyTracker } from '@/lib/latency';
import { parseServerMessage } from '@/lib/types';
import { mergeTradeLists } from '@/store/marketStore';

const c = (t: number, close = 1, extra: Partial<{ h: number; l: number; v: number }> = {}) => ({ t, o: 1, h: extra.h ?? close, l: extra.l ?? 1, c: close, v: extra.v ?? 1 });

describe('candle handling', () => {
  it('mergeCandles replaces the active candle, appends new ones and is idempotent', () => {
    const base = [c(0), c(60)];
    const a = mergeCandles(base, [c(60, 5), c(120, 7)]);
    expect(a.map((x) => [x.t, x.c])).toEqual([[0, 1], [60, 5], [120, 7]]);
    expect(mergeCandles(a, [c(120, 7)])).toEqual(a);
    expect(base).toHaveLength(2); // input untouched
  });

  it('collapses duplicate buckets (last wins) and sorts', () => {
    expect(normalizeCandles([c(60, 2), c(0, 1), c(60, 3)]).map((x) => [x.t, x.c])).toEqual([[0, 1], [60, 3]]);
  });

  it('inserts out-of-order older candles in place', () => {
    const out = mergeCandles([c(0), c(120)], [c(60, 9)]);
    expect(out.map((x) => x.t)).toEqual([0, 60, 120]);
  });

  it('parseWireCandles drops malformed entries and tolerates empty / non-array input', () => {
    const out = parseWireCandles([{ t: 1, o: '1', h: '2', l: '0.5', c: '1.5', v: '3' }, { t: 2, o: 'x', h: '1', l: '1', c: '1', v: '1' }, null]);
    expect(out).toHaveLength(1);
    expect(parseWireCandles(undefined)).toEqual([]);
    expect(parseWireCandles([])).toEqual([]);
  });

  it('mergeTradeLists dedupes by id and keeps newest first', () => {
    const t = (id: number) => ({ id, ts: id, price: '1.00', qty: '1.0000', side: 'buy' as const });
    expect(mergeTradeLists([t(3), t(2)], [t(2), t(4), t(1)]).map((x) => x.id)).toEqual([4, 3, 2, 1]);
  });

  it('parseServerMessage rejects malformed payloads', () => {
    expect(parseServerMessage('not json')).toBeNull();
    expect(parseServerMessage('{"type":"book","seq":"x"}')).toBeNull();
    expect(parseServerMessage('{"foo":1}')).toBeNull();
    expect(parseServerMessage('{"type":"nope"}')).toBeNull();
    expect(parseServerMessage('{"type":"pong","id":3,"serverTime":1}')).toMatchObject({ type: 'pong', id: 3 });
  });
});

describe('LatencyTracker', () => {
  it('uses EWMA for latency and mean consecutive deviation for jitter', () => {
    const l = new LatencyTracker(0.5);
    expect(l.add(100)).toEqual({ latency: 100, jitter: 0 });
    const r = l.add(200)!; // latency 100 + .5*(100) = 150 ; jitter 0 + .5*(100-0) = 50
    expect(r.latency).toBeCloseTo(150);
    expect(r.jitter).toBeCloseTo(50);
  });

  it('stays calm for steady RTT and rejects invalid samples', () => {
    const l = new LatencyTracker();
    let last = { latency: 0, jitter: 0 };
    for (let i = 0; i < 20; i++) last = l.add(40)!;
    expect(last.latency).toBeCloseTo(40);
    expect(last.jitter).toBeCloseTo(0);
    expect(l.add(NaN)).toBeNull();
    expect(l.add(-1)).toBeNull();
  });

  it('a sustained latency step is tracked within a few samples; a single spike barely moves it', () => {
    const l = new LatencyTracker();
    for (let i = 0; i < 10; i++) l.add(40);
    expect(l.add(400)!.latency).toBeLessThan(150); // one spike: below the 150ms degraded threshold
    for (let i = 0; i < 8; i++) l.add(400);
    expect(l.add(400)!.latency).toBeGreaterThan(350);
  });
});
