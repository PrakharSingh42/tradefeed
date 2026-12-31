/**
 * Latency/jitter estimator fed with WebSocket application-level ping RTT samples.
 *
 *   rtt_i     = performance.now() at pong receipt - performance.now() at ping send
 *   latency   = EWMA(rtt)                         (alpha = 0.3)
 *   jitter    = EWMA(|rtt_i - rtt_{i-1}|)         (alpha = 0.3)   (mean deviation
 *               between consecutive samples, the same idea as RFC 3550 jitter)
 *
 * EWMA smooths single outliers (one slow packet does not move the tier), while
 * still reacting within ~3 samples to a sustained change. Both are reported to
 * the server in milliseconds; "latency" here is a round-trip time.
 */
export class LatencyTracker {
  private latency: number | null = null;
  private jitter = 0;
  private prev: number | null = null;

  constructor(private readonly alpha = 0.3) {}

  add(rtt: number): { latency: number; jitter: number } | null {
    if (!Number.isFinite(rtt) || rtt < 0) return null;
    if (this.latency === null) {
      this.latency = rtt;
    } else {
      this.latency += this.alpha * (rtt - this.latency);
      this.jitter += this.alpha * (Math.abs(rtt - (this.prev as number)) - this.jitter);
    }
    this.prev = rtt;
    return { latency: this.latency, jitter: this.jitter };
  }

  reset(): void {
    this.latency = null;
    this.jitter = 0;
    this.prev = null;
  }
}
