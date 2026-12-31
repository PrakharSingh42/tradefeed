export interface PriceAlert {
  id: string;
  symbol: string;
  price: number;
  /** Direction relative to the price when the alert was created. */
  dir: 'above' | 'below';
  fired: boolean;
}

export function createAlert(symbol: string, price: number, currentPrice: number, id: string): PriceAlert {
  return { id, symbol, price, dir: price >= currentPrice ? 'above' : 'below', fired: false };
}

/**
 * Evaluate alerts against a batch of trade prices (a coalesced update may
 * contain several trades; a price that spiked through the level mid-batch must
 * still fire). Returns the new alert list and the alerts that fired now.
 */
export function checkAlerts(alerts: readonly PriceAlert[], symbol: string, prices: readonly number[]): { alerts: PriceAlert[]; fired: PriceAlert[] } {
  if (prices.length === 0) return { alerts: alerts.slice(), fired: [] };
  const hi = Math.max(...prices);
  const lo = Math.min(...prices);
  const fired: PriceAlert[] = [];
  const next = alerts.map((a) => {
    if (a.fired || a.symbol !== symbol) return a;
    const hit = a.dir === 'above' ? hi >= a.price : lo <= a.price;
    if (!hit) return a;
    const f = { ...a, fired: true };
    fired.push(f);
    return f;
  });
  return { alerts: next, fired };
}
