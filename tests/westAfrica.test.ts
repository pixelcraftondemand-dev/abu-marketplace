import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COUNTRIES,
  CURRENCIES,
  convertAmount,
  countryDestinationId,
  destinationCountry,
  formatMoney,
  listingCurrency,
  priceEstimate,
  roundEstimate,
  sellerDeliveryDestinations,
  toCountryCode,
  westAfricanCountry,
  type CountryCode,
} from '../src/lib/westAfrica.ts';
import { exchangeRates, pickRates, REFERENCE_RATES, resetRatesCache } from '../server/fxRates.ts';
import { OrderRequestError, placeOrder, toApiOrder, type StoredOrderRow } from '../server/orders.ts';
import type { LocationNode, Product } from '../src/types.ts';

test('all 16 West African countries are listed once, each with a known currency', () => {
  assert.equal(COUNTRIES.length, 16);
  assert.equal(new Set(COUNTRIES.map((country) => country.code)).size, 16);
  for (const country of COUNTRIES) assert.ok(CURRENCIES[country.currency], country.code);
  // The eight countries of the West African CFA franc.
  const cfa = COUNTRIES.filter((country) => country.currency === 'XOF').map((country) => country.code).sort();
  assert.deepEqual(cfa, ['BF', 'BJ', 'CI', 'GW', 'ML', 'NE', 'SN', 'TG']);
  // Shop language: English, French or Portuguese, as the country uses.
  const language = Object.fromEntries(COUNTRIES.map((country) => [country.code, country.language]));
  assert.equal(language.NG, 'en');
  assert.equal(language.SN, 'fr');
  assert.equal(language.CV, 'pt');
  assert.equal(language.GW, 'pt');
});

test('money is written the way each currency writes it', () => {
  assert.equal(formatMoney(15000, 'SLE'), 'SLE 15,000');
  assert.equal(formatMoney(25000, 'NGN'), '₦25,000');
  assert.equal(formatMoney(120, 'GHS'), 'GH₵120');
  assert.equal(formatMoney(25000, 'XOF', 'fr'), '25 000 F CFA');
  assert.equal(formatMoney(1500, 'CVE', 'pt'), '1500 CVE'.replace('1500', new Intl.NumberFormat('pt-PT').format(1500)));
});

test('unknown country codes fall back to Sierra Leone; visitors from elsewhere get no country', () => {
  assert.equal(toCountryCode('ng'), 'NG');
  assert.equal(toCountryCode('FR'), 'SL');
  assert.equal(toCountryCode(undefined), 'SL');
  assert.equal(westAfricanCountry('GH'), 'GH');
  assert.equal(westAfricanCountry('GB'), null);
  assert.equal(westAfricanCountry(undefined), null);
});

test('a listing without a country or currency is a Sierra Leone listing in leones', () => {
  assert.equal(listingCurrency({}), 'SLE');
  assert.equal(listingCurrency({ country: 'SN' }), 'XOF');
  assert.equal(listingCurrency({ country: 'SN', currency: 'XOF' }), 'XOF');
});

test('estimates convert through the dollar, round to three figures and say "≈"', () => {
  const rates = { SLE: 23.65877, NGN: 1386.901274 };
  const naira = convertAmount(100, 'SLE', 'NGN', rates);
  assert.ok(naira !== null && Math.abs(naira - 5862.0) < 1);
  assert.equal(roundEstimate(5862.04), 5860);
  assert.equal(roundEstimate(48.3), 48, 'small estimates are whole units');
  assert.equal(priceEstimate(100, 'SLE', 'NGN', rates), '≈ ₦5,860');
  assert.equal(priceEstimate(100, 'SLE', 'SLE', rates), null, 'no estimate in the same currency');
  assert.equal(priceEstimate(100, 'SLE', 'GHS', rates), null, 'no estimate without a rate');
});

test('orders outside Sierra Leone go to a seller-delivery destination with no ABU fee', () => {
  const destinations = sellerDeliveryDestinations();
  assert.equal(destinations.length, 15);
  const nigeria = destinations.find((place) => place.country === 'NG');
  assert.ok(nigeria);
  assert.equal(nigeria.id, countryDestinationId('NG'));
  assert.equal(nigeria.deliveryFeeSLE, 0);
  assert.equal(destinationCountry(nigeria.id), 'NG');
  assert.equal(destinationCountry('freetown-central'), 'SL');
});

test('exchange rates come from the feed, and from the reference table when it fails', async () => {
  resetRatesCache();
  const feed = {
    result: 'success',
    time_last_update_utc: 'Sun, 13 Dec 2026 00:02:32 +0000',
    rates: { ...REFERENCE_RATES, NGN: 1400, EUR: 0.92 },
  };
  const fresh = await exchangeRates({ fetchImpl: async () => ({ ok: true, json: async () => feed }) });
  assert.equal(fresh.source, 'exchangerate-api');
  assert.equal(fresh.rates.NGN, 1400);
  assert.equal('EUR' in fresh.rates, false, 'only our currencies are kept');

  resetRatesCache();
  const down = await exchangeRates({
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(down.source, 'reference');
  assert.equal(down.rates.SLE, REFERENCE_RATES.SLE);
  resetRatesCache();

  assert.equal(pickRates({ SLE: 23 }), null, 'a feed missing a currency is not used');
});

const freetown: LocationNode = {
  id: 'freetown-central',
  name: 'Freetown (Central / CBD)',
  province: 'Western Area',
  transitTime: 'Same-Day (2–4 hrs)',
  deliveryFeeSLE: 15,
  hubName: 'Siaka Stevens Hub',
};
const destinations: LocationNode[] = [freetown, ...sellerDeliveryDestinations()];

const listing = (overrides: Partial<Product> & Pick<Product, 'id' | 'priceSLE'>): Product => ({
  title: `Item ${overrides.id}`,
  category: 'Others',
  originalPriceSLE: overrides.priceSLE,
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
  ...overrides,
});

const freetownRice = listing({ id: 'sl-rice', priceSLE: 120 });
const lagosPhone = listing({ id: 'ng-phone', priceSLE: 95000, country: 'NG', currency: 'NGN' });

function deps(catalog: Product[]) {
  const saved: unknown[] = [];
  return {
    saved,
    deps: {
      locations: destinations,
      loadCatalog: async () => catalog,
      saveOrder: async (order: unknown) => {
        saved.push(order);
      },
      findOrder: async () => null,
      // Nigeria switched on for these tests: ABU has launched in Sierra Leone only.
      launched: ['SL', 'NG'] as CountryCode[],
    },
  };
}

const buyer = {
  recipientName: 'Chidi Okafor',
  phone: '0803 123 4567',
  streetAddress: '12 Allen Avenue, Ikeja',
  landmark: 'Beside the filling station',
};

test('a Lagos order is delivered by the seller, paid on delivery, in naira', async () => {
  const { deps: d, saved } = deps([freetownRice, lagosPhone]);
  const { order } = await placeOrder(
    { ...buyer, items: [{ product: lagosPhone, quantity: 1 }], destinationId: countryDestinationId('NG'), paymentMethod: 'cash' },
    d,
  );
  assert.equal(order.country, 'NG');
  assert.equal(order.currency, 'NGN');
  assert.equal(order.totalSLE, 95000, 'no ABU delivery fee: the seller agrees it');
  assert.equal(saved.length, 1);
});

test('an item from another country cannot be ordered to this one', async () => {
  const { deps: d, saved } = deps([freetownRice, lagosPhone]);
  await assert.rejects(
    placeOrder(
      { ...buyer, phone: '076 123 456', items: [{ product: lagosPhone, quantity: 1 }], destinationId: 'freetown-central', paymentMethod: 'cash' },
      d,
    ),
    (error: unknown) => error instanceof OrderRequestError && error.code === 'WRONG_COUNTRY',
  );
  await assert.rejects(
    placeOrder(
      { ...buyer, items: [{ product: freetownRice, quantity: 1 }], destinationId: countryDestinationId('NG'), paymentMethod: 'cash' },
      d,
    ),
    (error: unknown) => error instanceof OrderRequestError && error.code === 'WRONG_COUNTRY',
  );
  assert.equal(saved.length, 0);
});

test('mobile money is refused outside Sierra Leone, where only pay on delivery works', async () => {
  const { deps: d } = deps([lagosPhone]);
  await assert.rejects(
    placeOrder(
      { ...buyer, items: [{ product: lagosPhone, quantity: 1 }], destinationId: countryDestinationId('NG'), paymentMethod: 'orange' },
      d,
    ),
    (error: unknown) => error instanceof OrderRequestError && error.code === 'PAYMENT_UNAVAILABLE',
  );
});

test('a Sierra Leone order is unchanged: leones, ABU delivery fee', async () => {
  const { deps: d } = deps([freetownRice]);
  const { order } = await placeOrder(
    { ...buyer, phone: '076 123 456', items: [{ product: freetownRice, quantity: 2 }], destinationId: 'freetown-central', paymentMethod: 'cash' },
    d,
  );
  assert.equal(order.country, 'SL');
  assert.equal(order.currency, 'SLE');
  assert.equal(order.totalSLE, 255);
});

test('a stored order reads back its country and currency from the destination', () => {
  const row = {
    id: 'ord-1',
    tracking_number: 'ABU-1',
    destination_id: countryDestinationId('SN'),
    created_at: new Date().toISOString(),
    subtotal_sle: 25000,
    delivery_fee_sle: 0,
    total_sle: 25000,
    recipient_name: 'Awa Diop',
    phone: '77 000 00 00',
    street_address: 'Rue 10, Dakar',
    landmark: null,
    payment_method: 'cash',
    payment_status: 'pending_delivery_inspection',
    order_status: 'placed',
  } as unknown as StoredOrderRow;
  const order = toApiOrder(row, [], destinations);
  assert.equal(order.country, 'SN');
  assert.equal(order.currency, 'XOF');
  assert.equal(order.destination.id, countryDestinationId('SN'));
});

test('phone numbers are checked against the delivery country', async () => {
  const { isValidMobileNumber, nationalPhoneDigits } = await import('../src/lib/westAfrica.ts');
  const { validateDeliveryDetails } = await import('../src/lib/checkoutValidation.ts');
  assert.equal(isValidMobileNumber('076 123 456', 'SL'), true);
  assert.equal(isValidMobileNumber('+232 76 123 456', 'SL'), true);
  assert.equal(isValidMobileNumber('0803 123 4567', 'NG'), true);
  assert.equal(isValidMobileNumber('+234 803 123 4567', 'NG'), true);
  assert.equal(isValidMobileNumber('77 123 45 67', 'SN'), true);
  // In Côte d'Ivoire the leading 0 is part of the ten-digit number.
  assert.equal(nationalPhoneDigits('07 07 12 34 56', 'CI'), '0707123456');
  assert.equal(isValidMobileNumber('07 07 12 34 56', 'CI'), true);
  assert.equal(isValidMobileNumber('0803 123 4567', 'SL'), false);
  const details = { recipientName: 'Awa', phone: '76 123 456', streetAddress: 'Rue 10', landmark: 'Mosque' };
  // Eight digits: a Sierra Leone number, one short for Senegal.
  assert.match(validateDeliveryDetails(details, 'SN').phone ?? '', /Senegal mobile number \(for example 77 123 45 67\)/);
  assert.equal(validateDeliveryDetails(details, 'SL').phone, undefined);
  assert.match(
    validateDeliveryDetails({ ...details, phone: '77 123 45 67', landmark: '' }, 'SN').landmark ?? '',
    /seller can find/,
  );
});

test('receipts, seller messages and share previews use the order or listing currency', async () => {
  const { buildOrderConfirmationEmail, buildMerchantNewOrderEmail } = await import('../server/mailer.ts');
  const { saleMessage } = await import('../server/sellers.ts');
  const { withProductPreview } = await import('../server/listings.ts');

  const receipt = buildOrderConfirmationEmail({
    to: 'buyer@example.test',
    trackingNumber: 'ABU-NG-1',
    totalSLE: 95000,
    paymentMethod: 'cash',
    destinationName: 'Nigeria: delivered by the seller',
    itemCount: 1,
    currency: 'NGN',
  });
  assert.match(receipt.subject, /₦95,000/);
  assert.doesNotMatch(receipt.subject, /SLE/);
  // Plain spaces only: some mail clients show a no-break space as a stray character.
  assert.doesNotMatch(receipt.text, /[  ]/);

  const notice = buildMerchantNewOrderEmail({
    to: 'seller@example.test',
    storeName: 'Dakar Phones',
    trackingNumber: 'ABU-SN-1',
    recipientName: 'Awa',
    phone: '771234567',
    destinationName: 'Senegal: delivered by the seller',
    items: [{ title: 'Phone', quantity: 2, unitPriceSLE: 50000 }],
    totalSLE: 100000,
    paymentMethod: 'cash',
    currency: 'XOF',
  });
  assert.match(notice.text, /100,000 F CFA/);

  const sale = saleMessage('sold', [{ sellerId: 's', title: 'Phone', quantity: 2, unitPriceSLE: 50000 }], {
    trackingNumber: 'ABU-SN-1',
    currency: 'XOF',
  });
  assert.match(sale.body, /100,000 F CFA/);
  // Without a currency the message stays in leones, as before.
  assert.match(saleMessage('sold', [{ sellerId: 's', title: 'Rice', quantity: 1, unitPriceSLE: 300 }], { trackingNumber: 'T' }).body, /SLE 300/);

  const html = withProductPreview(
    '<html><head><title>ABU</title><meta name="description" content="ABU" /></head></html>',
    { ...lagosPhone, title: "Tecno phone", sellerName: "Lagos Gadgets" },
    'https://abumarketplace.shop',
  );
  assert.match(html, /₦95,000/);
  assert.match(html, /delivered in Nigeria/);
});

test('a basket goes to its own country, whichever market the shopper is browsing', async () => {
  const { destinationForBasket, basketCountry } = await import('../src/lib/market.tsx');
  const freetown = { id: 'freetown-central', name: 'Freetown Central', province: 'Western Area', transitTime: 'Same day', deliveryFeeSLE: 25, hubName: 'Hub' } as LocationNode;
  const nigeria = sellerDeliveryDestinations().find((destination) => destination.country === 'NG')!;
  const slItem = { product: { country: undefined } };
  const ngItem = { product: { country: 'NG' } };

  assert.equal(basketCountry([], 'GH'), 'GH');
  assert.equal(basketCountry([ngItem], 'SL'), 'NG');
  // Shopping in Sierra Leone with a Sierra Leone basket keeps the chosen delivery area.
  assert.equal(destinationForBasket([slItem], freetown).id, 'freetown-central');
  // A Nigerian basket goes to Nigeria's seller delivery, even from Freetown.
  assert.equal(destinationForBasket([ngItem], freetown).id, 'country-ng');
  // A Sierra Leone basket bought from Nigeria (for family at home) goes to Freetown.
  assert.equal(destinationForBasket([slItem], nigeria).id, 'freetown-central');
});
