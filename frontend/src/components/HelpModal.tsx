'use client';

import { useMarketStore } from '@/store/marketStore';
import { XIcon } from './Icons';

const KEYS: Array<[string, string]> = [
  ['1 2 3 4', 'Switch chart interval (1s · 5s · 1m · 5m)'],
  ['[  ]', 'Previous / next market in your list order'],
  ['/', 'Search markets'],
  ['Alt + ↑ / ↓', 'Reorder the focused row in the market table (My list tab)'],
  ['Enter', 'Open the focused market'],
  ['T', 'Toggle dark / light theme'],
  ['D', 'Show / hide developer tools'],
  ['?', 'Show this help'],
  ['Esc', 'Close dialogs'],
];

export function HelpModal() {
  const open = useMarketStore((s) => s.helpOpen);
  const setOpen = useMarketStore((s) => s.setHelpOpen);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
        <div className="panel-title">
          <h2>Keyboard shortcuts</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}><XIcon /></button>
        </div>
        <dl className="keys">
          {KEYS.map(([k, d]) => (
            <div key={k}><dt>{k.split(' ').map((p, i) => (p === '+' || p === '/' ? <span key={i}> {p} </span> : <kbd key={i}>{p}</kbd>))}</dt><dd>{d}</dd></div>
          ))}
        </dl>
        <p className="muted small">Chart: hover or drag to inspect a candle, click to pin it, scroll to zoom, drag to pan.</p>
      </div>
    </div>
  );
}
