import assert from 'node:assert/strict';
import test from 'node:test';
import {
  productMatchesQuery,
  productSearchScore,
  storeMatchesQuery,
  textMatchesQuery,
} from '../src/lib/search.ts';
import type { Product, VendorStore } from '../src/types.ts';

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

const riceProduct = makeProduct({
  id: 'prod-test-rice',
  title: 'Premium Long-Grain Jasmine Rice 25kg',
  category: 'Groceries & Non-Perishables',
});

const kaftan = makeProduct({
  id: 'prod-test-kaftan',
  title: 'Royal Emerald Kaftan Suit',
  category: 'Fashion & Footwear',
  description: 'Hand-embroidered formal wear for weddings and state banquets.',
});

const multicooker = makeProduct({
  id: 'prod-test-cooker',
  title: 'Kitchen Multi Cooker',
  category: 'Appliances & Utensils',
  description: 'A family appliance that also steams rice and porridge.',
});

const phone = makeProduct({
  id: 'prod-test-phone',
  title: 'Flagship Smartphone',
  category: 'Phones & Tablets',
  description: 'The best price for a dual-SIM handset.',
});

test('search does not match query text inside another word', () => {
  assert.equal(textMatchesQuery('Wholesale catering price for family kitchens', 'rice'), false);
  assert.equal(textMatchesQuery('Sliced mangoes', 'ice'), false);
  assert.equal(textMatchesQuery('Premium long-grain Jasmine Rice', 'rice'), true);
});

test('a rice search returns the rice listing and not unrelated listings', () => {
  assert.equal(productMatchesQuery(riceProduct, 'rice'), true);
  assert.equal(productMatchesQuery(kaftan, 'rice'), false);
});

test('title matches rank above description-only matches', () => {
  assert.ok(productSearchScore(riceProduct, 'rice') > productSearchScore(multicooker, 'rice'));
});

test('multi-word queries require every word', () => {
  assert.equal(productMatchesQuery(riceProduct, 'jasmine rice'), true);
  assert.equal(productMatchesQuery(riceProduct, 'jasmine smartphone'), false);
});

test('search with no matches returns nothing', () => {
  assert.equal(productMatchesQuery(riceProduct, 'zzzz-no-match'), false);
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
  const matches = [riceProduct, multicooker, phone, kaftan].filter((product) =>
    productMatchesQuery(product, 'rice'),
  );
  assert.deepEqual(
    matches.map((product) => product.id).sort(),
    ['prod-test-cooker', 'prod-test-rice'],
  );
  // Phones are never a rice result now that "price" no longer counts as a match.
  assert.equal(matches.some((product) => product.category === 'Phones & Tablets'), false);
});
