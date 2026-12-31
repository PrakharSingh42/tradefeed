'use client';

import { useEffect, useRef, useState } from 'react';
import { loadPrefs, savePrefs } from './prefs';
import { getController } from './useMarketController';
import { INTERVAL_OPTIONS } from './types';
import { withThousands } from './format';
import { marketStore } from '@/store/marketStore';

/** Returns 'up' | 'down' for `ms` after `value` changes (drives the price flash animation). */
export function useFlash(value: string | number | null | undefined, ms = 650): 'up' | 'down' | null {
  const prev = useRef(value);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before == null || value == null || value === before) return;
    setFlash(Number(value) > Number(before) ? 'up' : 'down');
    const t = setTimeout(() => setFlash(null), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return flash;
}

/** Hydrates persisted preferences once, applies the theme, and persists later changes. */
export function usePrefsSync(): void {
  useEffect(() => {
    const st = marketStore.getState();
    st.hydrate(loadPrefs());
    document.documentElement.dataset.theme = marketStore.getState().theme;
    return marketStore.subscribe((s, prev) => {
      if (s.theme !== prev.theme) document.documentElement.dataset.theme = s.theme;
      if (
        s.theme !== prev.theme || s.symbol !== prev.symbol || s.interval !== prev.interval ||
        s.watchOrder !== prev.watchOrder || s.alerts !== prev.alerts || s.devOpen !== prev.devOpen
      ) {
        savePrefs({ theme: s.theme, symbol: s.symbol, interval: s.interval, order: s.watchOrder, alerts: s.alerts, devOpen: s.devOpen });
      }
    });
  }, []);
}

/** Live price in the browser tab title; paused marker when the feed is stale. */
export function useDocumentTitle(symbol: string, price: string | null, live: boolean): void {
  useEffect(() => {
    document.title = price ? `${live ? '' : '⏸ '}${withThousands(price)} · ${symbol} · TradeFeed` : `${symbol} · TradeFeed`;
  }, [symbol, price, live]);
}

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

/** Global keyboard shortcuts (documented in the help dialog, opened with `?`). */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = marketStore.getState();
      if (e.key === 'Escape') { if (st.helpOpen) st.setHelpOpen(false); return; }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= INTERVAL_OPTIONS.length) { getController()?.setInterval(INTERVAL_OPTIONS[n - 1]!); return; }
      switch (e.key) {
        case '[':
        case ']': {
          const order = st.watchOrder;
          const i = order.indexOf(st.symbol);
          if (i === -1 || order.length === 0) return;
          const next = order[(i + (e.key === ']' ? 1 : -1) + order.length) % order.length]!;
          getController()?.setSymbol(next);
          return;
        }
        case 't': st.setTheme(st.theme === 'dark' ? 'light' : 'dark'); return;
        case 'd': st.setDevOpen(!st.devOpen); return;
        case '?': st.setHelpOpen(!st.helpOpen); return;
        case '/': {
          e.preventDefault();
          document.getElementById('watch-search')?.focus();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
