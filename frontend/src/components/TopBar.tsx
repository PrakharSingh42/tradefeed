'use client';

import { getController } from '@/lib/useMarketController';
import { useMarketStore } from '@/store/marketStore';
import { BellIcon, BoltIcon, MoonIcon, SearchIcon, SunIcon } from './Icons';

export function jumpTo(id: string, focusSelector?: string): void {
  const el = document.getElementById(id);
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (focusSelector) setTimeout(() => el?.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true }), 350);
}

export function TopBar() {
  const theme = useMarketStore((s) => s.theme);
  const setTheme = useMarketStore((s) => s.setTheme);
  const query = useMarketStore((s) => s.query);
  const setQuery = useMarketStore((s) => s.setQuery);
  const activeAlerts = useMarketStore((s) => s.alerts.filter((a) => !a.fired).length);
  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo"><BoltIcon width={16} height={16} /></span>
        <span className="brand-name">TRADEFEED</span>
      </div>
      <nav className="topnav" aria-label="Sections">
        <button onClick={() => jumpTo('dashboard')}>Dashboard</button>
        <button onClick={() => jumpTo('chart')}>Chart</button>
        <button onClick={() => jumpTo('market-table')}>Markets</button>
        <button onClick={() => jumpTo('alerts-card', 'input')}>Alerts</button>
      </nav>
      <label className="topsearch">
        <SearchIcon width={14} height={14} />
        <input
          id="watch-search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search markets"
          placeholder="Search markets  ( / )"
          onKeyDown={(e) => {
            if (e.key === 'Escape') { setQuery(''); (e.target as HTMLElement).blur(); }
            if (e.key === 'Enter') {
              const first = document.querySelector<HTMLElement>('#market-table .mt-row');
              if (first?.dataset.symbol) getController()?.setSymbol(first.dataset.symbol);
            }
          }}
        />
      </label>
      <div className="topbar-right">
        <button className="icon-btn badge-host" onClick={() => jumpTo('alerts-card', 'input')} aria-label={`Price alerts (${activeAlerts} active)`} title="Price alerts">
          <BellIcon />{activeAlerts > 0 && <i className="count">{activeAlerts}</i>}
        </button>
        <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Toggle theme (T)" aria-label="Toggle theme">
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
        <span className="avatar-me" aria-hidden>TF</span>
        <button className="cta" onClick={() => jumpTo('alerts-card', 'input')}>Add alert</button>
      </div>
    </header>
  );
}
