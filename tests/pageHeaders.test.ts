import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};

const matches = (source: string, address: string) => new RegExp(`^${source}$`).test(address);

test('every page, not only the API, refuses to be shown inside another site', () => {
  // The pages are static files that Vercel serves without Express, so Express's own headers
  // never reach them. Without these, any site could show checkout or sign-in in a hidden frame.
  for (const address of ['/', '/checkout', '/login', '/admin', '/stores', '/index.html', '/privacy.html']) {
    const sent = vercel.headers
      .filter((entry) => matches(entry.source, address))
      .flatMap((entry) => entry.headers);
    const value = (key: string) => sent.find((header) => header.key === key)?.value ?? '';
    assert.equal(value('X-Frame-Options'), 'SAMEORIGIN', address);
    assert.equal(value('Content-Security-Policy'), "frame-ancestors 'self'", address);
    assert.equal(value('X-Content-Type-Options'), 'nosniff', address);
    assert.match(value('Referrer-Policy'), /strict-origin/, address);
  }
});

test('the rule for every page comes last, so the narrower rules above it still apply first', () => {
  assert.equal(vercel.headers.at(-1)?.source, '/(.*)');
});
