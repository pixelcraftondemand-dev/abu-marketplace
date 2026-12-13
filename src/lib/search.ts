import type { BlueCollarService, Product, VendorStore } from '../types.js';

/**
 * Catalog search. Words are compared whole, so "rice" never matches "price" and "ice"
 * never matches "slice". On top of that rule a shopper gets help with the way people
 * really type on a phone:
 *
 * - accents are ignored, so "telephone" finds "téléphone" and "cote" finds "Côte";
 * - plurals match singulars ("phones" finds "phone", "batteries" finds "battery");
 * - a partly typed word still finds the whole word ("pho" finds "phone");
 * - one slip in a longer word is forgiven ("samsng", "televison"), two in a long one;
 * - English, French and Portuguese words for the same thing find each other
 *   ("riz" finds rice, "frigo" finds a fridge, "gaz" finds LPG).
 *
 * Each item's words are worked out once and cached, so filtering a catalog on every
 * keystroke does not re-split every description.
 */

/** How strongly a query word matched a field word; the scores weight the result order. */
const EXACT = 1;
const PREFIX = 0.8;
const SYNONYM = 0.7;
const TYPO = 0.5;

/** Lowercase, without accents, so "Côte d'Ivoire" and "cote divoire" compare equal. */
export function normalizeSearchText(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/['’`]/g, '');
}

/** Lowercase words of a field, without accents; letters of any alphabet count. */
export function searchWords(text: string): string[] {
  return normalizeSearchText(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/**
 * A light plural-to-singular step shared by English, French and Portuguese, applied to
 * the query and the listing alike so both sides land on the same form.
 */
export function stemWord(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(ss|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2);
  if (/(eaux|eux|oux)$/.test(word)) return word.slice(0, -1);
  if (word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/**
 * Words that mean the same thing to a shopper, across English, French, Portuguese and
 * words used in Sierra Leone and the region. Every word in a group finds the others.
 */
const SYNONYM_GROUPS: string[][] = [
  ['phone', 'smartphone', 'cellphone', 'handset', 'telephone', 'telefone', 'celular', 'telemovel', 'mobile'],
  ['tv', 'television', 'televisor', 'televisao', 'tele'],
  ['fridge', 'refrigerator', 'refrigerateur', 'frigo', 'frigorifico', 'geladeira'],
  ['freezer', 'congelateur', 'congelador'],
  ['laptop', 'ordinateur', 'computador', 'portatil'],
  ['rice', 'riz', 'arroz'],
  ['oil', 'huile', 'oleo'],
  ['gas', 'lpg', 'gaz'],
  ['generator', 'generateur', 'gerador', 'groupe'],
  ['solar', 'solaire'],
  ['panel', 'panneau', 'painel'],
  ['battery', 'batterie', 'bateria'],
  ['inverter', 'onduleur', 'inversor'],
  ['shoe', 'chaussure', 'sapato'],
  ['dress', 'robe', 'vestido'],
  ['shirt', 'chemise', 'camisa'],
  ['bag', 'sac', 'bolsa'],
  ['perfume', 'parfum', 'fragrance'],
  ['soap', 'savon', 'sabao', 'sabonete'],
  ['fan', 'ventilateur', 'ventilador'],
  ['aircon', 'ac', 'climatiseur', 'clim', 'climatizador'],
  ['car', 'voiture', 'carro', 'vehicle', 'vehicule', 'veiculo'],
  ['motorbike', 'motorcycle', 'moto', 'okada', 'mota'],
  ['tricycle', 'keke', 'tricyle'],
  ['bicycle', 'bike', 'velo', 'bicicleta'],
  ['watch', 'montre', 'relogio'],
  ['speaker', 'enceinte', 'coluna'],
  ['headphone', 'earphone', 'headset', 'earbud', 'ecouteur', 'casque', 'auricular'],
  ['charger', 'chargeur', 'carregador'],
  ['cable', 'cabo'],
  ['kitchen', 'cuisine', 'cozinha'],
  ['chair', 'chaise', 'cadeira'],
  ['bed', 'lit', 'cama'],
  ['mattress', 'matelas', 'colchao'],
  ['sofa', 'couch', 'canape'],
  ['book', 'livre', 'livro'],
  ['toy', 'jouet', 'brinquedo'],
  ['baby', 'bebe'],
  ['jersey', 'maillot', 'camisola'],
  ['tool', 'outil', 'ferramenta'],
  ['drill', 'perceuse', 'berbequim'],
  ['hair', 'cheveux', 'cabelo'],
  ['wig', 'perruque', 'peruca'],
  ['fabric', 'tissu', 'pagne', 'tecido', 'lappa'],
  ['plumber', 'plombier', 'canalizador', 'plumbing', 'plomberie'],
  ['electrician', 'electricien', 'eletricista'],
  ['mechanic', 'mecanicien', 'mecanico'],
  ['carpenter', 'menuisier', 'carpinteiro'],
  ['technician', 'technicien', 'tecnico'],
  ['house', 'maison', 'casa'],
  ['apartment', 'flat', 'appartement', 'apartamento'],
  ['land', 'terrain', 'terreno', 'plot'],
  ['shop', 'store', 'boutique', 'magasin', 'loja'],
];

/** One-way widening: a general word also finds the specific kinds, not the reverse. */
const BROADER_TERMS: Record<string, string[]> = {
  phone: ['iphone', 'android', 'tablet'],
  computer: ['laptop', 'desktop', 'pc', 'ordinateur', 'computador'],
  ordinateur: ['laptop', 'desktop', 'pc'],
  computador: ['laptop', 'desktop', 'pc'],
  appliance: ['fridge', 'freezer', 'cooker', 'blender', 'microwave', 'fan'],
  furniture: ['chair', 'table', 'bed', 'sofa', 'wardrobe', 'desk'],
  power: ['solar', 'battery', 'inverter', 'generator'],
};

/** Word (stemmed) → the other words that count as the same word. */
const SYNONYMS: Map<string, Set<string>> = (() => {
  const map = new Map<string, Set<string>>();
  const link = (from: string, to: string) => {
    if (from === to) return;
    if (!map.has(from)) map.set(from, new Set());
    map.get(from)!.add(to);
  };
  for (const group of SYNONYM_GROUPS) {
    const stems = group.map((word) => stemWord(normalizeSearchText(word)));
    for (const a of stems) for (const b of stems) link(a, b);
  }
  for (const [general, specifics] of Object.entries(BROADER_TERMS)) {
    const from = stemWord(normalizeSearchText(general));
    for (const specific of specifics) link(from, stemWord(normalizeSearchText(specific)));
  }
  return map;
})();

/**
 * Edit distance with swapped neighbours counted as one slip (Damerau, optimal string
 * alignment). Stops early once it is clear the words are further apart than `limit`.
 */
export function editDistance(a: string, b: string, limit = 2): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => {
    const row = new Array<number>(cols).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j < cols; j += 1) d[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    let rowMin = Infinity;
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, d[i - 2][j - 2] + 1);
      }
      d[i][j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > limit) return limit + 1;
  }
  return d[a.length][b.length];
}

/**
 * Slips forgiven in a word of this length. Short words get none: "rice" and "price" are
 * one letter apart, and so are "rice" and "nice", so a four-letter word must be typed
 * right (or as the start of a longer word).
 */
function typoAllowance(length: number): number {
  if (length >= 8) return 2;
  if (length >= 5) return 1;
  return 0;
}

/** How well one query word matches one field word, or 0 when it does not. */
function wordMatchStrength(queryWord: string, fieldWord: string): number {
  if (fieldWord === queryWord) return EXACT;
  if (queryWord.length >= 3 && fieldWord.startsWith(queryWord)) return PREFIX;
  if (SYNONYMS.get(queryWord)?.has(fieldWord)) return SYNONYM;
  const allowance = typoAllowance(queryWord.length);
  if (allowance > 0 && fieldWord.length >= 4 && fieldWord[0] === queryWord[0]) {
    if (editDistance(queryWord, fieldWord, allowance) <= allowance) return TYPO;
    // A half-typed word with a slip in it: "televi" with a typo still finds "television".
    if (fieldWord.length > queryWord.length) {
      const start = fieldWord.slice(0, queryWord.length + 1);
      const sameLength = fieldWord.slice(0, queryWord.length);
      if (
        editDistance(queryWord, sameLength, 1) <= 1 ||
        editDistance(queryWord, start, 1) <= 1
      ) {
        return TYPO * 0.9;
      }
    }
  }
  return 0;
}

interface SearchField {
  text: string;
  weight: number;
}

interface IndexedField {
  weight: number;
  words: string[];
}

interface IndexedItem {
  fields: IndexedField[];
  /** Every distinct word of the item, for the all-words-must-match rule. */
  allWords: string[];
  /** The item's first field (its title or name), for the exact-title bonus. */
  heading: string;
}

function indexFields(fields: SearchField[]): IndexedItem {
  const indexed = fields.map((field) => ({
    weight: field.weight,
    words: [...new Set(searchWords(field.text).map(stemWord))],
  }));
  return {
    fields: indexed,
    allWords: [...new Set(indexed.flatMap((field) => field.words))],
    heading: searchWords(fields[0]?.text ?? '').join(' '),
  };
}

/** Caches the indexed form of an item; a changed item is a new object, so it is re-indexed. */
function cachedIndex<T extends object>(
  cache: WeakMap<T, IndexedItem>,
  item: T,
  fields: (item: T) => SearchField[],
): IndexedItem {
  let indexed = cache.get(item);
  if (!indexed) {
    indexed = indexFields(fields(item));
    cache.set(item, indexed);
  }
  return indexed;
}

interface ParsedQuery {
  words: string[];
  phrase: string;
}

function parseQuery(query: string): ParsedQuery {
  const raw = searchWords(query);
  return { words: raw.map(stemWord), phrase: raw.join(' ') };
}

function bestStrength(queryWord: string, words: string[]): number {
  let best = 0;
  for (const word of words) {
    const strength = wordMatchStrength(queryWord, word);
    if (strength > best) best = strength;
    if (best === EXACT) break;
  }
  return best;
}

/**
 * The relevance of an indexed item for a query, or null when some query word matches
 * nothing at all. Every word has to match, so "jasmine rice" is not every rice listing.
 */
function scoreIndexed(item: IndexedItem, query: ParsedQuery): number | null {
  if (query.words.length === 0) return 0;
  for (const queryWord of query.words) {
    if (bestStrength(queryWord, item.allWords) === 0) return null;
  }
  let score = 0;
  for (const field of item.fields) {
    for (const queryWord of query.words) {
      score += bestStrength(queryWord, field.words) * field.weight;
    }
  }
  // A title that is the search, or starts with it, leads the results.
  if (item.heading === query.phrase) score += 8;
  else if (item.heading.startsWith(query.phrase)) score += 4;
  return score;
}

/** True when every query word appears in the text (whole, as a word start, or close to it). */
export function textMatchesQuery(text: string, query: string): boolean {
  const parsed = parseQuery(query);
  if (parsed.words.length === 0) return true;
  return scoreIndexed(indexFields([{ text, weight: 1 }]), parsed) !== null;
}

/** Relevance weight per field: a title hit outranks a description-only hit. */
function productSearchFields(product: Product): SearchField[] {
  const specs = product.specifications ?? {};
  return [
    { text: product.title, weight: 6 },
    { text: product.category, weight: 3 },
    { text: `${product.sellerName} ${product.sellerLocation}`, weight: 3 },
    { text: [...Object.keys(specs), ...Object.values(specs)].join(' '), weight: 2 },
    { text: (product.features ?? []).join(' '), weight: 2 },
    { text: product.description, weight: 1 },
  ];
}

const productIndex = new WeakMap<Product, IndexedItem>();

/** The product's relevance for a search, or null when it should not appear at all. */
export function productQueryScore(product: Product, query: string): number | null {
  return scoreIndexed(cachedIndex(productIndex, product, productSearchFields), parseQuery(query));
}

/** Whether a product should appear for a search. */
export function productMatchesQuery(product: Product, query: string): boolean {
  return productQueryScore(product, query) !== null;
}

/** Higher is more relevant; 0 for a product that does not match. */
export function productSearchScore(product: Product, query: string): number {
  return productQueryScore(product, query) ?? 0;
}

/**
 * The products that match, most relevant first. Each product is scored once, rather
 * than once per comparison inside a sort.
 */
export function rankProducts(products: Product[], query: string): Product[] {
  const parsed = parseQuery(query);
  if (parsed.words.length === 0) return products;
  const scored: Array<{ product: Product; score: number; order: number }> = [];
  products.forEach((product, order) => {
    const score = scoreIndexed(cachedIndex(productIndex, product, productSearchFields), parsed);
    if (score !== null) scored.push({ product, score, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map((entry) => entry.product);
}

function storeSearchFields(store: VendorStore): SearchField[] {
  return [
    { text: store.name, weight: 6 },
    { text: store.tagline ?? '', weight: 3 },
    { text: `${store.locationHub} ${store.province} ${store.streetAddress}`, weight: 2 },
    { text: store.description ?? '', weight: 1 },
  ];
}

const storeIndex = new WeakMap<VendorStore, IndexedItem>();

/** Store directory search uses the same rules as the product catalog. */
export function storeMatchesQuery(store: VendorStore, query: string): boolean {
  return scoreIndexed(cachedIndex(storeIndex, store, storeSearchFields), parseQuery(query)) !== null;
}

/** Stores that match, most relevant first. */
export function rankStores(stores: VendorStore[], query: string): VendorStore[] {
  const parsed = parseQuery(query);
  if (parsed.words.length === 0) return [];
  return stores
    .map((store, order) => ({
      store,
      order,
      score: scoreIndexed(cachedIndex(storeIndex, store, storeSearchFields), parsed),
    }))
    .filter((entry): entry is { store: VendorStore; order: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.store);
}

function serviceSearchFields(service: BlueCollarService): SearchField[] {
  return [
    { text: service.title, weight: 6 },
    { text: `${service.tradeCategory} ${service.skills.join(' ')}`, weight: 4 },
    { text: service.providerName, weight: 3 },
    { text: `${service.locationHub} ${(service.coverageAreas ?? []).join(' ')}`, weight: 2 },
    { text: service.description ?? '', weight: 1 },
  ];
}

const serviceIndex = new WeakMap<BlueCollarService, IndexedItem>();

/** Technicians and trades, searched with the same rules as products. */
export function rankServices(services: BlueCollarService[], query: string): BlueCollarService[] {
  const parsed = parseQuery(query);
  if (parsed.words.length === 0) return services;
  return services
    .map((service, order) => ({
      service,
      order,
      score: scoreIndexed(cachedIndex(serviceIndex, service, serviceSearchFields), parsed),
    }))
    .filter(
      (entry): entry is { service: BlueCollarService; order: number; score: number } => entry.score !== null,
    )
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.service);
}

/**
 * Whether any item whose text is given matches; for lists with their own fields, such as
 * property listings, where the caller lays out the text and weights.
 */
export function fieldsMatchQuery(fields: SearchField[], query: string): boolean {
  const parsed = parseQuery(query);
  if (parsed.words.length === 0) return true;
  return scoreIndexed(indexFields(fields), parsed) !== null;
}

/**
 * A spelling to offer when a search finds nothing: each query word that matches no word
 * in the catalog is swapped for the closest catalog word, if one is close enough.
 * Returns null when there is nothing better to suggest.
 */
export function suggestQuery(query: string, catalogTexts: string[]): string | null {
  const rawWords = searchWords(query);
  if (rawWords.length === 0) return null;
  const vocabulary = new Map<string, string>();
  for (const text of catalogTexts) {
    for (const word of searchWords(text)) {
      if (word.length >= 3 && !/^\d+$/.test(word)) vocabulary.set(stemWord(word), word);
    }
  }
  let changed = false;
  const suggested = rawWords.map((raw) => {
    const stem = stemWord(raw);
    for (const known of vocabulary.keys()) {
      if (wordMatchStrength(stem, known) > 0) return raw;
    }
    let best: { word: string; distance: number } | null = null;
    // One slip more than search itself forgives, since this is only offered, not applied.
    const limit = typoAllowance(raw.length) + 1;
    for (const [known, display] of vocabulary) {
      const distance = editDistance(stem, known, limit);
      if (distance <= limit && (!best || distance < best.distance)) best = { word: display, distance };
    }
    if (best) {
      changed = true;
      return best.word;
    }
    return raw;
  });
  return changed ? suggested.join(' ') : null;
}
