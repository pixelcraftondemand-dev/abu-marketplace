/**
 * Links and WhatsApp messages for sharing a listing or a store.
 *
 * Most selling in Sierra Leone happens by forwarding a link in WhatsApp, so every place a
 * seller can share from (the approval email, the inbox, the store dashboard, the product
 * page) uses these, and the wording and addresses stay the same everywhere.
 *
 * The www address serves pages and photos directly; the bare domain answers with a
 * redirect, which some link-preview readers do not follow.
 */
export const SHARE_ORIGIN = 'https://www.abumarketplace.shop';

const leones = (value: number) => `SLE ${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)}`;

/** A product's own page; WhatsApp shows its photo, name and price in the preview. */
export function productShareLink(productId: string): string {
  return `${SHARE_ORIGIN}/p/${encodeURIComponent(productId)}`;
}

/** A store's own page, opening on everything it sells. */
export function storeShareLink(slug: string): string {
  return `${SHARE_ORIGIN}/stores/${encodeURIComponent(slug)}`;
}

/** Opens WhatsApp with the message ready, so the seller only picks who to send it to. */
export function whatsappShareUrl(message: string): string {
  // An apostrophe is left alone by encodeURIComponent; some email apps break links on it.
  return `https://wa.me/?text=${encodeURIComponent(message).replace(/'/g, '%27')}`;
}

/** What a seller sends about one listing. */
export function listingShareMessage(listing: { title: string; priceSLE?: number | null }, link: string): string {
  const price = listing.priceSLE && listing.priceSLE > 0 ? ` for ${leones(listing.priceSLE)}` : '';
  return `I'm selling ${listing.title.trim()}${price} on ABU Marketplace. Order it here and pay when it is delivered:\n${link}`;
}

/** What a store owner sends about their store. */
export function storeShareMessage(storeName: string, link: string): string {
  return `My store ${storeName.trim()} is open on ABU Marketplace. See what I sell and pay when your order is delivered:\n${link}`;
}
