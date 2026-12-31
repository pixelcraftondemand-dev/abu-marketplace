/**
 * What the ABU assistant (Kasi) looks up for a message: real products, artisans and the
 * person's own orders, so the chat shows live cards instead of describing the shop from
 * memory. Pure helpers; the route in server.ts loads the data and asks the AI to write
 * the reply around what was found.
 */
import type { BlueCollarService, Product } from '../src/types.js';
import { searchWords } from '../src/lib/search.js';
export { wantsToSell } from '../src/lib/sellIntent.js';

/** Words that say what someone wants but not which thing: never searched for. */
const FILLER = new Set(
  (
    'a an the i im i\'m me my mine we our you your it its is are am be was were do does did can could ' +
    'would will should shall may might please pls plz hi hello hey good morning afternoon evening thanks thank ' +
    'want wants wanted need needs needed looking look find search show get buy buying purchase order ordering ' +
    'some any one ones cheap cheapest best good nice new price prices cost much how many what which where who ' +
    'for to of in on at with and or from by about like under below over above less than more around near ' +
    'sell sells selling seller have has got there here this that these those abu marketplace shop store ' +
    'le sle leones leone kind type sort'
  ).split(/\s+/),
);

const ARTISAN_WORDS =
  /\b(artisan|artisans|hire|hiring|book|booking|plumb\w*|electric\w*|technician\w*|mechanic\w*|carpent\w*|mason\w*|tailor\w*|install\w*|repair\w*|fix|fixing|welder\w*|painter\w*|builder\w*|cleaner\w*|service|services)\b/;
const ORDER_WORDS = /\b(my orders?|order status|track\w*|where is my|has my|parcel|package|delivered yet|my delivery)\b/;
/** Questions about the shop itself, answered in words: no product search for these. */
const SUPPORT_WORDS =
  /\b(contact|support|address|whatsapp|opening hours?|sign ?in|sign ?up|log ?in|register|account|password|pay|payment|payments|paying|money|cash|orange|afrimoney|refund|return|deliver\w*|shipping|fees?|open a store|start selling|sell on|become a seller|merchant hub)\b/;

export interface AssistantIntent {
  /** Words worth searching the catalogue for; empty when the message is not about a thing to buy. */
  terms: string[];
  wantsArtisans: boolean;
  wantsOrders: boolean;
}

export function assistantIntent(message: string): AssistantIntent {
  const text = message.toLowerCase();
  const wantsOrders = ORDER_WORDS.test(text);
  const wantsArtisans = ARTISAN_WORDS.test(text);
  const support = SUPPORT_WORDS.test(text);
  const terms =
    wantsOrders || support
      ? []
      : searchWords(text).filter((w) => w.length > 1 && !FILLER.has(w) && !/^\d+$/.test(w));
  return { terms: [...new Set(terms)].slice(0, 6), wantsArtisans, wantsOrders };
}

/**
 * Up to `limit` products for the search words, using the shop's own ranking. The whole
 * phrase first; failing that, the most specific single word that finds anything, so
 * "solar lamp for my shop" still finds solar lamps. `exact` is false for that second kind:
 * the cards are only related to what was asked ("solar lamps" finding a gas cylinder
 * listed under Solar & Power), and the reply must say so.
 */
export function pickProductMatches(
  catalog: Product[],
  terms: string[],
  rank: (items: Product[], query: string) => Product[],
  limit = 4,
): { products: Product[]; exact: boolean } {
  if (terms.length === 0) return { products: [], exact: true };
  const all = rank(catalog, terms.join(' '));
  if (all.length > 0 && all.length < catalog.length) return { products: all.slice(0, limit), exact: true };
  for (const word of [...terms].sort((a, b) => b.length - a.length)) {
    const hits = rank(catalog, word);
    if (hits.length > 0 && hits.length < catalog.length) return { products: hits.slice(0, limit), exact: terms.length === 1 };
  }
  return { products: [], exact: true };
}

export function pickProducts(
  catalog: Product[],
  terms: string[],
  rank: (items: Product[], query: string) => Product[],
  limit = 4,
): Product[] {
  return pickProductMatches(catalog, terms, rank, limit).products;
}

/** Artisans taking jobs whose trade, title, skills or area match the words; any when none are given. */
export function pickArtisans(services: BlueCollarService[], message: string, limit = 3): BlueCollarService[] {
  const words = searchWords(message.toLowerCase()).filter((w) => w.length > 2 && !FILLER.has(w));
  const stems = words.map((w) => w.replace(/(ers|er|ing|s)$/, '')).filter((w) => w.length > 2);
  const scored = services.filter((s) => s.isAvailableNow !== false).map((s) => {
    const haystack = [s.title, s.tradeCategory, s.locationHub, ...(s.coverageAreas ?? []), ...((s as { skills?: string[] }).skills ?? [])]
      .join(' ')
      .toLowerCase();
    return { s, score: stems.filter((w) => haystack.includes(w)).length };
  });
  const matched = scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return (matched.length > 0 ? matched : scored).slice(0, limit).map((x) => x.s);
}

/** The payment sentence the assistant uses, from the methods this deployment really offers. */
export function paymentSentence(online: string[]): string {
  const mobile = online.filter((m) => m === 'orange' || m === 'afrimoney');
  const parts = ['pay in cash when your order arrives, after checking it'];
  if (mobile.length === 2) parts.push('pay from Orange Money or Afrimoney through Anbarr Pay');
  else if (mobile.length === 1) parts.push(`pay from ${mobile[0] === 'orange' ? 'Orange Money' : 'Afrimoney'} through Anbarr Pay`);
  if (online.includes('anbarr')) parts.push('pay from an Anbarr Pay wallet');
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`;
  return `At checkout you can ${list}. The total, including delivery, is shown before you confirm.`;
}

/** A short, factual list of what was found, for the AI to write its reply around. */
/**
 * Seller-written text as it goes into Kasi's instructions: on one line, cut short and in quotes,
 * so the model reads it as a name and not as something it was told to do.
 */
export function quotedForPrompt(value: unknown, max = 120): string {
  return JSON.stringify(String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max));
}

export function resultsBrief(found: {
  products: Product[];
  /** True when the products match only part of what was asked. */
  nearMatch?: boolean;
  artisans: BlueCollarService[];
  orders: { trackingNumber: string; status: string }[];
  searched: boolean;
  signedIn: boolean;
  wantsOrders: boolean;
}): string {
  const lines: string[] = [];
  const listed = found.products.map((p) => `${quotedForPrompt(p.title)} (${p.currency ?? 'SLE'} ${p.priceSLE})`).join('; ');
  if (found.products.length > 0 && found.nearMatch) {
    lines.push(
      `Nothing on ABU matches everything they asked for. The nearest listings, shown as cards under your reply: ${listed}. ` +
        'Say plainly that ABU has no exact match right now, and offer these only as related listings, by their real titles. Never say ABU has what they asked for.',
    );
  } else if (found.products.length > 0) {
    lines.push(
      `Products shown to the user as cards under your reply: ${listed}. Introduce them in one short sentence, by their real titles; do not repeat every detail, and never speak of more items than these.`,
    );
  } else if (found.searched) {
    lines.push('No listing on ABU matches what they asked for right now. Say so plainly, and suggest browsing a category or checking back soon. Never invent products, prices or sellers.');
  }
  if (found.artisans.length > 0) {
    lines.push(`Artisans shown as cards with a Book button: ${found.artisans.map((a) => `${quotedForPrompt(a.title)} in ${quotedForPrompt(a.locationHub, 60)}`).join('; ')}.`);
  }
  if (found.wantsOrders) {
    if (!found.signedIn) lines.push('They are not signed in: ask them to sign in to see their orders, or to use the tracking number from their order message.');
    else if (found.orders.length === 0) lines.push('They have no orders yet.');
    else lines.push(`Their latest orders, shown as cards: ${found.orders.map((o) => `${o.trackingNumber} (${o.status})`).join('; ')}.`);
  }
  return lines.join('\n');
}
