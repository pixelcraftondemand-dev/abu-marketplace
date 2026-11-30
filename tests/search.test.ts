import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_PRODUCTS } from '../src/data/mockData.ts';
import {
  productMatchesQuery,
  productSearchScore,
  storeMatchesQuery,
  textMatchesQuery,
} from '../src/lib/search.ts';
import type { Product, VendorStore } from '../src/types.ts';

const riceProduct = INITIAL_PRODUCTS.find((product) => product.id === 'prod-grocery-jasmine-rice');
const kaftan = INITIAL_PRODUCTS.find((product) => product.id === 'prod-fashion-kaftan');
const multicooker = INITIAL_PRODUCTS.find((product) => product.id === 'prod-cooker-multi');

test('search does not match query text inside another word', () => {
  assert.equal(textMatchesQuery('Wholesale catering price for family kitchens', 'rice'), false);
  assert.equal(textMatchesQuery('Sliced mangoes', 'ice'), false);
  assert.equal(textMatchesQuery('Premium long-grain Jasmine Rice', 'rice'), true);
});

test('a rice search returns the rice listing and not unrelated listings', () => {
  assert.ok(riceProduct, 'rice fixture is in the catalog');
  assert.ok(kaftan, 'kaftan fixture is in the catalog');
  assert.equal(productMatchesQuery(riceProduct!, 'rice'), true);
  assert.equal(productMatchesQuery(kaftan!, 'rice'), false);
});

test('title matches rank above description-only matches', () => {
  assert.ok(riceProduct && multicooker);
  assert.ok(productSearchScore(riceProduct!, 'rice') > productSearchScore(multicooker!, 'rice'));
});

test('multi-word queries require every word', () => {
  assert.ok(riceProduct);
  assert.equal(productMatchesQuery(riceProduct!, 'jasmine rice'), true);
  assert.equal(productMatchesQuery(riceProduct!, 'jasmine smartphone'), false);
});

test('search with no matches returns nothing', () => {
  assert.ok(riceProduct);
  assert.equal(productMatchesQuery(riceProduct!, 'zzzz-no-match'), false);
});

test('store search uses whole words as well', () => {
  const store: VendorStore = {
    id: 'store-test',
    name: 'Kissy Electronics Mart',
    slug: 'kissy-electronics',
    tagline: 'Authorized phones',
    description: 'Wholesale and retail technology distributor.',
    locationHub: 'Kissy Industrial Depot',
    province: 'Western Area',
    streetAddress: '108 Kissy Road, Freetown',
    phone: '088 221 440',
    payoutProvider: 'afrimoney',
    payoutPhone: '088 221 440',
    isVerified: true,
    rating: 4.9,
    reviewsCount: 1,
    totalSales: 1,
    establishedYear: 2019,
    logo: '/products/flagship_smartphone_device_1791485459581.webp',
    productCount: 1,
  };
  assert.equal(storeMatchesQuery(store, 'kissy'), true);
  assert.equal(storeMatchesQuery(store, 'rice'), false);
});

test('products without a rice-related word are excluded by the catalog filter', () => {
  const matches = INITIAL_PRODUCTS.filter((product: Product) => productMatchesQuery(product, 'rice'));
  assert.ok(matches.length >= 1);
  assert.ok(matches.every((product) => product.id === 'prod-grocery-jasmine-rice' || productSearchScore(product, 'rice') > 0));
  // Phones are never a rice result now that "price" no longer counts as a match.
  assert.equal(matches.some((product) => product.category === 'Phones & Tablets'), false);
});
