import { describe, expect, it } from 'vitest';
import { OrderBookSync, type BookDelta, type BookSnapshot } from '@/lib/orderBookSync';

const snap = (seq: number): BookSnapshot => ({
  seq,
  bids: [['100.00', '1.0000'], ['99.95', '2.0000']],
  asks: [['100.05', '1.5000'], ['100.10', '2.5000']],
});
const delta = (prevSeq: number, seq: number, bids: [string, string][] = [], asks: [string, string][] = []): BookDelta => ({ prevSeq, seq, bids, asks });

describe('OrderBookSync', () => {
  it('buffers deltas that arrive while the snapshot is in flight, then applies the ones after it', () => {
    const b = new OrderBookSync();
    b.startSync();
    expect(b.onDelta(delta(8, 9, [['100.00', '9.0000']]))).toBe('buffered'); // older than snapshot -> dropped
    expect(b.onDelta(delta(9, 10, [['100.00', '1.2000']]))).toBe('buffered'); // == snapshot seq -> dropped
    expect(b.onDelta(delta(10, 11, [['100.00', '1.5000']]))).toBe('buffered');
    expect(b.onDelta(delta(11, 12, [], [['100.05', '0.0000']]))).toBe('buffered');

    expect(b.applySnapshot(snap(10))).toBe('live');
    expect(b.seq).toBe(12);
    const { bids, asks } = b.top(10);
    expect(bids[0]).toEqual(['100.00', '1.5000']);
    expect(asks[0]).toEqual(['100.10', '2.5000']); // 100.05 removed by qty 0
  });

  it('accepts a first buffered delta that straddles the snapshot (absolute quantities are idempotent)', () => {
    const b = new OrderBookSync();
    b.startSync();
    b.onDelta(delta(8, 13, [['99.95', '7.0000']]));
    expect(b.applySnapshot(snap(10))).toBe('live');
    expect(b.seq).toBe(13);
    expect(b.top(10).bids[1]).toEqual(['99.95', '7.0000']);
  });

  it('detects a gap between the snapshot and the buffered deltas and asks for a new snapshot', () => {
    const b = new OrderBookSync();
    b.startSync();
    b.onDelta(delta(12, 13)); // 11..12 missing relative to snapshot 10
    expect(b.applySnapshot(snap(10))).toBe('gap');
    expect(b.state).toBe('idle');
  });

  it('applies chained live deltas and ignores duplicates / stale ones', () => {
    const b = new OrderBookSync();
    b.startSync();
    b.applySnapshot(snap(10));
    expect(b.onDelta(delta(10, 11, [['100.00', '3.0000']]))).toBe('applied');
    expect(b.onDelta(delta(10, 11, [['100.00', '9.9999']]))).toBe('stale');
    expect(b.top(10).bids[0]).toEqual(['100.00', '3.0000']);
    expect(b.seq).toBe(11);
  });

  it('applies a live delta that overlaps the snapshot (snapshot taken between two broadcasts)', () => {
    const b = new OrderBookSync();
    b.startSync();
    b.applySnapshot(snap(10));
    // server last broadcast at seq 8, snapshot already included seq 9-10, next broadcast covers 8 -> 12
    expect(b.onDelta(delta(8, 12, [['100.00', '4.0000']]))).toBe('applied');
    expect(b.seq).toBe(12);
    expect(b.top(10).bids[0]).toEqual(['100.00', '4.0000']);
    expect(b.resyncs).toBe(0);
  });

  it('detects a missed update, goes idle, and recovers via a fresh snapshot', () => {
    const b = new OrderBookSync();
    b.startSync();
    b.applySnapshot(snap(10));
    expect(b.onDelta(delta(11, 12, [['100.00', '5.0000']]))).toBe('gap'); // delta 10->11 was lost
    expect(b.state).toBe('idle');
    expect(b.onDelta(delta(12, 13))).toBe('ignored'); // untrusted until resynced

    b.startSync(); // resync
    expect(b.onDelta(delta(14, 15))).toBe('buffered');
    expect(b.applySnapshot({ ...snap(14), bids: [['100.20', '1.0000']] })).toBe('live');
    expect(b.seq).toBe(15);
    expect(b.top(10).bids[0]).toEqual(['100.20', '1.0000']);
    expect(b.resyncs).toBe(1); // the detected gap
  });

  it('ignores a snapshot nobody asked for', () => {
    const b = new OrderBookSync();
    expect(b.applySnapshot(snap(1))).toBe('ignored');
    expect(b.state).toBe('idle');
  });

  it('sorts best-first and trims to N levels', () => {
    const b = new OrderBookSync();
    b.startSync();
    b.applySnapshot({ seq: 1, bids: [['1.00', '1'], ['3.00', '1'], ['2.00', '1']], asks: [['6.00', '1'], ['4.00', '1'], ['5.00', '1']] });
    const t = b.top(2);
    expect(t.bids.map((l) => l[0])).toEqual(['3.00', '2.00']);
    expect(t.asks.map((l) => l[0])).toEqual(['4.00', '5.00']);
  });

  it('keeps cached levels (for stale display) after invalidate but refuses deltas', () => {
    const b = new OrderBookSync();
    b.startSync();
    b.applySnapshot(snap(10));
    b.invalidate();
    expect(b.top(10).bids.length).toBe(2);
    expect(b.onDelta(delta(10, 11))).toBe('ignored');
  });
});
