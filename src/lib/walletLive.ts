/**
 * Keeps a wallet on screen up to date by itself (server: server/walletLive.ts).
 *
 * The page keeps one request open to the server's wallet stream (Server-Sent Events, read with
 * fetch so it can carry the sign-in token; EventSource cannot). Each `wallet` event is the whole
 * wallet, sent when money in it moved. The server closes a stream after a while and this opens a
 * new one. If a stream cannot be opened it reads the wallet the ordinary way now and then, and
 * keeps trying the stream with growing pauses.
 *
 * While the page is hidden (another tab, the app in the background, the phone locked) nothing is
 * kept open, to spare data and battery. Coming back reads the wallet at once and opens a stream
 * again. The Android app's web view reports going to the background the same way.
 */

export type LiveState = 'connecting' | 'live' | 'retrying' | 'paused' | 'stopped';

/** Splits a Server-Sent Events byte stream into events. Comment lines (": ...") are skipped. */
export function createSseParser(onEvent: (event: string, data: string) => void) {
  let buffer = '';
  let event = '';
  let data: string[] = [];
  const dispatch = () => {
    if (data.length) onEvent(event || 'message', data.join('\n'));
    event = '';
    data = [];
  };
  return {
    feed(chunk: string) {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.search(/\r\n|\r|\n/)) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + (buffer.startsWith('\r\n', newline) ? 2 : 1));
        if (line === '') {
          dispatch();
          continue;
        }
        if (line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') event = value;
        else if (field === 'data') data.push(value);
      }
    },
  };
}

/** How long to wait before the next stream: quickly after a normal close, longer after trouble. */
export function reconnectDelay(failures: number, streamLastedMs: number): number {
  if (failures === 0 && streamLastedMs >= 10_000) return 500;
  return Math.min(30_000, 2_000 * 2 ** Math.min(failures, 4));
}

export interface LiveEnv {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
  /** Whether the page can be seen now. */
  visible(): boolean;
  /** Calls back when the page is shown or hidden, or the device comes back online. Returns an undo. */
  onWake(listener: () => void): () => void;
}

export function browserEnv(): LiveEnv {
  const hasDocument = typeof document !== 'undefined';
  return {
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
    now: () => Date.now(),
    visible: () => !hasDocument || document.visibilityState !== 'hidden',
    onWake(listener) {
      if (!hasDocument) return () => undefined;
      document.addEventListener('visibilitychange', listener);
      window.addEventListener('online', listener);
      window.addEventListener('focus', listener);
      return () => {
        document.removeEventListener('visibilitychange', listener);
        window.removeEventListener('online', listener);
        window.removeEventListener('focus', listener);
      };
    },
  };
}

export interface LiveFeedOptions<T> {
  /** Opens the stream; the signal aborts it. */
  open: (signal: AbortSignal) => Promise<Response>;
  /** Reads the wallet the ordinary way. */
  read: () => Promise<T>;
  onData: (value: T) => void;
  onState?: (state: LiveState) => void;
  /** How often the ordinary read runs while no stream is open. */
  readEveryMs?: number;
  env?: LiveEnv;
}

export interface LiveFeed {
  stop(): void;
  /** Reads the wallet now (after the seller did something), without waiting for the stream. */
  refresh(): Promise<void>;
}

/** Starts keeping a value live. Call `stop` when the screen goes away. */
export function startLiveFeed<T>(options: LiveFeedOptions<T>): LiveFeed {
  const env = options.env ?? browserEnv();
  const readEveryMs = options.readEveryMs ?? 20_000;
  let stopped = false;
  let state: LiveState | null = null;
  let controller: AbortController | null = null;
  let retryTimer: unknown = null;
  let readTimer: unknown = null;
  let failures = 0;
  /** Set while a stream is open (or opening); each stream checks it is still the current one. */

  const setState = (next: LiveState) => {
    if (next === state) return;
    state = next;
    options.onState?.(next);
  };

  const read = async () => {
    if (stopped) return;
    try {
      const value = await options.read();
      if (!stopped) options.onData(value);
    } catch {
      // The next read or stream will try again; the screen keeps what it has.
    }
  };

  /** While no stream is open, reads now and then so the screen still moves. */
  const scheduleRead = () => {
    if (readTimer !== null || stopped) return;
    readTimer = env.setTimeout(() => {
      readTimer = null;
      if (stopped || controller || !env.visible()) return;
      void read().then(scheduleRead);
    }, readEveryMs);
  };

  const clearTimers = () => {
    if (retryTimer !== null) env.clearTimeout(retryTimer);
    if (readTimer !== null) env.clearTimeout(readTimer);
    retryTimer = null;
    readTimer = null;
  };

  const later = (ms: number) => {
    if (stopped) return;
    if (retryTimer !== null) env.clearTimeout(retryTimer);
    retryTimer = env.setTimeout(() => {
      retryTimer = null;
      void connect();
    }, ms);
  };

  async function connect(): Promise<void> {
    if (stopped || controller) return;
    if (!env.visible()) {
      setState('paused');
      return;
    }
    setState(failures ? 'retrying' : 'connecting');
    const started = env.now();
    const abort = new AbortController();
    controller = abort;
    let gotData = false;
    let gone = false;
    try {
      const res = await options.open(abort.signal);
      if (res.status === 401 || res.status === 403) {
        // Not signed in, or no wallet: nothing to keep live.
        if (controller === abort) controller = null;
        setState('stopped');
        return;
      }
      if (!res.ok || !res.body || !(res.headers.get('content-type') || '').includes('text/event-stream')) {
        throw new Error(`wallet stream answered ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const parser = createSseParser((event, data) => {
        if (event === 'bye') {
          gone = true;
          return;
        }
        if (event !== 'wallet') return;
        try {
          const value = JSON.parse(data) as T;
          gotData = true;
          failures = 0;
          setState('live');
          if (readTimer !== null) {
            env.clearTimeout(readTimer);
            readTimer = null;
          }
          options.onData(value);
        } catch {
          // A broken event: skip it.
        }
      });
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.feed(decoder.decode(value, { stream: true }));
        if (stopped || abort.signal.aborted) break;
      }
    } catch {
      // Dropped or refused: handled below.
    }
    if (controller === abort) controller = null;
    if (stopped || abort.signal.aborted) return;
    const lasted = env.now() - started;
    const normalClose = gone || (gotData && lasted >= 10_000);
    failures = normalClose ? 0 : failures + 1;
    if (!env.visible()) {
      setState('paused');
      return;
    }
    if (!normalClose) {
      setState('retrying');
      void read();
      scheduleRead();
    }
    later(reconnectDelay(failures, normalClose ? Math.max(lasted, 10_000) : lasted));
  }

  const onWake = () => {
    if (stopped) return;
    if (!env.visible()) {
      controller?.abort();
      controller = null;
      clearTimers();
      setState('paused');
      return;
    }
    if (controller) return;
    clearTimers();
    void read();
    failures = 0;
    void connect();
  };
  const undoWake = env.onWake(onWake);

  void connect();

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      undoWake();
      clearTimers();
      controller?.abort();
      controller = null;
      setState('stopped');
    },
    refresh: read,
  };
}
