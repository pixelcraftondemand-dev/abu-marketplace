import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  COUNTRIES,
  LAUNCHED_COUNTRIES,
  countryDestinationId,
  countryInfo,
  isLaunched,
  sellerDeliveryDestinations,
  toLaunchedCountries,
  type CountryCode,
} from '../src/lib/westAfrica.ts';
import {
  DEFAULT_MARKET,
  MarketProvider,
  arrivalFor,
  inMarket,
  marketForLocation,
  savedDestination,
} from '../src/lib/market.tsx';
import { SIERRA_LEONE_LOCATIONS } from '../src/data/mockData.ts';
import { LocationPickerModal } from '../src/components/LocationPickerModal.tsx';
import { ComingSoonPage } from '../src/components/ComingSoonPage.tsx';
import { visitorLocale } from '../server/locale.ts';
import { referenceSnapshot } from '../server/fxRates.ts';
import { OrderRequestError, placeOrder } from '../server/orders.ts';
import type { LocationNode, Product, VendorStore } from '../src/types.ts';

/**
 * ABU launches in Sierra Leone first. A visitor from a country it has not launched in
 * stays in the Sierra Leone shop after a coming-soon page; a launched country is its own
 * market, with only its own sellers. The visitor's country comes from the hosting
 * platform's header, faked here as Vercel would send it.
 */

const rates = async () => referenceSnapshot();

/** What a first page load does for a visitor whose connection says `header`. */
async function arrive(
  header: string | undefined,
  options: { launched?: CountryCode[]; seen?: CountryCode | null; savedId?: string | null } = {},
) {
  const locale = await visitorLocale(header ? { 'x-vercel-ip-country': header } : {}, rates);
  const launched = options.launched ?? toLaunchedCountries(locale.launched);
  const arrival = arrivalFor({
    savedId: options.savedId ?? null,
    visitorCountry: locale.country,
    launched,
    comingSoonSeen: options.seen ?? null,
  });
  // The shop starts in Sierra Leone (Freetown) and moves only when the arrival says so.
  const location = arrival.location ?? SIERRA_LEONE_LOCATIONS[0];
  const market = marketForLocation(location, { ...DEFAULT_MARKET, launched });
  return { locale, arrival, market };
}

const product = (id: string, country?: CountryCode): Product => ({
  id,
  title: `Item ${id}`,
  category: 'Others',
  priceSLE: 100,
  originalPriceSLE: 100,
  rating: 0,
  reviewCount: 0,
  soldCount: 0,
  stockCount: 5,
  image: '',
  sellerName: 'Seller',
  sellerLocation: 'Somewhere',
  isVerifiedSeller: true,
  sellerRating: 0,
  description: '',
  specifications: {},
  features: [],
  ...(country ? { country, currency: countryInfo(country).currency } : {}),
});

const store = (id: string, country?: CountryCode) => ({ id, name: `Store ${id}`, ...(country ? { country } : {}) }) as VendorStore;

// Older listings and stores carry no country: they are Sierra Leone's.
const catalog = [product('freetown-rice'), product('accra-kente', 'GH'), product('conakry-phone', 'GN'), product('bo-solar', 'SL')];
const stores = [store('freetown-store'), store('accra-store', 'GH'), store('conakry-store', 'GN')];

test('ABU has launched in Sierra Leone only; the other 15 countries are switched off', () => {
  assert.deepEqual(LAUNCHED_COUNTRIES, ['SL']);
  assert.deepEqual(
    COUNTRIES.filter((country) => !country.launched).map((country) => country.code).length,
    15,
  );
  assert.equal(isLaunched('SL'), true);
  assert.equal(isLaunched('GH'), false);
  assert.equal(isLaunched('GH', ['SL', 'GH']), true);
});

test('the launched list the server sends always keeps Sierra Leone and drops unknown codes', () => {
  assert.deepEqual(toLaunchedCountries(undefined), ['SL']);
  assert.deepEqual(toLaunchedCountries('GH'), ['SL']);
  assert.deepEqual(toLaunchedCountries([]), ['SL']);
  assert.deepEqual(toLaunchedCountries(['gh', 'XX', 'NG']), ['SL', 'GH', 'NG']);
});

test('/api/locale reads the visitor country header and sends the launch switches', async () => {
  const ghana = await visitorLocale({ 'x-vercel-ip-country': 'GH' }, rates);
  assert.equal(ghana.country, 'GH');
  assert.deepEqual(ghana.launched, COUNTRIES.filter((country) => country.launched).map((country) => country.code));
  assert.equal(ghana.ratesSource, 'reference');
  assert.equal((await visitorLocale({ 'x-vercel-ip-country': ['gn'] }, rates)).country, 'GN');
  assert.equal((await visitorLocale({ 'x-vercel-ip-country': 'GB' }, rates)).country, null);
  assert.equal((await visitorLocale({}, rates)).country, null);
});

test('a visitor from Ghana or Guinea stays in the Sierra Leone shop and sees the coming-soon page', async () => {
  for (const [country, language] of [['GH', 'en'], ['GN', 'fr']] as const) {
    const { arrival, market } = await arrive(country);
    assert.equal(arrival.comingSoon, country, `${country}: coming soon`);
    assert.equal(arrival.location, null, `${country}: no market of its own`);
    assert.equal(arrival.detectArea, false, `${country}: no position asked for a Sierra Leone area`);
    assert.equal(market.country, 'SL');
    assert.equal(market.currency, 'SLE');
    // The page is written in their country's language (unless they chose one).
    assert.equal(arrival.languageCountry && countryInfo(arrival.languageCountry).language, language);
    // And the shop behind it is Sierra Leone's, not an empty Ghana or Guinea market.
    assert.deepEqual(inMarket(catalog, market.country).map((item) => item.id), ['freetown-rice', 'bo-solar']);
    assert.deepEqual(inMarket(stores, market.country).map((item) => item.id), ['freetown-store']);
  }
});

test('the coming-soon page shows once, and a market saved before the switch is not used', async () => {
  const again = await arrive('GH', { seen: 'GH' });
  assert.equal(again.arrival.comingSoon, null);
  assert.equal(again.market.country, 'SL');

  // A Ghana market remembered from an earlier visit is ignored while Ghana is off.
  assert.equal(savedDestination(countryDestinationId('GH')), undefined);
  const saved = await arrive('GH', { savedId: countryDestinationId('GH') });
  assert.equal(saved.arrival.comingSoon, 'GH');
  assert.equal(saved.market.country, 'SL');

  // A Sierra Leone delivery area the visitor chose stays chosen.
  assert.equal(savedDestination('freetown-central')?.id, 'freetown-central');
  const area = await arrive('GH', { savedId: 'bo-city', seen: 'GH' });
  assert.equal(area.arrival.location?.id, 'bo-city');
  assert.equal(area.arrival.isNew, false, 'nothing new to remember or announce');
});

test('the server\'s launch list wins over the one built into an older page', async () => {
  // This page was built with Ghana off; the server says Ghana has launched since. A
  // shopper who saved the Ghana market keeps it, without a coming-soon page.
  const { arrival, market } = await arrive('GH', { savedId: countryDestinationId('GH'), launched: ['SL', 'GH'] });
  assert.equal(arrival.location?.id, countryDestinationId('GH'));
  assert.equal(arrival.isNew, false);
  assert.equal(arrival.comingSoon, null);
  assert.equal(market.currency, 'GHS');
});

test('visitors from Sierra Leone, abroad or unknown get their Sierra Leone area from their position', async () => {
  for (const header of ['SL', 'GB', undefined]) {
    const { arrival, market } = await arrive(header);
    assert.equal(arrival.comingSoon, null);
    assert.equal(arrival.detectArea, true, String(header));
    assert.equal(market.country, 'SL');
  }
});

test('switching Ghana on gives a Ghanaian visitor their own market: cedi, English, Ghanaian sellers only', async () => {
  const { arrival, market } = await arrive('GH', { launched: ['SL', 'GH'] });
  assert.equal(arrival.comingSoon, null);
  assert.equal(arrival.location?.id, countryDestinationId('GH'));
  assert.equal(arrival.isNew, true, 'remembered, and the shopper is told');
  assert.equal(market.country, 'GH');
  assert.equal(market.currency, 'GHS');
  assert.equal(arrival.languageCountry && countryInfo(arrival.languageCountry).language, 'en');
  assert.deepEqual(inMarket(catalog, market.country).map((item) => item.id), ['accra-kente']);
  assert.deepEqual(inMarket(stores, market.country).map((item) => item.id), ['accra-store']);
  // A Guinean visitor still gets coming soon: only Ghana was switched on.
  assert.equal((await arrive('GN', { launched: ['SL', 'GH'] })).arrival.comingSoon, 'GN');
});

test('switching Guinea on gives a Guinean visitor Guinean francs, French and Guinean sellers only', async () => {
  const { arrival, market } = await arrive('GN', { launched: ['SL', 'GN'] });
  assert.equal(market.country, 'GN');
  assert.equal(market.currency, 'GNF');
  assert.equal(arrival.languageCountry && countryInfo(arrival.languageCountry).language, 'fr');
  assert.deepEqual(inMarket(catalog, market.country).map((item) => item.id), ['conakry-phone']);
  assert.deepEqual(inMarket(stores, market.country).map((item) => item.id), ['conakry-store']);
});

test('the Sierra Leone market leaves out sellers from every other country', () => {
  assert.deepEqual(inMarket(catalog, 'SL').map((item) => item.id), ['freetown-rice', 'bo-solar']);
  // Nothing to leave out: the same list comes back, so screens do not redraw.
  const home = [product('a'), product('b', 'SL')];
  assert.equal(inMarket(home, 'SL'), home);
});

function renderPicker(launched: CountryCode[], language: 'en' | 'fr' = 'en') {
  return renderToStaticMarkup(
    React.createElement(
      MarketProvider,
      { value: { ...DEFAULT_MARKET, launched, language } },
      React.createElement(LocationPickerModal, {
        currentLocation: SIERRA_LEONE_LOCATIONS[0],
        onSelectLocation: () => undefined,
        onClose: () => undefined,
      }),
    ),
  );
}

test('the location picker offers launched countries and marks the rest "Coming soon"', () => {
  const markup = renderPicker(['SL']);
  const options = [...markup.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].map(([, attributes, text]) => ({
    value: /value="(\w+)"/.exec(attributes)?.[1],
    disabled: /disabled/.test(attributes),
    text: text.replace(/&#x27;/g, "'"),
  }));
  assert.equal(options.length, 16);
  assert.deepEqual(options[0], { value: 'SL', disabled: false, text: '🇸🇱 Sierra Leone · SLE' });
  const comingSoon = options.filter((option) => option.disabled);
  assert.equal(comingSoon.length, 15);
  assert.ok(comingSoon.every((option) => option.text.endsWith('· Coming soon')), JSON.stringify(comingSoon[0]));
  assert.doesNotMatch(markup, /open across West Africa/);
  assert.match(markup, /More West African countries are coming soon/);

  // Ghana switched on: listed straight after Sierra Leone, with its currency.
  const withGhana = renderPicker(['SL', 'GH']);
  const select = /<select id="market-country"[^>]*>(.*?)<\/select>/.exec(withGhana)?.[1] ?? '';
  assert.match(select, /^<option value="SL"[^>]*>[^<]*<\/option><option value="GH">🇬🇭 Ghana · GH₵<\/option>/);
  assert.match(select, /<option value="GN" disabled="">🇬🇳 Guinea · Coming soon<\/option>/);
});

test('the coming-soon page names the country and leads on to the Sierra Leone shop', () => {
  const markup = renderToStaticMarkup(
    React.createElement(
      MarketProvider,
      { value: { ...DEFAULT_MARKET, setLanguage: () => undefined } },
      React.createElement(ComingSoonPage, { country: 'GH', onBrowse: () => undefined }),
    ),
  );
  assert.match(markup, /🇬🇭/);
  assert.match(markup, /Ghana/);
  assert.match(markup, /ABU is coming to your country soon/);
  assert.match(markup, /Browse the Sierra Leone shop/);
  assert.doesNotMatch(markup, /\bopen\b/i);
});

// Orders: the server refuses delivery to a country ABU has not launched in.
const accraKente = product('accra-kente', 'GH');
const orderDeps = (launched?: CountryCode[]) => ({
  locations: [...SIERRA_LEONE_LOCATIONS, ...sellerDeliveryDestinations()] as LocationNode[],
  loadCatalog: async () => [accraKente],
  saveOrder: async () => undefined,
  findOrder: async () => null,
  ...(launched ? { launched } : {}),
});
const accraOrder = {
  recipientName: 'Ama Mensah',
  phone: '024 123 4567',
  streetAddress: '5 Oxford Street, Osu',
  landmark: 'Opposite the bank',
  items: [{ product: accraKente, quantity: 1 }],
  destinationId: countryDestinationId('GH'),
  paymentMethod: 'cash',
};

test('an order to a country ABU has not launched in is refused; once switched on it goes through', async () => {
  await assert.rejects(
    placeOrder(accraOrder, orderDeps()),
    (error: unknown) => error instanceof OrderRequestError && error.code === 'COUNTRY_NOT_LAUNCHED' && /Ghana/.test(error.message),
  );
  const { order } = await placeOrder(accraOrder, orderDeps(['SL', 'GH']));
  assert.equal(order.country, 'GH');
  assert.equal(order.currency, 'GHS');
});
