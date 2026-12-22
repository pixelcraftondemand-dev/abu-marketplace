import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

/**
 * A part loaded with plain React.lazy clears the whole page when its file does not arrive.
 * lazyNamed (src/components/Deferred.tsx) keeps the page and offers another try instead.
 */
test('every part that loads on demand goes through lazyNamed', () => {
  const files = (fs.readdirSync('src', { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file));
  const plain = files.filter((file) =>
    path.basename(file) !== 'Deferred.tsx' && /\blazy\(|React\.lazy\b/.test(fs.readFileSync(path.join('src', file), 'utf8')),
  );
  assert.deepEqual(plain, []);
});
