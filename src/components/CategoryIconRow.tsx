import React from 'react';
import { Category, ViewMode } from '../types';

/** Short names for the row; the full category name stays on the results page. */
const CATEGORY_LABELS: Array<[Category, string]> = [
  ['Groceries & Non-Perishables', 'Groceries'],
  ['Fashion & Footwear', 'Fashion'],
  ['Phones & Tablets', 'Phones'],
  ['Electronics & Audio', 'Electronics'],
  ['Solar & Power', 'Solar & power'],
  ['Home & Living', 'Home'],
  ['Home & Office Furniture', 'Furniture'],
  ['Appliances & Utensils', 'Appliances'],
  ['Beauty, Perfumes & Hygiene', 'Beauty'],
  ['Baby & Kids Toys', 'Baby & kids'],
  ['Sports Gears & Jerseys', 'Sports'],
  ['Power Tools & Safety Gear', 'Tools'],
  ['Vehicles & E-Bikes', 'Vehicles'],
  ['Books, Art & Stationery', 'Books & art'],
  ['Others', 'More'],
];

export const categoryLabel = (category: Category): string =>
  CATEGORY_LABELS.find(([name]) => name === category)?.[1] ?? category;

interface CategoryIconRowProps {
  selectedCategory: Category;
  onSelectCategory: (cat: Category) => void;
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  /** Live listings per category; a category with nothing in it is not offered. */
  productCounts: Partial<Record<Category, number>>;
}

/** One quiet line of categories. Only aisles with something on the shelf are shown. */
export const CategoryIconRow: React.FC<CategoryIconRowProps> = ({
  selectedCategory,
  onSelectCategory,
  activeView,
  onSelectView,
  productCounts,
}) => {
  const inShop = activeView === 'marketplace';
  const items = [
    { key: 'all', label: 'All', active: inShop && selectedCategory === 'All', pick: () => onSelectCategory('All') },
    ...CATEGORY_LABELS.filter(([name]) => (productCounts[name] ?? 0) > 0 || selectedCategory === name).map(
      ([name, label]) => ({
        key: name as string,
        label,
        active: inShop && selectedCategory === name,
        pick: () => onSelectCategory(name),
      }),
    ),
  ];
  const places: Array<[ViewMode, string]> = [
    ['stores', 'Stores'],
    ['services', 'Artisans'],
    ['property', 'Property & vehicles'],
  ];

  const chip = 'h-10 shrink-0 rounded-full px-4 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00875A]';
  const idle = 'text-[#33434F] hover:bg-[#EDF1F4] dark:text-slate-300 dark:hover:bg-[#15222E]';

  return (
    <nav
      id="category-scroll-container"
      aria-label="Categories"
      className="scroll-mt-32 border-b border-[#E9EDF0] dark:border-[#1C2C3A]"
    >
      <div className="no-scrollbar mx-auto flex w-full max-w-[1280px] gap-1 overflow-x-auto px-3 py-2 sm:px-6">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.active}
            onClick={item.pick}
            className={`${chip} ${item.active ? 'bg-[#002541] text-white dark:bg-[#8df7c1] dark:text-[#002541]' : idle}`}
          >
            {item.label}
          </button>
        ))}
        {/* On larger screens these live in the header. */}
        {places.map(([view, label]) => (
          <button key={view} type="button" onClick={() => onSelectView(view)} className={`${chip} ${idle} md:hidden`}>
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
};
