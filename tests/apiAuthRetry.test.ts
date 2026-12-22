import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, api, setClerkTokenProvider } from '../src/services/api.ts';

/** Replaces global fetch for one test and restores it afterwards. */
async function withFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response>,
  run: () => Promise<void>,
) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    setClerkTokenProvider(null);
  }
}

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('retries a 401 once with a freshly minted Clerk token', async () => {
  const authorizations: (string | null)[] = [];
  const requestedOptions: (boolean | undefined)[] = [];
  let tokenRequests = 0;

  setClerkTokenProvider(async (options) => {
    tokenRequests += 1;
    requestedOptions.push(options?.skipCache);
    return tokenRequests === 1 ? 'stale-token' : 'fresh-token';
  });

  await withFetch(
    async (_url, init) => {
      authorizations.push(new Headers(init?.headers).get('authorization'));
      if (authorizations.length === 1) {
        return json({ success: false, error: 'Please sign in' }, 401);
      }
      return json({ success: true, data: [] }, 200);
    },
    async () => {
      const applications = await api.getMyStoreApplications();
      assert.deepEqual(applications, []);
    },
  );

  assert.deepEqual(authorizations, ['Bearer stale-token', 'Bearer fresh-token']);
  // The cached token is used first; only the retry is allowed to bypass the cache.
  assert.deepEqual(requestedOptions, [undefined, true]);
});

test('gives up after one retry when the session is really rejected', async () => {
  let fetchCalls = 0;
  let tokenRequests = 0;

  setClerkTokenProvider(async () => {
    tokenRequests += 1;
    return `token-${tokenRequests}`;
  });

  await withFetch(
    async () => {
      fetchCalls += 1;
      return json({ success: false, error: 'Admin access required' }, 403);
    },
    async () => {
      // A 403 is not a stale token, so it must not be retried at all.
      await assert.rejects(() => api.getStoreSubmissions(), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 403);
        return true;
      });
    },
  );

  assert.equal(fetchCalls, 1);
  assert.equal(tokenRequests, 1);
});

test('a rejected store logo upload retries with a fresh token instead of asking for sign-in', async () => {
  const seen: { authorization: string | null; contentType: string | null; fileName: string | null }[] = [];
  let tokenRequests = 0;

  setClerkTokenProvider(async () => {
    tokenRequests += 1;
    return tokenRequests === 1 ? 'stale-token' : 'fresh-token';
  });

  await withFetch(
    async (_url, init) => {
      const headers = new Headers(init?.headers);
      seen.push({
        authorization: headers.get('authorization'),
        contentType: headers.get('content-type'),
        fileName: headers.get('x-file-name'),
      });
      if (seen.length === 1) return json({ success: false, error: 'Please sign in to upload a store logo' }, 401);
      return json({ success: true, url: 'https://ik.imagekit.io/abu/store-logos/logo.png' }, 201);
    },
    async () => {
      const file = new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47])], 'my logo.png', { type: 'image/png' });
      assert.equal(await api.uploadStoreLogo(file), 'https://ik.imagekit.io/abu/store-logos/logo.png');
    },
  );

  assert.deepEqual(
    seen.map((request) => request.authorization),
    ['Bearer stale-token', 'Bearer fresh-token'],
  );
  // The retry must still carry the image type and original file name the server validates.
  assert.deepEqual(seen[1], {
    authorization: 'Bearer fresh-token',
    contentType: 'image/png',
    fileName: encodeURIComponent('my logo.png'),
  });
});

test('retries a dropped logo transfer once with the same file', async () => {
  const bodies: unknown[] = [];

  setClerkTokenProvider(async () => 'token');

  await withFetch(
    async (_url, init) => {
      bodies.push(init?.body);
      if (bodies.length === 1) throw new TypeError('Failed to fetch');
      return json({ success: true, url: 'https://ik.imagekit.io/abu/store-logos/logo.png' }, 201);
    },
    async () => {
      const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], 'logo.jpg', { type: 'image/jpeg' });
      assert.equal(await api.uploadStoreLogo(file), 'https://ik.imagekit.io/abu/store-logos/logo.png');
      assert.equal(bodies.length, 2);
      // The retry must resend the bytes rather than drop the logo body.
      assert.equal(bodies[1], file);
    },
  );
});

test('a second dropped transfer surfaces as an upload error, not a sign-in prompt', async () => {
  let fetchCalls = 0;

  setClerkTokenProvider(async () => 'token');

  await withFetch(
    async () => {
      fetchCalls += 1;
      throw new TypeError('Failed to fetch');
    },
    async () => {
      const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], 'logo.jpg', { type: 'image/jpeg' });
      await assert.rejects(() => api.uploadStoreLogo(file), (error: unknown) => {
        assert.ok(error instanceof TypeError);
        assert.doesNotMatch((error as Error).message, /sign in/i);
        return true;
      });
    },
  );

  assert.equal(fetchCalls, 2);
});

test('asks for a fresh token instead of failing when the session hands back none', async () => {
  let tokenRequests = 0;
  const authorizations: (string | null)[] = [];

  setClerkTokenProvider(async () => {
    tokenRequests += 1;
    return tokenRequests === 1 ? null : 'fresh-token';
  });

  await withFetch(
    async (_url, init) => {
      authorizations.push(new Headers(init?.headers).get('authorization'));
      return json({ success: true, data: [] }, 200);
    },
    async () => {
      assert.deepEqual(await api.getMyStoreApplications(), []);
    },
  );

  assert.equal(tokenRequests, 2);
  assert.deepEqual(authorizations, ['Bearer fresh-token']);
});

test('does not loop when the refreshed token is also rejected', async () => {
  let fetchCalls = 0;

  setClerkTokenProvider(async () => 'always-stale');

  await withFetch(
    async () => {
      fetchCalls += 1;
      return json({ success: false, error: 'Please sign in' }, 401);
    },
    async () => {
      await assert.rejects(() => api.getMyStoreApplications(), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 401);
        return true;
      });
    },
  );

  assert.equal(fetchCalls, 2);
});

const orderInput = {
  items: [],
  recipientName: 'Aminata',
  phone: '076123456',
  destinationId: 'freetown',
  streetAddress: '24 Campbell Street',
  paymentMethod: 'cash',
  idempotencyKey: 'checkout-1',
} as unknown as Parameters<typeof api.createOrder>[0];

test('an order waits for a slow sign-in token instead of going out without one', async () => {
  const sent: (string | null)[] = [];
  setClerkTokenProvider(() => new Promise((resolve) => setTimeout(() => resolve('slow-token'), 3500)));
  await withFetch(
    async (_url, init) => {
      sent.push(new Headers(init?.headers).get('Authorization'));
      return json({ success: true, data: { id: 'ord-1' } }, 201);
    },
    async () => {
      const order = await api.createOrder(orderInput);
      assert.equal(order.id, 'ord-1');
    },
  );
  assert.deepEqual(sent, ['Bearer slow-token']);
});

test('an order refused for an expired token is sent once more with a fresh one, same checkout key', async () => {
  const sent: { auth: string | null; key: string }[] = [];
  setClerkTokenProvider(async (options) => (options?.skipCache ? 'fresh-token' : 'stale-token'));
  await withFetch(
    async (_url, init) => {
      const auth = new Headers(init?.headers).get('Authorization');
      sent.push({ auth, key: JSON.parse(String(init?.body)).idempotencyKey });
      return auth === 'Bearer stale-token'
        ? json({ success: false, error: 'Please sign in to place an order', code: 'token-expired' }, 401)
        : json({ success: true, data: { id: 'ord-2' } }, 201);
    },
    async () => {
      assert.equal((await api.createOrder(orderInput)).id, 'ord-2');
    },
  );
  assert.deepEqual(sent, [
    { auth: 'Bearer stale-token', key: 'checkout-1' },
    { auth: 'Bearer fresh-token', key: 'checkout-1' },
  ]);
});

test('with no sign-in token at all, no order is sent and the buyer is told to try again', async () => {
  let requests = 0;
  setClerkTokenProvider(async () => null);
  await withFetch(
    async () => {
      requests += 1;
      return json({}, 500);
    },
    async () => {
      await assert.rejects(api.createOrder(orderInput), (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 401);
        assert.match(err.message, /could not confirm that you are signed in/);
        return true;
      });
    },
  );
  assert.equal(requests, 0);
});
