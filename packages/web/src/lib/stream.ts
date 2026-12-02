/** EventSource.CLOSED: the browser gave up on the stream and will not reconnect by itself. */
export const EVENT_SOURCE_CLOSED = 2;
export const RECONNECT_INITIAL_MS = 2_000;
export const RECONNECT_MAX_MS = 30_000;
export const RECONNECT_FACTOR = 2;

/** The delay to use after `current` failed: doubled, up to the cap. */
export function nextBackoffMs(current: number): number {
  return Math.min(current * RECONNECT_FACTOR, RECONNECT_MAX_MS);
}

/** The part of EventSource that the stream uses. */
export interface StreamSource {
  readyState: number;
  addEventListener(type: string, listener: (event: MessageEvent) => void): void;
  close(): void;
}

export interface StreamHandlers {
  /** The stream opened (first time or after a reconnect); refetch everything here. */
  onOpen(): void;
  /** The browser is retrying by itself. */
  onReconnecting(): void;
  /** The browser closed the stream for good (for example a 401 once the session cookie is missing or revoked); a new one opens after `retryInMs`. */
  onClosed(retryInMs: number): void;
  /** Handlers for named server events. */
  messages: Record<string, (event: MessageEvent) => void>;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const browserTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Opens an event stream and keeps it open. When the browser closes it permanently, a new
 * source is created after an exponentially growing delay (reset by a successful open).
 * Returns a function that stops everything.
 */
export function openStream(
  create: () => StreamSource,
  handlers: StreamHandlers,
  timers: Timers = browserTimers,
): () => void {
  let source: StreamSource | undefined;
  let timer: unknown;
  let delay = RECONNECT_INITIAL_MS;
  let stopped = false;

  const connect = (): void => {
    const current = create();
    source = current;
    current.addEventListener("open", () => {
      delay = RECONNECT_INITIAL_MS;
      handlers.onOpen();
    });
    current.addEventListener("error", () => {
      if (stopped) return;
      if (current.readyState !== EVENT_SOURCE_CLOSED) {
        handlers.onReconnecting();
        return;
      }
      current.close();
      const wait = delay;
      delay = nextBackoffMs(delay);
      handlers.onClosed(wait);
      timer = timers.setTimeout(connect, wait);
    });
    for (const [name, listener] of Object.entries(handlers.messages)) current.addEventListener(name, listener);
  };
  connect();

  return () => {
    stopped = true;
    if (timer !== undefined) timers.clearTimeout(timer);
    source?.close();
  };
}

/** Numbers each request per key so a response older than the latest request can be dropped. */
export class RequestSequence {
  private readonly latest = new Map<string, number>();

  /** Registers a new request for `key` and returns a function telling whether it is still the newest. */
  begin(key: string): () => boolean {
    const n = (this.latest.get(key) ?? 0) + 1;
    this.latest.set(key, n);
    return () => this.latest.get(key) === n;
  }
}
