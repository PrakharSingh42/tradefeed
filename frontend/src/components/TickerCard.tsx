'use client';

import { formatPriceNum, withThousands } from '@/lib/format';
import { useFlash } from '@/lib/hooks';
import { getController } from '@/lib/useMarketController';
import { marketStore, useMarketStore } from '@/store/marketStore';
import { CoinAvatar } from './CoinAvatar';
import { ArrowDownRightIcon, ArrowUpRightIcon, BellIcon, ChevronLeftIcon, ChevronRightIcon } from './Icons';
import { jumpTo } from './TopBar';

function Mini({ label, value }: { label: string; value: string }) {
  return <div className="mini"><span>{label}</span><b>{value}</b></div>;
}

function step(delta: 1 | -1): void {
  const { watchOrder, symbol } = marketStore.getState();
  const i = watchOrder.indexOf(symbol);
  if (i === -1 || watchOrder.length === 0) return;
  getController()?.setSymbol(watchOrder[(i + delta + watchOrder.length) % watchOrder.length]!);
}

/** Hero card (green glow, like the reference's balance card) for the selected market. */
export function TickerCard() {
  const symbol = useMarketStore((s) => s.symbol);
  const name = useMarketStore((s) => s.symbols.find((x) => x.symbol === s.symbol)?.name);
  const last = useMarketStore((s) => s.lastPrice);
  const dir = useMarketStore((s) => s.priceDir);
  const quote = useMarketStore((s) => s.quotes[s.symbol]);
  const flash = useFlash(last);

  const price = last ?? quote?.last ?? null;
  const open = quote ? Number(quote.open) : null;
  const change = price !== null && open ? Number(price) - open : null;
  const pct = change !== null && open ? (change / open) * 100 : null;
  const up = (change ?? 0) >= 0;

  return (
    <div className="panel hero">
      <div className="hero-top">
        <div className="hero-id">
          <CoinAvatar symbol={symbol} size={34} />
          <div>
            <div className="hero-label">{symbol.replace('-', ' / ')}</div>
            <div className="small hero-sub">{name ?? '—'} · simulated market</div>
          </div>
        </div>
        <div className="stepper" role="group" aria-label="Change market">
          <button className="icon-btn" onClick={() => step(-1)} aria-label="Previous market" title="Previous market  ["><ChevronLeftIcon /></button>
          <button className="icon-btn" onClick={() => step(1)} aria-label="Next market" title="Next market  ]"><ChevronRightIcon /></button>
        </div>
      </div>
      <div className="hero-price">
        {price === null ? <span className="skeleton" style={{ width: 230, height: 44 }} /> : (
          <div className={`price dir-${dir} ${flash ? `flash-${flash}` : ''}`} data-testid="last-price">{withThousands(price)}</div>
        )}
        <span className="unit">USD</span>
      </div>
      <div className="hero-change">
        <span className={`pill-change ${change === null ? '' : up ? 'up' : 'down'}`}>
          {change === null || pct === null ? '—' : <>{up ? <ArrowUpRightIcon width={13} height={13} /> : <ArrowDownRightIcon width={13} height={13} />} {Math.abs(pct).toFixed(2)}%</>}
        </span>
        <span className="small hero-sub">
          {change === null ? '' : `${up ? '+' : '−'}${formatPriceNum(Math.abs(change))} vs 1h ago`}
        </span>
      </div>
      <div className="hero-actions">
        <button className="g-btn" onClick={() => jumpTo('alerts-card', 'input')}><BellIcon width={14} height={14} />Set alert</button>
        <button className="g-btn" onClick={() => jumpTo('market-table')}>All markets</button>
      </div>
      <div className="minis">
        <Mini label="1h High" value={quote ? withThousands(quote.high) : '—'} />
        <Mini label="1h Low" value={quote ? withThousands(quote.low) : '—'} />
        <Mini label="1h Volume" value={quote ? Number(quote.volume).toLocaleString(undefined, { maximumFractionDigits: 1 }) : '—'} />
      </div>
    </div>
  );
}
