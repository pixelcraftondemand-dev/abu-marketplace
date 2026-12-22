import assert from 'node:assert/strict';
import test from 'node:test';
import { cartItemKey, getProductOptions, isSoldOut, roomInCart, withAddedCartLine } from '../src/lib/productOptions.ts';
import type { Product } from '../src/types.ts';

const makeProduct = (overrides: Partial<Product>): Product => ({
  id: 'prod-test',
  title: 'Test Listing',
  category: 'Others',
  priceSLE: 100,
  originalPriceSLE: 100,
  rating: 5,
  reviewCount: 0,
  soldCount: 0,
  stockCount: 10,
  image: '/products/test.jpg',
  sellerName: 'Test Merchant',
  sellerLocation: 'Freetown',
  isVerifiedSeller: true,
  sellerRating: 5,
  description: '',
  specifications: {},
  features: [],
  ...overrides,
});

const kaftan = makeProduct({
  id: 'prod-test-kaftan',
  title: 'Royal Emerald Kaftan Suit',
  category: 'Fashion & Footwear',
  specifications: { 'Sizes Available': 'M, L, XL, XXL, Custom Fit' },
});

const phone = makeProduct({
  id: 'prod-test-phone',
  title: 'Flagship Smartphone',
  category: 'Phones & Tablets',
});

test('clothing sizes are read from the listing specifications', () => {
  const options = getProductOptions(kaftan);
  assert.ok(options);
  assert.equal(options!.label, 'Size');
  assert.deepEqual(options!.values, ['M', 'L', 'XL', 'XXL', 'Custom Fit']);
});

test('products without advertised sizes have no required option', () => {
  assert.equal(getProductOptions(phone), null);
});

test('a size range is informational, not a fake single-option picker', () => {
  const rangeProduct = {
    ...phone,
    specifications: { 'Sizes Available': 'UK/US 38 to 48 with custom hem adjustment included' },
  };
  assert.equal(getProductOptions(rangeProduct), null);
});

test('adding a second product keeps the first one in the cart', () => {
  const afterTowels = withAddedCartLine([], kaftan, 3);
  assert.equal(afterTowels.length, 1);
  assert.equal(afterTowels[0].quantity, 3);

  const both = withAddedCartLine(afterTowels, phone, 2);
  assert.equal(both.length, 2);
  assert.deepEqual(
    both.map((item) => [item.product.id, item.quantity]),
    [
      ['prod-test-kaftan', 3],
      ['prod-test-phone', 2],
    ],
  );
});

test('adding the same product again adds units to its line', () => {
  const once = withAddedCartLine([], phone, 2);
  const twice = withAddedCartLine(once, phone, 1);
  assert.equal(twice.length, 1);
  assert.equal(twice[0].quantity, 3);
});

test('different sizes of one product stay separate lines', () => {
  const medium = withAddedCartLine([], kaftan, 1, 'M');
  const both = withAddedCartLine(medium, kaftan, 1, 'L');
  assert.equal(both.length, 2);
  assert.deepEqual(both.map((item) => item.variant), ['M', 'L']);
});

test('nobody can put more in the cart than the seller has', () => {
  const lastThree = { ...kaftan, stockCount: 3 };
  const cart = withAddedCartLine([], lastThree, 2, 'M');
  assert.equal(roomInCart(cart, lastThree), 1);
  // Every size comes out of the same stock.
  const full = withAddedCartLine(cart, lastThree, 5, 'L');
  assert.deepEqual(full.map((item) => [item.variant, item.quantity]), [['M', 2], ['L', 1]]);
  assert.equal(withAddedCartLine(full, lastThree, 1, 'M'), full, 'nothing changes when there is no room');
  assert.equal(roomInCart(full, phone), 10, 'another product has its own stock');

  assert.equal(isSoldOut(lastThree), false);
  assert.equal(isSoldOut({ ...phone, stockCount: 0 }), true);
  assert.deepEqual(withAddedCartLine([], { ...phone, stockCount: 0 }, 1), []);
});

test('cart lines are kept separate per chosen size', () => {
  const medium = cartItemKey({ product: kaftan, variant: 'M' });
  const large = cartItemKey({ product: kaftan, variant: 'L' });
  const plain = cartItemKey({ product: kaftan });
  assert.notEqual(medium, large);
  assert.notEqual(medium, plain);
});
