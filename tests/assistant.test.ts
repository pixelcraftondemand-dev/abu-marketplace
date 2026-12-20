import assert from 'node:assert/strict';
import test from 'node:test';
import { assistantIntent, paymentSentence, pickArtisans, pickProducts, resultsBrief } from '../server/assistant.ts';
import { rankProducts } from '../src/lib/search.ts';
import type { BlueCollarService, Product } from '../src/types.ts';

const product = (id: string, title: string, category = 'Solar & Power'): Product =>
  ({ id, title, category, priceSLE: 100, image: '', description: '', merchantName: 'Shop', tags: [] }) as unknown as Product;
const catalog = [product('lamp', 'Solar lantern lamp'), product('rice', 'Jasmine rice 25kg', 'Groceries'), product('tv', 'Smart TV 43 inch', 'Electronics')];

test('a shopping sentence keeps only the words worth searching', () => {
  assert.deepEqual(assistantIntent('I need a solar lamp for my shop').terms, ['solar', 'lamp']);
  assert.deepEqual(assistantIntent('How can I pay?').terms, []);
  assert.equal(assistantIntent('Where is my order?').wantsOrders, true);
  assert.equal(assistantIntent('I want to hire a plumber').wantsArtisans, true);
});

test('products are found even when not every word matches', () => {
  assert.deepEqual(pickProducts(catalog, ['solar', 'lamp'], rankProducts).map((p) => p.id), ['lamp']);
  assert.deepEqual(pickProducts(catalog, ['lamp', 'shopfront'], rankProducts).map((p) => p.id), ['lamp']);
  assert.deepEqual(pickProducts(catalog, ['zebra'], rankProducts), []);
  assert.deepEqual(pickProducts(catalog, [], rankProducts), []);
});

test('artisans are matched by trade, or all shown when nothing matches', () => {
  const s = (id: string, title: string, tradeCategory: string) =>
    ({ id, title, tradeCategory, locationHub: 'Freetown', coverageAreas: [] }) as unknown as BlueCollarService;
  const list = [s('a', 'Master electrician', 'Electrical'), s('b', 'Plumbing repairs', 'Plumbing')];
  assert.deepEqual(pickArtisans(list, 'I need a plumber').map((x) => x.id), ['b']);
  assert.equal(pickArtisans(list, 'hire an artisan').length, 2);
});

test('the payment answer only names methods that are switched on', () => {
  assert.match(paymentSentence([]), /cash when your order arrives/);
  assert.doesNotMatch(paymentSentence([]), /Orange/);
  assert.match(paymentSentence(['anbarr', 'orange', 'afrimoney']), /Orange Money or Afrimoney/);
});

test('the AI is told not to invent products when nothing matched', () => {
  const brief = resultsBrief({ products: [], artisans: [], orders: [], searched: true, signedIn: false, wantsOrders: false });
  assert.match(brief, /Never invent products/);
});
