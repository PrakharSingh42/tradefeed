import type { BookDelta } from './types.js';

/** Authoritative order book with change tracking and a monotonically increasing seq. */
export class OrderBook {
  readonly bids = new Map<number, number>();
  readonly asks = new Map<number, number>();
  seq = 0;
  private dirtyBids = new Set<number>();
  private dirtyAsks = new Set<number>();

  set(side: 'bid' | 'ask', price: number, qty: number): void {
    const book = side === 'bid' ? this.bids : this.asks;
    const dirty = side === 'bid' ? this.dirtyBids : this.dirtyAsks;
    const prev = book.get(price) ?? 0;
    const next = Math.max(0, Math.trunc(qty));
    if (prev === next) return;
    if (next === 0) book.delete(price);
    else book.set(price, next);
    dirty.add(price);
  }

  bestBid(): number | undefined {
    let best: number | undefined;
    for (const p of this.bids.keys()) if (best === undefined || p > best) best = p;
    return best;
  }

  bestAsk(): number | undefined {
    let best: number | undefined;
    for (const p of this.asks.keys()) if (best === undefined || p < best) best = p;
    return best;
  }

  /** Best-first levels. */
  top(side: 'bid' | 'ask', n: number): Array<[number, number]> {
    const book = side === 'bid' ? this.bids : this.asks;
    const levels = [...book.entries()];
    levels.sort((a, b) => (side === 'bid' ? b[0] - a[0] : a[0] - b[0]));
    return levels.slice(0, n);
  }

  /** Emit one delta for everything changed since the last commit (null if nothing). */
  commit(): BookDelta | null {
    if (this.dirtyBids.size === 0 && this.dirtyAsks.size === 0) return null;
    const collect = (dirty: Set<number>, book: Map<number, number>): Array<[number, number]> =>
      [...dirty].map((p) => [p, book.get(p) ?? 0] as [number, number]);
    const delta: BookDelta = {
      prevSeq: this.seq,
      seq: this.seq + 1,
      bids: collect(this.dirtyBids, this.bids),
      asks: collect(this.dirtyAsks, this.asks),
    };
    this.seq += 1;
    this.dirtyBids.clear();
    this.dirtyAsks.clear();
    return delta;
  }
}

/** Merge consecutive deltas into one (latest absolute qty per price wins). */
export function mergeDeltas(deltas: BookDelta[]): BookDelta | null {
  const first = deltas[0];
  const last = deltas[deltas.length - 1];
  if (!first || !last) return null;
  const bids = new Map<number, number>();
  const asks = new Map<number, number>();
  for (const d of deltas) {
    for (const [p, q] of d.bids) bids.set(p, q);
    for (const [p, q] of d.asks) asks.set(p, q);
  }
  return { prevSeq: first.prevSeq, seq: last.seq, bids: [...bids], asks: [...asks] };
}
