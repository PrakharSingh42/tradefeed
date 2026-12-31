import { FeedEngine } from './engine.js';
import { createFeedServer } from './server.js';
import { SYMBOLS, simConfigFor } from './symbols.js';

const port = Number(process.env.PORT ?? 8080);
const seed = Number(process.env.SEED ?? 42);
const warmupMin = Number(process.env.WARMUP_MINUTES ?? 90);
const corsOrigin = process.env.CORS_ORIGIN ?? '*';
const debug = (process.env.DEBUG_CONTROLS ?? 'true') !== 'false';

const engines = new Map<string, FeedEngine>();
const t0 = Date.now();
for (const def of SYMBOLS) {
  const engine = new FeedEngine(def.symbol, simConfigFor(def, seed));
  engine.warmup(Date.now(), warmupMin * 60_000);
  engines.set(def.symbol, engine);
}
console.log(`[feed] seed=${seed} ${engines.size} symbols, ${warmupMin} min history each, warmed up in ${Date.now() - t0} ms`);
for (const e of engines.values()) e.start();

const { server, close } = createFeedServer({ engines, corsOrigin, debug });
server.listen(port, '0.0.0.0', () => {
  console.log(`[feed] http://localhost:${port}  ws://localhost:${port}/ws  (debug controls: ${debug})`);
});

const shutdown = () => {
  for (const e of engines.values()) e.stop();
  void close().then(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
