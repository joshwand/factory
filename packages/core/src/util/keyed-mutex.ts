/**
 * Serializes async work per key. Factory uses one key per project main checkout so
 * that git operations and backlog CLI edits against that checkout never overlap.
 */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<void>>();

  /** Runs `fn` after every earlier `run` for the same key has settled. */
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    this.tails.set(key, tail);
    try {
      await previous;
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }

  /** True while some work for `key` is running or queued. */
  isBusy(key: string): boolean {
    return this.tails.has(key);
  }
}

/** Process-wide mutex for project main checkouts, keyed by absolute checkout path. */
export const mainCheckoutMutex = new KeyedMutex();
