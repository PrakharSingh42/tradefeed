'use client';

import { useEffect } from 'react';
import { useMarketStore, type Toast } from '@/store/marketStore';
import { XIcon } from './Icons';

function ToastItem({ t }: { t: Toast }) {
  const dismiss = useMarketStore((s) => s.dismissToast);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(t.id), 4500);
    return () => clearTimeout(timer);
  }, [t.id, dismiss]);
  return (
    <div className={`toast ${t.kind}`}>
      <span>{t.text}</span>
      <button aria-label="Dismiss" onClick={() => dismiss(t.id)}><XIcon width={14} height={14} /></button>
    </div>
  );
}

export function Toasts() {
  const toasts = useMarketStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => <ToastItem key={t.id} t={t} />)}
    </div>
  );
}
