import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { trackingNumber } from '../server/orders.ts';
import { rateLimit } from '../server/security.ts';

test('tracking numbers are long, unambiguous and pass the lookup format check', () => {
  const lookupFormat = /^ABU-[A-Z0-9-]{4,24}$/;
  const shape = /^ABU-SL-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i += 1) {
    const code = trackingNumber();
    assert.match(code, shape);
    assert.match(code, lookupFormat);
    seen.add(code);
  }
  // 2,000 draws from ~850 billion codes should never repeat.
  assert.equal(seen.size, 2000);
});

function fakeExchange(path: string, ip: string) {
  const req = { originalUrl: path, headers: {}, ip, socket: { remoteAddress: ip } } as unknown as Request;
  const res = {
    statusCode: 200,
    setHeader() {},
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response & { statusCode: number };
  return { req, res };
}

test('a route-scoped limit counts guesses across different codes', () => {
  const ip = '203.0.113.77';
  let allowed = 0;
  for (let i = 0; i < 10; i += 1) {
    const { req, res } = fakeExchange(`/api/orders/ABU-SL-GUESS-${i}`, ip);
    if (rateLimit(req, res, 'lookup-test', 5, 60_000, 'route')) allowed += 1;
  }
  assert.equal(allowed, 5);
});

test('a path-scoped limit still counts each path on its own', () => {
  const ip = '203.0.113.78';
  let allowed = 0;
  for (let i = 0; i < 10; i += 1) {
    const { req, res } = fakeExchange(`/api/things/${i}`, ip);
    if (rateLimit(req, res, 'path-test', 1, 60_000)) allowed += 1;
  }
  assert.equal(allowed, 10);
});
