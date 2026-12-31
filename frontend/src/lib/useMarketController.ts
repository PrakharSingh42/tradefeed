'use client';

import { useEffect, useRef } from 'react';
import { API_URL, WS_URL } from './config';
import { MarketController } from './controller';
import { MarketSocket } from './marketSocket';
import { marketStore } from '@/store/marketStore';

/** Module-level handle so UI event handlers can call controller actions. */
let current: MarketController | null = null;
export const getController = (): MarketController | null => current;

/**
 * Owns the controller lifetime. In React StrictMode (dev) the effect runs
 * mount -> cleanup -> mount; dispose() fully tears down sockets, timers,
 * listeners and in-flight requests, so the second mount starts clean.
 */
export function useMarketController(): void {
  const started = useRef(false);
  useEffect(() => {
    started.current = true;
    const controller = new MarketController({
      store: marketStore,
      apiUrl: API_URL,
      doc: document,
      win: window,
      createSocket: (handlers) => new MarketSocket({ url: WS_URL, handlers }),
    });
    current = controller;
    controller.start();
    return () => {
      controller.dispose();
      if (current === controller) current = null;
    };
  }, []);
}
