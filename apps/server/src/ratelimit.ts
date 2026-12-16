/** Token-Bucket: `capacity` Aktionen, nachgefüllt mit `perSecond`. */
export class Bucket {
  private tokens: number;
  private last = Date.now();

  constructor(
    private capacity: number,
    private perSecond: number,
  ) {
    this.tokens = capacity;
  }

  take(cost = 1): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSecond);
    this.last = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/** Begrenzung pro Schlüssel (z. B. IP-Adresse) mit automatischem Aufräumen. */
export class KeyedLimiter {
  private buckets = new Map<string, { bucket: Bucket; seen: number }>();

  constructor(
    private capacity: number,
    private perSecond: number,
  ) {
    setInterval(() => this.sweep(), 60_000).unref();
  }

  take(key: string): boolean {
    let entry = this.buckets.get(key);
    if (!entry) {
      entry = { bucket: new Bucket(this.capacity, this.perSecond), seen: Date.now() };
      this.buckets.set(key, entry);
    }
    entry.seen = Date.now();
    return entry.bucket.take();
  }

  private sweep() {
    const cutoff = Date.now() - 30 * 60_000;
    for (const [key, entry] of this.buckets) if (entry.seen < cutoff) this.buckets.delete(key);
  }
}
