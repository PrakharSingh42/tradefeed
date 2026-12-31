import { describe, expect, it } from 'vitest';
import { checkAlerts, createAlert } from '@/lib/alerts';
import { changePct, moveItem, rankSymbols, reconcileOrder, reorderRelative, volumeShares } from '@/lib/watchlist';

describe('watchlist ordering', () => {
  const base = ['BTC', 'ETH', 'SOL', 'BNB'];

  it('moveItem moves forward/back and clamps', () => {
    expect(moveItem(base, 0, 2)).toEqual(['ETH', 'SOL', 'BTC', 'BNB']);
    expect(moveItem(base, 3, 0)).toEqual(['BNB', 'BTC', 'ETH', 'SOL']);
    expect(moveItem(base, 1, 99)).toEqual(['BTC', 'SOL', 'BNB', 'ETH']);
    expect(moveItem(base, 9, 0)).toEqual(base);
    expect(base).toEqual(['BTC', 'ETH', 'SOL', 'BNB']); // immutable
  });

  it('reorderRelative drops an item before/after a target (drag & drop semantics)', () => {
    expect(reorderRelative(base, 'BNB', 'ETH', false)).toEqual(['BTC', 'BNB', 'ETH', 'SOL']);
    expect(reorderRelative(base, 'BTC', 'SOL', true)).toEqual(['ETH', 'SOL', 'BTC', 'BNB']);
    expect(reorderRelative(base, 'ETH', 'ETH', true)).toEqual(base);
    expect(reorderRelative(base, 'XXX', 'ETH', true)).toEqual(base);
  });

  it('reconcileOrder keeps saved order, drops removed symbols, appends new ones, dedupes', () => {
    expect(reconcileOrder(['SOL', 'OLD', 'BTC', 'SOL'], ['BTC', 'ETH', 'SOL'])).toEqual(['SOL', 'BTC', 'ETH']);
    expect(reconcileOrder(undefined, ['BTC', 'ETH'])).toEqual(['BTC', 'ETH']);
  });
});

describe('price alerts', () => {
  it('direction is relative to the creation price', () => {
    expect(createAlert('BTC', 110, 100, 'x').dir).toBe('above');
    expect(createAlert('BTC', 90, 100, 'x').dir).toBe('below');
  });

  it('fires on any price in the batch, only for its symbol, and only once', () => {
    const alerts = [createAlert('BTC', 110, 100, 'a'), createAlert('BTC', 90, 100, 'b'), createAlert('ETH', 110, 100, 'c')];
    const r1 = checkAlerts(alerts, 'BTC', [100, 111, 95]);
    expect(r1.fired.map((a) => a.id)).toEqual(['a']);
    const r2 = checkAlerts(r1.alerts, 'BTC', [111]);
    expect(r2.fired).toEqual([]);
    const r3 = checkAlerts(r2.alerts, 'BTC', [89]);
    expect(r3.fired.map((a) => a.id)).toEqual(['b']);
    expect(r3.alerts.find((a) => a.id === 'c')!.fired).toBe(false);
  });
});

describe('market table ranking', () => {
  const q = (last: string, open: string, volume: string) => ({ last, open, volume });
  const quotes = {
    BTC: q('110', '100', '1'),   // +10%, turnover 110
    ETH: q('95', '100', '10'),   // -5%,  turnover 950
    SOL: q('100', '100', '2'),   //  0%,  turnover 200
  };
  const syms = ['BTC', 'ETH', 'SOL', 'NEW'];

  it('computes 1h change and ignores unusable opens', () => {
    expect(changePct(quotes.BTC)).toBeCloseTo(10);
    expect(changePct(q('1', '0', '1'))).toBeNull();
    expect(changePct(undefined)).toBeNull();
  });

  it('sorts by gainers / losers / volume with missing quotes last and keeps "mine" untouched', () => {
    expect(rankSymbols(syms, quotes, 'mine')).toEqual(syms);
    expect(rankSymbols(syms, quotes, 'gainers')).toEqual(['BTC', 'SOL', 'ETH', 'NEW']);
    expect(rankSymbols(syms, quotes, 'losers')).toEqual(['ETH', 'SOL', 'BTC', 'NEW']);
    expect(rankSymbols(syms, quotes, 'volume')).toEqual(['ETH', 'SOL', 'BTC', 'NEW']);
  });

  it('volume shares sum to 1 and are empty when nothing traded', () => {
    const shares = volumeShares(['BTC', 'ETH', 'SOL'], quotes);
    expect(shares.reduce((a, s) => a + s.share, 0)).toBeCloseTo(1);
    expect(shares.find((s) => s.symbol === 'ETH')!.share).toBeGreaterThan(0.7);
    expect(volumeShares(['X'], {})).toEqual([]);
  });
});
