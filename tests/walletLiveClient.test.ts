import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSseParser, reconnectDelay, startLiveFeed, type LiveEnv, type LiveState } from '../src/lib/walletLive.ts';

test('the parser splits events, joins data lines and skips comments', () => {
  const seen: Array<[string, string]> = [];
  const parser = createSseParser((event, data) => seen.push([event, data]));
  parser.feed('retry: 3000\n\n: watching realtime\n\nevent: wal');
  parser.feed('let\ndata: {"availableSLE":5}\n\n');
  parser.feed('event: bye\r\ndata: {}\r\n\r\ndata: a\ndata: b\n\n');
  assert.deepEqual(seen, [
    ['wallet', '{"availableSLE":5}'],
    ['bye', '{}'],
    ['message', 'a\nb'],
  ]);
});

test('reconnects quickly after a normal close and backs off after trouble', () => {
  assert.equal(reconnectDelay(0, 50_000), 500);
  assert.equal(reconnectDelay(1, 200), 4000);
  assert.equal(reconnectDelay(3, 200), 16_000);
  assert.equal(reconnectDelay(9, 200), 30_000);
});

/** A page the test can hide and show, with timers it runs by hand. */
function fakeEnv() {
  let now = 0;
  let next = 1;
  let shown = true;
  const wake = new Set<() => void>();
  const jobs = new Map<number, { at: number; fn: () => void }>();
  const env: LiveEnv = {
    setTimeout: (fn, ms) => (jobs.set(next, { at: now + ms, fn }), next++),
    clearTimeout: (h) => void jobs.delete(h as number),
    now: () => now,
    visible: () => shown,
    onWake: (listener) => (wake.add(listener), () => wake.delete(listener)),
  };
  return {
    env,
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        jobs.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await settle();
      }
      now = end;
      await settle();
    },
    setShown(value: boolean) {
      shown = value;
      for (const listener of [...wake]) listener();
    },
    listeners: () => wake.size,
    pending: () => jobs.size,
  };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** A stream response the test writes into. */
function streamResponse() {
  let push!: (text: string) => void;
  let close!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      push = (text) => controller.enqueue(encoder.encode(text));
      close = () => controller.close();
    },
  });
  const response = new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  return { response, push: (text: string) => push(text), close: () => close() };
}

test('shows each wallet the stream sends, and opens a new stream when the server says bye', async () => {
  const page = fakeEnv();
  const streams: ReturnType<typeof streamResponse>[] = [];
  const values: number[] = [];
  const states: LiveState[] = [];
  const feed = startLiveFeed<{ availableSLE: number }>({
    open: async () => {
      const s = streamResponse();
      streams.push(s);
      return s.response;
    },
    read: async () => ({ availableSLE: -1 }),
    onData: (v) => values.push(v.availableSLE),
    onState: (s) => states.push(s),
    env: page.env,
  });
  await settle();
  streams[0].push('event: wallet\ndata: {"availableSLE":100}\n\n');
  await settle();
  streams[0].push('event: wallet\ndata: {"availableSLE":650}\n\n');
  await settle();
  assert.deepEqual(values, [100, 650]);
  assert.ok(states.includes('live'));

  streams[0].push('event: bye\ndata: {}\n\n');
  streams[0].close();
  await settle();
  await page.advance(500);
  assert.equal(streams.length, 2, 'a new stream after the server closed the old one');
  assert.ok(!values.includes(-1), 'no plain read was needed');

  feed.stop();
  await settle();
  assert.equal(page.listeners(), 0);
  assert.equal(page.pending(), 0);
  assert.equal(states.at(-1), 'stopped');
});

test('when the stream cannot open it reads the wallet and tries again later', async () => {
  const page = fakeEnv();
  let opens = 0;
  let reads = 0;
  const values: number[] = [];
  const feed = startLiveFeed<{ availableSLE: number }>({
    open: async () => {
      opens += 1;
      return new Response('Bad gateway', { status: 502 });
    },
    read: async () => ({ availableSLE: ++reads }),
    onData: (v) => values.push(v.availableSLE),
    readEveryMs: 20_000,
    env: page.env,
  });
  await settle();
  assert.equal(opens, 1);
  assert.equal(reads, 1, 'reads at once so the screen is current');
  await page.advance(4000);
  assert.equal(opens, 2, 'tries the stream again after a pause');
  feed.stop();
});

test('nothing stays open while the page is hidden; coming back reads and reconnects', async () => {
  const page = fakeEnv();
  const streams: ReturnType<typeof streamResponse>[] = [];
  let reads = 0;
  const states: LiveState[] = [];
  const feed = startLiveFeed<{ availableSLE: number }>({
    open: async (signal) => {
      const s = streamResponse();
      signal.addEventListener('abort', () => s.close());
      streams.push(s);
      return s.response;
    },
    read: async () => ({ availableSLE: ++reads }),
    onData: () => undefined,
    onState: (s) => states.push(s),
    env: page.env,
  });
  await settle();
  assert.equal(streams.length, 1);
  page.setShown(false);
  await settle();
  assert.equal(states.at(-1), 'paused');
  await page.advance(60_000);
  assert.equal(streams.length, 1, 'no new stream while hidden');
  assert.equal(reads, 0);

  page.setShown(true);
  await settle();
  assert.equal(reads, 1, 'reads the wallet at once on return');
  assert.equal(streams.length, 2, 'and opens a stream again');
  feed.stop();
});

test('a signed-out answer stops trying', async () => {
  const page = fakeEnv();
  let opens = 0;
  const states: LiveState[] = [];
  const feed = startLiveFeed({
    open: async () => {
      opens += 1;
      return new Response('{}', { status: 401 });
    },
    read: async () => ({}),
    onData: () => undefined,
    onState: (s) => states.push(s),
    env: page.env,
  });
  await settle();
  await page.advance(120_000);
  assert.equal(opens, 1);
  assert.equal(states.at(-1), 'stopped');
  feed.stop();
});
