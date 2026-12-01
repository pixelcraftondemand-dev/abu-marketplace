import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRO_PLAN,
  buildDescriptionPrompt,
  buildImagePrompt,
  entitlementIsActive,
  proUntil,
} from '../server/aiTools.ts';

test('an entitlement is active only while its stamp is in the future', () => {
  const now = Date.parse('2026-12-01T12:00:00.000Z');
  assert.equal(entitlementIsActive('2027-01-01T00:00:00.000Z', now), true);
  assert.equal(entitlementIsActive('2026-11-01T00:00:00.000Z', now), false);
  assert.equal(entitlementIsActive(null, now), false);
  assert.equal(entitlementIsActive('not a date', now), false);
});

test('paying starts a plan that lasts the advertised number of days', () => {
  const from = Date.parse('2026-12-01T12:00:00.000Z');
  const until = Date.parse(proUntil(from));
  assert.equal(until - from, PRO_PLAN.days * 24 * 60 * 60 * 1000);
  assert.equal(entitlementIsActive(proUntil(from), from + 1000), true);
});

test('the description prompt carries the product, its section and the no-invention rules', () => {
  const prompt = buildDescriptionPrompt({
    title: '200W Solar Panel',
    notes: 'Comes with mounting brackets',
  });
  assert.match(prompt, /200W Solar Panel/);
  assert.match(prompt, /Category: Solar & Power/);
  assert.match(prompt, /Comes with mounting brackets/);
  assert.match(prompt, /Sierra Leone/);
  assert.match(prompt, /Never invent/);

  const bare = buildDescriptionPrompt({ title: '200W Solar Panel' });
  assert.doesNotMatch(bare, /Seller notes:/);
});

test('the description prompt files an "Others" product from its own wording', () => {
  const prompt = buildDescriptionPrompt({ title: 'Ankara Fabric Dress', category: 'Others' });
  assert.match(prompt, /Category: Fashion & Footwear/);
});

test('the image prompt asks for a clean catalogue photo with no text', () => {
  const prompt = buildImagePrompt({ title: 'Gas Cooker with Oven' });
  assert.match(prompt, /Studio product photograph of Gas Cooker with Oven/);
  assert.match(prompt, /Appliances & Utensils/);
  assert.match(prompt, /No people, no text, no logos/);
});

test('the plan has a price and perks worth showing on the paywall', () => {
  assert.ok(PRO_PLAN.priceSLE > 0);
  assert.equal(PRO_PLAN.perks.length, 2);
  assert.equal(PRO_PLAN.id, 'merchant-pro');
});
