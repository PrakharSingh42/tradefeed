'use client';

import { useDocumentTitle, usePrefsSync, useShortcuts } from '@/lib/hooks';
import { useMarketController } from '@/lib/useMarketController';
import { useMarketStore } from '@/store/marketStore';
import { Alerts } from './Alerts';
import { CandleChart } from './CandleChart';
import { DebugPanel } from './DebugPanel';
import { HelpModal } from './HelpModal';
import { MarketMix } from './MarketMix';
import { MarketTable } from './MarketTable';
import { OrderBook } from './OrderBook';
import { RecentTrades } from './RecentTrades';
import { Sidebar } from './Sidebar';
import { TickerCard } from './TickerCard';
import { Toasts } from './Toasts';
import { TopBar } from './TopBar';
import { Welcome } from './Welcome';

export function TradingScreen() {
  usePrefsSync(); // must run before the controller so restored symbol/interval are used on connect
  useMarketController();
  useShortcuts();
  const connection = useMarketStore((s) => s.connection);
  const symbol = useMarketStore((s) => s.symbol);
  const last = useMarketStore((s) => s.lastPrice);
  const devOpen = useMarketStore((s) => s.devOpen);
  const live = connection === 'live';
  useDocumentTitle(symbol, last, live);

  return (
    <div className={`frame ${live ? '' : 'is-stale'}`}>
      <TopBar />
      {!live && (
        <div className="banner" role="status">
          {connection === 'connecting' ? 'Connecting to market feed…' : 'Connection lost — showing STALE data. Reconnecting…'}
        </div>
      )}
      <div className="layout">
        <Sidebar />
        <main className="col-main">
          <Welcome />
          <div className="hero-row">
            <TickerCard />
            <MarketMix />
          </div>
          <section className="panel chart-panel" id="chart" aria-label="Candlestick chart"><CandleChart /></section>
          <MarketTable />
        </main>
        <aside className="col-right">
          <section className="panel book-panel" aria-label="Order book"><OrderBook /></section>
          <section className="panel trades-panel" aria-label="Recent trades"><RecentTrades /></section>
          <Alerts />
        </aside>
      </div>
      {devOpen && <section className="panel debug-panel" id="dev-panel" aria-label="Developer tools"><DebugPanel /></section>}
      <Toasts />
      <HelpModal />
    </div>
  );
}
