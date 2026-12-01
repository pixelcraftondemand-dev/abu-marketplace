import type { Category } from '../types.js';

/**
 * Every product category the homepage renders as its own section. A live product whose
 * category is not in this list still has to be shown, so the storefront collects those
 * into a final "More from the marketplace" shelf instead of dropping them.
 */
export const HOMEPAGE_SECTION_CATEGORIES: Category[] = [
  'Fashion & Footwear',
  'Solar & Power',
  'Phones & Tablets',
  'Home & Living',
  'Electronics & Audio',
  'Groceries & Non-Perishables',
  'Home & Office Furniture',
  'Appliances & Utensils',
  'Beauty, Perfumes & Hygiene',
  'Baby & Kids Toys',
  'Sports Gears & Jerseys',
  'Power Tools & Safety Gear',
  'Vehicles & E-Bikes',
  'Books, Art & Stationery',
];

/** Canonical product categories a merchant chooses when listing an item. */
export const PRODUCT_CATEGORIES: Category[] = [...HOMEPAGE_SECTION_CATEGORIES, 'Others'];

/**
 * Older merchant forms saved shortened category names ("Beauty & Health") that no
 * storefront section matched, so those products were live but invisible. Map the known
 * aliases onto the canonical categories, and keep anything unrecognised under "Others"
 * rather than letting it disappear from the catalog.
 */
const CATEGORY_ALIASES: Record<string, Category> = {
  'beauty & health': 'Beauty, Perfumes & Hygiene',
  'beauty & personal care': 'Beauty, Perfumes & Hygiene',
  'health & beauty': 'Beauty, Perfumes & Hygiene',
  'groceries & food': 'Groceries & Non-Perishables',
  'groceries': 'Groceries & Non-Perishables',
  'food & beverages': 'Groceries & Non-Perishables',
  'baby & kids': 'Baby & Kids Toys',
  'baby & kids toys': 'Baby & Kids Toys',
  'kids & toys': 'Baby & Kids Toys',
  'sports & outdoors': 'Sports Gears & Jerseys',
  'sports': 'Sports Gears & Jerseys',
  'building & hardware': 'Power Tools & Safety Gear',
  'tools & hardware': 'Power Tools & Safety Gear',
  'home & kitchen': 'Home & Living',
  'furniture': 'Home & Office Furniture',
  'phones': 'Phones & Tablets',
  'electronics': 'Electronics & Audio',
  'fashion': 'Fashion & Footwear',
  'vehicles': 'Vehicles & E-Bikes',
  'books & stationery': 'Books, Art & Stationery',
  'solar': 'Solar & Power',
  'solar & power backup': 'Solar & Power',
  'services': 'Blue Collar Services',
  'blue collar services': 'Blue Collar Services',
};

/** Resolves any stored category label to one the storefront knows how to render. */
export function normalizeCategory(value: string | null | undefined): Category {
  const raw = (value ?? '').trim();
  if (!raw) return 'Others';

  const canonical = PRODUCT_CATEGORIES.find(
    (category) => category.toLowerCase() === raw.toLowerCase(),
  );
  if (canonical) return canonical;

  return CATEGORY_ALIASES[raw.toLowerCase()] ?? 'Others';
}
