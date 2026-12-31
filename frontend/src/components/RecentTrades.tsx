'use client';

import { memo, useEffect, useMemo, useRef } from 'react';
import { formatClock, withThousands } from '@/lib/format';
import type { Trade } from '@/lib/types';
import { useMarketStore } from '@/store/marketStore';

const TradeRow = memo(function TradeRow({ t, fresh, large }: { t: Trade; fresh: boolean; large: boolean }) {
  return (
    <div className={`tr-row ${t.side === 'buy' ? 'up' : 'down'} ${fresh ? 'fresh' : ''} ${large ? 'large' : ''}`}>
      <span className="p">{withThousands(t.price)}</span>
      <span className="q">{t.qty}</span>
      <span className="t">{formatClock(t.ts, true)}</span>
    </div>
  );
});

export function RecentTrades() {
  const trades = useMarketStore((s) => s.trades);
  const prevMax = useRef(0);
  const shown = useMemo(() => trades.slice(0, 30), [trades]);
  const mean = useMemo(() => (shown.length ? shown.reduce((a, t) => a + Number(t.qty), 0) / shown.length : 0), [shown]);
  const baseline = prevMax.current; // max id of the PREVIOUS render: anything newer is "fresh"
  useEffect(() => { prevMax.current = trades[0]?.id ?? 0; }, [trades]);

  return (
    <>
      <div className="panel-title"><h2>Recent trades</h2><span className="pill">{trades.length ? 'streaming' : '—'}</span></div>
      <div className="ob-head tr-head"><span>Price</span><span>Size</span><span>Time</span></div>
      <div className="tr-list" data-testid="trades">
        {shown.map((t) => <TradeRow key={t.id} t={t} fresh={baseline !== 0 && t.id > baseline} large={mean > 0 && Number(t.qty) >= mean * 2.2} />)}
        {trades.length === 0 && <div className="ob-skel">{Array.from({ length: 10 }, (_, i) => <div key={i} className="skeleton" />)}</div>}
      </div>
    </>
  );
}
