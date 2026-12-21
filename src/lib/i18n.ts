/**
 * The shop's languages: the official languages of the 16 West African countries ABU serves
 * (English, French, Portuguese, Arabic) and the most widely spoken local ones.
 *
 * Text is written in English in the components and passed through `t()`. English needs no
 * dictionary; every other language is its own chunk, loaded only when a shopper switches, so
 * an English visitor on a data bundle downloads nothing extra. A string a dictionary does
 * not have yet shows in English rather than breaking.
 *
 * `t()` reads the active language set by the app on every render, so it works in event
 * handlers and helpers as well as in JSX, with no hook to thread through.
 */
import { CURRENCIES, countryName, localName, type CountryCode, type CurrencyCode, type LanguageCode } from './westAfrica.js';

export type { LanguageCode };

/** Each language under its own name. Official languages first, then local ones A–Z. */
export const LANGUAGES: ReadonlyArray<{ code: LanguageCode; name: string; short: string; rtl?: boolean }> = [
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'fr', name: 'Français', short: 'FR' },
  { code: 'pt', name: 'Português', short: 'PT' },
  { code: 'ar', name: 'العربية', short: 'AR', rtl: true },
  { code: 'bm', name: 'Bamanankan', short: 'BM' },
  { code: 'ha', name: 'Hausa', short: 'HA' },
  { code: 'ig', name: 'Igbo', short: 'IG' },
  { code: 'kri', name: 'Krio', short: 'KRI' },
  { code: 'ff', name: 'Pulaar', short: 'FF' },
  { code: 'tw', name: 'Twi', short: 'TW' },
  { code: 'wo', name: 'Wolof', short: 'WO' },
  { code: 'yo', name: 'Yorùbá', short: 'YO' },
];

/** Languages machine-translated so far: the menu says so until a native speaker checks them. */
export const MACHINE_TRANSLATED: ReadonlySet<LanguageCode> = new Set(['ar', 'bm', 'ha', 'ig', 'kri', 'ff', 'tw', 'wo', 'yo']);

const LANGUAGE_CODES = new Set<string>(LANGUAGES.map((language) => language.code));

/** Whether a language is written right to left (Arabic). */
export function isRightToLeft(language: LanguageCode): boolean {
  return Boolean(LANGUAGES.find((entry) => entry.code === language)?.rtl);
}

export const LANGUAGE_STORAGE_KEY = 'abu_language';

let active: LanguageCode = 'en';
const dictionaries: Partial<Record<LanguageCode, ReadonlyMap<string, string>>> = {};

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && LANGUAGE_CODES.has(value);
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

/** Each local language's dictionary, as its own chunk. */
const LOCAL_DICTIONARIES: Partial<Record<LanguageCode, () => Promise<{ DICTIONARY: Record<string, string> }>>> = {
  ar: () => import('./locales/ar.js'),
  bm: () => import('./locales/bm.js'),
  ha: () => import('./locales/ha.js'),
  ig: () => import('./locales/ig.js'),
  kri: () => import('./locales/kri.js'),
  ff: () => import('./locales/ff.js'),
  tw: () => import('./locales/tw.js'),
  wo: () => import('./locales/wo.js'),
  yo: () => import('./locales/yo.js'),
};

/** Loads a language's dictionary once. English needs nothing. */
export async function loadLanguage(language: LanguageCode): Promise<void> {
  if (languageIsLoaded(language)) return;
  const local = LOCAL_DICTIONARIES[language];
  if (local) {
    const { DICTIONARY } = await local();
    dictionaries[language] = new Map(Object.entries(DICTIONARY));
    return;
  }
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

/** Saves the shopper's language; null goes back to automatic (from where they are). */
export function saveLanguage(language: LanguageCode | null): void {
  try {
    if (language) localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    else localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  } catch {
    // Private mode or a full quota: the choice lasts for this visit only.
  }
}

/** Browser tags that name a shop language differently ("ak" is Akan, which Twi is part of). */
const TAG_ALIASES: Record<string, LanguageCode> = { ak: 'tw', ful: 'ff', bam: 'bm', hau: 'ha', yor: 'yo', ibo: 'ig', wol: 'wo' };

/** The first shop language the browser asks for; otherwise null. */
export function browserLanguage(): LanguageCode | null {
  if (typeof navigator === 'undefined') return null;
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const base = String(tag || '').split('-')[0].toLowerCase();
    const code = TAG_ALIASES[base] ?? base;
    if (isLanguageCode(code)) return code;
  }
  return null;
}

/**
 * The language for a shopper in a country, when they have not chosen one: a local language
 * their phone is set to wins, else the country's official language.
 */
export function automaticLanguage(officialLanguage: LanguageCode): LanguageCode {
  const fromBrowser = browserLanguage();
  if (fromBrowser && fromBrowser !== 'en' && fromBrowser !== 'fr' && fromBrowser !== 'pt') return fromBrowser;
  return officialLanguage;
}

export const CURRENCY_STORAGE_KEY = 'abu_currency';

/** The currency the shopper chose for estimates, if any; otherwise it follows their country. */
export function savedCurrency(): CurrencyCode | null {
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(CURRENCY_STORAGE_KEY);
    return value && value in CURRENCIES ? (value as CurrencyCode) : null;
  } catch {
    return null;
  }
}

export function saveCurrency(currency: CurrencyCode | null): void {
  try {
    if (currency) localStorage.setItem(CURRENCY_STORAGE_KEY, currency);
    else localStorage.removeItem(CURRENCY_STORAGE_KEY);
  } catch {
    // The choice lasts for this visit only.
  }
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
  return localName((CURRENCIES[code] ?? CURRENCIES.SLE).name, active);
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
