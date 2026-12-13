import React, { useState } from 'react';
import { Loader2, MapPin, PackageCheck, Phone, Truck } from 'lucide-react';
import type { MerchantSaleRow } from '../services/api';
import { i18nKey, t } from '../lib/i18n';

export type SaleStage = 'packed' | 'dispatched' | 'delivered';
export type UpdateSale = (
  orderId: string,
  next: SaleStage,
  rider?: { name: string; phone: string },
) => Promise<void>;

const NEXT: Partial<Record<MerchantSaleRow['status'], { status: SaleStage; label: string }>> = {
  placed: { status: 'packed', label: i18nKey('Mark as packed') },
  packed: { status: 'dispatched', label: i18nKey('Send it out') },
  dispatched: { status: 'delivered', label: i18nKey('Mark as delivered') },
};

const inputClass =
  'h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-[#1E2E3D] dark:bg-[#091118] dark:text-white';

/** Where the parcel goes, and the one button that moves its tracking forward. */
export const SaleTracking: React.FC<{ sale: MerchantSaleRow; onUpdate: UpdateSale }> = ({ sale, onUpdate }) => {
  const [isBusy, setIsBusy] = useState(false);
  const [askCourier, setAskCourier] = useState(false);
  const [courier, setCourier] = useState({ name: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const next = NEXT[sale.status];

  const move = async (rider?: { name: string; phone: string }) => {
    if (!next) return;
    setIsBusy(true);
    setError(null);
    try {
      await onUpdate(sale.orderId, next.status, rider);
      setAskCourier(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not update the tracking. Please try again.'));
    } finally {
      setIsBusy(false);
    }
  };

  const address = [sale.streetAddress, sale.destinationName].filter(Boolean).join(', ');

  return (
    <div className="mt-2 space-y-2">
      {next && (address || sale.phone) && (
        <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
          {address && (
            <p className="flex items-start gap-1.5">
              <MapPin className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{t('Deliver to')}{' '}{address}</span>
            </p>
          )}
          {sale.phone && (
            <p className="flex items-center gap-1.5">
              <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
              <a href={`tel:${sale.phone.replace(/[^\d+]/g, '')}`} className="font-bold text-[#0B3B60] underline dark:text-[#8df7c1]">
                {sale.phone}
              </a>
            </p>
          )}
        </div>
      )}

      {next && sale.awaitingPayment && (
        <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
          {t('Waiting for the buyer’s payment. You will get a message when it arrives.')}
        </p>
      )}

      {next && !sale.awaitingPayment && !askCourier && (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => (next.status === 'dispatched' ? setAskCourier(true) : void move())}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#00875A] px-3.5 text-xs font-bold text-white hover:bg-[#00704A] disabled:opacity-60 cursor-pointer"
        >
          {isBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : next.status === 'dispatched' ? (
            <Truck className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PackageCheck className="h-4 w-4" aria-hidden="true" />
          )}
          {t(next.label)}
        </button>
      )}

      {askCourier && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const name = courier.name.trim();
            const phone = courier.phone.trim();
            if (Boolean(name) !== Boolean(phone)) {
              setError(t('Add both the name and the phone number, or leave both empty.'));
              return;
            }
            void move(name && phone ? { name, phone } : undefined);
          }}
          className="space-y-2 rounded-lg border border-slate-200 p-2.5 dark:border-[#1E2E3D]"
        >
          <p className="text-[11px] text-slate-700 dark:text-slate-300">
            {t('Who is carrying it? Leave this empty if you are delivering it yourself.')}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={courier.name}
              onChange={(event) => setCourier({ ...courier, name: event.target.value })}
              maxLength={120}
              aria-label={t('Courier name')}
              placeholder={t('Name')}
              className={inputClass}
            />
            <input
              value={courier.phone}
              onChange={(event) => setCourier({ ...courier, phone: event.target.value })}
              maxLength={40}
              inputMode="tel"
              aria-label={t('Courier phone')}
              placeholder={t('Phone number')}
              className={inputClass}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#00875A] px-3.5 text-xs font-bold text-white hover:bg-[#00704A] disabled:opacity-60 cursor-pointer"
            >
              {isBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t('It’s on the way')}
            </button>
            <button
              type="button"
              onClick={() => setAskCourier(false)}
              className="h-10 rounded-lg px-3 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
            >
              {t('Cancel')}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
};
