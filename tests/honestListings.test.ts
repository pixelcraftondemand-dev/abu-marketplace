import assert from 'node:assert/strict';
import test from 'node:test';
import { honestListing, productShareUrl, withProductPreview } from '../server/listings.ts';
import { PROPERTY_LISTINGS } from '../src/data/propertyListings.ts';
import type { Product } from '../src/types.ts';

/**
 * Shoppers decide on what a listing tells them, so it must be true: no invented "was"
 * price, discount, stars or reviews. And a shared link must preview that product.
 */

const listing = {
  id: 'prod-merchant-1795920431213',
  title: 'iPhone 13 Pro max',
  category: 'Phones & Tablets',
  priceSLE: 10000,
  originalPriceSLE: 12500,
  discountPercent: 20,
  rating: 5,
  reviewCount: 1,
  soldCount: 0,
  stockCount: 1,
  image: '/products/iphone_13_pro_max.jpg',
  sellerName: 'KassKass',
  sellerLocation: 'Aberdeen, Freetown (Verified)',
  isVerifiedSeller: true,
  sellerRating: 5,
  isFlashDeal: true,
  description: 'Used, good condition',
  specifications: {},
} as unknown as Product;

test('a listing is served at its real price, without invented deals, stars or reviews', () => {
  const shown = honestListing(listing);
  assert.equal(shown.priceSLE, 10000);
  assert.equal(shown.originalPriceSLE, 10000, 'no crossed-out "was" price');
  assert.equal(shown.discountPercent, 0);
  assert.equal(shown.rating, 0);
  assert.equal(shown.reviewCount, 0);
  assert.equal(shown.isFlashDeal, false);
  assert.equal(shown.sellerRating, 0, 'no merchant score nobody gave');
  assert.equal(shown.sellerLocation, 'Aberdeen, Freetown');
  assert.equal(honestListing({ ...listing, sellerLocation: 'Freetown Verified' }).sellerLocation, 'Freetown');
  assert.equal(listing.discountPercent, 20, 'the stored record is not changed');
});

const page = `<!doctype html><html><head>
<title>ABU Marketplace | Buy, sell and hire in Sierra Leone</title>
<meta name="description" content="general" />
<link rel="canonical" href="https://abumarketplace.shop" />
<meta property="og:type" content="website" />
<meta property="og:title" content="general" />
<meta property="og:description" content="general" />
<meta property="og:url" content="https://abumarketplace.shop" />
<meta property="og:image" content="https://abumarketplace.shop/icons/share.png" />
<meta name="twitter:title" content="general" />
<meta name="twitter:description" content="general" />
<meta name="twitter:image" content="https://abumarketplace.shop/icons/share.png" />
</head><body><div id="root"></div></body></html>`;

test('a shared link previews the product: its name, price, seller and photo', () => {
  const html = withProductPreview(page, honestListing(listing), 'https://www.abumarketplace.shop');
  assert.match(html, /<title>iPhone 13 Pro max · SLE 10,000 \| ABU Marketplace<\/title>/);
  assert.match(html, /property="og:title" content="iPhone 13 Pro max · SLE 10,000 \| ABU Marketplace"/);
  assert.match(html, /property="og:description" content="SLE 10,000\. Sold by KassKass\./);
  assert.match(html, /property="og:image" content="https:\/\/www\.abumarketplace\.shop\/products\/iphone_13_pro_max\.jpg"/);
  assert.match(html, /property="og:url" content="https:\/\/www\.abumarketplace\.shop\/p\/prod-merchant-1795920431213"/);
  assert.match(html, /property="og:type" content="product"/);
  assert.match(html, /name="twitter:image" content="https:\/\/www\.abumarketplace\.shop\/products\//);
  assert.match(html, /<div id="root"><\/div>/, 'the app itself is untouched');
  assert.doesNotMatch(html, /content="general"/);
});

test('a listing without a photo previews the ABU card, and titles are escaped', () => {
  const html = withProductPreview(page, { ...listing, image: '', title: 'Rice & "beans" <50kg>' }, 'https://www.abumarketplace.shop');
  assert.match(html, /og:image" content="https:\/\/www\.abumarketplace\.shop\/icons\/share\.png"/);
  assert.match(html, /Rice &amp; &quot;beans&quot; &lt;50kg&gt;/);
  assert.equal(productShareUrl('https://abumarketplace.shop/', 'a b'), 'https://abumarketplace.shop/p/a%20b');
});

test('property and vehicle listings carry no stars or reviews nobody gave', () => {
  assert.ok(PROPERTY_LISTINGS.length > 0);
  for (const listing of PROPERTY_LISTINGS) {
    assert.equal(listing.rating, 0, `${listing.id} shows a made-up score`);
    assert.equal(listing.reviews, 0, `${listing.id} shows made-up reviews`);
  }
});
