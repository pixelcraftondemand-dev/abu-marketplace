import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Product, VendorStore } from '../src/types.ts';
import { PAGE_META, PRIVATE_PATHS, isPrivatePath, pageUrl } from '../src/lib/pageMeta.ts';
import { imageSrcSet, sizedImage } from '../src/lib/imageUrl.ts';
import { PROPERTY_LISTINGS } from '../src/data/propertyListings.ts';
import { buildSitemap } from '../server/sitemap.ts';
import { withProductPreview } from '../server/listings.ts';

const root = path.resolve(import.meta.dirname, '..');
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
  rewrites: Array<{ source: string; destination: string }>;
  headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
};

/** Vercel's sources here are plain paths or one "(a|b|c)" group; enough to test them. */
function matches(source: string, pathname: string): boolean {
  const pattern = source.replace(/\(\.\*\)/g, '.*');
  return new RegExp(`^${pattern}$`).test(pathname);
}

const product: Product = {
  id: 'prod-merchant-1',
  title: 'Solar lamp <bright>',
  category: 'Solar & Power',
  priceSLE: 450,
  originalPriceSLE: 450,
  rating: 0,
  reviewCount: 0,
  soldCount: 0,
  stockCount: 3,
  image: 'https://ik.imagekit.io/abc/products/lamp.jpg',
  sellerName: 'Bright Homes',
  sellerLocation: 'Freetown',
  isVerifiedSeller: true,
  sellerRating: 0,
  description: 'A rechargeable lamp.',
  specifications: {},
  features: [],
  condition: 'brand_new',
};

const store = { id: 'st-1', name: 'Bright Homes', slug: 'bright-homes', createdAt: '2026-12-01T10:00:00Z' } as VendorStore;

test('every public page is served from its own HTML copy at its address and its aliases', () => {
  for (const [name, page] of Object.entries(PAGE_META)) {
    if (page.path === '/') continue;
    for (const address of [page.path, ...page.aliases.filter((alias) => alias !== '/marketplace')]) {
      const rule = vercel.rewrites.find((rewrite) => matches(rewrite.source, address));
      assert.equal(rule?.destination, `/${name}.html`, `${address} should serve ${name}.html`);
    }
  }
  const catchAll = vercel.rewrites.at(-1);
  assert.equal(catchAll?.destination, '/index.html', 'the app page stays the last rule');
});

test('sign-in, account and admin addresses tell search engines not to list them', () => {
  for (const address of PRIVATE_PATHS) {
    const rule = vercel.headers.find((entry) => matches(entry.source, address));
    const robots = rule?.headers.find((header) => header.key === 'X-Robots-Tag')?.value;
    assert.match(robots ?? '', /noindex/, `${address} needs a noindex header`);
    assert.ok(isPrivatePath(`${address}/`), `${address} is private with a trailing slash too`);
  }
  assert.ok(!isPrivatePath('/stores'));
});

test('hashed build files are cached for a year; robots.txt points at the sitemap', () => {
  const assets = vercel.headers.find((entry) => entry.source === '/assets/(.*)');
  assert.match(assets?.headers[0].value ?? '', /max-age=31536000, immutable/);
  const robots = fs.readFileSync(path.join(root, 'public', 'robots.txt'), 'utf8');
  assert.match(robots, /^Sitemap: https:\/\/www\.abumarketplace\.shop\/sitemap\.xml$/m);
  assert.doesNotMatch(robots, /^Disallow: \/api/m, 'the app needs /api to render for search engines');
  assert.equal(vercel.rewrites.find((rewrite) => rewrite.source === '/sitemap.xml')?.destination, '/api');
});

test('page titles and descriptions are unique and a sensible length', () => {
  const pages = Object.values(PAGE_META);
  assert.equal(new Set(pages.map((page) => page.title)).size, pages.length);
  assert.equal(new Set(pages.map((page) => page.description)).size, pages.length);
  for (const page of pages) {
    assert.ok(page.title.length <= 70, `title too long: ${page.title}`);
    assert.ok(page.description.length >= 50 && page.description.length <= 170, `description length: ${page.description}`);
  }
  assert.equal(pageUrl('/'), 'https://www.abumarketplace.shop/');
});

test('the sitemap lists the pages, stores and products, escaped', () => {
  const xml = buildSitemap('https://www.abumarketplace.shop/', [store], [product, { ...product, id: 'a&b' }]);
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<loc>https:\/\/www\.abumarketplace\.shop\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.abumarketplace\.shop\/services<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.abumarketplace\.shop\/stores\/bright-homes<\/loc><lastmod>2026-12-01<\/lastmod>/);
  assert.match(xml, /<loc>https:\/\/www\.abumarketplace\.shop\/p\/prod-merchant-1<\/loc>/);
  assert.match(xml, /\/p\/a%26b<\/loc>/);
  assert.doesNotMatch(xml, /\/admin|\/login/);
});

test('a page with nothing on it yet is not offered to search engines, and does not promise more', () => {
  assert.equal(PROPERTY_LISTINGS.length, 0);
  const xml = buildSitemap('https://www.abumarketplace.shop', [], []);
  for (const page of [PAGE_META.property, PAGE_META.credits]) assert.ok(!xml.includes(`<loc>${pageUrl(page.path)}</loc>`), page.path);
  assert.match(xml, /<loc>https:\/\/www\.abumarketplace\.shop\/stores<\/loc>/);
  assert.match(PAGE_META.property.title, /coming soon/);
  assert.doesNotMatch(PAGE_META.property.description, /for sale|for rent|prices|owner/i);
});

test('a shared product page carries Product data with its price, currency and stock', () => {
  const page = `<html><head><title>x</title>
<meta property="og:image" content="https://www.abumarketplace.shop/icons/share.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="ABU Marketplace logo" />
</head><body></body></html>`;
  const html = withProductPreview(page, product, 'https://www.abumarketplace.shop');
  const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? '';
  assert.doesNotMatch(json, /<bright>/, 'listing text cannot close the script element');
  const data = JSON.parse(json);
  assert.equal(data['@type'], 'Product');
  assert.equal(data.name, 'Solar lamp <bright>');
  assert.equal(data.offers.price, '450');
  assert.equal(data.offers.priceCurrency, 'SLE');
  assert.equal(data.offers.availability, 'https://schema.org/InStock');
  assert.equal(data.offers.url, 'https://www.abumarketplace.shop/p/prod-merchant-1');
  assert.equal(data.itemCondition, 'https://schema.org/NewCondition');
  assert.equal(data.aggregateRating, undefined, 'no rating nobody gave');
  assert.doesNotMatch(html, /og:image:width|og:image:height/);
  assert.match(html, /og:image:alt" content="Solar lamp &lt;bright&gt;"/);
});

test('seller photos on ImageKit are asked for at the size shown; others are left alone', () => {
  assert.equal(sizedImage(product.image, 480), 'https://ik.imagekit.io/abc/products/lamp.jpg?tr=w-480%2Cq-75');
  assert.equal(sizedImage('/products/lamp.jpg', 480), '/products/lamp.jpg');
  assert.equal(sizedImage('https://example.com/a.jpg', 480), 'https://example.com/a.jpg');
  assert.equal(sizedImage(`${product.image}?tr=w-200`, 480), `${product.image}?tr=w-200`, 'a seller-set size wins');
  assert.equal(sizedImage('', 480), '');
  assert.equal(imageSrcSet('/products/lamp.jpg'), undefined);
  assert.match(imageSrcSet(product.image, 720) ?? '', /tr=w-320%2Cq-75 320w, .*tr=w-720%2Cq-75 720w$/);
});
