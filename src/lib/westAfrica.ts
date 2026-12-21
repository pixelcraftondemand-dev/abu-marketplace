/**
 * The 16 West African countries ABU is built for, their currencies and how money is
 * written in each. Shared by the server, the shop and the seller forms, so a price is
 * formatted the same way on a product card, in checkout and in an email.
 *
 * ABU launches in Sierra Leone first. Each other country opens when its `launched` switch
 * below is turned on; until then its visitors see a coming-soon page and may browse the
 * Sierra Leone shop.
 *
 * Each launched country is its own market: a shopper sees only that country's sellers, and
 * an order is delivered inside one country, in that country's currency. Anbarr Pay's
 * mobile money (Orange Money, Afrimoney) and ABU's riders are in Sierra Leone only, so
 * orders elsewhere are paid on delivery and delivered by the seller.
 */

export type CountryCode =
  | 'SL' | 'NG' | 'GH' | 'LR' | 'GM' | 'GN' | 'GW' | 'SN'
  | 'CI' | 'ML' | 'BF' | 'NE' | 'TG' | 'BJ' | 'CV' | 'MR';

export type CurrencyCode = 'SLE' | 'NGN' | 'GHS' | 'LRD' | 'GMD' | 'GNF' | 'XOF' | 'CVE' | 'MRU' | 'USD';

/**
 * Languages the shop is written in: the official languages of West Africa (English, French,
 * Portuguese, Arabic) and the most widely spoken local ones.
 */
export type LanguageCode = 'en' | 'fr' | 'pt' | 'ar' | 'ha' | 'yo' | 'ig' | 'kri' | 'wo' | 'tw' | 'ff' | 'bm';

/** The three languages every name below is written in; the others fall back to one of them. */
export type BaseLanguage = 'en' | 'fr' | 'pt';
export type LocalNames = Record<BaseLanguage, string> & Partial<Record<LanguageCode, string>>;

/** Where a language without its own country or currency names borrows them from. */
const NAME_FALLBACK: Record<LanguageCode, BaseLanguage> = {
  en: 'en', fr: 'fr', pt: 'pt', ar: 'fr', ha: 'en', yo: 'en', ig: 'en', kri: 'en', tw: 'en', wo: 'fr', ff: 'fr', bm: 'fr',
};

/** The locale dates are written in for each shop language; browsers without one use the next. */
export const DATE_LOCALE: Record<LanguageCode, string> = {
  en: 'en-GB', fr: 'fr-FR', pt: 'pt-PT', ar: 'ar', ha: 'ha', yo: 'yo', ig: 'ig', kri: 'en-SL', wo: 'wo', tw: 'ak', ff: 'ff', bm: 'bm',
};

/** A name in the shop language, or in the language it falls back to. */
export function localName(names: LocalNames, language: LanguageCode): string {
  return names[language] ?? names[NAME_FALLBACK[language] ?? 'en'];
}

export interface Country {
  code: CountryCode;
  /**
   * The launch switch. On: the country is its own market, with its own sellers, currency
   * and language, and orders can be delivered there. Off: its visitors see "coming soon"
   * and browse the Sierra Leone shop, the location picker marks it "Coming soon", and the
   * server refuses orders to it. Sierra Leone, the home market, always stays on.
   */
  launched: boolean;
  /** Name in English, French, Portuguese and, where written, other shop languages. */
  name: LocalNames;
  currency: CurrencyCode;
  /** The shop language a visitor from here sees first. */
  language: LanguageCode;
  /** International dialling code, without the plus. */
  dialCode: string;
  /** The city a new store or delivery address defaults to. */
  mainCity: string;
  flag: string;
  /** How many digits a mobile number has after the country code. */
  phoneDigits: [number, number];
  /** Whether people write a leading 0 before the number at home (076…, 0803…). */
  trunkZero: boolean;
  /** A made-up number in the local style, for form hints. */
  phoneExample: string;
}

export const HOME_COUNTRY: CountryCode = 'SL';

/** Sierra Leone first (ABU's home), then the rest alphabetically by English name. */
export const COUNTRIES: Country[] = [
  { code: 'SL', launched: true, name: { en: 'Sierra Leone', fr: 'Sierra Leone', pt: 'Serra Leoa', ar: 'سيراليون' }, currency: 'SLE', language: 'en', dialCode: '232', mainCity: 'Freetown', flag: '🇸🇱', phoneDigits: [8, 8], trunkZero: true, phoneExample: '76 123 456' },
  { code: 'BJ', launched: false, name: { en: 'Benin', fr: 'Bénin', pt: 'Benim', ar: 'بنين' }, currency: 'XOF', language: 'fr', dialCode: '229', mainCity: 'Cotonou', flag: '🇧🇯', phoneDigits: [8, 10], trunkZero: false, phoneExample: '01 97 12 34 56' },
  { code: 'BF', launched: false, name: { en: 'Burkina Faso', fr: 'Burkina Faso', pt: 'Burkina Faso', ar: 'بوركينا فاسو' }, currency: 'XOF', language: 'fr', dialCode: '226', mainCity: 'Ouagadougou', flag: '🇧🇫', phoneDigits: [8, 8], trunkZero: false, phoneExample: '70 12 34 56' },
  { code: 'CV', launched: false, name: { en: 'Cabo Verde', fr: 'Cap-Vert', pt: 'Cabo Verde', ar: 'الرأس الأخضر' }, currency: 'CVE', language: 'pt', dialCode: '238', mainCity: 'Praia', flag: '🇨🇻', phoneDigits: [7, 7], trunkZero: false, phoneExample: '991 12 34' },
  { code: 'CI', launched: false, name: { en: "Côte d'Ivoire", fr: "Côte d'Ivoire", pt: 'Costa do Marfim', ar: 'ساحل العاج' }, currency: 'XOF', language: 'fr', dialCode: '225', mainCity: 'Abidjan', flag: '🇨🇮', phoneDigits: [10, 10], trunkZero: false, phoneExample: '07 07 12 34 56' },
  { code: 'GM', launched: false, name: { en: 'The Gambia', fr: 'Gambie', pt: 'Gâmbia', ar: 'غامبيا' }, currency: 'GMD', language: 'en', dialCode: '220', mainCity: 'Banjul', flag: '🇬🇲', phoneDigits: [7, 7], trunkZero: false, phoneExample: '770 1234' },
  { code: 'GH', launched: false, name: { en: 'Ghana', fr: 'Ghana', pt: 'Gana', ar: 'غانا' }, currency: 'GHS', language: 'en', dialCode: '233', mainCity: 'Accra', flag: '🇬🇭', phoneDigits: [9, 9], trunkZero: true, phoneExample: '24 123 4567' },
  { code: 'GN', launched: false, name: { en: 'Guinea', fr: 'Guinée', pt: 'Guiné', ar: 'غينيا' }, currency: 'GNF', language: 'fr', dialCode: '224', mainCity: 'Conakry', flag: '🇬🇳', phoneDigits: [9, 9], trunkZero: false, phoneExample: '620 12 34 56' },
  { code: 'GW', launched: false, name: { en: 'Guinea-Bissau', fr: 'Guinée-Bissau', pt: 'Guiné-Bissau', ar: 'غينيا بيساو' }, currency: 'XOF', language: 'pt', dialCode: '245', mainCity: 'Bissau', flag: '🇬🇼', phoneDigits: [9, 9], trunkZero: false, phoneExample: '955 12 34 56' },
  { code: 'LR', launched: false, name: { en: 'Liberia', fr: 'Libéria', pt: 'Libéria', ar: 'ليبيريا' }, currency: 'LRD', language: 'en', dialCode: '231', mainCity: 'Monrovia', flag: '🇱🇷', phoneDigits: [7, 9], trunkZero: true, phoneExample: '77 012 3456' },
  { code: 'ML', launched: false, name: { en: 'Mali', fr: 'Mali', pt: 'Mali', ar: 'مالي' }, currency: 'XOF', language: 'fr', dialCode: '223', mainCity: 'Bamako', flag: '🇲🇱', phoneDigits: [8, 8], trunkZero: false, phoneExample: '76 12 34 56' },
  // Arabic is Mauritania's official language.
  { code: 'MR', launched: false, name: { en: 'Mauritania', fr: 'Mauritanie', pt: 'Mauritânia', ar: 'موريتانيا' }, currency: 'MRU', language: 'ar', dialCode: '222', mainCity: 'Nouakchott', flag: '🇲🇷', phoneDigits: [8, 8], trunkZero: false, phoneExample: '22 12 34 56' },
  { code: 'NE', launched: false, name: { en: 'Niger', fr: 'Niger', pt: 'Níger', ar: 'النيجر' }, currency: 'XOF', language: 'fr', dialCode: '227', mainCity: 'Niamey', flag: '🇳🇪', phoneDigits: [8, 8], trunkZero: false, phoneExample: '90 12 34 56' },
  { code: 'NG', launched: false, name: { en: 'Nigeria', fr: 'Nigéria', pt: 'Nigéria', ar: 'نيجيريا' }, currency: 'NGN', language: 'en', dialCode: '234', mainCity: 'Lagos', flag: '🇳🇬', phoneDigits: [10, 10], trunkZero: true, phoneExample: '803 123 4567' },
  { code: 'SN', launched: false, name: { en: 'Senegal', fr: 'Sénégal', pt: 'Senegal', ar: 'السنغال' }, currency: 'XOF', language: 'fr', dialCode: '221', mainCity: 'Dakar', flag: '🇸🇳', phoneDigits: [9, 9], trunkZero: false, phoneExample: '77 123 45 67' },
  { code: 'TG', launched: false, name: { en: 'Togo', fr: 'Togo', pt: 'Togo', ar: 'توغو' }, currency: 'XOF', language: 'fr', dialCode: '228', mainCity: 'Lomé', flag: '🇹🇬', phoneDigits: [8, 8], trunkZero: false, phoneExample: '90 12 34 56' },
];

const COUNTRY_BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

/** The countries ABU has launched in, Sierra Leone first: the switches above. */
export const LAUNCHED_COUNTRIES: readonly CountryCode[] = COUNTRIES.filter((country) => country.launched).map(
  (country) => country.code,
);

/**
 * Whether ABU has launched in a country. The shop passes the list the server sent with
 * the visitor's country, so a shop page opened before a launch still learns of it.
 */
export function isLaunched(code: CountryCode, launched: readonly CountryCode[] = LAUNCHED_COUNTRIES): boolean {
  return launched.includes(code);
}

/**
 * A launched-country list from the server's reply. Anything unusable gives the switches
 * above; Sierra Leone is always in it, since visitors from elsewhere browse its shop.
 */
export function toLaunchedCountries(value: unknown): CountryCode[] {
  if (!Array.isArray(value)) return [...LAUNCHED_COUNTRIES];
  const codes = value.map((code) => (typeof code === 'string' ? code.trim().toUpperCase() : '')).filter(isCountryCode);
  return COUNTRIES.map((country) => country.code).filter((code) => code === HOME_COUNTRY || codes.includes(code));
}

export interface Currency {
  code: CurrencyCode;
  name: LocalNames;
  /** What is written next to the amount. */
  mark: string;
  /** Whether the mark comes after the amount ("25 000 F CFA") or before it ("₦25,000"). */
  markAfter: boolean;
  /** A space between the mark and the amount. */
  spaced: boolean;
}

export const CURRENCIES: Record<CurrencyCode, Currency> = {
  // "SLE 15,000" is how the shop has always written leones; it stays that way.
  SLE: { code: 'SLE', name: { en: 'Sierra Leonean leone', fr: 'leone sierra-léonais', pt: 'leone serra-leonês', ar: 'ليون سيراليوني' }, mark: 'SLE', markAfter: false, spaced: true },
  NGN: { code: 'NGN', name: { en: 'Nigerian naira', fr: 'naira nigérian', pt: 'naira nigeriana', ar: 'نايرا نيجيرية' }, mark: '₦', markAfter: false, spaced: false },
  GHS: { code: 'GHS', name: { en: 'Ghanaian cedi', fr: 'cedi ghanéen', pt: 'cedi ganês', ar: 'سيدي غاني' }, mark: 'GH₵', markAfter: false, spaced: false },
  LRD: { code: 'LRD', name: { en: 'Liberian dollar', fr: 'dollar libérien', pt: 'dólar liberiano', ar: 'دولار ليبيري' }, mark: 'L$', markAfter: false, spaced: false },
  GMD: { code: 'GMD', name: { en: 'Gambian dalasi', fr: 'dalasi gambien', pt: 'dalasi gambiano', ar: 'دالاسي غامبي' }, mark: 'D', markAfter: false, spaced: true },
  GNF: { code: 'GNF', name: { en: 'Guinean franc', fr: 'franc guinéen', pt: 'franco guineense', ar: 'فرنك غيني' }, mark: 'GNF', markAfter: true, spaced: true },
  XOF: { code: 'XOF', name: { en: 'West African CFA franc', fr: 'franc CFA', pt: 'franco CFA', ar: 'فرنك غرب أفريقي' }, mark: 'F CFA', markAfter: true, spaced: true },
  CVE: { code: 'CVE', name: { en: 'Cape Verdean escudo', fr: 'escudo cap-verdien', pt: 'escudo cabo-verdiano', ar: 'إسكودو الرأس الأخضر' }, mark: 'CVE', markAfter: true, spaced: true },
  // Not a country's own currency: for shoppers who think in dollars (common in Liberia).
  USD: { code: 'USD', name: { en: 'US dollar', fr: 'dollar américain', pt: 'dólar americano', ar: 'دولار أمريكي' }, mark: '$', markAfter: false, spaced: false },
  MRU: { code: 'MRU', name: { en: 'Mauritanian ouguiya', fr: 'ouguiya mauritanien', pt: 'uguia mauritana', ar: 'أوقية موريتانية' }, mark: 'MRU', markAfter: true, spaced: true },
};

/** Number grouping per shop language: 15,000 · 15 000 · 15.000. */
const NUMBER_LOCALE: Record<LanguageCode, string> = {
  en: 'en-US', fr: 'fr-FR', pt: 'pt-PT', ar: 'fr-FR', ha: 'en-US', yo: 'en-US', ig: 'en-US', kri: 'en-US', tw: 'en-US',
  wo: 'fr-FR', ff: 'fr-FR', bm: 'fr-FR',
};

export function isCountryCode(value: unknown): value is CountryCode {
  return typeof value === 'string' && COUNTRY_BY_CODE.has(value as CountryCode);
}

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && value in CURRENCIES;
}

/** A country from a stored or sent code; anything unknown is Sierra Leone. */
export function toCountryCode(value: unknown): CountryCode {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return isCountryCode(code) ? code : HOME_COUNTRY;
}

export function countryInfo(code: CountryCode): Country {
  return COUNTRY_BY_CODE.get(code) ?? COUNTRY_BY_CODE.get(HOME_COUNTRY)!;
}

export function currencyOf(country: CountryCode): CurrencyCode {
  return countryInfo(country).currency;
}

export function countryName(code: CountryCode, language: LanguageCode = 'en'): string {
  return localName(countryInfo(code).name, language);
}

/** Writes an amount the way it is written in that currency: "SLE 15,000", "25 000 F CFA". */
export function formatMoney(amount: number, currency: CurrencyCode = 'SLE', language: LanguageCode = 'en'): string {
  const info = CURRENCIES[currency] ?? CURRENCIES.SLE;
  const number = new Intl.NumberFormat(NUMBER_LOCALE[language], { maximumFractionDigits: 2 })
    .format(Number.isFinite(amount) ? amount : 0)
    // French grouping uses a narrow no-break space; keep it, but never let it wrap.
    .replace(/\s/g, ' ');
  const gap = info.spaced ? ' ' : '';
  return info.markAfter ? `${number}${gap}${info.mark}` : `${info.mark}${gap}${number}`;
}

/** Units of each currency per US dollar. */
export type ExchangeRates = Partial<Record<CurrencyCode, number>>;

/**
 * Converts between two currencies through the dollar rates, or returns null when either
 * rate is missing; callers then show no estimate rather than a wrong one.
 */
export function convertAmount(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRates | null | undefined,
): number | null {
  if (from === to) return amount;
  const fromRate = rates?.[from];
  const toRate = rates?.[to];
  if (!fromRate || !toRate || !Number.isFinite(amount)) return null;
  return (amount / fromRate) * toRate;
}

/**
 * Rounds an estimate to three significant figures (₦3,456 → ₦3,460), so it reads as the
 * approximation it is rather than a price someone could hold the seller to.
 */
export function roundEstimate(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  const step = 10 ** Math.max(0, magnitude - 2);
  return Math.round(value / step) * step;
}

/**
 * "≈ ₦3,460" for a shopper whose currency differs from the price's; null when the
 * currencies are the same or there is no rate to convert with.
 */
export function priceEstimate(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRates | null | undefined,
  language: LanguageCode = 'en',
): string | null {
  if (from === to) return null;
  const converted = convertAmount(amount, from, to, rates);
  if (converted === null) return null;
  return `≈ ${formatMoney(roundEstimate(converted), to, language)}`;
}

/**
 * Where a product is sold from. Listings saved before the expansion carry no country, and
 * those are all Sierra Leone's.
 */
export function listingCountry(item: { country?: unknown } | null | undefined): CountryCode {
  return toCountryCode(item?.country);
}

/** The currency a listing's price is in: its own, or its country's. */
export function listingCurrency(item: { country?: unknown; currency?: unknown } | null | undefined): CurrencyCode {
  if (isCurrencyCode(item?.currency)) return item.currency;
  return currencyOf(listingCountry(item));
}

/** Prefix of the delivery destination used for an order outside Sierra Leone. */
const COUNTRY_DESTINATION_PREFIX = 'country-';

/** The destination id for "delivered by the seller" in a country outside Sierra Leone. */
export function countryDestinationId(country: CountryCode): string {
  return `${COUNTRY_DESTINATION_PREFIX}${country.toLowerCase()}`;
}

/**
 * The country an order is delivered in, from its destination id. Sierra Leone's own
 * delivery areas (freetown-central, bo-town…) are Sierra Leone.
 */
export function destinationCountry(destinationId: string | null | undefined): CountryCode {
  const id = destinationId ?? '';
  if (!id.startsWith(COUNTRY_DESTINATION_PREFIX)) return HOME_COUNTRY;
  return toCountryCode(id.slice(COUNTRY_DESTINATION_PREFIX.length));
}

/** Where ABU's riders and Anbarr Pay mobile money work today. */
export function hasAbuDelivery(country: CountryCode): boolean {
  return country === HOME_COUNTRY;
}

/**
 * The visitor's country from the hosting platform's country header, when it is one of
 * ours; anything else (abroad, unknown) is null and the shop falls back to its default.
 */
export function westAfricanCountry(value: unknown): CountryCode | null {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return isCountryCode(code) ? code : null;
}

/**
 * The delivery destination for an order outside Sierra Leone: ABU has no riders there,
 * so the seller delivers inside their country and the shopper pays on delivery. The fee
 * is agreed with the seller, so the order itself carries none.
 */
export function sellerDeliveryDestination(country: CountryCode, language: LanguageCode = 'en') {
  const info = countryInfo(country);
  const label: Record<BaseLanguage, { name: string; transit: string; hub: string }> = {
    en: { name: `${info.name.en}: delivered by the seller`, transit: 'Agreed with the seller', hub: 'Seller delivery' },
    fr: { name: `${info.name.fr} : livré par le vendeur`, transit: 'Convenu avec le vendeur', hub: 'Livraison par le vendeur' },
    pt: { name: `${info.name.pt}: entregue pelo vendedor`, transit: 'Combinado com o vendedor', hub: 'Entrega pelo vendedor' },
  };
  const text = label[language === 'fr' || language === 'pt' ? language : NAME_FALLBACK[language] ?? 'en'];
  return {
    id: countryDestinationId(country),
    name: text.name,
    province: info.mainCity,
    transitTime: text.transit,
    deliveryFeeSLE: 0,
    hubName: text.hub,
    country,
  };
}

/** One seller-delivery destination per country outside Sierra Leone. */
export function sellerDeliveryDestinations(language: LanguageCode = 'en') {
  return COUNTRIES.filter((country) => !hasAbuDelivery(country.code)).map((country) =>
    sellerDeliveryDestination(country.code, language),
  );
}

/**
 * A phone number's national digits for this country: the country code and a written
 * leading 0 are dropped where the country uses one. In Côte d'Ivoire the 0 is part of
 * the number itself, so it stays.
 */
export function nationalPhoneDigits(raw: string, country: CountryCode = HOME_COUNTRY): string {
  const info = countryInfo(country);
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith(info.dialCode) && digits.length > info.phoneDigits[1]) {
    digits = digits.slice(info.dialCode.length);
  }
  if (info.trunkZero) while (digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

/** Whether a number has the right length for a mobile number in this country. */
export function isValidMobileNumber(raw: string, country: CountryCode = HOME_COUNTRY): boolean {
  const digits = nationalPhoneDigits(raw, country);
  const [min, max] = countryInfo(country).phoneDigits;
  return digits.length >= min && digits.length <= max;
}

/** Just the number, grouped the way the shop language groups it: 15,000 · 15 000 · 15.000. */
export function formatAmount(amount: number, language: LanguageCode = 'en'): string {
  return new Intl.NumberFormat(NUMBER_LOCALE[language], { maximumFractionDigits: 2 })
    .format(Number.isFinite(amount) ? amount : 0)
    .replace(/\s/g, ' ');
}

/**
 * The same amount with ordinary spaces, for email subjects, plain-text email and
 * messages, where some clients show a no-break space as a stray character.
 */
export function formatMoneyText(amount: number, currency: CurrencyCode, language: LanguageCode = 'en'): string {
  return formatMoney(amount, currency, language).replace(/[  ]/g, ' ');
}
