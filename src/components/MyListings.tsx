import React, { useState } from 'react';
import { ClipboardList, Loader2, RefreshCw, Store, Tag, Wrench } from 'lucide-react';
import type { BlueCollarService, Product } from '../types';
import { api, type StoreSubmission } from '../services/api';
import { describeFailure } from '../lib/describeFailure';
import { i18nKey, t } from '../lib/i18n';
import { sizedImage } from '../lib/imageUrl';
import { currencyOf, formatMoney, toCountryCode } from '../lib/westAfrica';
import { ActionButton, BOX, Problem, actionButton } from './FeedbackForms';

/** What changed on a live listing, or null when it was taken down. */
export type ListingChange = (listingId: string, patch: Record<string, unknown> | null) => void;

/** The note the server keeps on a listing its own seller removed. */
const TAKEN_DOWN_BY_OWNER = 'Taken down by you.';

const AMBER = 'bg-[#fff4e5] text-[#8a4b00] dark:bg-amber-950/40 dark:text-amber-200';
const GREEN = 'bg-[#F1FBF5] text-[#00704A] dark:bg-emerald-950/40 dark:text-emerald-200';
const RED = 'bg-[#ffdad6] text-[#ba1a1a] dark:bg-red-950/40 dark:text-red-300';
const GREY = 'bg-[#F4F6F8] text-[#41474d] dark:bg-[#1E2E3D] dark:text-slate-300';

function standing(listing: StoreSubmission): { label: string; className: string } {
  if (listing.status === 'approved') return { label: i18nKey('Live'), className: GREEN };
  if (listing.status === 'pending') return { label: i18nKey('Pending review'), className: AMBER };
  return listing.review_note === TAKEN_DOWN_BY_OWNER
    ? { label: i18nKey('Taken down'), className: GREY }
    : { label: i18nKey('Rejected'), className: RED };
}

const KIND = {
  store: { label: i18nKey('Store'), icon: Store },
  product: { label: i18nKey('Product'), icon: Tag },
  service: { label: i18nKey('Service'), icon: Wrench },
};

const day = (iso: string) => new Date(iso).toLocaleDateString([], { dateStyle: 'medium' });

/**
 * Everything this person put on ABU: what is live, what waits for a decision and why something
 * was turned down. A live item or service is changed or taken down from here; a store has its
 * own dashboard.
 */
export const MyListings: React.FC<{
  listings: StoreSubmission[];
  state: 'idle' | 'loading' | 'ready' | 'error';
  error: string;
  onReload: () => Promise<void>;
  onOpenStore: () => void;
  onChanged: ListingChange;
}> = ({ listings, state, error, onReload, onOpenStore, onChanged }) => (
  <div className="space-y-3 text-sm">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-base font-bold text-[#0B3B60] dark:text-[#8df7c1]">{t('My listings')}</h3>
      <button
        type="button"
        onClick={() => void onReload()}
        disabled={state === 'loading'}
        aria-busy={state === 'loading'}
        className="flex h-10 cursor-pointer items-center gap-1.5 rounded px-3 text-xs font-bold text-[#0B3B60] hover:bg-[#F4F6F8] disabled:opacity-50 dark:text-[#8df7c1] dark:hover:bg-[#152738]"
      >
        <RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true" />
        {state === 'loading' ? t('Refreshing…') : t('Refresh')}
      </button>
    </div>

    {state === 'error' && <Problem>{error}</Problem>}
    {state === 'loading' && listings.length === 0 && (
      <p className="flex items-center justify-center gap-2 py-8 text-[#5B6773] dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {t('Loading your listings…')}
      </p>
    )}
    {state === 'ready' && listings.length === 0 && (
      <div className="py-8 text-center text-[#5B6773] dark:text-slate-400">
        <ClipboardList className="mx-auto mb-2 h-8 w-8 opacity-50" aria-hidden="true" />
        <p>{t('Nothing here yet. Open a store, list an item or offer a service, and you follow it here.')}</p>
      </div>
    )}

    <ul className="space-y-2.5">
      {listings.map((listing) => (
        <Listing key={listing.id} listing={listing} onReload={onReload} onOpenStore={onOpenStore} onChanged={onChanged} />
      ))}
    </ul>
  </div>
);

const Listing: React.FC<{
  listing: StoreSubmission;
  onReload: () => Promise<void>;
  onOpenStore: () => void;
  onChanged: ListingChange;
}> = ({ listing, onReload, onOpenStore, onChanged }) => {
  const [editing, setEditing] = useState(false);
  const kind = KIND[listing.kind];
  const status = standing(listing);
  const live = listing.status === 'approved';
  const takenDown = listing.review_note === TAKEN_DOWN_BY_OWNER;
  const currency = currencyOf(toCountryCode(listing.payload?.country));
  const product = listing.kind === 'product' ? (listing.payload as Product | null) : null;
  const service = listing.kind === 'service' ? (listing.payload as BlueCollarService | null) : null;
  const picture = product?.image || (listing.kind === 'store' ? listing.logo : '') || '';

  const save = async (changes: Record<string, unknown>) => {
    const saved = await api.editListing(listing.created_store_id!, changes);
    onChanged(listing.created_store_id!, saved);
    setEditing(false);
    await onReload();
  };

  return (
    <li className="space-y-3 rounded-lg border border-[#DCE1E5] bg-white p-3.5 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
      <div className="flex items-start gap-3">
        {picture ? (
          <img
            src={sizedImage(picture, 128)}
            alt=""
            width={48}
            height={48}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-12 w-12 shrink-0 rounded border border-[#E3E9EF] object-cover dark:border-[#1C2C3A]"
          />
        ) : (
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded bg-[#eaf5ff] text-[#0B3B60] dark:bg-[#152738] dark:text-[#8df7c1]">
            <kind.icon className="h-5 w-5" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 break-words font-bold text-[#1A242D] dark:text-white">{listing.name}</p>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${status.className}`}>{t(status.label)}</span>
          </div>
          <p className="mt-0.5 text-xs text-[#5B6773] dark:text-slate-400">
            {t(kind.label)}, {day(listing.created_at)}
          </p>
          {product && (
            <p className="mt-1 text-xs">
              <strong className="text-[#0B3B60] dark:text-[#38BDF8]">{formatMoney(product.priceSLE, currency)}</strong>
              {' · '}
              {product.stockCount > 0 ? t('{0} in stock', { '0': product.stockCount }) : t('Sold out')}
            </p>
          )}
          {service && (
            <p className="mt-1 text-xs">
              <strong className="text-[#0B3B60] dark:text-[#38BDF8]">{formatMoney(service.calloutFeeSLE, currency)}</strong>
              {' · '}
              {service.isAvailableNow ? t('Available now') : t('Not taking jobs')}
            </p>
          )}
        </div>
      </div>

      {listing.status === 'pending' && (
        <p className="text-xs text-[#41474d] dark:text-slate-300">{t('ABU is checking it. You get an email with the decision.')}</p>
      )}
      {listing.status === 'rejected' && !takenDown && (
        <div className="rounded bg-[#ffdad6] p-2.5 text-xs text-[#7a1010] dark:bg-red-950/40 dark:text-red-200">
          <p className="break-words">
            <strong>{t('Why it was rejected')}:</strong> {listing.review_note || t('No reason was recorded.')}
          </p>
          <p className="mt-1">{t('Fix it, then send it again.')}</p>
        </div>
      )}
      {live && listing.review_note && (
        <p className="break-words text-xs text-[#41474d] dark:text-slate-300">
          <strong>{t('Note from the review team')}:</strong> {listing.review_note}
        </p>
      )}

      {live && listing.kind === 'store' && (
        <button type="button" onClick={onOpenStore} className={actionButton('navy')}>
          {t('My Store')}
        </button>
      )}
      {live && listing.payload && listing.kind !== 'store' && !editing && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setEditing(true)} className={actionButton('quiet')}>
            {t('Edit')}
          </button>
          <ActionButton
            tone="red"
            label={t('Take down')}
            question={
              service
                ? t('Take this off ABU? Jobs you already accepted still need to be done.')
                : t('Take this off ABU? Orders already placed still need to be delivered.')
            }
            fallback={t('Could not take the listing down. Please try again.')}
            onPress={async () => {
              await api.takeDownListing(listing.created_store_id!);
              onChanged(listing.created_store_id!, null);
              await onReload();
            }}
          />
          {service && (
            <div className="col-span-full">
              <ActionButton
                tone={service.isAvailableNow ? 'quiet' : 'green'}
                label={service.isAvailableNow ? t('Stop taking jobs for now') : t('I am taking jobs again')}
                fallback={t('Could not save your changes. Please try again.')}
                onPress={() => save({ isAvailableNow: !service.isAvailableNow })}
              />
            </div>
          )}
        </div>
      )}
      {editing && product && <ProductEditor product={product} currency={currency} onSave={save} onCancel={() => setEditing(false)} />}
      {editing && service && <ServiceEditor service={service} currency={currency} onSave={save} onCancel={() => setEditing(false)} />}
    </li>
  );
};

interface EditorProps {
  currency: string;
  onSave: (changes: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-xs">
    <span className="mb-1 block font-bold text-[#1A242D] dark:text-slate-200">{label}</span>
    {children}
  </label>
);

/** Sends only the fields that changed, so a sale made meanwhile keeps its place in the stock. */
const Editor: React.FC<Omit<EditorProps, 'currency'> & { changes: Record<string, unknown>; children: React.ReactNode }> = ({
  changes,
  onSave,
  onCancel,
  children,
}) => {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (saving) return;
        if (!Object.keys(changes).length) return onCancel();
        setSaving(true);
        setProblem('');
        try {
          await onSave(changes);
        } catch (error) {
          setProblem(describeFailure(error, i18nKey('save your changes')));
          setSaving(false);
        }
      }}
    >
      {children}
      {problem && <Problem>{problem}</Problem>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} aria-busy={saving} className={actionButton('green')}>
          {saving ? t('Saving…') : t('Save changes')}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className={`${actionButton('quiet')} max-w-28`}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  );
};

const ProductEditor: React.FC<EditorProps & { product: Product }> = ({ product, currency, onSave, onCancel }) => {
  const [price, setPrice] = useState(String(product.priceSLE));
  const [stock, setStock] = useState(String(product.stockCount));
  const [description, setDescription] = useState(product.description);
  const changes = {
    ...(Number(price) !== product.priceSLE ? { priceSLE: Number(price) } : {}),
    ...(Number(stock) !== product.stockCount ? { stockCount: Number(stock) } : {}),
    ...(description.trim() !== product.description.trim() ? { description: description.trim() } : {}),
  };
  return (
    <Editor changes={changes} onSave={onSave} onCancel={onCancel}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Price in {currency} *', { currency })}>
          <input required type="number" inputMode="decimal" min="0.01" step="any" value={price} onChange={(event) => setPrice(event.target.value)} className={BOX} />
        </Field>
        <Field label={t('Stock available *')}>
          <input required type="number" inputMode="numeric" min="0" step="1" value={stock} onChange={(event) => setStock(event.target.value)} className={BOX} />
        </Field>
      </div>
      <Field label={t('Description')}>
        <textarea rows={3} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} className={BOX} />
      </Field>
    </Editor>
  );
};

const ServiceEditor: React.FC<EditorProps & { service: BlueCollarService }> = ({ service, currency, onSave, onCancel }) => {
  const [fee, setFee] = useState(String(service.calloutFeeSLE));
  const [phone, setPhone] = useState(service.phone);
  const [description, setDescription] = useState(service.description);
  const changes = {
    ...(Number(fee) !== service.calloutFeeSLE ? { calloutFeeSLE: Number(fee) } : {}),
    ...(phone.trim() !== service.phone ? { phone: phone.trim() } : {}),
    ...(description.trim() !== service.description.trim() ? { description: description.trim() } : {}),
  };
  return (
    <Editor changes={changes} onSave={onSave} onCancel={onCancel}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Visit fee in {currency} *', { currency })}>
          <input required type="number" inputMode="decimal" min="1" step="any" value={fee} onChange={(event) => setFee(event.target.value)} className={BOX} />
        </Field>
        <Field label={t('Phone / WhatsApp *')}>
          <input required type="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className={BOX} />
        </Field>
      </div>
      <Field label={t('Description')}>
        <textarea required rows={3} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} className={BOX} />
      </Field>
    </Editor>
  );
};
