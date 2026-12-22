import { t } from './i18n.js';
import { phoneError } from './serviceForms.js';
import { HOME_COUNTRY, type CountryCode } from './westAfrica.js';

/**
 * The checks behind the form that puts one item up for sale. The screen shows these messages
 * next to the field and the API runs the same checks, so every item a buyer sees has a photo, a
 * price and someone to call.
 */
export interface ItemDetails {
  title: string;
  image: string;
  price: string;
  stock: string;
  sellerName: string;
  phone: string;
  place: string;
}

export type ItemErrors = Partial<Record<keyof ItemDetails, string>>;

export function validateItem(details: ItemDetails, country: CountryCode = HOME_COUNTRY): ItemErrors {
  const errors: ItemErrors = {};
  if (details.title.trim().length < 3) errors.title = t('Enter what you are selling.');
  if (!details.image.trim()) errors.image = t('Add a photo of the item, so buyers can see it.');
  if (!(Number(details.price) > 0)) errors.price = t('Enter a price greater than zero.');
  const stock = Number(details.stock);
  if (!Number.isInteger(stock) || stock < 1) errors.stock = t('Enter how many you have, as a whole number.');
  if (details.sellerName.trim().length < 2) errors.sellerName = t('Enter your name or your business name.');
  const phone = phoneError(details.phone, country);
  if (phone) errors.phone = phone;
  if (details.place.trim().length < 2) errors.place = t('Enter the town or area where the item is.');
  return errors;
}
