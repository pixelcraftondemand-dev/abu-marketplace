import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Vercel runs the API as plain ES modules, where a relative import must name its file
 * with the `.js` ending. The test runner here resolves `./westAfrica` anyway, so a missing
 * ending passes every other test and then crashes the live function on its first request
 * (every API call returns 500). This walks every file the API loads and checks each one.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Relative imports that run at runtime: type-only imports are erased and never load. */
function runtimeImports(source: string): string[] {
  const found: string[] = [];
  const statement = /(?:^|\n)\s*(import|export)\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(statement)) {
    const [, , typeOnly, , specifier] = match;
    if (typeOnly || !specifier.startsWith('.')) continue;
    found.push(specifier);
  }
  for (const match of source.matchAll(/(?:^|\n)\s*import\s+['"](\.[^'"]+)['"]/g)) found.push(match[1]);
  for (const match of source.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) found.push(match[1]);
  return found;
}

function sourceFor(fromFile: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(fromFile), specifier.replace(/\.js$/, ''));
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, 'index.ts')]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

test('every relative import the API loads names its .js file', () => {
  const entry = path.join(root, 'api', 'index.ts');
  const seen = new Set<string>();
  const queue = [entry];
  const problems: string[] = [];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of runtimeImports(fs.readFileSync(file, 'utf8'))) {
      const where = path.relative(root, file);
      if (!specifier.endsWith('.js') && !specifier.endsWith('.json')) {
        problems.push(`${where}: '${specifier}' needs the .js ending`);
      }
      const target = sourceFor(file, specifier);
      if (!target) problems.push(`${where}: '${specifier}' does not exist`);
      else if (/\.tsx?$/.test(target)) queue.push(target);
    }
  }
  assert.ok(seen.size > 10, `walked only ${seen.size} files: the import scan is broken`);
  assert.deepEqual(problems, []);
});
