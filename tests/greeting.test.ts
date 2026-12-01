import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGreeting, daypartFor, firstName } from '../src/lib/greeting.ts';

test('the day is split into the three greetings shoppers expect', () => {
  assert.equal(daypartFor(5), 'morning');
  assert.equal(daypartFor(11), 'morning');
  assert.equal(daypartFor(12), 'afternoon');
  assert.equal(daypartFor(16), 'afternoon');
  assert.equal(daypartFor(17), 'evening');
  assert.equal(daypartFor(23), 'evening');
  // Small hours and odd input still resolve to something warm.
  assert.equal(daypartFor(2), 'evening');
  assert.equal(daypartFor(Number.NaN), 'afternoon');
  assert.equal(daypartFor(36), 'afternoon');
});

test('a signed-in shopper is greeted by their first name only', () => {
  const greeting = buildGreeting({ hour: 9, name: '  Fatmata Bangura ', seed: 1 });
  assert.equal(greeting.salutation, 'Good morning, Fatmata');
  assert.equal(greeting.daypart, 'morning');
  assert.equal(firstName('Mohamed Kamara'), 'Mohamed');
  assert.equal(firstName(''), '');
  assert.equal(firstName(null), '');
});

test('an email-handle name is capitalised and placeholders are not used', () => {
  assert.equal(firstName('fouad'), 'Fouad');
  assert.equal(firstName('FATMATA Bangura'), 'FATMATA');
  assert.equal(firstName('Shopper'), '');
  assert.equal(firstName('  guest '), '');
  assert.equal(buildGreeting({ hour: 8, name: 'Guest', seed: 0 }).salutation, 'Good morning');
});

test('signed-out visitors still get a greeting, just without a name', () => {
  assert.equal(buildGreeting({ hour: 20, name: null, seed: 0 }).salutation, 'Good evening');
});

test('a first visit introduces the marketplace; a returning visit feels like being missed', () => {
  const first = buildGreeting({ hour: 14, seed: 3, returning: false });
  assert.equal(first.firstVisit, true);
  assert.match(first.message, /Welcome to ABU Marketplace/);

  const back = buildGreeting({ hour: 14, seed: 3, returning: true });
  assert.equal(back.firstVisit, false);
  assert.doesNotMatch(back.message, /Welcome to ABU Marketplace/);
});

test('the same day shows the same line, and the line rotates between days', () => {
  const a = buildGreeting({ hour: 10, seed: 100, returning: true });
  const b = buildGreeting({ hour: 10, seed: 100, returning: true });
  assert.equal(a.message, b.message);

  const messages = new Set([0, 1, 2, 3, 4, 5].map((seed) => buildGreeting({ hour: 10, seed }).message));
  assert.ok(messages.size > 1, 'the greeting should change from day to day');
});

test('a negative seed is handled without falling off the list', () => {
  const greeting = buildGreeting({ hour: 10, seed: -1 });
  assert.ok(greeting.message.length > 20);
});
