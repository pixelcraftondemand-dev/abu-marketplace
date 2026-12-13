import assert from 'node:assert/strict';
import test from 'node:test';
import {
  productMatchesQuery,
  productSearchScore,
  rankProducts,
  rankServices,
  storeMatchesQuery,
  suggestQuery,
  textMatchesQuery,
} from '../src/lib/search.ts';
import type { BlueCollarService, Product, VendorStore } from '../src/types.ts';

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

test('accents and capitals do not matter', () => {
  const telephone = makeProduct({ id: 'prod-fr-phone', title: 'Téléphone portable Tecno', category: 'Phones & Tablets' });
  assert.equal(productMatchesQuery(telephone, 'telephone'), true);
  assert.equal(productMatchesQuery(telephone, 'TÉLÉPHONE'), true);
  assert.equal(textMatchesQuery("Abidjan, Côte d'Ivoire", 'cote divoire'), true);
});

test('plurals find singular listings and the other way round', () => {
  assert.equal(productMatchesQuery(phone, 'smartphones'), true);
  const battery = makeProduct({ id: 'prod-battery', title: 'Deep-cycle Solar Battery 200Ah' });
  assert.equal(productMatchesQuery(battery, 'batteries'), true);
  const shoes = makeProduct({ id: 'prod-shoes', title: 'Leather Shoes' });
  assert.equal(productMatchesQuery(shoes, 'shoe'), true);
});

test('one slip in a longer word is forgiven, but short words must be right', () => {
  const samsung = makeProduct({ id: 'prod-samsung', title: 'Samsung Galaxy A15' });
  assert.equal(productMatchesQuery(samsung, 'samsng'), true);
  assert.equal(productMatchesQuery(samsung, 'smasung'), true);
  const tv = makeProduct({ id: 'prod-tv', title: 'Smart Television 43 inch' });
  assert.equal(productMatchesQuery(tv, 'televison'), true);
  assert.equal(productMatchesQuery(tv, 'telev'), true);
  // "rice" and "price" are one letter apart; a four-letter word gets no typo allowance.
  assert.equal(productMatchesQuery(phone, 'rice'), false);
  assert.equal(productMatchesQuery(riceProduct, 'nice'), false);
});

test('English, French and Portuguese words for the same thing find each other', () => {
  assert.equal(productMatchesQuery(riceProduct, 'riz'), true);
  assert.equal(productMatchesQuery(riceProduct, 'arroz'), true);
  const fridge = makeProduct({ id: 'prod-fridge', title: 'Double Door Fridge 300L' });
  assert.equal(productMatchesQuery(fridge, 'frigo'), true);
  assert.equal(productMatchesQuery(fridge, 'réfrigérateur'), true);
  const lpg = makeProduct({ id: 'prod-lpg', title: '12 kg LPG cylinder' });
  assert.equal(productMatchesQuery(lpg, 'gaz'), true);
  assert.equal(productMatchesQuery(lpg, 'cooking gas'), false, 'every word still has to match');
  assert.equal(productMatchesQuery(lpg, 'gas'), true);
});

test('a general word finds the specific kind, but not the reverse', () => {
  const iphone = makeProduct({ id: 'prod-iphone', title: 'iPhone 13 Pro 128GB' });
  assert.equal(productMatchesQuery(iphone, 'phone'), true);
  assert.equal(productMatchesQuery(phone, 'iphone'), false);
});

test('exact matches rank above synonym and typo matches', () => {
  const rice = makeProduct({ id: 'a', title: 'Rice 25kg' });
  const riz = makeProduct({ id: 'b', title: 'Riz parfumé 25kg' });
  assert.deepEqual(
    rankProducts([riz, rice], 'rice').map((product) => product.id),
    ['a', 'b'],
  );
  const samsung = makeProduct({ id: 'c', title: 'Samsung Galaxy' });
  const samsungCase = makeProduct({ id: 'd', title: 'Phone case', description: 'Fits samsung handsets' });
  assert.deepEqual(rankProducts([samsungCase, samsung], 'samsung').map((p) => p.id), ['c', 'd']);
});

test('rankProducts drops non-matches and keeps catalog order for equal scores', () => {
  const first = makeProduct({ id: 'first', title: 'Solar Panel 200W' });
  const second = makeProduct({ id: 'second', title: 'Solar Panel 300W' });
  assert.deepEqual(rankProducts([first, kaftan, second], 'solar panel').map((p) => p.id), ['first', 'second']);
  assert.equal(rankProducts([first, kaftan], '').length, 2, 'no query keeps every product');
});

test('a search with no results offers the closest catalog spelling', () => {
  const titles = ['Samsung Galaxy A15', 'Premium Jasmine Rice', 'Solar Inverter 3kVA'];
  assert.equal(suggestQuery('invrtr', titles), 'inverter');
  assert.equal(suggestQuery('invertor', titles), null, 'search already forgives this slip');
  assert.equal(suggestQuery('jasmin rcie', titles), 'jasmin rice', 'only the word that finds nothing changes');
  assert.equal(suggestQuery('rice', titles), null, 'nothing to correct');
  assert.equal(suggestQuery('xylophone', titles), null, 'nothing close enough');
});

test('services are searched by trade, skill and area', () => {
  const service = {
    id: 'srv-1',
    title: 'Inverter & Solar Repairs',
    tradeCategory: 'Solar & Inverter Technician',
    providerName: 'Mohamed Kamara',
    phone: '076000000',
    payoutProvider: 'orange_money',
    experienceYears: 6,
    locationHub: 'Bo',
    province: 'Southern Province',
    coverageAreas: ['Bo Town', 'Kenema'],
    calloutFeeSLE: 150,
    pricingModel: 'flat_callout',
    rating: 4.8,
    completedJobs: 40,
    isAvailableNow: true,
    avatar: '/a.png',
    description: 'Fixes inverters and batteries.',
    skills: ['Battery banks', 'Wiring'],
  } as unknown as BlueCollarService;
  assert.equal(rankServices([service], 'kenema').length, 1);
  assert.equal(rankServices([service], 'technicien solaire').length, 1);
  assert.equal(rankServices([service], 'plumber').length, 0);
});
