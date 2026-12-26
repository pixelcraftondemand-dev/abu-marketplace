import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Supabase records each migration by the 14-digit version at the start of its file name.
// Two files with the same version make `supabase db push` fail, which fails the production build.
test('every migration file has its own version', () => {
  const dir = path.join(process.cwd(), 'supabase', 'migrations');
  const seen = new Map<string, string>();
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.sql')).sort()) {
    const match = /^(\d{14})_/.exec(name);
    assert.ok(match, `${name} does not start with a 14-digit version`);
    const earlier = seen.get(match[1]);
    assert.equal(earlier, undefined, `${name} has the same version as ${earlier}`);
    seen.set(match[1], name);
  }
});
