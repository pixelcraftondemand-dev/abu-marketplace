import React, { useMemo, useState } from 'react';
import { Tag } from 'lucide-react';
import type { Category, ItemCondition, UserProfile } from '../types';
import { api, type StoreSubmission } from '../services/api';
import { suggestCategory } from '../lib/autoCategory';
import { PRODUCT_CATEGORIES } from '../lib/categories';
import { describeFailure } from '../lib/describeFailure';
import { countryLabel, i18nKey, t } from '../lib/i18n';
import { validateItem, type ItemDetails, type ItemErrors } from '../lib/itemForm';
import { prefillFor, rememberDetails } from '../lib/savedDetails';
import { hasErrors } from '../lib/serviceForms';
import { COUNTRIES, countryInfo, currencyOf, type CountryCode } from '../lib/westAfrica';
import { Problem, actionButton } from './FeedbackForms';
import { FieldError, FormField } from './FormField';
import { ImageField } from './ImageField';

const CONDITIONS: Array<{ value: ItemCondition; label: string }> = [
  { value: 'brand_new', label: i18nKey('Brand New in Box') },
  { value: 'like_new', label: i18nKey('Like New / Refurbished') },
  { value: 'used', label: i18nKey('Gently Used') },
];
const FIELDS: Array<keyof ItemDetails> = ['title', 'image', 'price', 'stock', 'sellerName', 'phone', 'place'];

/**
 * Puts one item up for sale without opening a store. Only what the seller typed is sent: a blank
 * price or a missing photo is asked for, never filled in with something that is not true.
 */
export const SingleItemForm: React.FC<{
  currentUser?: UserProfile | null;
  country: CountryCode;
  onSent: (submission: StoreSubmission) => void;
}> = ({ currentUser, country: home, onSent }) => {
  const known = useMemo(() => prefillFor(currentUser), [currentUser]);
  const [country, setCountry] = useState<CountryCode>(home);
  const [draft, setDraft] = useState<ItemDetails>({
    title: '',
    image: '',
    price: '',
    stock: '1',
    sellerName: known.name,
    phone: known.phone,
    place: '',
  });
  const [description, setDescription] = useState('');
  const [condition, setCondition] = useState<ItemCondition>('brand_new');
  const [chosenCategory, setChosenCategory] = useState<Category | ''>('');
  const [errors, setErrors] = useState<ItemErrors>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  // The seller's own words are the best hint about the shelf, until they pick one.
  const category = chosenCategory || (suggestCategory({ title: draft.title, description }).category as Category);

  const field = (name: keyof ItemDetails) => ({
    value: draft[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => set(name, event.target.value),
  });
  // A field's message clears as soon as it is fixed, not on the next press.
  const set = (name: keyof ItemDetails, value: string) => {
    setDraft((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const found = validateItem(draft, country);
    setErrors(found);
    setProblem('');
    if (hasErrors(found)) {
      const first = FIELDS.find((name) => found[name]);
      document.getElementById(`item-${first}`)?.focus();
      return;
    }
    setSending(true);
    try {
      const { submission } = await api.submitListing('product', {
        country,
        title: draft.title.trim(),
        category,
        priceSLE: Number(draft.price),
        stockCount: Number(draft.stock),
        image: draft.image.trim(),
        condition,
        description: description.trim(),
        sellerName: draft.sellerName.trim(),
        sellerPhone: draft.phone.trim(),
        sellerLocation: draft.place.trim(),
      });
      rememberDetails(currentUser?.id, { name: draft.sellerName, phone: draft.phone });
      onSent(submission);
    } catch (error) {
      setProblem(describeFailure(error, i18nKey('list this item')));
    } finally {
      setSending(false);
    }
  };

  const select = 'h-10 w-full rounded border border-[#DCE1E5] bg-white px-2 text-base focus:border-[#0B3B60] sm:text-xs';

  return (
    <form onSubmit={submit} noValidate className="merchant-hub-form space-y-3.5 text-xs">
      <p className="text-[#2f4254] dark:text-slate-300">
        {t('Sell one item without opening a store. ABU checks it, then it goes live.')}
      </p>

      <FormField id="item-title" label={i18nKey('Item Title *')} error={errors.title}>
        <input type="text" maxLength={200} placeholder={t('e.g. iPhone 13 Pro 256GB Dual SIM')} {...field('title')} />
      </FormField>

      <div id="item-image" tabIndex={-1}>
        <ImageField label={i18nKey('Item Photo')} value={draft.image} onChange={(image) => set('image', image)} />
        {errors.image && <FieldError>{errors.image}</FieldError>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <FormField id="item-price" label={t('Price in {currency} *', { currency: currencyOf(country) })} error={errors.price}>
          <input type="number" inputMode="decimal" min="0" step="any" {...field('price')} />
        </FormField>
        <FormField id="item-stock" label={i18nKey('Stock available *')} error={errors.stock}>
          <input type="number" inputMode="numeric" min="1" step="1" {...field('stock')} />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="item-category" className="mb-1 block font-bold">{t('Category *')}</label>
          <select id="item-category" value={category} onChange={(event) => setChosenCategory(event.target.value as Category)} className={select}>
            {PRODUCT_CATEGORIES.map((entry) => (
              <option key={entry} value={entry}>
                {t(entry)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="item-condition" className="mb-1 block font-bold">{t('Item Condition *')}</label>
          <select id="item-condition" value={condition} onChange={(event) => setCondition(event.target.value as ItemCondition)} className={select}>
            {CONDITIONS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {t(entry.label)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="item-description" className="mb-1 block font-bold">{t('Item Description & Accessories Included')}</label>
        <textarea
          id="item-description"
          rows={3}
          maxLength={2000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder={t('Includes original charger, battery health 92%, available for pickup at...')}
          className="w-full rounded border border-[#DCE1E5] bg-white p-2 text-base focus:border-[#0B3B60] sm:text-xs"
        />
      </div>

      <div>
        <label htmlFor="item-country" className="mb-1 block font-bold">{t('Country you sell in *')}</label>
        <select id="item-country" value={country} onChange={(event) => setCountry(event.target.value as CountryCode)} className={select}>
          {COUNTRIES.map((option) => (
            <option key={option.code} value={option.code}>
              {option.flag} {t('{country} · prices in {currency}', { country: countryLabel(option.code), currency: option.currency })}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FormField id="item-place" label={i18nKey('Where the item is *')} error={errors.place}>
          <input type="text" maxLength={80} autoComplete="address-level2" placeholder={countryInfo(country).mainCity} {...field('place')} />
        </FormField>
        <FormField id="item-sellerName" label={i18nKey('Your Name')} error={errors.sellerName}>
          <input type="text" maxLength={120} autoComplete="name" placeholder={t('e.g. Brima Kargbo')} {...field('sellerName')} />
        </FormField>
        <FormField id="item-phone" label={i18nKey('Phone / WhatsApp *')} error={errors.phone}>
          <input
            type="tel"
            inputMode="tel"
            maxLength={24}
            autoComplete="tel"
            placeholder={countryInfo(country).phoneExample}
            {...field('phone')}
          />
        </FormField>
      </div>

      {problem && <Problem>{problem}</Problem>}
      <button type="submit" disabled={sending} aria-busy={sending} className={actionButton('navy')}>
        <Tag className="h-4 w-4 text-[#8df7c1]" aria-hidden="true" />
        {sending ? t('Sending for review…') : t('Send for review')}
      </button>
    </form>
  );
};
