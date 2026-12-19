import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { easedFade, easedStops } from '../src/lib/easedGradient.ts';
import { FPS_FLOOR, framesPerSecond } from '../src/hooks/useFpsFloor.ts';

const root = path.resolve(import.meta.dirname, '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx|ts|css)$/.test(entry.name) ? [full] : [];
  });
}

const sources = sourceFiles(path.join(root, 'src')).map((file) => ({
  file: path.relative(root, file),
  text: fs.readFileSync(file, 'utf8'),
}));

function stopAlphas(stops: string): number[] {
  return [...stops.matchAll(/\/ ([\d.]+)\)/g)].map((match) => Number(match[1]));
}

test('an eased fade starts and ends gently instead of in a straight line', () => {
  const alphas = stopAlphas(easedStops('0 37 65', 0.8));
  assert.equal(alphas.length, 9);
  assert.equal(alphas[0], 0.8);
  assert.equal(alphas[8], 0);
  // Smoothstep: the first step changes far less than a linear eighth would (0.1).
  assert.ok(0.8 - alphas[1] < 0.05, `first step ${0.8 - alphas[1]}`);
  // ...and it passes the halfway point exactly in the middle.
  assert.equal(alphas[4], 0.4);
  for (let i = 1; i < alphas.length; i += 1) assert.ok(alphas[i] <= alphas[i - 1]);
});

test('an eased fade can also rise, and spans only the stretch it is given', () => {
  const stops = easedStops('255 176 32', 0, 0.2, 10, 60);
  assert.match(stops, /^rgb\(255 176 32 \/ 0\) 10%/);
  assert.match(stops, /rgb\(255 176 32 \/ 0\.2\) 60%$/);
  assert.match(easedFade('to bottom', '0 0 0', 0.55), /^linear-gradient\(to bottom, rgb\(0 0 0 \/ 0\.55\) 0%/);
});

test('the motion floor is 24 frames a second', () => {
  assert.equal(FPS_FLOOR, 24);
  assert.equal(framesPerSecond(24, 1000), 24);
  assert.ok(framesPerSecond(20, 1000) < FPS_FLOOR);
  assert.equal(framesPerSecond(5, 0), 0);
});

test('monospaced text uses slashed zeros', () => {
  for (const { file, text } of sources) {
    for (const match of text.matchAll(/\bfont-mono\b[^"'`]*/g)) {
      assert.match(match[0], /\bslashed-zero\b/, `${file}: ${match[0]}`);
    }
  }
});

test('small text is never set in a thin weight', () => {
  for (const { file, text } of sources) {
    assert.doesNotMatch(text, /\bfont-(thin|extralight|light)\b|font-weight:\s*[123]00\b/, file);
  }
});

test('the link-preview image is 1200 × 630', () => {
  const png = fs.readFileSync(path.join(root, 'public', 'icons', 'share.png'));
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});

// Checkout is being reworked in a separate change that is not committed yet. Take it off
// this list, and run the same fixes on it, once that change lands.
const PENDING = new Set(['src/components/CheckoutModal.tsx']);
const checked = sources.filter(({ file }) => !PENDING.has(file.split(path.sep).join('/')));

test('full-height panels use svh, so phone toolbars never cover their bottom edge', () => {
  for (const { file, text } of checked.filter(({ file }) => file.endsWith('.tsx'))) {
    assert.doesNotMatch(text, /\d+d?vh\]|\b(?:min-h|max-h|h)-screen\b/, file);
  }
  // Stylesheets may give a vh value only as the fallback just before the same svh one.
  for (const { file, text } of checked.filter(({ file }) => file.endsWith('.css'))) {
    for (const match of text.matchAll(/^(\s*)([\w-]+):\s*([^;]*?)\b(\d+)vh([^;]*);\s*$/gm)) {
      const [, , property, before, amount, after] = match;
      const next = text.slice(match.index! + match[0].length).split('\n').find((line) => line.trim());
      assert.equal(next?.trim(), `${property}: ${before}${amount}svh${after};`, `${file}: ${match[0].trim()}`);
    }
  }
});

test('no element hides its keyboard focus ring', () => {
  for (const { file, text } of checked) {
    assert.doesNotMatch(text, /\boutline-none\b|outline:\s*(?:none|0)\b/, file);
  }
});

test('shadows are tinted with the surface colour, never pure black', () => {
  for (const { file, text } of checked) {
    assert.doesNotMatch(text, /shadow[^"'`\n]*rgba?\(0,\s*0,\s*0\b|\bshadow-black\b/, file);
  }
  const css = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.match(css, /:root\s*\{[^}]*--shadow-tint:\s*11 26 39;/);
  assert.match(css, /html\.dark\s*\{[^}]*--shadow-tint:\s*2 7 14;/);
  assert.match(css, /\.abu-surface-navy\s*\{[^}]*--shadow-tint:\s*0 23 42;/);
});
