import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  pollingWatcher,
  realtimeFilter,
  sseEvent,
  streamSecondsFromEnv,
  streamWallet,
  type StreamTarget,
  type Timers,
  type WalletWatcher,
} from '../server/walletLive.ts';

/** Timers the test moves by hand. */
function fakeTimers() {
  let now = 0;
  let next = 1;
  const jobs = new Map<number, { at: number; fn: () => void; every: number | null }>();
  const timers: Timers = {
    setTimeout: (fn, ms) => (jobs.set(next, { at: now + ms, fn, every: null }), next++),
    clearTimeout: (h) => void jobs.delete(h as number),
    setInterval: (fn, ms) => (jobs.set(next, { at: now + ms, fn, every: ms }), next++),
    clearInterval: (h) => void jobs.delete(h as number),
  };
  async function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      const due = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, job] = due;
      now = job.at;
      if (job.every) job.at += job.every;
      else jobs.delete(id);
      job.fn();
      await settle();
    }
    now = end;
    await settle();
  }
  return { timers, advance, pending: () => jobs.size };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
};

function fakeTarget() {
  const chunks: string[] = [];
  let closeListener: (() => void) | null = null;
  let ended = false;
  const target: StreamTarget = {
    write: (chunk) => chunks.push(chunk),
    end: () => {
      ended = true;
    },
    on: (_event, listener) => {
      closeListener = listener;
    },
  };
  return {
    target,
    chunks,
    wallets: () =>
      chunks.filter((c) => c.startsWith('event: wallet')).map((c) => JSON.parse(c.split('data: ')[1]) as { availableSLE: number }),
    ended: () => ended,
    disconnect: () => closeListener?.(),
  };
}

/** A watcher the test fires by hand. */
function manualWatcher(name = 'manual') {
  let fire: (() => void) | null = null;
  let stopped = 0;
  let keys: string[] = [];
  const watcher: WalletWatcher = {
    name,
    async watch(k, onChange) {
      keys = k;
      fire = onChange;
      return () => {
        stopped += 1;
      };
    },
  };
  return { watcher, fire: () => fire?.(), stopped: () => stopped, keys: () => keys };
}

test('sends the wallet at once, then again only when money moves', async () => {
  const clock = fakeTimers();
  const out = fakeTarget();
  const live = manualWatcher();
  let balance = 100;
  const running = streamWallet(out.target, {
    load: async () => ({ availableSLE: balance }),
    watchers: [live.watcher],
    keys: ['owner-1', 'store-1'],
    timers: clock.timers,
    maxMs: 60_000,
  });
  await settle();
  assert.ok(out.chunks[0].startsWith('retry: '), 'tells the page how soon to reconnect');
  assert.deepEqual(out.wallets(), [{ availableSLE: 100 }]);
  assert.deepEqual(live.keys(), ['owner-1', 'store-1']);

  await clock.advance(1000);
  assert.equal(out.wallets().length, 1, 'no event, nothing changed: nothing sent');

  balance = 600;
  live.fire();
  await clock.advance(1000);
  assert.deepEqual(out.wallets().at(-1), { availableSLE: 600 });

  live.fire();
  await clock.advance(1000);
  assert.equal(out.wallets().length, 2, 'an event with no change sends nothing');

  out.disconnect();
  await running;
  assert.equal(live.stopped(), 1, 'stops watching when the page goes');
  assert.equal(clock.pending(), 0, 'leaves no timer behind');
});

test('several events close together lead to one read', async () => {
  const clock = fakeTimers();
  const out = fakeTarget();
  const live = manualWatcher();
  let reads = 0;
  const running = streamWallet(out.target, {
    load: async () => ({ availableSLE: ++reads }),
    watchers: [live.watcher],
    keys: ['owner-1'],
    timers: clock.timers,
    debounceMs: 250,
  });
  await settle();
  await clock.advance(300); // the read just after watching starts
  const before = reads;
  live.fire();
  live.fire();
  live.fire();
  await clock.advance(300);
  assert.equal(reads, before + 1);
  out.disconnect();
  await running;
});

test('falls back to the next watcher, then to timed rereads', async () => {
  const clock = fakeTimers();
  const out = fakeTarget();
  const broken: WalletWatcher = { name: 'realtime', watch: async () => Promise.reject(new Error('no realtime')) };
  const logs: string[] = [];
  let balance = 10;
  const running = streamWallet(out.target, {
    load: async () => ({ availableSLE: balance }),
    watchers: [broken],
    keys: ['owner-1'],
    timers: clock.timers,
    fallbackRecheckMs: 5000,
    log: (message) => logs.push(message),
  });
  await settle();
  assert.ok(out.chunks.some((c) => c.includes(': watching by rereading')));
  assert.ok(logs.some((l) => l.includes('realtime could not watch')));
  balance = 25;
  await clock.advance(5000);
  assert.deepEqual(out.wallets().at(-1), { availableSLE: 25 }, 'the timed reread still moves the balance');
  out.disconnect();
  await running;
});

test('a watcher that never starts is given up after watchStartMs', async () => {
  const clock = fakeTimers();
  const out = fakeTarget();
  const hanging: WalletWatcher = { name: 'realtime', watch: () => new Promise(() => undefined) };
  const live = manualWatcher('polling');
  const running = streamWallet(out.target, {
    load: async () => ({ availableSLE: 1 }),
    watchers: [hanging, live.watcher],
    keys: ['owner-1'],
    timers: clock.timers,
    watchStartMs: 5000,
    log: () => undefined,
  });
  await settle();
  await clock.advance(5000);
  assert.ok(out.chunks.some((c) => c.includes(': watching polling')));
  out.disconnect();
  await running;
});

test('keeps the connection busy and closes itself after maxMs', async () => {
  const clock = fakeTimers();
  const out = fakeTarget();
  const live = manualWatcher();
  const running = streamWallet(out.target, {
    load: async () => ({ availableSLE: 1 }),
    watchers: [live.watcher],
    keys: ['owner-1'],
    timers: clock.timers,
    heartbeatMs: 15_000,
    maxMs: 50_000,
  });
  await settle();
  await clock.advance(50_000);
  await running;
  assert.equal(out.chunks.filter((c) => c === ': ping\n\n').length, 3);
  assert.equal(out.chunks.at(-1), sseEvent('bye', { reconnect: true }));
  assert.ok(out.ended());
  assert.equal(live.stopped(), 1);
  assert.equal(clock.pending(), 0);
});

test('a failed read keeps the stream open and the last balance shown', async () => {
  const clock = fakeTimers();
  const out = fakeTarget();
  const live = manualWatcher();
  let fail = false;
  const running = streamWallet(out.target, {
    load: async () => {
      if (fail) throw new Error('database busy');
      return { availableSLE: 5 };
    },
    watchers: [live.watcher],
    keys: ['owner-1'],
    timers: clock.timers,
    log: () => undefined,
  });
  await settle();
  fail = true;
  live.fire();
  await clock.advance(1000);
  assert.equal(out.wallets().length, 1);
  assert.equal(out.ended(), false);
  out.disconnect();
  await running;
});

test('the polling watcher calls back only when the newest event id moves', async () => {
  const clock = fakeTimers();
  let latest = 7;
  let changes = 0;
  const stop = await pollingWatcher(async () => latest, 3000, clock.timers).watch(['owner-1'], () => changes++);
  await clock.advance(3000);
  assert.equal(changes, 0);
  latest = 9;
  await clock.advance(3000);
  assert.equal(changes, 1);
  await clock.advance(3000);
  assert.equal(changes, 1);
  stop();
  assert.equal(clock.pending(), 0);
});

test('the polling watcher refuses to start when the table cannot be read', async () => {
  await assert.rejects(
    pollingWatcher(async () => {
      throw new Error('relation "wallet_events" does not exist');
    }).watch(['owner-1'], () => undefined),
  );
});

test('Realtime filters take only plain ids, and at most 100', () => {
  assert.equal(realtimeFilter(['user_2abc', 'store-1', 'store-1']), 'wallet_key=in.(user_2abc,store-1)');
  assert.equal(realtimeFilter([]), null);
  assert.equal(realtimeFilter(['a,b']), null);
  assert.equal(realtimeFilter(['x)']), null);
  assert.equal(realtimeFilter(Array.from({ length: 101 }, (_, i) => `s${i}`)), null);
});

test('stream length setting stays within what a hosting function allows', () => {
  assert.equal(streamSecondsFromEnv(undefined), 50);
  assert.equal(streamSecondsFromEnv('abc'), 50);
  assert.equal(streamSecondsFromEnv('5'), 10);
  assert.equal(streamSecondsFromEnv('600'), 280);
  assert.equal(streamSecondsFromEnv('120'), 120);
});

test('the migration records every kind of money movement and joins Realtime', () => {
  const sql = fs.readFileSync(
    path.join(process.cwd(), 'supabase', 'migrations', '20261229120000_wallet_live_updates.sql'),
    'utf8',
  );
  assert.match(sql, /after insert on public\.seller_wallet_credits/);
  assert.match(sql, /after insert or update of status on public\.seller_withdrawals/);
  assert.match(sql, /after insert or update of escrow_status on public\.orders/);
  assert.match(sql, /alter publication supabase_realtime add table public\.wallet_events/);
  assert.match(sql, /enable row level security/);
});

test('works over a real Express response: the page gets the wallet as it changes', async () => {
  const express = (await import('express')).default;
  const live = manualWatcher();
  let balance = 40;
  const app = express();
  app.get('/stream', (_req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.flushHeaders();
    void streamWallet(res, { load: async () => ({ availableSLE: balance }), watchers: [live.watcher], keys: ['o'], debounceMs: 10 });
  });
  const server = app.listen(0);
  try {
    const { port } = server.address() as { port: number };
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/stream`, { signal: controller.signal });
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const readUntil = async (needle: string) => {
      while (!text.includes(needle)) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
    };
    await readUntil('"availableSLE":40');
    await readUntil(': watching manual');
    balance = 90;
    live.fire();
    await readUntil('"availableSLE":90');
    assert.match(text, /"availableSLE":90/);
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(live.stopped(), 1, 'closing the page stops the watcher');
  } finally {
    server.closeAllConnections?.();
    server.close();
  }
});
