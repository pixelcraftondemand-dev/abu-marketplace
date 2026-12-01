import type { Product, VendorStore } from '../types.js';

/**
 * Catalog search matches whole words, not arbitrary substrings. The old `includes`
 * check made "rice" match "price" (so phones and a multicooker appeared for a rice
 * search) and "ice" match "slice". Words are compared from their start, so short
 * queries like "pho" still find "phone" without dragging in unrelated listings.
 */

const TOKEN_SPLIT = /[^a-z0-9]+/;

/** Lowercase words of a field, used for both the query and the searchable text. */
export function searchWords(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .split(TOKEN_SPLIT)
    .filter(Boolean);
}

/** A query word matches a field word when they are equal or the field word starts with it. */
function wordMatches(queryWord: string, fieldWord: string): boolean {
  if (fieldWord === queryWord) return true;
  return queryWord.length >= 3 && fieldWord.startsWith(queryWord);
}

/** True when every query word appears in the text as its own word (or a word prefix). */
export function textMatchesQuery(text: string, query: string): boolean {
  const queryWords = searchWords(query);
  if (queryWords.length === 0) return true;
  const fieldWords = searchWords(text);
  return queryWords.every((queryWord) => fieldWords.some((word) => wordMatches(queryWord, word)));
}

/** Everything a shopper could reasonably type to find this product. */
function productSearchText(product: Product): string {
  return [
    product.title,
    product.category,
    product.sellerName,
    product.sellerLocation,
    product.description,
    ...product.features,
    ...Object.entries(product.specifications ?? {}).flatMap(([key, value]) => [key, value]),
  ].join(' ');
}

/** Relevance weight per field: a title hit outranks a description-only hit. */
function productSearchFields(product: Product): Array<{ text: string; weight: number }> {
  return [
    { text: product.title, weight: 6 },
    { text: product.category, weight: 3 },
    { text: `${product.sellerName} ${product.sellerLocation}`, weight: 3 },
    {
      text: [...Object.keys(product.specifications ?? {}), ...Object.values(product.specifications ?? {})].join(' '),
      weight: 2,
    },
    { text: product.features.join(' '), weight: 2 },
    { text: product.description, weight: 1 },
  ];
}

/**
 * Whether a product should appear for a search. Every query word has to match
 * somewhere, so "jasmine rice" does not return every product that mentions rice.
 */
export function productMatchesQuery(product: Product, query: string): boolean {
  const queryWords = searchWords(query);
  if (queryWords.length === 0) return true;
  return textMatchesQuery(productSearchText(product), query);
}

/**
 * Higher is more relevant. Title hits should come first for a search like "rice",
 * while an item that only mentions rice in its description follows.
 */
export function productSearchScore(product: Product, query: string): number {
  const queryWords = searchWords(query);
  if (queryWords.length === 0) return 0;
  let score = 0;
  for (const field of productSearchFields(product)) {
    const words = searchWords(field.text);
    const hits = queryWords.filter((queryWord) =>
      words.some((word) => wordMatches(queryWord, word)),
    ).length;
    score += hits * field.weight;
  }
  return score;
}

/** Store directory search uses the same whole-word rule as the product catalog. */
export function storeMatchesQuery(store: VendorStore, query: string): boolean {
  const fields = [
    store.name,
    store.tagline,
    store.description,
    store.locationHub,
    store.province,
    store.streetAddress,
  ].join(' ');
  return textMatchesQuery(fields, query);
}
