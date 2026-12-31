# TradeFeed — real-time simulated crypto trading screen

A Next.js trading screen for simulated crypto markets (6 symbols, `BTC-USD` by default) plus a Node/TypeScript backend
that generates the market data and serves it over REST + WebSocket. The core feature is **adaptive live-chart delivery**: the backend
owns a per-connection delivery tier (`full` / `degraded` / `minimal`) based on latency and jitter the client
reports, while the underlying candles stay exactly correct at every tier.

| | |
|---|---|
| **Live app** | https://prakharsingh42.github.io/tradefeed/ (GitHub Pages) |
| **Backend** | https://tradefeed-backend.onrender.com — try `/health` and `/api/meta` (Render free tier: the first request after idle can take ~1 min to wake it) |
| **Source** | https://github.com/PrakharSingh42/tradefeed |

On the live site the client↔server round trip is real internet latency (often 150–300 ms), so the adaptive tier will
usually settle on **degraded** by itself — that is the feature working. Use *Developer tools → Force tier* to compare.

```
backend/    Node 20+ · TypeScript · ws        (feed generator, REST, WebSocket, tier state machine)
frontend/   Next.js (App Router) · React 19 · TypeScript · zustand · lightweight-charts
```

## Features at a glance

**Core (assignment)** — live candlestick chart (4 intervals, hover/drag/click-to-pin inspection), price + movement,
top-10 book from snapshot + deltas, recent trades, connection status, server-owned adaptive delivery tiers with
hysteresis, debug controls, full recovery/reconnect handling.

**Watchlist (bonus)** — the *Market* table: 6 markets with live prices, 1 h change, turnover and 60-minute sparklines.
* **Reorder** by dragging a row (drop indicator shows where it lands) **or from the keyboard** (`Tab` to a row, then
  `Alt + ↑/↓`; screen readers get an `aria-live` announcement). The order is saved in `localStorage` and reconciled with
  the server's symbol list (removed symbols dropped, new ones appended).
* Click / `Enter` switches the whole screen (chart, book, trades, ticker) to that market. Switching is race-safe: every
  response is tagged with a request token **and** the symbol, so late data from the previous market is discarded.
* Search (`/`, top bar) filters the table; `Enter` opens the first match. Reordering works on the *My list* tab only (the
  ranked tabs are sorted views) and is disabled while filtering, with a hint.

**UX extras** — dark/light theme (saved, applied before first paint), price flash on every change, live price in the
browser tab title (`⏸` when stale), volume bars under the candles, *Fit* / *Latest* chart buttons, order-book depth
bars + buy/sell imbalance meter, mid-price row, fresh-trade row animation with large-trade emphasis, skeleton loaders,
toasts (connection lost/restored, tier changes, book resync, alerts), **price alerts** (fire once, even if a coalesced
update spiked through the level), keyboard shortcuts (`?` for the list), responsive layout (3 → 2 → 1 columns),
reduced-motion support, accessible labels/roles/focus rings, and a collapsible developer-tools panel (`D`).

| Key | Action | Key | Action |
|---|---|---|---|
| `1`–`4` | interval 1s/5s/1m/5m | `[` `]` | previous / next market |
| `/` | search watchlist | `T` | toggle theme |
| `Alt+↑/↓` | reorder focused row (My list) | `D` | developer tools |
| `?` | help | `Esc` | close dialogs |

> **Design.** The UI follows the structure and mood of the “Kucoin – Crypto exchange dashboard” shot on Dribbble
> (by Masum Billah) — used as visual reference only; no assets or code were copied: a framed near-black app with thin-bordered
> rounded cards, a left menu card with an *Appearance* switch, a top bar with search + green call-to-action, a welcome row with
> status chips, an emerald **glow hero card** for the selected market, a striped volume-share bar, and a **Market table** with
> underline tabs (*My list / Top gainers / Top losers / Volume*), 1 h change arrows, sparklines and *Trade* buttons.
> **Dark and light themes** share one token set (`globals.css`): same layout, white/mint surfaces in light mode. Toggle with the
> sidebar switch, the top-bar icon or `T`; the choice is saved and applied before first paint.

## Quick start

```bash
# 1) backend — the ONE command that starts it (http://localhost:8080, ws://localhost:8080/ws)
cd backend && npm install && npm start

# 2) frontend (new terminal) — http://localhost:3000
cd frontend && npm install && npm run dev
```

Tests: `npm test` in either folder (or at the repo root after `npm run install:all`).
Type-check: `npm run typecheck`. Production build: `npm run build`.

### How a browser connects

The frontend reads two build-time variables (`frontend/.env.example`):

| Variable | Default | Meaning |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8080` | REST base URL |
| `NEXT_PUBLIC_WS_URL` | derived: `NEXT_PUBLIC_API_URL` with `ws(s)://` + `/ws` | WebSocket URL |

* **Local:** defaults above, nothing to configure.
* **Deployed:** see *Deployment* below. Build the frontend with `NEXT_PUBLIC_API_URL=https://<backend-host>`
  (https ⇒ wss is derived automatically) and set the backend's `CORS_ORIGIN` to the frontend origin.

Backend environment: `PORT` (8080) · `SEED` (42) · `WARMUP_MINUTES` (90, per symbol) · `CORS_ORIGIN` (`*` by default; the Render deployment restricts it to the frontend origin) · `DEBUG_CONTROLS` (`true`).

## Deployment (bonus: separate services, automated builds, env-based config)

| Piece | Where | How |
|---|---|---|
| **Backend** (REST + WebSocket) | Render web service (Node, free plan) | `render.yaml` blueprint: root `backend`, build `npm install --include=dev && npm run build`, start `npm run start:prod`, health check `/health`. Env: `CORS_ORIGIN`, `SEED`, `WARMUP_MINUTES`, `DEBUG_CONTROLS`, `NODE_VERSION`. |
| **Frontend** | GitHub Pages | `.github/workflows/pages.yml` builds a static export (`STATIC_EXPORT=true`, `BASE_PATH=/tradefeed`) and publishes it on every push that touches `frontend/`. The backend URL is inlined at build time from repo variable `API_URL` (default: the Render URL above). |
| **CI** | GitHub Actions | `.github/workflows/ci.yml`: install, type-check, test and build both services on every push. |

Notes
* The frontend is fully client-side (all data comes from the backend), so a static host is enough. A long-running host is only
  needed for the **backend**, because it holds WebSocket connections — serverless platforms are not suitable for it.
* `CORS_ORIGIN` on the backend must equal the frontend origin (`https://prakharsingh42.github.io`; no path). In Render it is
  an environment variable; changing it requires a redeploy. Render did not auto-redeploy on git pushes for this service, so use
  **Manual Deploy** after backend code changes.
* **Docker is optional.** `backend/Dockerfile` and `frontend/Dockerfile` (Next `standalone` output; `NEXT_PUBLIC_*` are build
  args) are provided for container hosts but are not used by the deployment above and were not built in CI.
* To deploy your own copy: fork, deploy the backend (Render *New → Blueprint*), set repo variable `API_URL` to its URL, set
  `BASE_PATH` in `pages.yml` to your repo name, enable *Settings → Pages → Source: GitHub Actions*, and set the backend's
  `CORS_ORIGIN` to your Pages origin.

## Architecture

**Backend** (`backend/src`)

| File | Responsibility |
|---|---|
| `symbols.ts` | Six simulated markets with per-symbol tuning (volatility and book step scale with price). One independent, separately seeded `FeedEngine` per symbol. |
| `prng.ts`, `simulator.ts` | Seeded (mulberry32) market simulator: mean-reverting random-walk fair price, Poisson trades that **execute against the book**, book churn around fair price. Same seed + same step timestamps ⇒ identical output. |
| `orderBook.ts` | Authoritative book, change tracking, monotonically increasing `seq`, delta merging. |
| `candles.ts` | OHLCV series per interval (`1s 5s 1m 5m`) built from **every** trade. |
| `engine.ts` | 100 ms tick loop, virtual-time warm-up of history (`WARMUP_MINUTES`, default 90), emits `tick` and merged `book` events. |
| `tier.ts` | Pure per-connection tier state machine (time injected → unit-testable). |
| `session.ts` | One per WebSocket: protocol handling, coalescing, tier-based flush cadence, debug controls. |
| `server.ts` | HTTP (REST + CORS) and `ws` server, liveness pings. |
| `wire.ts` | Integer → decimal-string formatting. |

**Frontend** (`frontend/src`)

| Layer | Files |
|---|---|
| UI (dumb, subscribes to slices) | `components/*` (TopBar, Sidebar, Welcome, TickerCard, MarketMix, MarketTable, Alerts, CandleChart, OrderBook, RecentTrades, DebugPanel, Toasts, HelpModal) |
| State (zustand vanilla store + hook) | `store/marketStore.ts` |
| Orchestration (REST + socket + staleness logic) | `lib/controller.ts` |
| Networking (reconnect, heartbeat, parsing) | `lib/marketSocket.ts`, `lib/types.ts` |
| Pure logic (unit tested) | `lib/orderBookSync.ts`, `lib/candles.ts`, `lib/latency.ts`, `lib/watchlist.ts`, `lib/alerts.ts` |
| Preferences / hooks | `lib/prefs.ts`, `lib/hooks.ts` (theme, persistence, shortcuts, tab title, price flash) |

**Why App Router:** the page is one client-side screen, so routing features don't matter; the App Router is
the current default, supports both the standalone server output and a static export, and keeps the server/client boundary explicit
(`page.tsx` is a server component that renders the `'use client'` `TradingScreen`).

**State management — zustand (vanilla store + `useStore`).** Updates arrive at up to 10 Hz from non-React code
(socket, fetch). A framework-agnostic store lets the controller write without React, components subscribe to *slices*
with selectors (so a trade does not re-render the order book), and tests create fresh stores. The candlestick chart
bypasses React entirely: it `subscribe`s to the store and calls `series.update()`, so high-frequency updates never
re-render the tree and panning/zooming stays smooth. Book rows and trade rows are memoised.

**Numeric precision.** The backend works in **integers** (price in 0.01 ticks, size in 0.0001 units) and formats to
decimal strings only at the wire boundary, so there is no float drift in sums (volume) or comparisons. The frontend
keeps prices/sizes as strings in the order book and trades (exact keys, exact display) and converts to `Number` only
to draw candles. Timestamps are epoch milliseconds everywhere; trade `id` is a gap-free increasing sequence; the book
uses `seq`/`prevSeq`.

## Protocol

REST (all `GET`, JSON, decimal strings for money):

| Endpoint | Returns |
|---|---|
| `/api/candles?symbol=BTC-USD&interval=1m&limit=500` | `{candles:[{t,o,h,l,c,v}]}` oldest→newest; `400` on a bad interval |
| `/api/book?symbol=…&depth=50` | `{seq, bids:[[price,qty]], asks:[...]}` best-first |
| `/api/trades?symbol=…&limit=50` | newest-first trades `{id, ts, price, qty, side}` |
| `/api/ticker?symbol=…` | rolling 1 h `{last, open, high, low, volume}` |
| `/api/watchlist` | `{quotes:[{symbol,name,last,open,high,low,volume,spark[60]}]}` for all symbols |
| `/api/meta`, `/health` | symbols, intervals, tier config / liveness (unknown `symbol` ⇒ `400 bad_symbol`) |

WebSocket `/ws` — server → client:

| `type` | Payload |
|---|---|
| `hello` | `{symbols:[{symbol,name}], defaultSymbol, serverTime, intervals, debug}` |
| `watchlist` | `{quotes:[...]}` — at most 1/s; every 2 s at `degraded`, 4 s at `minimal` |
| `tier` | `{tier, auto, forced, reason, intervalMs, rateHz, simulated}` — on every change |
| `chart` | `{symbol, interval, tier, rateHz, candles:[...], trades:[...]}` — coalesced update |
| `book` | `{symbol, prevSeq, seq, bids:[[p,q]], asks:[[p,q]]}` — absolute quantities, `"0.0000"` = remove |
| `pong`, `subscribed`, `error` | heartbeat / ack / `{code, message}` |

client → server: `subscribe{symbol, interval}` · `ping{id}` · `report{latency, jitter}` · `pause` / `resume` · `debug{action,…}`.
Malformed JSON or unknown messages get an `error` reply and never crash the session.

### Chart & order-book synchronisation

*Candles.* The client **subscribes first, then fetches history**; live `chart` messages that arrive while history is in
flight are buffered and merged afterwards. Live messages carry the **cumulative** state of every candle touched since
the last flush (the previously sent candle in final form plus all newer ones), so merging is an idempotent upsert by
bucket time: duplicates, re-deliveries and overlap with history collapse automatically, and no candle is ever missed
even at the slowest tier. History responses are guarded by a request token and the selected interval, so a response
that finishes after an interval change (or reconnect) is discarded.

*Order book.* `OrderBookSync` is a small state machine: `idle → syncing → live`.
1. `startSync()` — deltas arriving while the snapshot request is in flight are **buffered**.
2. `applySnapshot(seq=S)` — drop buffered deltas with `seq ≤ S`; the first remaining must overlap/abut
   (`prevSeq ≤ S < seq`), the rest must chain exactly; success ⇒ `live`.
3. Live: a delta applies if `prevSeq ≤ ourSeq < seq` (exact chain **or** an overlap, e.g. the snapshot was taken
   between two broadcasts); old/duplicate (`seq ≤ ourSeq`) are ignored; `prevSeq > ourSeq` proves updates are missing ⇒
   a **gap**: the book is marked untrusted and a fresh snapshot is requested.
Deltas carry absolute quantities, so applying one twice (or one overlapping the snapshot) is harmless.
The server batches deltas every 250 ms into one `prevSeq → seq` chained message.

## Adaptive live-chart delivery

**Measurement.** The client sends an application-level `ping` every 2 s over the same WebSocket and times the `pong`
with `performance.now()` → `rtt`. It keeps `latency = EWMA(rtt, α=0.3)` and
`jitter = EWMA(|rttᵢ − rttᵢ₋₁|, α=0.3)` (mean deviation between consecutive samples, in the spirit of RFC 3550), and
sends `report{latency, jitter}` after each pong. EWMA keeps one stray slow packet from moving the tier but reacts within
~3 samples to a sustained change. "Latency" is round-trip time.

**Tiers & target rates (server-owned decision).**

| Tier | Target chart-update rate | Enter (latency **or** jitter ≥) | Recover only when (both <) |
|---|---|---|---|
| `full` | 10 Hz (100 ms) | — | — |
| `degraded` | 2 Hz (500 ms) | 150 ms / 50 ms | 100 ms / 30 ms |
| `minimal` | 0.5 Hz (2 s) | 400 ms / 150 ms | 250 ms / 90 ms |

Rationale: 10 Hz is about what the eye benefits from on a live candle and equals the feed tick; 2 Hz is still clearly
"live" while cutting message volume 5×; 0.5 Hz keeps a terrible link usable. Rates are multiples of the 100 ms feed tick
so flushes align with ticks. Thresholds put `degraded` at ~1.5–2× a good home-broadband RTT and `minimal` where
interactive use is already poor.

**Hysteresis (`backend/src/tier.ts`).**
* Downgrade needs **2 consecutive** reports at/above the *enter* threshold (may skip `degraded` straight to `minimal`).
* Upgrade needs **4 consecutive** reports below the lower *exit* threshold and moves **one tier at a time**.
* Values between exit and enter form a dead band: nothing changes and streaks reset → no flapping.
* The first report places a new connection directly; until then it is `degraded / unmeasured` (conservative).

**Missing reports / dropped connection.** If no report arrives for 6 s the tier steps down one level, and again every
further 6 s (`full → degraded → minimal`, reason `missing-reports`); when reports resume the normal rules apply. A
dropped connection discards the session; the reconnecting client gets a new session that starts `degraded` until its
first report.

**Correctness at every tier.** The engine processes the complete trade stream into every candle series regardless of
clients. A slow tier only changes *when* a cumulative candle state + the batch of trades since the last flush is
sent. No update is sent when no trade happened (nothing is invented). A client whose socket buffer is backed up simply
accumulates (cumulative state ⇒ nothing lost). Test `feed.test.ts` drives three sessions at three tiers over the same
feed and asserts every closed candle equals the engine's (and each other's).

The UI shows the active tier, the target rate and the **actual** measured message rate.

### Debug controls (bottom panel; or send over the WebSocket)

| Control | Message | Effect |
|---|---|---|
| Force tier: Auto/Full/Degraded/Minimal | `{"type":"debug","action":"forceTier","tier":"minimal"}` (`null` = auto) | Overrides the effective tier; the automatic machine keeps running underneath, so *Auto* resumes seamlessly. |
| Simulate latency | `{"type":"debug","action":"simulateLatency","ms":600,"jitterMs":200}` | Server delays pongs → demonstrates the **automatic** behaviour with no forcing (try 600 ms ± 200: reaches `minimal` within ~10–15 s, because EWMA smoothing and the 2-report dwell are deliberate; *Off* then recovers one tier at a time). |
| Drop next book update | `{"type":"debug","action":"dropNextBook"}` | Triggers a sequence gap → client re-snapshots (watch the “1 resync” pill). |
| Disconnect socket | `{"type":"debug","action":"disconnect"}` | Server closes the socket → STALE state → backoff reconnect → full resync. |

Disable on a public deployment with `DEBUG_CONTROLS=false`.

## Reconnect, browser lifecycle, stale state

* **Reconnect:** exponential backoff (0.5 s → 10 s, equal jitter); resets on success and when the browser fires `online`.
  On reconnect the client re-subscribes and refetches candles, book snapshot, trades and ticker.
* **Stale:** while not connected the whole screen is dimmed/greyscale with a banner, the badge reads
  `STALE · RECONNECTING`, the order book pill says `stale`, and cached values stay visible but are clearly not live.
* **Zombie sockets:** watchdog closes a socket that is silent for 10 s or has unanswered pings.
* **Tab visibility:** hidden → `pause` (server stops chart/book traffic); visible → `resume` + full resync.
* **Interval change:** state cleared, subscribe, fetch; late responses/messages for the old interval are discarded.
* **Malformed messages** are validated and ignored (counted in the debug panel); **empty history** shows an explicit
  state; **duplicate candles** collapse by bucket time; **history errors** show a retry button + auto-retry.
* **Cleanup:** `dispose()` aborts requests, clears timers, removes listeners and closes the socket (verified by React
  StrictMode's mount→unmount→mount in dev).

## Chart interactions

Hover or drag the crosshair to inspect a candle (timestamp, O/H/L/C, volume in the legend); **click to pin** a candle
(click again or *unpin* to release); mouse-wheel/drag to zoom and pan; intervals `1s · 5s · 1m · 5m`.

## Repeatability

`SEED` fixes the random stream. In tests the engine is driven with virtual timestamps, so output is bit-identical
(`simulator is deterministic for a seed`). Live runs use wall-clock timestamps, so absolute times differ but the
price/size/book sequence for a given seed is the same.

## Tests

49 automated tests (16 backend, 33 frontend), run in CI on every push: `npm test` in `backend/` and `frontend/`.

* `backend/test/tier.test.ts` — first report, spike tolerance, skip-tier downgrade, hysteresis band (no flapping),
  stepwise recovery, missing-report fallback, forced override, malformed reports.
* `backend/test/feed.test.ts` — multi-symbol isolation, watchlist throttling per tier, determinism, book invariants (≥10 levels/side, uncrossed, gap-free ids), delta chain
  reproduces the authoritative book, **candle accuracy across tiers**, no invented updates, malformed input.
* `frontend/test/orderBookSync.test.ts` — snapshot + in-flight buffering, straddling delta, gap detection, duplicates,
  **recovery after a missed update**.
* `frontend/test/controller.test.ts` — late response after interval change is ignored, live-during-history merge,
  duplicate buckets, empty history, book gap → re-snapshot, disconnect → stale → resync.
* `frontend/test/watchlist.test.ts` — reorder helpers (move, drop before/after, reconcile with server list) and alert crossing logic.
* `frontend/test/candles.test.ts` — candle upsert/dedupe, protocol validation, latency/jitter maths.

## Packages used

Backend: `ws` · dev: `typescript`, `tsx`, `vitest`, `@types/*`.
Frontend: `next`, `react`, `react-dom`, `zustand`, `lightweight-charts` (rendering only — all history fetching,
interval switching, candle forming/updating and late-response handling is our code) · dev: `typescript`, `vitest`, `@types/*`.

## Known limitations

* One process: sessions and engines are in-memory, so scaling horizontally would need a shared feed (or identical seeds).
* Header/watchlist stats are a rolling **1 h** window (history is simulated for 90 minutes at start-up), not 24 h.
* The Render free instance sleeps when idle, so the first request after a pause is slow and history is regenerated on wake-up.
* The backend warm-up takes about 5 seconds for all six symbols at start-up and history is not persisted across restarts.
* Candles are only produced for buckets that contain trades (no synthetic empty candles).
* Watchlist order, theme, alerts and last market are stored per browser (`localStorage`), not per user account; alerts fire only while the page is open.
* Desktop-browser target; layout is responsive but touch gestures on the chart were not specifically tuned.
* No authentication/rate limiting on the public endpoints beyond a 4 KB WebSocket message cap.
