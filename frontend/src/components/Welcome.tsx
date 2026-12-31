'use client';

import { useMarketStore } from '@/store/marketStore';

function Chip({ label, children, tone }: { label: string; children: React.ReactNode; tone?: string }) {
  return (
    <div className="chip-stat">
      <span className="label">{label}</span>
      <b className={tone}>{children}</b>
    </div>
  );
}

export function Welcome() {
  const connection = useMarketStore((s) => s.connection);
  const tier = useMarketStore((s) => s.tier);
  const observed = useMarketStore((s) => s.observedRateHz);
  const latency = useMarketStore((s) => s.latency);
  const jitter = useMarketStore((s) => s.jitter);
  const live = connection === 'live';
  return (
    <div className="welcome" id="dashboard">
      <div>
        <div className="muted hi">Hi, Trader!</div>
        <h1>Live Markets <span aria-hidden>📈</span></h1>
      </div>
      <div className="chips" data-testid="status-chips">
        <Chip label="Feed" tone={live ? 'up' : 'warn'}>
          <span data-testid="connection-status" className="live-dot"><i className={`dot ${live ? 'on' : ''}`} />{live ? 'LIVE' : connection === 'connecting' ? 'CONNECTING' : 'STALE · RECONNECTING'}</span>
        </Chip>
        <Chip label="Delivery tier" tone={tier ? `tier-${tier.tier}` : undefined}>
          <span data-testid="tier-badge" title={tier ? `Server-chosen tier. Reason: ${tier.reason}` : undefined}>
            {tier ? `${tier.tier.toUpperCase()}${tier.forced ? ' (forced)' : ''} · ${tier.rateHz} Hz` : '—'}
          </span>
        </Chip>
        <Chip label="Actual rate">{live ? observed.toFixed(1) : '0.0'} Hz</Chip>
        <Chip label="Latency">{latency === null ? '—' : `${latency.toFixed(0)} ms`}</Chip>
        <Chip label="Jitter">{jitter === null ? '—' : `${jitter.toFixed(0)} ms`}</Chip>
      </div>
    </div>
  );
}
