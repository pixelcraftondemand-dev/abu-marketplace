/**
 * The shop's languages: English, French and Portuguese, the official languages of the 16
 * West African countries ABU serves.
 *
 * Text is written in English in the components and passed through `t()`. English needs no
 * dictionary; the French and Portuguese one is a separate chunk loaded only when a shopper
 * switches, so an English visitor on a data bundle downloads nothing extra. A string the
 * dictionary does not have yet shows in English rather than breaking.
 *
 * `t()` reads the active language set by the app on every render, so it works in event
 * handlers and helpers as well as in JSX, with no hook to thread through.
 */
import { CURRENCIES, countryName, type CountryCode, type CurrencyCode, type LanguageCode } from './westAfrica.js';

export type { LanguageCode };

export const LANGUAGES: ReadonlyArray<{ code: LanguageCode; name: string; short: string }> = [
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'fr', name: 'Français', short: 'FR' },
  { code: 'pt', name: 'Português', short: 'PT' },
];

export const LANGUAGE_STORAGE_KEY = 'abu_language';

let active: LanguageCode = 'en';
const dictionaries: Partial<Record<LanguageCode, ReadonlyMap<string, string>>> = {};

export function isLanguageCode(value: unknown): value is LanguageCode {
  return value === 'en' || value === 'fr' || value === 'pt';
}

/** Set by the app at the top of each render, before any component reads it. */
export function setActiveLanguage(language: LanguageCode): void {
  active = language;
}

export function activeLanguage(): LanguageCode {
  return active;
}

/** Fills `{name}` placeholders. Unknown placeholders are left as written. */
export function interpolate(text: string, vars?: Record<string, string | number | null | undefined>): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name];
    return value === undefined || value === null ? match : String(value);
  });
}

/** The text in the active language, or the English text when there is no translation. */
export function t(text: string, vars?: Record<string, string | number | null | undefined>): string {
  const dictionary = active === 'en' ? undefined : dictionaries[active];
  return interpolate(dictionary?.get(text) ?? text, vars);
}

export function languageIsLoaded(language: LanguageCode): boolean {
  return language === 'en' || Boolean(dictionaries[language]);
}

/** Loads the French and Portuguese dictionary once. English needs nothing. */
export async function loadLanguage(language: LanguageCode): Promise<void> {
  if (languageIsLoaded(language)) return;
  const { TRANSLATIONS } = await import('./translations.js');
  installTranslations(TRANSLATIONS);
}

/** Installs a dictionary of [English, French, Portuguese] rows (also used by tests). */
export function installTranslations(rows: ReadonlyArray<readonly [string, string, string]>): void {
  dictionaries.fr = new Map(rows.map(([en, fr]) => [en, fr]));
  dictionaries.pt = new Map(rows.map(([en, , pt]) => [en, pt]));
}

/** The language the shopper chose before, if any. */
export function savedLanguage(): LanguageCode | null {
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguageCode(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveLanguage(language: LanguageCode): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Private mode or a full quota: the choice lasts for this visit only.
  }
}

/** French or Portuguese when the browser asks for it first; otherwise null. */
export function browserLanguage(): LanguageCode | null {
  if (typeof navigator === 'undefined') return null;
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const base = String(tag || '').slice(0, 2).toLowerCase();
    if (base === 'fr' || base === 'pt') return base;
    if (base === 'en') return 'en';
  }
  return null;
}

/**
 * Marks English text defined outside a component (a menu list, a status table) so the
 * dictionary check finds it. It returns the text unchanged; show it with t(value).
 */
export function i18nKey<T extends string>(text: T): T {
  return text;
}

/** A country's name in the shop language: "Senegal", "Sénégal", "Senegal". */
export function countryLabel(code: CountryCode): string {
  return countryName(code, active);
}

/** A currency's name in the shop language: "Nigerian naira", "naira nigérian". */
export function currencyLabel(code: CurrencyCode): string {
  return (CURRENCIES[code] ?? CURRENCIES.SLE).name[active];
}

/**
 * The product categories, as products store them. They are shown through t(category);
 * listing them here puts them in the dictionary check.
 */
export const CATEGORY_NAMES = [
  i18nKey('All'),
  i18nKey('Solar & Power'),
  i18nKey('Phones & Tablets'),
  i18nKey('Electronics & Audio'),
  i18nKey('Home & Living'),
  i18nKey('Fashion & Footwear'),
  i18nKey('Groceries & Non-Perishables'),
  i18nKey('Home & Office Furniture'),
  i18nKey('Appliances & Utensils'),
  i18nKey('Beauty, Perfumes & Hygiene'),
  i18nKey('Baby & Kids Toys'),
  i18nKey('Sports Gears & Jerseys'),
  i18nKey('Power Tools & Safety Gear'),
  i18nKey('Vehicles & E-Bikes'),
  i18nKey('Books, Art & Stationery'),
  i18nKey('Blue Collar Services'),
  i18nKey('Others'),
] as const;

/** Delivery times as the location list writes them; shown through t(time). */
export const DELIVERY_TIMES = [
  i18nKey('Same-Day (2–4 hrs)'),
  i18nKey('Same-Day (3–5 hrs)'),
  i18nKey('Same-Day (4–6 hrs)'),
  i18nKey('Next-Day (24 hrs)'),
  i18nKey('24–48 hrs'),
  i18nKey('48–72 hrs'),
] as const;
