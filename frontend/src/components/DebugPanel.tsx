'use client';

import { getController } from '@/lib/useMarketController';
import type { Tier } from '@/lib/types';
import { useMarketStore } from '@/store/marketStore';

const TIER_BUTTONS: Array<{ label: string; value: Tier | null }> = [
  { label: 'Auto', value: null },
  { label: 'Full', value: 'full' },
  { label: 'Degraded', value: 'degraded' },
  { label: 'Minimal', value: 'minimal' },
];
const LATENCY_PRESETS = [
  { label: 'Off', ms: 0, jitter: 0 },
  { label: '250 ms ± 50', ms: 250, jitter: 50 },
  { label: '600 ms ± 200', ms: 600, jitter: 200 },
  { label: '1 s ± 500', ms: 1000, jitter: 500 },
];

export function DebugPanel() {
  const enabled = useMarketStore((s) => s.debugEnabled);
  const tier = useMarketStore((s) => s.tier);
  const connection = useMarketStore((s) => s.connection);
  const rtt = useMarketStore((s) => s.rtt);
  const malformed = useMarketStore((s) => s.malformedCount);
  const lastError = useMarketStore((s) => s.lastError);
  const live = connection === 'live';

  if (!enabled) {
    return (
      <>
        <div className="panel-title"><h2>Debug controls</h2></div>
        <div className="empty">Disabled on this server (DEBUG_CONTROLS=false).</div>
      </>
    );
  }
  const c = () => getController();
  const forced = tier?.forced ?? null;
  const sim = tier?.simulated;

  return (
    <>
      <div className="panel-title"><h2>Developer tools</h2><span className="pill">{tier ? `auto: ${tier.auto} · ${tier.reason}` : '—'}</span></div>
      <div className="dbg-grid">
        <div className="dbg-group">
          <label>Force delivery tier</label>
          <div className="seg" role="group" aria-label="Force tier">
            {TIER_BUTTONS.map((b) => (
              <button key={b.label} disabled={!live} className={forced === b.value ? 'active' : ''} onClick={() => c()?.forceTier(b.value)}>{b.label}</button>
            ))}
          </div>
        </div>
        <div className="dbg-group">
          <label>Simulate network latency (server delays pongs → automatic tiering)</label>
          <div className="seg" role="group" aria-label="Simulate latency">
            {LATENCY_PRESETS.map((p) => (
              <button
                key={p.label}
                disabled={!live}
                className={(sim?.ms ?? 0) === p.ms && (sim?.jitterMs ?? 0) === p.jitter ? 'active' : ''}
                onClick={() => c()?.simulateLatency(p.ms, p.jitter)}
              >{p.label}</button>
            ))}
          </div>
        </div>
        <div className="dbg-group">
          <label>Fault injection</label>
          <div className="seg">
            <button disabled={!live} onClick={() => c()?.dropNextBookUpdate()}>Drop next book update</button>
            <button disabled={!live} onClick={() => c()?.forceDisconnect()}>Disconnect socket</button>
          </div>
        </div>
        <div className="dbg-group info">
          <div>Last RTT: {rtt === null ? '—' : `${rtt.toFixed(0)} ms`}</div>
          <div>Malformed msgs ignored: {malformed}</div>
          {lastError && <div className="err">Server: {lastError}</div>}
        </div>
      </div>
    </>
  );
}
