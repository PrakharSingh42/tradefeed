import { memo } from 'react';

export const COIN_COLORS: Record<string, [string, string]> = {
  BTC: ['#f7931a', '#ffb74d'], ETH: ['#627eea', '#8fa4f3'], SOL: ['#9945ff', '#14f195'],
  BNB: ['#f0b90b', '#ffd54f'], AVAX: ['#e84142', '#ff7b7c'], LINK: ['#2a5ada', '#5c87ff'],
};

export const CoinAvatar = memo(function CoinAvatar({ symbol, size = 32 }: { symbol: string; size?: number }) {
  const base = symbol.split('-')[0] ?? symbol;
  const [a, b] = COIN_COLORS[base] ?? ['#5b8def', '#8fb0ff'];
  return (
    <span className="avatar" style={{ width: size, height: size, background: `linear-gradient(135deg, ${a}, ${b})`, fontSize: size * 0.36 }} aria-hidden>
      {base.slice(0, 3)}
    </span>
  );
});

export const coinColor = (symbol: string): string => (COIN_COLORS[symbol.split('-')[0] ?? ''] ?? ['#5b8def'])[0];
