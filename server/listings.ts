import type { Product } from '../src/types.js';
import { countryName, formatMoneyText, listingCountry, listingCurrency } from '../src/lib/westAfrica.js';

/**
 * What a shopper is told about a listing must be true.
 *
 * Listings used to be created with a made-up "was" price 20–25% above the real one, a
 * discount badge, a five-star rating from one review nobody wrote, and "(Verified)"
 * glued onto the seller's area. None of that came from the seller or from real sales, so
 * every listing is served without it: the price is the price, and ratings, reviews and
 * deals appear only once something real stands behind them.
 */
export function honestListing<T extends Product>(product: T, reviews?: { rating: number; count: number }): T {
  const real = reviews && reviews.count > 0 ? reviews : null;
  return {
    ...product,
    originalPriceSLE: product.priceSLE,
    discountPercent: 0,
    // Only the averages of buyers whose order was delivered (server/reviews.ts).
    rating: real ? real.rating : 0,
    reviewCount: real ? real.count : 0,
    isFlashDeal: false,
    sellerRating: 0,
    sellerLocation: plainArea(product.sellerLocation),
  };
}

/** The order the shop shows its products in: what can still be bought first, then the newest. */
export function shopOrder(products: Product[]): Product[] {
  const soldOut = (product: Product) => Number(product.stockCount <= 0);
  const listed = (product: Product) => Date.parse(product.listedAt || '') || 0;
  return [...products].sort((a, b) => soldOut(a) - soldOut(b) || listed(b) - listed(a));
}

function plainArea(location: string | undefined): string {
  const area = (location || '').replace(/\s*\(verified\)\s*$/i, '').trim();
  return /^freetown verified$/i.test(area) ? 'Freetown' : area;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export function formatLeones(value: number): string {
  return `SLE ${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)}`;
}

/** The address a product is shared at; WhatsApp and Facebook read its preview from there. */
export function productShareUrl(origin: string, productId: string): string {
  return `${origin.replace(/\/+$/, '')}/p/${encodeURIComponent(productId)}`;
}

/**
 * The page for a shared product link: the normal app page, with the link preview
 * (title, photo, price) describing that product instead of ABU in general. The app itself
 * reads the product id from the address and opens it.
 */
export function withProductPreview(html: string, product: Product, origin: string): string {
  const price = formatMoneyText(product.priceSLE, listingCurrency(product));
  const title = `${product.title} · ${price} | ABU Marketplace`;
  const seller = product.sellerName ? `Sold by ${product.sellerName}. ` : '';
  const description = `${price}. ${seller}Order on ABU Marketplace and pay when it is delivered in ${countryName(listingCountry(product))}.`;
  const image = absoluteUrl(product.image, origin) || `${origin}/icons/share.png`;
  const url = productShareUrl(origin, product.id);

  const tags: Array<[RegExp, string]> = [
    [/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`],
    [/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escapeHtml(description)}" />`],
    [/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${escapeHtml(title)}" />`],
    [/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${escapeHtml(description)}" />`],
    [/<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${escapeHtml(image)}" />`],
    [/<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${escapeHtml(url)}" />`],
    [/<meta\s+property="og:type"[^>]*>/i, `<meta property="og:type" content="product" />`],
    [/<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${escapeHtml(title)}" />`],
    [/<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${escapeHtml(description)}" />`],
    [/<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${escapeHtml(image)}" />`],
    [/<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${escapeHtml(url)}" />`],
    // The ABU card's size and wording no longer describe the photo shown.
    [/\s*<meta\s+property="og:image:width"[^>]*>/i, ''],
    [/\s*<meta\s+property="og:image:height"[^>]*>/i, ''],
    [/<meta\s+property="og:image:alt"[^>]*>/i, `<meta property="og:image:alt" content="${escapeHtml(product.title)}" />`],
    [/<meta\s+name="twitter:image:alt"[^>]*>/i, `<meta name="twitter:image:alt" content="${escapeHtml(product.title)}" />`],
  ];
  const page = tags.reduce((out, [pattern, tag]) => out.replace(pattern, tag), html);
  const data = productStructuredData(product, url, image);
  return page.replace(/<\/head>/i, `<script type="application/ld+json">${data}</script>\n</head>`);
}

const CONDITIONS: Record<string, string> = {
  brand_new: 'https://schema.org/NewCondition',
  like_new: 'https://schema.org/UsedCondition',
  used: 'https://schema.org/UsedCondition',
};

/**
 * Product data search engines read for a shared product page: name, photo, price, currency,
 * stock and seller, all as the listing states them. No rating is given, because listings
 * carry none until real buyers leave one.
 */
export function productStructuredData(product: Product, url: string, image: string): string {
  const currency = listingCurrency(product);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    ...(product.description ? { description: product.description } : {}),
    image: [image],
    sku: product.id,
    category: product.category,
    ...(product.condition && CONDITIONS[product.condition] ? { itemCondition: CONDITIONS[product.condition] } : {}),
    offers: {
      '@type': 'Offer',
      url,
      price: String(product.priceSLE),
      priceCurrency: currency,
      availability: product.stockCount > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      ...(product.sellerName
        ? { seller: { '@type': product.sellerType === 'individual' ? 'Person' : 'Organization', name: product.sellerName } }
        : {}),
    },
  };
  // Inside a <script> element, "<" would let a listing's text close the element early.
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function absoluteUrl(src: string | undefined, origin: string): string {
  const value = (src || '').trim();
  if (/^https:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return `${origin.replace(/\/+$/, '')}${value}`;
  return '';
}
