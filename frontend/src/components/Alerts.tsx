'use client';

import { useState } from 'react';
import { createAlert } from '@/lib/alerts';
import { withThousands } from '@/lib/format';
import { getController } from '@/lib/useMarketController';
import { marketStore, useMarketStore } from '@/store/marketStore';
import { BellIcon, XIcon } from './Icons';

export function Alerts() {
  const symbol = useMarketStore((s) => s.symbol);
  const last = useMarketStore((s) => s.lastPrice);
  const alerts = useMarketStore((s) => s.alerts);
  const [value, setValue] = useState('');
  const price = Number(value);
  const valid = value.trim() !== '' && Number.isFinite(price) && price > 0;

  const add = () => {
    if (!valid) return;
    const cur = last ? Number(last) : price;
    const a = createAlert(symbol, price, cur, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const st = marketStore.getState();
    st.setAlerts([...st.alerts, a]);
    st.pushToast('success', `Alert set: ${symbol} ${a.dir} ${withThousands(price.toFixed(2))}`);
    setValue('');
  };
  const remove = (id: string) => marketStore.getState().setAlerts(marketStore.getState().alerts.filter((a) => a.id !== id));

  return (
    <section className="panel alerts glow" id="alerts-card" aria-label="Price alerts">
      <div className="panel-title"><h2><BellIcon width={13} height={13} /> Price alerts</h2><span className="pill">{alerts.filter((a) => !a.fired).length} active</span></div>
      <form className="alert-form" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input
          inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)}
          placeholder={last ? `${symbol.split('-')[0]} at… (now ${withThousands(last)})` : 'Price…'} aria-label={`Alert price for ${symbol}`}
        />
        <button type="submit" disabled={!valid}>Set</button>
      </form>
      <ul className="alert-list">
        {alerts.length === 0 && <li className="muted small">Get a notification when {symbol.split('-')[0]} crosses a price.</li>}
        {alerts.map((a) => (
          <li key={a.id} className={a.fired ? 'fired' : ''}>
            <button className="link" onClick={() => getController()?.setSymbol(a.symbol)}>{a.symbol}</button>
            <span className={a.dir === 'above' ? 'up' : 'down'}>{a.dir === 'above' ? '≥' : '≤'} {withThousands(a.price.toFixed(2))}</span>
            {a.fired && <span className="pill">triggered</span>}
            <button className="icon-btn sm" onClick={() => remove(a.id)} aria-label="Remove alert"><XIcon width={12} height={12} /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}
