import type { Category } from '../types.js';
import { PRODUCT_CATEGORIES, normalizeCategory } from './categories.js';

/**
 * Automatic product shelf placement.
 *
 * Every product the marketplace renders has to sit in one of the storefront's sections,
 * but sellers do not always pick the right one: some leave the field blank, some choose
 * "Others", and older forms saved labels the storefront never learned ("Beauty & Health").
 * This module reads the words a seller already wrote (title, description, keywords) and
 * works out the section the item belongs in, so nothing is live but invisible.
 *
 * It is deliberately deterministic and local — no API key, no network call — so the same
 * input always lands in the same section on the server, in the browser and in tests.
 */

/** A category a product may actually be filed under (not "All", not a service trade). */
export type ProductCategory = Exclude<Category, 'All' | 'Blue Collar Services'>;

/**
 * Terms that name a whole section rather than one kind of product. They still count, but
 * only lightly: "Home Theatre" belongs in Electronics & Audio, not Home & Living, and an
 * "iron" is usually an appliance even when the word appears in a description.
 */
const BROAD_TERMS = new Set([
  'home',
  'power',
  'top',
  'iron',
  'water',
  'machine',
  'oil',
  'pad',
  'file',
  'art',
  'cap',
  'bar',
  'fan',
  'ac',
  'tv',
  'car',
  'bike',
  'ball',
  'hair',
  'bed',
  'glass',
  'ring',
  'suit',
  // Sold with phones, laptops and speakers as often as on their own.
  'charger',
  'charging',
  'battery',
  'rechargeable',
]);

/**
 * The words that place a product. Multi-word terms are the reliable ones ("rice cooker",
 * "cooking oil", "safety boots"): they outrank the single word they contain, which keeps
 * appliances out of groceries and groceries out of appliances.
 */
const LEXICON: Array<{ category: ProductCategory; terms: string[] }> = [
  {
    category: 'Fashion & Footwear',
    terms: [
      'shirt', 't-shirt', 'polo', 'dress', 'gown', 'trouser', 'jeans', 'skirt', 'jacket',
      'coat', 'blouse', 'shoe', 'sneaker', 'sandal', 'slipper', 'boot', 'handbag', 'bag',
      'purse', 'wallet', 'belt', 'tie', 'hat', 'scarf', 'fabric', 'textile', 'ankara',
      'lace', 'kente', 'clothing', 'apparel', 'fashion', 'footwear', 'wristwatch',
      'sunglasses', 'jewellery', 'jewelry', 'necklace', 'earring', 'bracelet', 'leather',
    ],
  },
  {
    category: 'Solar & Power',
    terms: [
      'solar', 'solar panel', 'panel', 'inverter', 'photovoltaic', 'pv', 'battery',
      'generator', 'power bank', 'powerbank', 'charger', 'charging', 'rechargeable', 'ups',
      'surge protector', 'stabilizer', 'deep cycle', 'mppt', 'charge controller',
      'solar light', 'solar lamp', 'energy',
    ],
  },
  {
    category: 'Phones & Tablets',
    terms: [
      'phone', 'smartphone', 'iphone', 'android', 'samsung', 'tablet', 'ipad', 'sim card',
      'memory card', 'phone case', 'screen protector', 'screen guard', 'phone charger',
      'usb cable', 'charging cable', 'tecno', 'itel', 'infinix', 'redmi', 'xiaomi', 'nokia',
      'oppo', 'huawei',
    ],
  },
  {
    category: 'Electronics & Audio',
    terms: [
      'headphone', 'earphone', 'earbuds', 'speaker', 'soundbar', 'radio', 'television',
      'smart tv', 'amplifier', 'home theatre', 'home theater', 'bluetooth', 'camera',
      'dslr', 'playstation', 'xbox', 'game console', 'laptop', 'computer', 'desktop',
      'monitor', 'keyboard', 'mouse', 'router', 'wifi', 'modem', 'projector', 'drone',
      'smartwatch', 'dvd', 'cd player',
    ],
  },
  {
    category: 'Home & Living',
    terms: [
      'cookware', 'pot', 'pan', 'plate', 'bowl', 'cup', 'mug', 'curtain', 'rug', 'carpet',
      'mat', 'bedding', 'bedsheet', 'duvet', 'pillow', 'towel', 'blanket', 'decor',
      'vase', 'mirror', 'wall clock', 'storage box', 'laundry basket', 'broom', 'mop',
      'bucket', 'water bottle', 'flask', 'cooler', 'tableware',
    ],
  },
  {
    category: 'Groceries & Non-Perishables',
    terms: [
      'rice', 'beans', 'groundnut', 'peanut', 'cooking oil', 'palm oil', 'vegetable oil',
      'flour', 'sugar', 'salt', 'powdered milk', 'milk powder', 'pasta', 'spaghetti',
      'noodles', 'canned', 'tomato paste', 'seasoning', 'spice', 'pepper', 'biscuit',
      'cookie', 'snack', 'beverage', 'juice', 'bottled water', 'sachet water',
      'drinking water', 'tea', 'coffee', 'cereal', 'oats', 'garri', 'honey', 'chocolate',
      'sweets', 'provisions', 'grocery', 'groceries', 'foodstuff',
    ],
  },
  {
    category: 'Home & Office Furniture',
    terms: [
      'furniture', 'sofa', 'couch', 'chair', 'office chair', 'table', 'desk', 'wardrobe',
      'cupboard', 'cabinet', 'shelf', 'drawer', 'dresser', 'stool', 'bench', 'mattress',
      'recliner', 'bookcase', 'tv stand',
    ],
  },
  {
    category: 'Appliances & Utensils',
    terms: [
      'fridge', 'refrigerator', 'freezer', 'washing machine', 'washer', 'microwave',
      'oven', 'cooker', 'stove', 'gas cooker', 'kettle', 'blender', 'toaster',
      'pressing iron', 'fan', 'ceiling fan', 'air conditioner', 'air cooling', 'water dispenser',
      'water heater', 'rice cooker', 'pressure cooker', 'juicer', 'grinder',
      'sewing machine', 'vacuum cleaner', 'utensils', 'cutlery', 'appliance',
    ],
  },
  {
    category: 'Beauty, Perfumes & Hygiene',
    terms: [
      'perfume', 'cologne', 'fragrance', 'body spray', 'lotion', 'body lotion', 'cream',
      'face cream', 'soap', 'body wash', 'shower gel', 'shampoo', 'conditioner',
      'relaxer', 'wig', 'weave', 'makeup', 'make-up', 'lipstick', 'foundation',
      'cosmetics', 'skincare', 'toner', 'serum', 'deodorant', 'roll-on', 'toothpaste',
      'toothbrush', 'sanitary pad', 'shaving', 'razor', 'nail polish', 'manicure',
      'pedicure', 'vaseline', 'shea butter', 'hygiene',
    ],
  },
  {
    category: 'Baby & Kids Toys',
    terms: [
      'baby', 'infant', 'newborn', 'diaper', 'diapers', 'pampers', 'pram', 'stroller',
      'baby bottle', 'feeding bottle', 'baby food', 'toy', 'doll', 'lego', 'building blocks',
      'puzzle', 'teddy bear', 'kids', 'children', 'baby clothes',
    ],
  },
  {
    category: 'Sports Gears & Jerseys',
    terms: [
      'football', 'soccer', 'jersey', 'football boots', 'gym', 'dumbbell', 'barbell',
      'weights', 'yoga', 'yoga mat', 'treadmill', 'fitness', 'sport', 'sports',
      'basketball', 'volleyball', 'tennis', 'racket', 'racquet', 'cycling', 'exercise',
    ],
  },
  {
    category: 'Power Tools & Safety Gear',
    terms: [
      'drill', 'grinder', 'angle grinder', 'saw', 'circular saw', 'hammer', 'screwdriver',
      'spanner', 'wrench', 'pliers', 'toolbox', 'tool box', 'welding', 'welder', 'cement',
      'paint', 'ladder', 'safety helmet', 'safety boots', 'protective gloves', 'goggles',
      'industrial', 'compressor', 'water pump', 'hardware', 'nails', 'screws',
      'tape measure', 'cutter', 'chainsaw', 'lawn mower',
    ],
  },
  {
    category: 'Vehicles & E-Bikes',
    terms: [
      'vehicle', 'motorbike', 'motorcycle', 'bicycle', 'e-bike', 'ebike', 'electric bike',
      'scooter', 'tricycle', 'keke', 'tuk tuk', 'van', 'truck', 'pickup', 'suv', 'sedan',
      'tyre', 'tire', 'spare part', 'spare parts', 'engine', 'engine oil', 'gearbox',
      'brake', 'shock absorber', 'toyota', 'nissan', 'honda', 'mercedes', 'kia', 'hyundai',
      'yamaha', 'bajaj',
    ],
  },
  {
    category: 'Books, Art & Stationery',
    terms: [
      'book', 'novel', 'textbook', 'bible', 'quran', 'koran', 'dictionary', 'magazine',
      'comic', 'stationery', 'pen', 'pencil', 'notebook', 'notepad', 'paper', 'a4',
      'envelope', 'folder', 'stapler', 'painting', 'artwork', 'drawing', 'canvas', 'craft',
      'crayon', 'marker', 'calculator', 'exercise book', 'jotter',
    ],
  },
];

interface TermRule {
  category: ProductCategory;
  term: string;
  weight: number;
  pattern: RegExp;
}

function weightFor(term: string): number {
  if (BROAD_TERMS.has(term)) return 1;
  return term.includes(' ') ? 4 : 2;
}

/**
 * Matches a whole word (or phrase), allowing a plural "s"/"es" ending so "shoes" finds
 * "shoe". The boundary is what keeps "rice" out of "price" and "pen" out of "pension".
 */
function termPattern(term: string): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}(?:e?s)?(?=$|[^a-z0-9])`, 'i');
}

const RULES: TermRule[] = LEXICON.flatMap(({ category, terms }) =>
  terms.map((term) => ({ category, term, weight: weightFor(term), pattern: termPattern(term) })),
);

const TITLE_WEIGHT = 4;
const DESCRIPTION_WEIGHT = 1;
const KEYWORD_WEIGHT = 2;

export interface CategoryInput {
  category?: string | null;
  title?: string | null;
  description?: string | null;
  /** Extra text a caller wants considered, such as specifications or tags. */
  keywords?: Array<string | null | undefined> | null;
}

export interface CategorySuggestion {
  /** "Others" when the wording does not point anywhere. */
  category: ProductCategory;
  /** 0 when nothing matched; higher means the shelf is more certain. */
  confidence: number;
  matchedTerms: string[];
}

/**
 * Works out the section an item belongs in from the words already written about it.
 * Sellers' own category choices are not consulted here — see `categorizeProduct`.
 */
export function suggestCategory(input: CategoryInput): CategorySuggestion {
  const title = typeof input.title === 'string' ? input.title : '';
  const description = typeof input.description === 'string' ? input.description : '';
  const keywords = Array.isArray(input.keywords)
    ? input.keywords.filter((value): value is string => typeof value === 'string').join(' ')
    : '';
  if (!title.trim() && !description.trim() && !keywords.trim()) {
    return { category: 'Others', confidence: 0, matchedTerms: [] };
  }

  const scores = new Map<ProductCategory, number>();
  const matches = new Map<ProductCategory, string[]>();

  for (const rule of RULES) {
    let score = 0;
    if (rule.pattern.test(title)) score += rule.weight * TITLE_WEIGHT;
    if (description && rule.pattern.test(description)) score += rule.weight * DESCRIPTION_WEIGHT;
    if (keywords && rule.pattern.test(keywords)) score += rule.weight * KEYWORD_WEIGHT;
    if (score === 0) continue;

    scores.set(rule.category, (scores.get(rule.category) ?? 0) + score);
    const list = matches.get(rule.category) ?? [];
    if (!list.includes(rule.term)) list.push(rule.term);
    matches.set(rule.category, list);
  }

  const ranked = [...scores.entries()].sort(
    (a, b) =>
      b[1] - a[1] ||
      PRODUCT_CATEGORIES.indexOf(a[0]) - PRODUCT_CATEGORIES.indexOf(b[0]),
  );

  if (ranked.length === 0) return { category: 'Others', confidence: 0, matchedTerms: [] };

  const [category, topScore] = ranked[0];
  const secondScore = ranked[1]?.[1] ?? 0;
  const confidence = Math.round((topScore / (topScore + secondScore + 2)) * 100) / 100;

  return {
    category,
    confidence,
    matchedTerms: (matches.get(category) ?? []).slice(0, 8),
  };
}

/**
 * The shelf a product should sit on: a real choice made by the seller wins, anything
 * blank, "Others", an old alias or an unknown label is worked out from the wording.
 */
export function categorizeProduct(input: CategoryInput): ProductCategory {
  const explicit = normalizeCategory(input.category);
  if (explicit !== 'Others' && PRODUCT_CATEGORIES.includes(explicit)) {
    return explicit as ProductCategory;
  }
  return suggestCategory(input).category;
}
