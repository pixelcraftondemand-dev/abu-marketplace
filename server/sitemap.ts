import type { Product, VendorStore } from '../src/types.js';
import { PROPERTY_LISTINGS } from '../src/data/propertyListings.js';
import { PAGE_META, pageUrl } from '../src/lib/pageMeta.js';
import { productShareUrl } from './listings.js';

const escapeXml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!);

function entry(loc: string, lastmod?: string): string {
  const date = lastmod && !Number.isNaN(Date.parse(lastmod)) ? new Date(lastmod).toISOString().slice(0, 10) : '';
  return `  <url><loc>${escapeXml(loc)}</loc>${date ? `<lastmod>${date}</lastmod>` : ''}</url>`;
}

/** Two pages have nothing to find on them until somebody's property or vehicle is listed. */
const EMPTY_PAGES = PROPERTY_LISTINGS.length === 0 ? [PAGE_META.property, PAGE_META.credits] : [];

/**
 * sitemap.xml: the shop's public pages, every store in the directory and every product on
 * sale, so search engines find listings that are only reached by tapping through the app.
 * Sign-in, account and admin screens are left out.
 */
export function buildSitemap(origin: string, stores: VendorStore[], products: Product[]): string {
  const base = origin.replace(/\/+$/, '');
  const seen = new Set<string>();
  const lines: string[] = [];
  const add = (loc: string, lastmod?: string) => {
    if (seen.has(loc)) return;
    seen.add(loc);
    lines.push(entry(loc, lastmod));
  };

  for (const page of Object.values(PAGE_META)) if (!EMPTY_PAGES.includes(page)) add(pageUrl(page.path));
  for (const store of stores) {
    if (store.slug) add(`${base}/stores/${encodeURIComponent(store.slug)}`, store.createdAt);
  }
  for (const product of products) add(productShareUrl(base, product.id));

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...lines,
    '</urlset>',
    '',
  ].join('\n');
}
