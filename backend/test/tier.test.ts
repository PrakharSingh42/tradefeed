import { describe, expect, it } from 'vitest';
import { DEFAULT_TIER_CONFIG, TierController } from '../src/tier.js';

const mk = () => new TierController(DEFAULT_TIER_CONFIG, 0);

describe('TierController', () => {
  it('starts degraded/unmeasured and the first report places the connection directly', () => {
    const c = mk();
    expect(c.state()).toMatchObject({ tier: 'degraded', reason: 'unmeasured' });
    expect(c.report(20, 5, 1000)).toBe(true);
    expect(c.tier).toBe('full');
  });

  it('downgrades only after consecutive bad reports (no reaction to a single spike)', () => {
    const c = mk();
    c.report(20, 5, 1000); // full
    expect(c.report(300, 10, 3000)).toBe(false); // 1 spike
    expect(c.report(20, 5, 5000)).toBe(false); // back to good resets the streak
    expect(c.report(300, 10, 7000)).toBe(false);
    expect(c.report(300, 10, 9000)).toBe(true); // 2nd consecutive -> degraded
    expect(c.tier).toBe('degraded');
  });

  it('can skip straight to minimal when metrics are terrible', () => {
    const c = mk();
    c.report(20, 5, 0);
    c.report(900, 10, 2000);
    c.report(900, 10, 4000);
    expect(c.tier).toBe('minimal');
  });

  it('hysteresis: values inside the exit/enter band never flap the tier', () => {
    const c = mk();
    c.report(300, 10, 0); // degraded (300 >= 150, < 400)
    expect(c.tier).toBe('degraded');
    let changes = 0;
    // 120ms is below enter(150) but above exit(100): sits in the band
    for (let i = 1; i <= 50; i++) if (c.report(i % 2 ? 120 : 140, 20, i * 2000)) changes++;
    expect(changes).toBe(0);
    expect(c.tier).toBe('degraded');
  });

  it('recovers one step at a time and only after enough consecutive good reports', () => {
    const c = mk();
    c.report(900, 10, 0); // minimal
    expect(c.tier).toBe('minimal');
    let now = 0;
    for (let i = 0; i < 3; i++) c.report(20, 5, (now += 2000));
    expect(c.tier).toBe('minimal'); // 3 < upgradeReports(4)
    c.report(20, 5, (now += 2000));
    expect(c.tier).toBe('degraded'); // exactly one step
    for (let i = 0; i < 3; i++) c.report(20, 5, (now += 2000));
    expect(c.tier).toBe('degraded');
    c.report(20, 5, (now += 2000));
    expect(c.tier).toBe('full');
  });

  it('missing reports step the tier down every staleAfterMs, and reports resume normal rules', () => {
    const c = mk();
    c.report(20, 5, 0);
    expect(c.tier).toBe('full');
    expect(c.tick(5000)).toBe(false);
    expect(c.tick(6000)).toBe(true);
    expect(c.state()).toMatchObject({ tier: 'degraded', reason: 'missing-reports' });
    expect(c.tick(11_000)).toBe(false);
    expect(c.tick(12_000)).toBe(true);
    expect(c.tier).toBe('minimal');
    expect(c.tick(60_000)).toBe(false); // floor
    // reports resume: needs the normal 4 good reports to climb one step
    for (let i = 1; i <= 4; i++) c.report(20, 5, 60_000 + i * 2000);
    expect(c.tier).toBe('degraded');
  });

  it('a forced tier overrides the effective tier while auto keeps running underneath', () => {
    const c = mk();
    c.report(20, 5, 0);
    expect(c.force('minimal')).toBe(true);
    expect(c.state()).toMatchObject({ tier: 'minimal', auto: 'full', forced: 'minimal', reason: 'forced' });
    c.report(20, 5, 2000);
    expect(c.tier).toBe('minimal');
    expect(c.force(null)).toBe(true);
    expect(c.tier).toBe('full');
  });

  it('ignores malformed reports', () => {
    const c = mk();
    expect(c.report(NaN, 1, 0)).toBe(false);
    expect(c.report(-5, 1, 0)).toBe(false);
    expect(c.state().reason).toBe('unmeasured');
  });
});
