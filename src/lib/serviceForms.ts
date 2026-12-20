import { HOME_COUNTRY, countryInfo, isValidMobileNumber, nationalPhoneDigits, type CountryCode } from './westAfrica.js';
import { i18nKey, t } from './i18n.js';
import type { TradeCategory } from '../types.js';

/**
 * The checks behind the two services forms: booking an artisan and registering as one. The
 * screens show these messages next to the field, and the API runs the same checks, so a form
 * that skips the screen cannot get a bad booking or listing through.
 */

/** The trades an artisan can register under, in the order the form lists them. */
const TRADE_NAMES = {
  'Solar & Inverter Technician': i18nKey('Solar & Inverter Technician'),
  'Electrician & Generator': i18nKey('Electrician & Generator'),
  'AC & Refrigeration': i18nKey('AC & Refrigeration'),
  'Plumbing & Water Tanks': i18nKey('Plumbing & Water Tanks'),
  'Auto Mechanic & Diagnostics': i18nKey('Auto Mechanic & Diagnostics'),
  'Carpentry & Masonry': i18nKey('Carpentry & Masonry'),
  'Phone & Laptop Repair': i18nKey('Phone & Laptop Repair'),
} satisfies Record<TradeCategory, string>;

export const TRADE_CATEGORIES = Object.keys(TRADE_NAMES) as TradeCategory[];

export interface BookingDetails {
  customerName: string;
  customerPhone: string;
  location: string;
}

export type BookingErrors = Partial<Record<keyof BookingDetails, string>>;

export function validateBooking(details: BookingDetails, country: CountryCode = HOME_COUNTRY): BookingErrors {
  const errors: BookingErrors = {};
  if (details.customerName.trim().length < 2) errors.customerName = t('Enter your full name.');
  const phone = phoneError(details.customerPhone, country);
  if (phone) errors.customerPhone = phone;
  if (details.location.trim().length < 5) {
    errors.location = t('Enter the street and a landmark, so the artisan can find you.');
  }
  return errors;
}

export interface ArtisanDetails {
  title: string;
  providerName: string;
  phone: string;
  calloutFee: string;
  experienceYears: string;
  description: string;
}

export type ArtisanErrors = Partial<Record<keyof ArtisanDetails, string>>;

export const MIN_CALLOUT_FEE = 10;
export const MAX_EXPERIENCE_YEARS = 60;
export const MIN_DESCRIPTION = 20;

export function validateArtisan(details: ArtisanDetails, country: CountryCode = HOME_COUNTRY): ArtisanErrors {
  const errors: ArtisanErrors = {};
  if (details.title.trim().length < 5) errors.title = t('Give your service a title of at least 5 letters.');
  if (details.providerName.trim().length < 2) errors.providerName = t('Enter your name or your business name.');
  const phone = phoneError(details.phone, country);
  if (phone) errors.phone = phone;
  const fee = Number(details.calloutFee);
  if (!details.calloutFee.trim() || !Number.isFinite(fee) || fee < MIN_CALLOUT_FEE) {
    errors.calloutFee = t('Enter a fee of at least {min}.', { min: MIN_CALLOUT_FEE });
  }
  if (details.experienceYears.trim()) {
    const years = Number(details.experienceYears);
    if (!Number.isInteger(years) || years < 0 || years > MAX_EXPERIENCE_YEARS) {
      errors.experienceYears = t('Enter whole years, from 0 to {max}.', { max: MAX_EXPERIENCE_YEARS });
    }
  }
  if (details.description.trim().length < MIN_DESCRIPTION) {
    errors.description = t('Describe the work you do in a sentence or two.');
  }
  return errors;
}

export function hasErrors(errors: object): boolean {
  return Object.keys(errors).length > 0;
}

function phoneError(raw: string, country: CountryCode): string | null {
  if (!nationalPhoneDigits(raw, country)) return t('Enter a mobile number.');
  if (isValidMobileNumber(raw, country)) return null;
  return country === HOME_COUNTRY
    ? t('Enter an 8-digit Sierra Leone mobile number (for example 76 123 456).')
    : t('Enter a mobile number like {example}.', { example: countryInfo(country).phoneExample });
}

/** The number in full international form, for tel: links and messages: +23276123456. */
export function internationalPhone(raw: string, country: CountryCode = HOME_COUNTRY): string {
  const digits = nationalPhoneDigits(raw, country);
  return digits ? `+${countryInfo(country).dialCode}${digits}` : '';
}

/** A listing that has never had a job done through ABU has no real rating yet. */
export function hasRealRating(service: { completedJobs?: number; rating?: number }): boolean {
  return (service.completedJobs ?? 0) > 0 && (service.rating ?? 0) > 0;
}
