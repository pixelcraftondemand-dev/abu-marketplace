import React, { useState } from 'react';
import { Banknote, Loader2, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { api, type MerchantSaleRow } from '../services/api';
import { i18nKey, t } from '../lib/i18n';
import { saleState, type SaleState } from '../lib/orderInbox';
import { ActionButton, BOX, Problem, ReasonForm, actionButton, useSend } from './FeedbackForms';
import { RiderLink } from './RiderLink';

type SaleChange = Partial<Pick<MerchantSaleRow, 'status' | 'orderStatus' | 'paymentHeld'>>;

/** What changed on a sale, so its list can follow, and what to tell the seller about it. */
export type SaleChanged = (orderId: string, change: SaleChange, message?: string) => void;

const LABELS: Record<SaleState, string> = {
  awaiting_payment: i18nKey('Awaiting payment'),
  placed: i18nKey('Placed'),
  packed: i18nKey('Packed'),
  dispatched: i18nKey('On the way'),
  delivered: i18nKey('Delivered'),
  cancelled: i18nKey('Cancelled'),
  refunded: i18nKey('Refunded'),
  disputed: i18nKey('Under review'),
  failed: i18nKey('Delivery attempt failed'),
};

const COLOURS: Partial<Record<SaleState, string>> = {
  placed: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  packed: 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-200',
  dispatched: 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-200',
  delivered: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
  disputed: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200',
};
const PLAIN = 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300';

/** Where a sale stands, at a glance. */
export const SaleStatus: React.FC<{ sale: Pick<MerchantSaleRow, 'status' | 'orderStatus' | 'awaitingPayment'> }> = ({ sale }) => {
  const state = saleState(sale);
  return (
    <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${COLOURS[state] || PLAIN}`}>
      {t(LABELS[state] || LABELS.placed)}
    </span>
  );
};

/** An order that stopped: what that means for the seller. */
const STOPPED: Partial<Record<SaleState, string>> = {
  disputed: i18nKey('The buyer reported a problem. ABU support will decide, so leave this order as it is.'),
  cancelled: i18nKey('This order is cancelled. Do not send it.'),
  refunded: i18nKey('The buyer got their money back.'),
};

const line = 'flex items-start gap-1.5';
const icon = 'mt-0.5 h-3.5 w-3.5 shrink-0';

/** One sale: where the parcel goes, how it is paid for, and the next step for its seller. */
export const SaleTracking: React.FC<{ sale: MerchantSaleRow; onChanged: SaleChanged }> = ({ sale, onChanged }) => {
  const [form, setForm] = useState<'courier' | 'cannot' | 'failed' | null>(null);
  const [outOfStock, setOutOfStock] = useState(false);
  const state = saleState(sale);
  const open = state === 'awaiting_payment' || state === 'placed' || state === 'packed' || state === 'dispatched';
  const canDecline = open && state !== 'dispatched';
  const tryAgain = t('Could not update the tracking. Please try again.');

  /** Runs one step. When it is refused the order has often moved on, so the list is read again too. */
  const step = async (work: () => Promise<[change: SaleChange, message?: string]>) => {
    try {
      const [change, message] = await work();
      setForm(null);
      onChanged(sale.orderId, change, message);
    } catch (error) {
      onChanged(sale.orderId, {});
      throw error;
    }
  };
  const moveTo = (next: 'packed' | 'dispatched' | 'delivered', rider?: { name: string; phone: string }) =>
    step(async () => {
      const { status, orderStatus } = await api.updateMerchantOrderStatus(sale.orderId, next, rider);
      return [{ status, orderStatus }];
    });

  if (STOPPED[state]) {
    return <p className="mt-2 text-xs font-semibold text-slate-700 dark:text-slate-300">{t(STOPPED[state]!)}</p>;
  }
  if (!open && !sale.paymentHeld) return null;

  const address = [sale.streetAddress, sale.destinationName].filter(Boolean).join(', ');

  return (
    <div className="mt-2 space-y-2">
      <div className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
        {open && address && (
          <p className={line}>
            <MapPin className={icon} aria-hidden="true" />
            <span>{t('Deliver to')}{' '}{address}</span>
          </p>
        )}
        {open && sale.phone && (
          <p className={line}>
            <Phone className={icon} aria-hidden="true" />
            <a href={`tel:${sale.phone.replace(/[^\d+]/g, '')}`} className="font-bold text-[#0B3B60] underline dark:text-[#8df7c1]">
              {sale.phone}
            </a>
          </p>
        )}
        {state === 'awaiting_payment' ? (
          <p className="font-semibold text-amber-700 dark:text-amber-300">
            {t('Waiting for the buyer’s payment. You will get a message when it arrives.')}
          </p>
        ) : sale.paymentHeld ? (
          <p className={line}>
            <ShieldCheck className={`${icon} text-[#00875A] dark:text-[#8df7c1]`} aria-hidden="true" />
            <span>
              {state === 'delivered'
                ? t('DealGuard pays you when the buyer confirms, or 3 days after delivery.')
                : t('The buyer has paid. DealGuard pays you after delivery.')}
            </span>
          </p>
        ) : (
          sale.paymentMethod === 'cash' && (
            <p className={line}>
              <Banknote className={icon} aria-hidden="true" />
              {t('Pay on Delivery')}
            </p>
          )
        )}
      </div>

      {!form && open && (
        <div className="grid grid-cols-2 gap-2">
          {state === 'placed' && (
            <ActionButton tone="green" label={t('Mark as packed')} fallback={tryAgain} onPress={() => moveTo('packed')} />
          )}
          {state === 'packed' && (
            <button type="button" onClick={() => setForm('courier')} className={actionButton('green')}>
              {t('Send it out')}
            </button>
          )}
          {state === 'dispatched' && (
            <>
              <ActionButton
                tone="green"
                label={t('Mark as delivered')}
                question={t('Does the buyer have it in their hands?')}
                fallback={tryAgain}
                onPress={() => moveTo('delivered')}
              />
              <button type="button" onClick={() => setForm('failed')} className={actionButton('quiet')}>
                {t('Delivery failed')}
              </button>
            </>
          )}
          {canDecline && (
            <button type="button" onClick={() => setForm('cannot')} className={actionButton('quiet')}>
              {t('I cannot send it')}
            </button>
          )}
        </div>
      )}

      {form === 'courier' && <CourierForm fallback={tryAgain} onSend={(rider) => moveTo('dispatched', rider)} onCancel={() => setForm(null)} />}

      {form === 'cannot' && (
        <ReasonForm
          label={t('Why can’t you send it?')}
          submitLabel={t('I cannot send it')}
          minimum={outOfStock ? undefined : { length: 5, message: t('Tell the buyer why, in a few words.') }}
          fallback={tryAgain}
          onSubmit={(reason) =>
            step(async () => {
              const message = await api.declineMerchantOrder(sale.orderId, { reason, outOfStock });
              return [{ status: 'cancelled' }, message];
            })
          }
          onCancel={() => setForm(null)}
        >
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs font-semibold text-[#1A242D] dark:text-slate-200">
            <input
              type="checkbox"
              checked={outOfStock}
              onChange={(event) => setOutOfStock(event.target.checked)}
              className="h-5 w-5"
            />
            {t('It is out of stock')}
          </label>
        </ReasonForm>
      )}

      {form === 'failed' && (
        <ReasonForm
          label={t('What went wrong with the delivery')}
          placeholder={t('What went wrong? e.g. Buyer\'s phone was unreachable')}
          submitLabel={t('Record problem')}
          fallback={tryAgain}
          onSubmit={(reason) =>
            step(async () => {
              await api.reportDeliveryIssue(sale.orderId, reason);
              return [{}, t('Delivery problem recorded — the buyer sees it on their tracker')];
            })
          }
          onCancel={() => setForm(null)}
        />
      )}

      {!form && state === 'dispatched' && sale.riderCode && (
        <RiderLink run={{ order: sale.trackingNumber, code: sale.riderCode }} riderPhone={sale.riderPhone} />
      )}

      {!form && sale.paymentHeld && (state === 'dispatched' || state === 'delivered') && (
        <KeyForm
          length={sale.keyLength === 5 ? 5 : 6}
          onSend={(key) =>
            step(async () => {
              const { message, data } = await api.verifyDeliveryKey(sale.orderId, key);
              return [{ status: 'delivered', paymentHeld: !data.complete }, message];
            })
          }
        />
      )}
    </div>
  );
};

/** Who is carrying it, so the buyer's tracker can name them. */
const CourierForm: React.FC<{
  fallback: string;
  onSend: (rider?: { name: string; phone: string }) => Promise<void>;
  onCancel: () => void;
}> = ({ fallback, onSend, onCancel }) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const { sending, problem, setProblem, send } = useSend(fallback);

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const rider = { name: name.trim(), phone: phone.trim() };
        if (Boolean(rider.name) !== Boolean(rider.phone)) {
          setProblem(t('Add both the name and the phone number, or leave both empty.'));
          return;
        }
        void send(() => onSend(rider.name ? rider : undefined));
      }}
    >
      <p className="text-xs text-slate-700 dark:text-slate-300">
        {t('Who is carrying it? Leave this empty if you are delivering it yourself.')}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={120}
          aria-label={t('Courier name')}
          placeholder={t('Name')}
          className={BOX}
        />
        <input
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          maxLength={40}
          type="tel"
          aria-label={t('Courier phone')}
          placeholder={t('Phone number')}
          className={BOX}
        />
      </div>
      {problem && <Problem>{problem}</Problem>}
      <div className="flex gap-2">
        <button type="submit" disabled={sending} aria-busy={sending} className={actionButton('green')}>
          {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {t('It’s on the way')}
        </button>
        <button type="button" onClick={onCancel} disabled={sending} className={`${actionButton('quiet')} max-w-28`}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  );
};

/** The key the buyer reads out at the door: it proves the handover, so the money need not wait. */
const KeyForm: React.FC<{ length: number; onSend: (key: string) => Promise<void> }> = ({ length, onSend }) => {
  const [key, setKey] = useState('');
  const { sending, problem, setProblem, send } = useSend(t('Could not update the tracking. Please try again.'));

  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (key.length === length) void send(() => onSend(key));
      }}
    >
      <p className="text-xs text-slate-700 dark:text-slate-300">
        {t('Type the buyer’s delivery key to be paid without waiting.')}
      </p>
      <div className="flex gap-2">
        <input
          value={key}
          onChange={(event) => {
            setKey(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, length));
            setProblem('');
          }}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={length}
          aria-label={t('Delivery key')}
          placeholder={t('Delivery key')}
          className={`${BOX} slashed-zero tracking-widest placeholder:tracking-normal`}
        />
        <button
          type="submit"
          disabled={sending || key.length !== length}
          aria-busy={sending}
          className={`${actionButton('navy')} max-w-32`}
        >
          {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {t('Confirm')}
        </button>
      </div>
      {problem && <Problem>{problem}</Problem>}
    </form>
  );
};
