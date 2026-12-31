import type { SimConfig } from './simulator.js';

export interface SymbolDef {
  symbol: string;
  name: string;
  /** Start price in ticks of 0.01. */
  startPrice: number;
}

export const DEFAULT_SYMBOL = 'BTC-USD';

export const SYMBOLS: readonly SymbolDef[] = [
  { symbol: 'BTC-USD', name: 'Bitcoin', startPrice: 6_700_000 },
  { symbol: 'ETH-USD', name: 'Ethereum', startPrice: 350_000 },
  { symbol: 'SOL-USD', name: 'Solana', startPrice: 15_000 },
  { symbol: 'BNB-USD', name: 'BNB', startPrice: 60_000 },
  { symbol: 'AVAX-USD', name: 'Avalanche', startPrice: 3_800 },
  { symbol: 'LINK-USD', name: 'Chainlink', startPrice: 1_800 },
];

/** Per-symbol simulator tuning, scaled to price so every market looks lively but plausible. */
export function simConfigFor(def: SymbolDef, baseSeed: number): Partial<SimConfig> {
  const idx = SYMBOLS.findIndex((s) => s.symbol === def.symbol);
  return {
    seed: baseSeed + Math.max(0, idx) * 1009,
    startPrice: def.startPrice,
    volatility: Math.max(def.startPrice * 6e-6, 0.15),
    levelStep: Math.max(1, Math.round(def.startPrice * 7.5e-7)),
  };
}
