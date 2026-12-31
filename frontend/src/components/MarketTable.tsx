'use client';

import { memo, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { withThousands } from '@/lib/format';
import { useFlash } from '@/lib/hooks';
import { getController } from '@/lib/useMarketController';
import { changePct, moveItem, rankSymbols, reorderRelative, turnover, type MarketTab } from '@/lib/watchlist';
import { marketStore, useMarketStore } from '@/store/marketStore';
import { CoinAvatar } from './CoinAvatar';
import { ArrowDownRightIcon, ArrowUpRightIcon, GripIcon } from './Icons';
import { Sparkline } from './Sparkline';

const TABS: Array<{ id: MarketTab; label: string }> = [
  { id: 'mine', label: 'My list' },
  { id: 'gainers', label: 'Top gainers' },
  { id: 'losers', label: 'Top losers' },
  { id: 'volume', label: 'Volume' },
];

interface RowProps {
  symbol: string;
  selected: boolean;
  draggable: boolean;
  dropMark: 'before' | 'after' | null;
  dragging: boolean;
  onDragStart(e: DragEvent, s: string): void;
  onDragOver(e: DragEvent, s: string): void;
  onDrop(e: DragEvent, s: string): void;
  onDragEnd(): void;
  onKey(e: KeyboardEvent, s: string): void;
}

const Row = memo(function Row(p: RowProps) {
  const quote = useMarketStore((s) => s.quotes[p.symbol]);
  const name = useMarketStore((s) => s.symbols.find((x) => x.symbol === p.symbol)?.name ?? p.symbol);
  // the selected row shows the tick-by-tick price; others use the 1 Hz watchlist quote
  const live = useMarketStore((s) => (p.selected ? s.lastPrice : null));
  const price = live ?? quote?.last ?? null;
  const flash = useFlash(price, 600);
  const pct = price !== null && quote ? changePct({ ...quote, last: price }) : null;
  const up = (pct ?? 0) >= 0;
  const base = p.symbol.split('-')[0];

  return (
    <div
      role="option"
      aria-selected={p.selected}
      tabIndex={0}
      draggable={p.draggable}
      className={`mt-row ${p.selected ? 'selected' : ''} ${p.dragging ? 'dragging' : ''} ${p.dropMark ? `drop-${p.dropMark}` : ''}`}
      onClick={() => getController()?.setSymbol(p.symbol)}
      onKeyDown={(e) => p.onKey(e, p.symbol)}
      onDragStart={(e) => p.onDragStart(e, p.symbol)}
      onDragOver={(e) => p.onDragOver(e, p.symbol)}
      onDrop={(e) => p.onDrop(e, p.symbol)}
      onDragEnd={p.onDragEnd}
      data-symbol={p.symbol}
    >
      <span className={`grip ${p.draggable ? '' : 'off'}`} title={p.draggable ? 'Drag to reorder · Alt+↑/↓' : undefined} aria-hidden><GripIcon /></span>
      <div className="mt-asset">
        <CoinAvatar symbol={p.symbol} size={28} />
        <b>{name}</b><span className="muted small">{base}</span>
      </div>
      <div className="mt-price">{price === null ? <span className="skeleton" style={{ width: 70, height: 14 }} /> : <b className={flash ? `flash-${flash}` : ''}>${withThousands(price)}</b>}</div>
      <div className={`mt-change ${up ? 'up' : 'down'}`}>
        {pct === null ? '—' : <>{up ? '+' : '−'}{Math.abs(pct).toFixed(2)}% {up ? <ArrowUpRightIcon width={12} height={12} /> : <ArrowDownRightIcon width={12} height={12} />}</>}
      </div>
      <div className="mt-vol muted">{quote ? `$${Math.round(turnover(quote)).toLocaleString()}` : '—'}</div>
      <div className="mt-spark"><Sparkline data={quote?.spark ?? []} up={up} width={92} height={26} /></div>
      <div className="mt-action"><button className="ghost-btn" tabIndex={-1} onClick={(e) => { e.stopPropagation(); getController()?.setSymbol(p.symbol); document.getElementById('chart')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Trade</button></div>
    </div>
  );
});

export function MarketTable() {
  const order = useMarketStore((s) => s.watchOrder);
  const quotes = useMarketStore((s) => s.quotes);
  const selected = useMarketStore((s) => s.symbol);
  const symbols = useMarketStore((s) => s.symbols);
  const query = useMarketStore((s) => s.query);
  const setQuery = useMarketStore((s) => s.setQuery);
  const [tab, setTab] = useState<MarketTab>('mine');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ symbol: string; after: boolean } | null>(null);
  const [announce, setAnnounce] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const filtering = query.trim() !== '';
  const canReorder = tab === 'mine' && !filtering;

  const visible = useMemo(() => {
    const ranked = rankSymbols(order, quotes, tab);
    const q = query.trim().toLowerCase();
    if (!q) return ranked;
    return ranked.filter((sym) => sym.toLowerCase().includes(q) || (symbols.find((x) => x.symbol === sym)?.name ?? '').toLowerCase().includes(q));
  }, [order, quotes, tab, query, symbols]);

  const commit = (next: string[], moved: string) => {
    marketStore.getState().setWatchOrder(next);
    setAnnounce(`${moved} moved to position ${next.indexOf(moved) + 1} of ${next.length}`);
  };

  const onDragStart = (e: DragEvent, s: string) => {
    if (!canReorder) { e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', s);
    setDrag(s);
  };
  const onDragOver = (e: DragEvent, s: string) => {
    if (!drag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    if (over?.symbol !== s || over.after !== after) setOver({ symbol: s, after });
  };
  const onDrop = (e: DragEvent, s: string) => {
    e.preventDefault();
    const moved = drag ?? e.dataTransfer.getData('text/plain');
    const after = over?.symbol === s ? over.after : false;
    if (moved && canReorder) {
      const next = reorderRelative(order, moved, s, after);
      if (next.join() !== order.join()) commit(next, moved);
    }
    setDrag(null);
    setOver(null);
  };
  const onDragEnd = () => { setDrag(null); setOver(null); };

  const onKey = (e: KeyboardEvent, s: string) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (!canReorder) return;
      const i = order.indexOf(s);
      const j = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (j < 0 || j >= order.length) return;
      commit(moveItem(order, i, j), s);
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-symbol="${s}"]`)?.focus()); // keep focus on the moved row
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); getController()?.setSymbol(s); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('.mt-row') ?? [])];
      const i = rows.findIndex((r) => r === document.activeElement);
      rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    }
  };

  return (
    <section className="panel market" id="market-table" aria-label="Markets">
      <div className="panel-title">
        <h2>Market</h2>
        <span className="muted small">{order.length} markets · 1h window</span>
      </div>
      <div className="mt-tabs" role="tablist" aria-label="Market views">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <div className="mt-head" aria-hidden><span /><span>Asset</span><span>Price</span><span>1h change</span><span>1h turnover</span><span>Last 60 min</span><span>Action</span></div>
      <div className="mt-list" role="listbox" aria-label="Markets — drag or press Alt+Up/Down to reorder (My list tab)" ref={listRef}>
        {order.length === 0 && Array.from({ length: 5 }, (_, i) => <div key={i} className="skeleton mt-skel" />)}
        {visible.map((sym) => (
          <Row
            key={sym}
            symbol={sym}
            selected={sym === selected}
            draggable={canReorder}
            dragging={drag === sym}
            dropMark={over?.symbol === sym && drag !== sym ? (over.after ? 'after' : 'before') : null}
            onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} onDragEnd={onDragEnd} onKey={onKey}
          />
        ))}
        {order.length > 0 && visible.length === 0 && (
          <div className="empty">No markets match “{query}”. <button className="link" onClick={() => setQuery('')}>Clear search</button></div>
        )}
      </div>
      <div className="muted small mt-hint">
        {canReorder ? 'Drag rows (or focus one and press Alt + ↑/↓) to reorder — saved on this device.' : tab !== 'mine' ? 'Sorted view — switch to “My list” to reorder.' : 'Clear the search to reorder.'}
      </div>
      <div className="sr-only" aria-live="polite">{announce}</div>
    </section>
  );
}
