import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_PRODUCTS } from '../src/data/mockData.ts';
import { cartItemKey, getProductOptions } from '../src/lib/productOptions.ts';

const kaftan = INITIAL_PRODUCTS.find((product) => product.id === 'prod-fashion-kaftan');
const phone = INITIAL_PRODUCTS.find((product) => product.id === 'prod-phone-spark');

test('clothing sizes are read from the listing specifications', () => {
  assert.ok(kaftan);
  const options = getProductOptions(kaftan!);
  assert.ok(options);
  assert.equal(options!.label, 'Size');
  assert.deepEqual(options!.values, ['M', 'L', 'XL', 'XXL', 'Custom Fit']);
});

test('products without advertised sizes have no required option', () => {
  assert.ok(phone);
  assert.equal(getProductOptions(phone!), null);
});

test('a size range is informational, not a fake single-option picker', () => {
  const rangeProduct = {
    ...(phone!),
    specifications: { 'Sizes Available': 'UK/US 38 to 48 with custom hem adjustment included' },
  };
  assert.equal(getProductOptions(rangeProduct), null);
});

test('cart lines are kept separate per chosen size', () => {
  assert.ok(kaftan);
  const medium = cartItemKey({ product: kaftan!, variant: 'M' });
  const large = cartItemKey({ product: kaftan!, variant: 'L' });
  const plain = cartItemKey({ product: kaftan! });
  assert.notEqual(medium, large);
  assert.notEqual(medium, plain);
});
