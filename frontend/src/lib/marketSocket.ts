import { LatencyTracker } from './latency';
import { parseServerMessage, type ServerMessage } from './types';

export interface SocketHandlers {
  onOpen(): void;
  onClose(): void;
  onMessage(msg: ServerMessage): void;
  onMalformed(): void;
  onLatency(rtt: number, latency: number, jitter: number): void;
}

/** What the controller needs from a socket (lets tests substitute a fake). */
export interface MarketSocketLike {
  connect(): void;
  send(payload: Record<string, unknown>): boolean;
  /** Skip the backoff wait and reconnect now (e.g. browser came back online). */
  reconnectNow(): void;
  readonly isOpen: boolean;
  dispose(): void;
}

export const PING_EVERY_MS = 2000;
const PONG_TIMEOUT_MS = 6000;
const SILENCE_TIMEOUT_MS = 10000; // server pushes book deltas ~4x/s; silence == dead link
const BACKOFF_BASE_MS = 500;
const BACKOFF_MAX_MS = 10000;

export interface MarketSocketOptions {
  url: string;
  handlers: SocketHandlers;
  /** Injectable for tests. */
  wsFactory?: (url: string) => WebSocket;
  now?: () => number;
}

/**
 * WebSocket wrapper: reconnect with exponential backoff + jitter, application
 * level heartbeat (ping -> RTT -> latency/jitter report), dead-link detection,
 * malformed-message tolerance and total cleanup on dispose().
 */
export class MarketSocket implements MarketSocketLike {
  private ws: WebSocket | null = null;
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private pingId = 0;
  private inflight = new Map<number, number>();
  private lastPongAt = 0;
  private lastMessageAt = 0;
  private disposed = false;
  private readonly tracker = new LatencyTracker();
  private readonly now: () => number;

  constructor(private readonly opts: MarketSocketOptions) {
    this.now = opts.now ?? (() => performance.now());
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(): void {
    if (this.disposed || this.ws) return;
    const ws = (this.opts.wsFactory ?? ((u) => new WebSocket(u)))(this.opts.url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempts = 0;
      this.lastMessageAt = this.lastPongAt = this.now();
      this.tracker.reset();
      this.inflight.clear();
      this.startTimers();
      this.opts.handlers.onOpen();
      this.ping();
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = this.now();
      const msg = parseServerMessage(typeof ev.data === 'string' ? ev.data : null);
      if (!msg) return this.opts.handlers.onMalformed();
      if (msg.type === 'pong') return this.onPong(msg.id);
      try {
        this.opts.handlers.onMessage(msg);
      } catch (e) {
        console.error('[socket] handler error', e);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.teardown();
      this.opts.handlers.onClose();
      this.scheduleReconnect();
    };
    ws.onerror = () => { /* onclose always follows; reconnection is handled there */ };
  }

  send(payload: Record<string, unknown>): boolean {
    if (!this.isOpen || !this.ws) return false;
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  reconnectNow(): void {
    if (this.disposed || this.isOpen || this.ws) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.attempts = 0;
    this.connect();
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.ws;
    this.teardown();
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try { ws.close(); } catch { /* already closed */ }
    }
  }

  // ------------------------------------------------------------------ internals

  private ping(): void {
    const id = ++this.pingId;
    this.inflight.set(id, this.now());
    this.send({ type: 'ping', id });
  }

  private onPong(id: number): void {
    const sentAt = this.inflight.get(id);
    if (sentAt === undefined) return;
    this.inflight.delete(id);
    const t = this.now();
    this.lastPongAt = t;
    const rtt = t - sentAt;
    const est = this.tracker.add(rtt);
    if (!est) return;
    this.opts.handlers.onLatency(rtt, est.latency, est.jitter);
    // The client reports; the SERVER decides the tier.
    this.send({ type: 'report', latency: Math.round(est.latency * 10) / 10, jitter: Math.round(est.jitter * 10) / 10 });
  }

  private startTimers(): void {
    this.stopTimers();
    this.pingTimer = setInterval(() => this.ping(), PING_EVERY_MS);
    this.watchdog = setInterval(() => {
      const t = this.now();
      const silent = t - this.lastMessageAt > SILENCE_TIMEOUT_MS;
      const noPong = t - this.lastPongAt > PONG_TIMEOUT_MS + PING_EVERY_MS * 2 && this.inflight.size > 0;
      if ((silent || noPong) && this.ws) {
        // zombie connection (no close event, e.g. wifi dropped): force the close path
        try { this.ws.close(); } catch { /* ignore */ }
        // some browsers delay onclose for dead sockets; run it ourselves
        const ws = this.ws;
        const onclose = ws.onclose;
        if (onclose) setTimeout(() => { if (this.ws === ws) onclose.call(ws, new CloseEvent('close')); }, 500);
      }
    }, 2000);
  }

  private stopTimers(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.watchdog) clearInterval(this.watchdog);
    this.pingTimer = this.watchdog = null;
  }

  private teardown(): void {
    this.stopTimers();
    this.inflight.clear();
    this.ws = null;
  }

  private scheduleReconnect(): void {
    if (this.disposed) return;
    const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** this.attempts);
    this.attempts++;
    const delay = exp / 2 + Math.random() * (exp / 2); // "equal jitter"
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}
