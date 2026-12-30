import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Live wallet balance: an open wallet page keeps one request open, and the server sends the
 * wallet again the moment money in it moves, so nobody has to refresh to see it.
 *
 * Every credit, withdrawal and DealGuard hold change writes a row to `wallet_events` (migration
 * 20261229120000_wallet_live_updates.sql). While a stream is open the server watches those rows
 * for the seller's own keys (their account id and each store or listing id they earn from):
 * through Supabase Realtime where the project has it, otherwise by checking the newest row every
 * few seconds. When a row arrives it reads the wallet again and sends it, if it changed.
 *
 * The stream also reads the wallet now and then without any row, in case one was missed, sends a
 * comment line to keep phone networks and proxies from closing an idle connection, and ends by
 * itself after a while (a hosting function cannot run for ever). The page then opens a new one.
 *
 * Format: Server-Sent Events. `event: wallet` carries the wallet as JSON; `event: bye` says the
 * server is closing the stream on purpose.
 */

export interface WalletWatcher {
  /** Name for the logs and the stream's hello. */
  readonly name: string;
  /**
   * Calls `onChange` whenever a wallet event arrives for one of these keys. Resolves with a stop
   * function once it is watching; rejects when it cannot watch (then the stream falls back).
   */
  watch(keys: string[], onChange: () => void): Promise<() => void>;
}

/** The part of an HTTP response the stream needs. Express's Response fits. */
export interface StreamTarget {
  write(chunk: string): unknown;
  end(): unknown;
  on(event: 'close', listener: () => void): unknown;
  flush?: () => void;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

export interface WalletStreamOptions<T> {
  /** Reads the wallet as the page shows it. */
  load: () => Promise<T>;
  /** Tried in order; the first that starts watching is used. None: the stream rereads on a timer. */
  watchers: WalletWatcher[];
  keys: string[];
  /** Rereads the wallet this often even with no event, in case one was missed. */
  recheckMs?: number;
  /** How often the wallet is reread when no watcher could start. */
  fallbackRecheckMs?: number;
  /** A comment line this often, so an idle connection is not dropped. */
  heartbeatMs?: number;
  /** The stream closes itself after this long; the page opens a new one. */
  maxMs?: number;
  /** Several events close together lead to one read. */
  debounceMs?: number;
  /** How long a watcher may take to start before the next one is tried. */
  watchStartMs?: number;
  /** How long the page should wait before reconnecting after a dropped stream (SSE `retry`). */
  retryMs?: number;
  timers?: Timers;
  log?: (message: string, detail?: unknown) => void;
}

export const WALLET_STREAM_DEFAULTS = {
  recheckMs: 30_000,
  fallbackRecheckMs: 6_000,
  heartbeatMs: 15_000,
  maxMs: 50_000,
  debounceMs: 250,
  watchStartMs: 5_000,
  retryMs: 3_000,
} as const;

/** What decides whether the page needs the wallet again: the same wallet gives the same string. */
export function walletFingerprint(value: unknown): string {
  return JSON.stringify(value);
}

export function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function withTimeout<T>(work: Promise<T>, ms: number, timers: Timers, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = timers.setTimeout(() => reject(new Error(`${what} did not start within ${ms} ms`)), ms);
    work.then(
      (value) => {
        timers.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        timers.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Streams one seller's wallet to `target` until the connection closes or `maxMs` passes.
 * Resolves when the stream has ended and everything it started is stopped.
 */
export async function streamWallet<T>(target: StreamTarget, options: WalletStreamOptions<T>): Promise<void> {
  const timers = options.timers ?? realTimers;
  const log = options.log ?? ((message: string, detail?: unknown) => console.warn(message, detail ?? ''));
  const recheckMs = options.recheckMs ?? WALLET_STREAM_DEFAULTS.recheckMs;
  const fallbackRecheckMs = options.fallbackRecheckMs ?? WALLET_STREAM_DEFAULTS.fallbackRecheckMs;
  const heartbeatMs = options.heartbeatMs ?? WALLET_STREAM_DEFAULTS.heartbeatMs;
  const maxMs = options.maxMs ?? WALLET_STREAM_DEFAULTS.maxMs;
  const debounceMs = options.debounceMs ?? WALLET_STREAM_DEFAULTS.debounceMs;
  const watchStartMs = options.watchStartMs ?? WALLET_STREAM_DEFAULTS.watchStartMs;
  const retryMs = options.retryMs ?? WALLET_STREAM_DEFAULTS.retryMs;

  let closed = false;
  let lastSent = '';
  let reading: Promise<void> | null = null;
  let readAgain = false;
  let debounce: unknown = null;
  const intervals: unknown[] = [];
  const timeouts: unknown[] = [];
  let stopWatching: (() => void) | null = null;
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));

  const write = (chunk: string) => {
    if (closed) return;
    try {
      target.write(chunk);
      target.flush?.();
    } catch {
      close();
    }
  };

  function close() {
    if (closed) return;
    closed = true;
    if (debounce !== null) timers.clearTimeout(debounce);
    for (const handle of intervals) timers.clearInterval(handle);
    for (const handle of timeouts) timers.clearTimeout(handle);
    try {
      stopWatching?.();
    } catch (err) {
      log('[wallet-live] could not stop watching:', err instanceof Error ? err.message : err);
    }
    stopWatching = null;
    try {
      target.end();
    } catch {
      // Already gone.
    }
    finish();
  }

  target.on('close', close);

  /** Reads the wallet and sends it if it changed. Reads never overlap; one asked for meanwhile runs after. */
  const refresh = (): Promise<void> => {
    if (closed) return Promise.resolve();
    if (reading) {
      readAgain = true;
      return reading;
    }
    reading = (async () => {
      do {
        readAgain = false;
        try {
          const wallet = await options.load();
          if (closed) return;
          const print = walletFingerprint(wallet);
          if (print !== lastSent) {
            lastSent = print;
            write(sseEvent('wallet', wallet));
          }
        } catch (err) {
          log('[wallet-live] could not read the wallet:', err instanceof Error ? err.message : err);
        }
      } while (readAgain && !closed);
    })().finally(() => {
      reading = null;
    });
    return reading;
  };

  const soon = () => {
    if (closed) return;
    if (debounce !== null) timers.clearTimeout(debounce);
    debounce = timers.setTimeout(() => {
      debounce = null;
      void refresh();
    }, debounceMs);
  };

  write(`retry: ${retryMs}\n\n`);
  await refresh();
  if (closed) return finished;

  let watching = '';
  for (const watcher of options.watchers) {
    if (closed) break;
    try {
      const stop = await withTimeout(watcher.watch(options.keys, soon), watchStartMs, timers, watcher.name);
      if (closed) {
        stop();
        break;
      }
      stopWatching = stop;
      watching = watcher.name;
      break;
    } catch (err) {
      log(`[wallet-live] ${watcher.name} could not watch:`, err instanceof Error ? err.message : err);
    }
  }
  if (closed) return finished;

  write(`: watching ${watching || 'by rereading'}\n\n`);
  // A read soon after watching starts catches anything that landed while it was starting.
  soon();
  intervals.push(timers.setInterval(() => void refresh(), watching ? recheckMs : fallbackRecheckMs));
  intervals.push(timers.setInterval(() => write(': ping\n\n'), heartbeatMs));
  timeouts.push(
    timers.setTimeout(() => {
      write(sseEvent('bye', { reconnect: true }));
      close();
    }, maxMs),
  );
  return finished;
}

// ---- Watchers ---------------------------------------------------------------------------

/** Realtime filters take plain ids only; anything else falls back to checking by reading. */
const SAFE_KEY = /^[A-Za-z0-9_.:-]{1,128}$/;
/** Supabase Realtime takes at most 100 values in an `in` filter. */
const MAX_REALTIME_KEYS = 100;

/** The `in` filter Supabase Realtime needs for these keys, or null when they do not fit one. */
export function realtimeFilter(keys: string[]): string | null {
  const unique = [...new Set(keys)];
  if (!unique.length || unique.length > MAX_REALTIME_KEYS || !unique.every((key) => SAFE_KEY.test(key))) return null;
  return `wallet_key=in.(${unique.join(',')})`;
}

/** Watches `wallet_events` through Supabase Realtime with the server's own key. */
export function supabaseRealtimeWatcher(client: () => SupabaseClient): WalletWatcher {
  return {
    name: 'realtime',
    watch(keys, onChange) {
      const filter = realtimeFilter(keys);
      if (!filter) return Promise.reject(new Error('these wallet keys do not fit a Realtime filter'));
      const supabase = client();
      const channel = supabase.channel(`wallet-${randomUUID()}`);
      return new Promise<() => void>((resolve, reject) => {
        let settled = false;
        const stop = () => {
          void supabase.removeChannel(channel).catch(() => undefined);
        };
        channel
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wallet_events', filter }, () => onChange())
          .subscribe((status: string, err?: Error) => {
            if (settled) {
              // A drop after it started: read once so nothing is missed; the timed reread carries on.
              if (status !== 'SUBSCRIBED') onChange();
              return;
            }
            if (status === 'SUBSCRIBED') {
              settled = true;
              resolve(stop);
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              settled = true;
              stop();
              reject(err ?? new Error(`Realtime said ${status}`));
            }
          });
      });
    },
  };
}

/**
 * Checks the newest `wallet_events` id for the keys every `everyMs`, and calls `onChange` when it
 * moves. Rejects at start when the table cannot be read (the migration has not run yet).
 */
export function pollingWatcher(
  latestId: (keys: string[]) => Promise<number>,
  everyMs = 3_000,
  timers: Timers = realTimers,
): WalletWatcher {
  return {
    name: 'polling',
    async watch(keys, onChange) {
      let last = await latestId(keys);
      let busy = false;
      const handle = timers.setInterval(() => {
        if (busy) return;
        busy = true;
        latestId(keys)
          .then((id) => {
            if (id !== last) {
              last = id;
              onChange();
            }
          })
          .catch(() => undefined)
          .finally(() => {
            busy = false;
          });
      }, everyMs);
      return () => timers.clearInterval(handle);
    },
  };
}

/** The newest wallet event id for these keys (0 when there is none). */
export function supabaseLatestWalletEventId(client: () => SupabaseClient) {
  return async (keys: string[]): Promise<number> => {
    const unique = [...new Set(keys)].slice(0, 500);
    if (!unique.length) return 0;
    const { data, error } = await client()
      .from('wallet_events')
      .select('id')
      .in('wallet_key', unique)
      .order('id', { ascending: false })
      .limit(1);
    if (error) throw new Error(`Could not read wallet events: ${error.message}`);
    return Number((data || [])[0]?.id) || 0;
  };
}

/** Reads ABU_WALLET_STREAM_SECONDS: how long one stream stays open (10 to 280 s, default 50). */
export function streamSecondsFromEnv(value: string | undefined): number {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return WALLET_STREAM_DEFAULTS.maxMs / 1000;
  return Math.min(280, Math.max(10, Math.round(seconds)));
}
