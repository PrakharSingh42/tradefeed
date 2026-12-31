'use client';

import { useMarketStore } from '@/store/marketStore';
import { ChartIcon, CodeIcon, GridIcon, KeyboardIcon, MoonIcon, BellIcon, SlidersIcon, SunIcon } from './Icons';
import { jumpTo } from './TopBar';

export function Sidebar() {
  const devOpen = useMarketStore((s) => s.devOpen);
  const setDevOpen = useMarketStore((s) => s.setDevOpen);
  const setHelpOpen = useMarketStore((s) => s.setHelpOpen);
  const theme = useMarketStore((s) => s.theme);
  const setTheme = useMarketStore((s) => s.setTheme);
  return (
    <aside className="sidebar panel" aria-label="Menu">
      <div className="menu-label">Menu</div>
      <nav className="menu">
        <button className="active" onClick={() => jumpTo('dashboard')}><GridIcon />Dashboard</button>
        <button onClick={() => jumpTo('chart')}><ChartIcon />Live chart</button>
        <button onClick={() => jumpTo('market-table')}><SlidersIcon />Markets</button>
        <button onClick={() => jumpTo('alerts-card', 'input')}><BellIcon />Price alerts</button>
        <button
          aria-pressed={devOpen}
          onClick={() => { setDevOpen(!devOpen); if (!devOpen) setTimeout(() => jumpTo('dev-panel'), 80); }}
        ><CodeIcon />Developer tools<span className={`dot-state ${devOpen ? 'on' : ''}`} /></button>
        <button onClick={() => setHelpOpen(true)}><KeyboardIcon />Shortcuts</button>
      </nav>
      <div className="menu-spacer" />
      <div className="configure">
        <div className="menu-label">Appearance</div>
        <div className="theme-seg" role="group" aria-label="Theme">
          <button className={theme === 'dark' ? 'active' : ''} onClick={() => setTheme('dark')}><MoonIcon width={14} height={14} />Dark</button>
          <button className={theme === 'light' ? 'active' : ''} onClick={() => setTheme('light')}><SunIcon width={14} height={14} />Light</button>
        </div>
      </div>
    </aside>
  );
}
