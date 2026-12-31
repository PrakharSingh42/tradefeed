import { TIERS, type Tier } from './types.js';

export interface TierThresholds {
  degraded: { latencyMs: number; jitterMs: number };
  minimal: { latencyMs: number; jitterMs: number };
}

export interface TierConfig {
  /** A metric at/above these (latency OR jitter) makes the tier "too slow". */
  enter: TierThresholds;
  /** Metrics must fall BELOW these (lower than `enter`) before recovering. */
  exit: TierThresholds;
  /** Consecutive bad reports needed to downgrade. */
  downgradeReports: number;
  /** Consecutive good reports needed to upgrade one step. */
  upgradeReports: number;
  /** No report for this long => step one tier down (repeats each period). */
  staleAfterMs: number;
}

export const DEFAULT_TIER_CONFIG: TierConfig = {
  enter: {
    degraded: { latencyMs: 150, jitterMs: 50 },
    minimal: { latencyMs: 400, jitterMs: 150 },
  },
  exit: {
    degraded: { latencyMs: 100, jitterMs: 30 },
    minimal: { latencyMs: 250, jitterMs: 90 },
  },
  downgradeReports: 2,
  upgradeReports: 4,
  staleAfterMs: 6_000,
};

/** Target chart-update cadence per tier. Aligned to the 100 ms feed tick. */
export const TIER_RATES: Record<Tier, { intervalMs: number; rateHz: number }> = {
  full: { intervalMs: 100, rateHz: 10 },
  degraded: { intervalMs: 500, rateHz: 2 },
  minimal: { intervalMs: 2000, rateHz: 0.5 },
};

export interface TierState {
  tier: Tier;
  auto: Tier;
  forced: Tier | null;
  reason: string;
  intervalMs: number;
  rateHz: number;
}

function severity(latency: number, jitter: number, th: TierThresholds): 0 | 1 | 2 {
  if (latency >= th.minimal.latencyMs || jitter >= th.minimal.jitterMs) return 2;
  if (latency >= th.degraded.latencyMs || jitter >= th.degraded.jitterMs) return 1;
  return 0;
}

/**
 * Per-connection delivery-tier state machine. Pure: time is injected, no timers.
 *
 *  - Starts `degraded` ("unmeasured"): be conservative until we have data.
 *  - First report places the connection directly (no dwell needed).
 *  - Downgrade: `downgradeReports` consecutive reports at/above `enter`.
 *    May skip a tier (full -> minimal) if the metrics warrant it.
 *  - Upgrade: `upgradeReports` consecutive reports below `exit` of the current
 *    tier; ONE step at a time (minimal -> degraded -> full).
 *  - Between exit and enter thresholds (the hysteresis band) nothing changes
 *    and the streak counters reset, so oscillating metrics cannot flap tiers.
 *  - Missing reports: after `staleAfterMs` of silence step one tier down, and
 *    again every further `staleAfterMs`; normal rules resume with next report.
 *  - A forced tier (debug) overrides the effective tier, but the automatic
 *    machine keeps running underneath so clearing the override is seamless.
 */
export class TierController {
  private auto: Tier = 'degraded';
  private forced: Tier | null = null;
  private reason = 'unmeasured';
  private measured = false;
  private downs = 0;
  private ups = 0;
  private lastActivityAt: number;

  constructor(
    private readonly cfg: TierConfig = DEFAULT_TIER_CONFIG,
    now: number = Date.now(),
  ) {
    this.lastActivityAt = now;
  }

  get tier(): Tier {
    return this.forced ?? this.auto;
  }

  state(): TierState {
    const tier = this.tier;
    return { tier, auto: this.auto, forced: this.forced, reason: this.forced ? 'forced' : this.reason, ...TIER_RATES[tier] };
  }

  /** @returns true if the EFFECTIVE tier changed. */
  report(latencyMs: number, jitterMs: number, now: number): boolean {
    if (!Number.isFinite(latencyMs) || !Number.isFinite(jitterMs) || latencyMs < 0 || jitterMs < 0) return false;
    const before = this.tier;
    this.lastActivityAt = now;
    const sEnter = severity(latencyMs, jitterMs, this.cfg.enter);
    const sExit = severity(latencyMs, jitterMs, this.cfg.exit);
    const cur = TIERS.indexOf(this.auto);

    if (!this.measured) {
      this.measured = true;
      this.auto = TIERS[sEnter] as Tier;
      this.reason = 'first-report';
    } else if (sEnter > cur) {
      this.ups = 0;
      if (++this.downs >= this.cfg.downgradeReports) {
        this.auto = TIERS[sEnter] as Tier;
        this.downs = 0;
        this.reason = 'high-latency-or-jitter';
      }
    } else if (sExit < cur) {
      this.downs = 0;
      if (++this.ups >= this.cfg.upgradeReports) {
        this.auto = TIERS[cur - 1] as Tier;
        this.ups = 0;
        this.reason = 'recovered';
      }
    } else {
      this.downs = 0;
      this.ups = 0;
    }
    return this.tier !== before;
  }

  /** Call regularly (each feed tick). Implements the missing-report fallback. */
  tick(now: number): boolean {
    const before = this.tier;
    if (now - this.lastActivityAt >= this.cfg.staleAfterMs) {
      const cur = TIERS.indexOf(this.auto);
      if (cur < TIERS.length - 1) {
        this.auto = TIERS[cur + 1] as Tier;
        this.reason = 'missing-reports';
      }
      this.lastActivityAt = now;
      this.downs = 0;
      this.ups = 0;
    }
    return this.tier !== before;
  }

  force(tier: Tier | null): boolean {
    const before = this.tier;
    this.forced = tier;
    return this.tier !== before;
  }
}
