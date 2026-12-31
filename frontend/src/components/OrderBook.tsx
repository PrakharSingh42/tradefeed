'use client';

import { memo, useMemo } from 'react';
import { withThousands } from '@/lib/format';
import type { Level } from '@/lib/types';
import { useMarketStore } from '@/store/marketStore';

const Row = memo(function Row({ level, side, max }: { level: Level; side: 'bid' | 'ask'; max: number }) {
  const width = max > 0 ? Math.min(100, (Number(level[1]) / max) * 100) : 0;
  return (
    <div className={`ob-row ${side}`}>
      <span className="bar" style={{ width: `${width}%` }} />
      <span className="p">{withThousands(level[0])}</span>
      <span className="q">{level[1]}</span>
    </div>
  );
});

export function OrderBook() {
  const bids = useMarketStore((s) => s.book.bids);
  const asks = useMarketStore((s) => s.book.asks);
  const status = useMarketStore((s) => s.book.status);
  const resyncs = useMarketStore((s) => s.book.resyncs);
  const last = useMarketStore((s) => s.lastPrice);
  const dir = useMarketStore((s) => s.priceDir);

  const { max, bidVol, askVol } = useMemo(() => {
    const b = bids.reduce((a, l) => a + Number(l[1]), 0);
    const a = asks.reduce((x, l) => x + Number(l[1]), 0);
    return { max: Math.max(0, ...bids.map((l) => Number(l[1])), ...asks.map((l) => Number(l[1]))), bidVol: b, askVol: a };
  }, [bids, asks]);
  const spread = bids[0] && asks[0] ? Number(asks[0][0]) - Number(bids[0][0]) : null;
  const total = bidVol + askVol;
  const bidPct = total > 0 ? (bidVol / total) * 100 : 50;
  // best ask must touch the spread row, so render asks highest-first
  const asksDesc = useMemo(() => asks.slice().reverse(), [asks]);
  const loading = bids.length === 0;

  return (
    <>
      <div className="panel-title">
        <h2>Order book</h2>
        <span className={`pill book-${status}`} title="REST snapshot + ordered WebSocket deltas">
          {status === 'live' ? 'synced' : status === 'syncing' ? 'syncing…' : 'stale'}{resyncs > 0 ? ` · ${resyncs} resync${resyncs > 1 ? 's' : ''}` : ''}
        </span>
      </div>
      <div className="ob-head"><span>Price (USD)</span><span>Size</span></div>
      {loading ? (
        <div className="ob-skel">{Array.from({ length: 12 }, (_, i) => <div key={i} className="skeleton" />)}</div>
      ) : (
        <>
          <div className="ob-side" data-testid="asks">{asksDesc.map((l) => <Row key={l[0]} level={l} side="ask" max={max} />)}</div>
          <div className="ob-mid">
            <b className={`dir-${dir}`}>{last ? withThousands(last) : '—'}</b>
            <span className="muted small">spread {spread === null ? '—' : spread.toFixed(2)}</span>
          </div>
          <div className="ob-side" data-testid="bids">{bids.map((l) => <Row key={l[0]} level={l} side="bid" max={max} />)}</div>
          <div className="imbalance" title="Share of resting size on each side of the top 10 levels">
            <span className="up">B {bidPct.toFixed(0)}%</span>
            <div className="imb-bar"><i style={{ width: `${bidPct}%` }} /></div>
            <span className="down">{(100 - bidPct).toFixed(0)}% S</span>
          </div>
        </>
      )}
    </>
  );
}
