import {
  countryName,
  countryInfo,
  hasAbuDelivery,
  isValidMobileNumber,
  nationalPhoneDigits,
  HOME_COUNTRY,
  type CountryCode,
} from './westAfrica.js';
import { activeLanguage, t } from './i18n.js';

export interface DeliveryDetails {
  recipientName: string;
  phone: string;
  streetAddress: string;
  landmark: string;
}

export type DeliveryErrors = Partial<Record<keyof DeliveryDetails, string>>;

/** Sierra Leone mobile numbers are 8 digits after the country code and optional leading 0. */
export function normalizeSierraLeonePhone(raw: string): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.startsWith('232')) digits = digits.slice(3);
  while (digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

/**
 * A delivery order cannot be placed without a reachable recipient and an address a
 * rider can find. This is enforced before the checkout advances to payment and again
 * by the API, so a blank form can never reach order confirmation.
 */
export function validateDeliveryDetails(
  details: DeliveryDetails,
  country: CountryCode = HOME_COUNTRY,
): DeliveryErrors {
  const errors: DeliveryErrors = {};

  if (!details.recipientName.trim()) {
    errors.recipientName = t('Enter the recipient’s full name.');
  }

  // The number is checked against the country the order is delivered in.
  const phone = nationalPhoneDigits(details.phone, country);
  if (!phone) {
    errors.phone = t('Enter the recipient’s mobile number.');
  } else if (!isValidMobileNumber(details.phone, country)) {
    errors.phone =
      country === HOME_COUNTRY
        ? t('Enter an 8-digit Sierra Leone mobile number (for example 76 123 456).')
        : t('Enter a {country} mobile number (for example {example}).', {
            country: countryName(country, activeLanguage()),
            example: countryInfo(country).phoneExample,
          });
  }

  if (!details.streetAddress.trim()) {
    errors.streetAddress = t('Enter the street, quarter or address for delivery.');
  }

  if (!details.landmark.trim()) {
    errors.landmark = hasAbuDelivery(country)
      ? t('Add a nearby landmark so the rider can find the address.')
      : t('Add a nearby landmark so the seller can find the address.');
  }

  return errors;
}

export function hasDeliveryErrors(errors: DeliveryErrors): boolean {
  return Object.keys(errors).length > 0;
}
