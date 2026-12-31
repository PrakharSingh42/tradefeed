import type { Level } from './types';

export interface BookSnapshot { seq: number; bids: Level[]; asks: Level[] }
export interface BookDelta { prevSeq: number; seq: number; bids: Level[]; asks: Level[] }

export type SyncState = 'idle' | 'syncing' | 'live';
export type DeltaResult = 'buffered' | 'applied' | 'stale' | 'ignored' | 'gap';
export type SnapshotResult = 'live' | 'gap' | 'ignored';

const MAX_BUFFER = 2000;

/**
 * Local order book kept in sync from a REST snapshot + chained WebSocket deltas.
 *
 * Protocol facts (see backend/src/types.ts): every delta carries prevSeq -> seq
 * and ABSOLUTE quantities per price (0 == remove), so applying a delta twice or
 * applying one that overlaps the snapshot is harmless.
 *
 * Sequence:
 *   startSync()        -> state 'syncing'; deltas arriving now are BUFFERED
 *   applySnapshot(s)   -> drop buffered deltas with seq <= s.seq, the first
 *                         remaining must overlap/abut the snapshot
 *                         (prevSeq <= s.seq < seq), the rest must chain exactly;
 *                         success -> 'live', otherwise 'gap' (caller re-snapshots)
 *   onDelta(d) (live)  -> d.prevSeq <= our seq < d.seq applies (exact or overlapping);
 *                         d.seq <= our seq is ignored ('stale'); d.prevSeq > our seq
 *                         means updates are missing -> state 'idle' + 'gap'
 */
export class OrderBookSync {
  state: SyncState = 'idle';
  seq = 0;
  /** Number of recoveries triggered by a detected gap / overflow. */
  resyncs = 0;
  private bids = new Map<string, string>();
  private asks = new Map<string, string>();
  private buffer: BookDelta[] = [];

  startSync(): void {
    this.state = 'syncing';
    this.buffer = [];
  }

  reset(): void {
    this.state = 'idle';
    this.seq = 0;
    this.resyncs = 0;
    this.bids.clear();
    this.asks.clear();
    this.buffer = [];
  }

  /** Mark the book as no longer trustworthy (e.g. socket dropped). Keeps the cached levels for stale display. */
  invalidate(): void {
    this.state = 'idle';
    this.buffer = [];
  }

  applySnapshot(s: BookSnapshot): SnapshotResult {
    if (this.state !== 'syncing') return 'ignored';
    this.bids = new Map(s.bids);
    this.asks = new Map(s.asks);
    this.seq = s.seq;

    const pending = this.buffer.filter((d) => d.seq > s.seq).sort((a, b) => a.seq - b.seq);
    this.buffer = [];
    for (let i = 0; i < pending.length; i++) {
      const d = pending[i] as BookDelta;
      const ok = i === 0 ? d.prevSeq <= this.seq : d.prevSeq === this.seq;
      if (!ok) {
        this.state = 'idle';
        this.resyncs++;
        return 'gap';
      }
      this.apply(d);
    }
    this.state = 'live';
    return 'live';
  }

  onDelta(d: BookDelta): DeltaResult {
    switch (this.state) {
      case 'idle':
        return 'ignored';
      case 'syncing':
        if (this.buffer.length >= MAX_BUFFER) {
          this.state = 'idle';
          this.buffer = [];
          this.resyncs++;
          return 'gap';
        }
        this.buffer.push(d);
        return 'buffered';
      case 'live':
        if (d.seq <= this.seq) return 'stale';
        // A delta may OVERLAP what we hold (prevSeq < seq < d.seq), e.g. when the snapshot
        // was taken between two server broadcasts. Quantities are absolute, so applying it
        // is exact. Only prevSeq > seq proves that updates are missing.
        if (d.prevSeq > this.seq) {
          this.state = 'idle';
          this.resyncs++;
          return 'gap';
        }
        this.apply(d);
        return 'applied';
    }
  }

  private apply(d: BookDelta): void {
    for (const [p, q] of d.bids) (Number(q) === 0 ? this.bids.delete(p) : this.bids.set(p, q));
    for (const [p, q] of d.asks) (Number(q) === 0 ? this.asks.delete(p) : this.asks.set(p, q));
    this.seq = d.seq;
  }

  /** Best-first top-N levels. */
  top(n: number): { bids: Level[]; asks: Level[] } {
    const sorted = (m: Map<string, string>, dir: 1 | -1): Level[] =>
      [...m.entries()].sort((a, b) => dir * (Number(a[0]) - Number(b[0]))).slice(0, n);
    return { bids: sorted(this.bids, -1), asks: sorted(this.asks, 1) };
  }
}
