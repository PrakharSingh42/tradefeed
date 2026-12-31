'use client';

import { useMemo } from 'react';
import { volumeShares } from '@/lib/watchlist';
import { useMarketStore } from '@/store/marketStore';
import { coinColor } from './CoinAvatar';

const STRIPES = 72;

/** Striped bar (like the reference's BTC / ETH / USDT strip): each market's share of 1h trade volume. */
export function MarketMix() {
  const order = useMarketStore((s) => s.watchOrder);
  const quotes = useMarketStore((s) => s.quotes);
  const selected = useMarketStore((s) => s.symbol);

  const { stripes, labels } = useMemo(() => {
    const shares = volumeShares(order, quotes);
    const stripes: Array<{ color: string; h: number; sel: boolean }> = [];
    const labels: Array<{ symbol: string; left: number; share: number }> = [];
    let acc = 0;
    let idx = 0;
    for (const { symbol, share } of shares) {
      const count = Math.max(1, Math.round(share * STRIPES));
      labels.push({ symbol, left: (idx / STRIPES) * 100, share });
      for (let k = 0; k < count && idx < STRIPES; k++, idx++) {
        stripes.push({ color: coinColor(symbol), h: 52 + 48 * Math.abs(Math.sin(idx * 1.7 + acc)), sel: symbol === selected });
      }
      acc += share;
    }
    return { stripes, labels };
  }, [order, quotes, selected]);

  return (
    <div className="panel mix" aria-label="1h trade volume share">
      <div className="panel-title"><h2>1h trade volume share</h2><span className="pill">all markets</span></div>
      {stripes.length === 0 ? <div className="skeleton" style={{ height: 70 }} /> : (
        <div className="mix-wrap">
          <div className="mix-labels">
            {labels.filter((l) => l.share >= 0.05).map((l) => (
              <span key={l.symbol} title={`${l.symbol} · ${(l.share * 100).toFixed(1)}% of 1h volume`} style={{ left: `${l.left}%`, color: coinColor(l.symbol) }}>
                {l.symbol.split('-')[0]}{l.share >= 0.22 ? ` ${(l.share * 100).toFixed(0)}%` : ''}
              </span>
            ))}
          </div>
          <div className="mix-bars" aria-hidden>
            {stripes.map((s, i) => <i key={i} style={{ height: `${s.h}%`, background: s.color, opacity: s.sel ? 1 : 0.55 }} />)}
          </div>
        </div>
      )}
    </div>
  );
}
