'use client';

import {
  ColorType,
  CrosshairMode,
  createChart,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useMemo, useRef } from 'react';
import { formatDateTime, formatPriceNum } from '@/lib/format';
import { INTERVAL_OPTIONS, type Candle } from '@/lib/types';
import { getController } from '@/lib/useMarketController';
import { marketStore, useMarketStore } from '@/store/marketStore';

const toBar = (c: Candle): CandlestickData => ({
  time: (c.t / 1000) as UTCTimestamp,
  open: c.o,
  high: c.h,
  low: c.l,
  close: c.c,
});

const toVol = (c: Candle): HistogramData => ({
  time: (c.t / 1000) as UTCTimestamp,
  value: c.v,
  color: c.c >= c.o ? 'rgba(35,175,145,0.38)' : 'rgba(240,97,109,0.38)',
});

const THEMES = {
  dark: { text: '#8a9290', grid: 'rgba(255,255,255,0.045)', border: 'rgba(255,255,255,0.08)' },
  light: { text: '#66706c', grid: 'rgba(10,20,17,0.07)', border: 'rgba(10,20,17,0.12)' },
} as const;

export interface ChartApi { fit(): void; latest(): void }

function findCandle(candles: Candle[], t: number): Candle | undefined {
  let lo = 0;
  let hi = candles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const m = candles[mid] as Candle;
    if (m.t === t) return m;
    if (m.t < t) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

/**
 * The chart is driven IMPERATIVELY from the store (subscribe -> series.update)
 * rather than through React renders, so 10 Hz candle updates never re-render the
 * component tree and gestures (pan/zoom/hover) stay smooth.
 */
function ChartCanvas({ apiRef }: { apiRef: { current: ChartApi | null } }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const interval = useMarketStore((s) => s.interval);
  const theme = useMarketStore((s) => s.theme);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: THEMES.dark.text, fontSize: 12 },
      grid: { vertLines: { color: THEMES.dark.grid }, horzLines: { color: THEMES.dark.grid } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: THEMES.dark.border },
      timeScale: { borderColor: THEMES.dark.border, timeVisible: true, secondsVisible: false, rightOffset: 4 },
    });
    chartRef.current = chart;
    const series: ISeriesApi<'Candlestick'> = chart.addCandlestickSeries({
      upColor: '#23af91', downColor: '#f0616d', borderUpColor: '#23af91', borderDownColor: '#f0616d',
      wickUpColor: '#23af91', wickDownColor: '#f0616d',
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });

    series.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.24 } });
    const volume = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    apiRef.current = { fit: () => chart.timeScale().fitContent(), latest: () => chart.timeScale().scrollToRealTime() };

    let renderedEpoch = -1;
    let lastT = -1;

    const sync = (candles: Candle[], epoch: number) => {
      if (epoch !== renderedEpoch) {
        renderedEpoch = epoch;
        series.setData(candles.map(toBar));
        volume.setData(candles.map(toVol));
        lastT = candles.length ? (candles[candles.length - 1] as Candle).t : -1;
        chart.timeScale().fitContent();
        return;
      }
      // tail update: only candles at/after the last rendered bucket can have changed
      let i = candles.length;
      while (i > 0 && (candles[i - 1] as Candle).t >= lastT) i--;
      for (; i < candles.length; i++) {
        const c = candles[i] as Candle;
        series.update(toBar(c));
        volume.update(toVol(c));
        lastT = c.t;
      }
    };

    const initial = marketStore.getState();
    sync(initial.candles, initial.candlesEpoch);
    const unsub = marketStore.subscribe((s, prev) => {
      if (s.candles !== prev.candles || s.candlesEpoch !== prev.candlesEpoch) sync(s.candles, s.candlesEpoch);
    });

    // hover / drag-inspect
    const onMove = (p: MouseEventParams) => {
      const t = p.time && p.seriesData.get(series) ? (Number(p.time) * 1000) : null;
      marketStore.getState().setHover(t);
    };
    // click pins a candle (click again to unpin)
    const onClick = (p: MouseEventParams) => {
      if (!p.time || !p.seriesData.get(series)) return;
      const t = Number(p.time) * 1000;
      const st = marketStore.getState();
      st.setPinned(st.pinnedT === t ? null : t);
    };
    chart.subscribeCrosshairMove(onMove);
    chart.subscribeClick(onClick);

    return () => {
      unsub();
      chart.unsubscribeCrosshairMove(onMove);
      chart.unsubscribeClick(onClick);
      chart.remove();
      chartRef.current = null;
      apiRef.current = null;
    };
  }, []);

  useEffect(() => {
    const t = THEMES[theme];
    chartRef.current?.applyOptions({
      layout: { textColor: t.text },
      grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } },
      rightPriceScale: { borderColor: t.border },
      timeScale: { borderColor: t.border },
    });
  }, [theme]);

  useEffect(() => {
    chartRef.current?.applyOptions({ timeScale: { secondsVisible: interval === '1s' || interval === '5s' } });
  }, [interval]);

  return <div ref={containerRef} className="chart-canvas" data-testid="chart" />;
}

function Legend() {
  const candles = useMarketStore((s) => s.candles);
  const hoverT = useMarketStore((s) => s.hoverT);
  const pinnedT = useMarketStore((s) => s.pinnedT);
  const t = pinnedT ?? hoverT;
  const candle = useMemo(() => (t !== null ? findCandle(candles, t) : undefined) ?? candles[candles.length - 1], [candles, t]);
  const mode = pinnedT !== null && findCandle(candles, pinnedT) ? 'Pinned' : hoverT !== null ? 'Hover' : 'Latest';
  if (!candle) return <div className="legend muted">No candle data</div>;
  const up = candle.c >= candle.o;
  return (
    <div className="legend" data-testid="legend">
      <span className={`mode ${mode.toLowerCase()}`}>{mode}</span>
      <span className="when">{formatDateTime(candle.t)}</span>
      <span>O <b className={up ? 'up' : 'down'}>{formatPriceNum(candle.o)}</b></span>
      <span>H <b className={up ? 'up' : 'down'}>{formatPriceNum(candle.h)}</b></span>
      <span>L <b className={up ? 'up' : 'down'}>{formatPriceNum(candle.l)}</b></span>
      <span>C <b className={up ? 'up' : 'down'}>{formatPriceNum(candle.c)}</b></span>
      <span>Vol <b>{candle.v.toFixed(4)}</b></span>
      {mode === 'Pinned' && <button className="link" onClick={() => marketStore.getState().setPinned(null)}>unpin</button>}
    </div>
  );
}

function Overlay() {
  const status = useMarketStore((s) => s.candlesStatus);
  if (status === 'ready') return null;
  return (
    <div className="chart-overlay" role="status">
      {status === 'loading' && 'Loading history…'}
      {status === 'empty' && 'No history yet — live candles will appear as trades arrive.'}
      {status === 'error' && (
        <>Could not load history. <button className="link" onClick={() => getController()?.retryCandles()}>Retry now</button> (retrying automatically)</>
      )}
    </div>
  );
}

export function CandleChart() {
  const interval = useMarketStore((s) => s.interval);
  const symbol = useMarketStore((s) => s.symbol);
  const apiRef = useRef<ChartApi | null>(null);
  return (
    <>
      <div className="panel-title">
        <h2>{symbol} chart</h2>
        <div className="toolbar">
          <button className="chip" onClick={() => apiRef.current?.fit()} title="Fit all candles">Fit</button>
          <button className="chip" onClick={() => apiRef.current?.latest()} title="Jump to the latest candle">Latest ⇥</button>
        <div className="seg" role="tablist" aria-label="Chart interval">
          {INTERVAL_OPTIONS.map((i) => (
            <button key={i} role="tab" aria-selected={interval === i} className={interval === i ? 'active' : ''} onClick={() => getController()?.setInterval(i)}>
              {i}
            </button>
          ))}
        </div>
        </div>
      </div>
      <Legend />
      <div className="chart-wrap">
        <ChartCanvas apiRef={apiRef} />
        <Overlay />
      </div>
    </>
  );
}
