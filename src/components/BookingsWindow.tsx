import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CalendarCheck, ChevronDown, Loader2, MapPin, MessageCircle, Phone, Wallet, X } from 'lucide-react';
import type { JobAction, JobSide, ServiceJob, UserProfile } from '../types';
import { api, type BookingStep, type MyBookings } from '../services/api';
import { useVisibilityRefresh } from '../hooks/useVisibilityRefresh';
import { formatNotificationTime } from '../lib/notifications';
import { closedReason } from '../lib/orderMilestones';
import { ONLINE_PAYMENTS } from '../lib/paymentMethods';
import { prefillFor } from '../lib/savedDetails';
import { DATE_LOCALE, formatMoney } from '../lib/westAfrica';
import { activeLanguage, i18nKey, t } from '../lib/i18n';
import { ActionButton, BOX, Problem, RatingForm, ReasonForm, actionButton, useSend, type ButtonTone } from './FeedbackForms';
import { OnlinePayment } from './OnlinePayment';
import { SellerWalletPanel } from './SellerWalletPanel';

const MUTED = 'text-[#5B6874] dark:text-slate-400';

const STATUS: Record<ServiceJob['status'], { label: string; look: string }> = {
  requested: { label: i18nKey('Waiting for an answer'), look: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300' },
  undelivered: { label: i18nKey('Waiting for an answer'), look: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300' },
  accepted: { label: i18nKey('Accepted'), look: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-300' },
  started: { label: i18nKey('In progress'), look: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-300' },
  done: { label: i18nKey('Job done'), look: 'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-300' },
  completed: { label: i18nKey('Completed'), look: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300' },
  declined: { label: i18nKey('Turned down'), look: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300' },
  cancelled: { label: i18nKey('Cancelled'), look: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300' },
  refunded: { label: i18nKey('Refunded'), look: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300' },
  disputed: { label: i18nKey('Under review'), look: 'bg-rose-100 text-rose-900 dark:bg-rose-500/15 dark:text-rose-300' },
};

const TO_PAY = { label: i18nKey('Awaiting payment'), look: STATUS.requested.look };

/** Over: nobody has to call anyone about it any more. */
const CLOSED: ReadonlyArray<ServiceJob['status']> = ['declined', 'cancelled', 'completed', 'refunded'];

const priceOf = (job: ServiceJob) => formatMoney(job.price ?? job.calloutFee, job.currency);

/** What happens next, or what became of the money, in one or two sentences. */
function whatNow(job: ServiceJob): string {
  const vars = { name: job.name, price: priceOf(job) };
  if (job.money === 'returning') {
    return job.side === 'customer' ? t('Your refund is on its way to your Anbarr Pay wallet.') : '';
  }
  if (job.refunded > 0 && job.side === 'customer') {
    return t('{amount} is back in your Anbarr Pay wallet.', { amount: formatMoney(job.refunded, job.currency) });
  }
  if (job.status === 'disputed') return t('ABU support is looking into it and will contact you both.');
  if (CLOSED.includes(job.status)) {
    return job.side === 'artisan' && job.money === 'released' ? t('The money is in your ABU wallet.') : '';
  }
  if (job.side === 'customer') {
    if (!job.price) return t('{name} has your request. Call them if it is urgent.', vars);
    if (job.money === 'to_pay') return t('Pay {price} so {name} can start. DealGuard holds it until the job is done.', vars);
    if (job.money === 'cash') return t('Pay {name} {price} in cash when the job is done.', vars);
    if (job.releaseAt) {
      const date = new Date(job.releaseAt).toLocaleDateString(DATE_LOCALE[activeLanguage()], { weekday: 'long', day: 'numeric', month: 'long' });
      return t('{name} says the job is done. Confirm it, or report a problem before {date}. After that they are paid.', { ...vars, date });
    }
    return t('DealGuard is holding {price}. {name} is paid when you confirm the job is done.', vars);
  }
  if (!job.price) return t('Call the customer, then accept the job or turn it down.');
  if (job.money === 'to_pay') return t('Wait for the payment before you start. We will tell you when it is in.');
  if (job.money === 'cash') return t('The customer pays you {price} in cash when the job is done.', vars);
  return job.status === 'done'
    ? t('Waiting for the customer to confirm. If they say nothing for 3 days, you are paid.')
    : t('DealGuard is holding {price} for you. It reaches your ABU wallet when the job is done.', vars);
}

/** The price of a job and a word about it: given when an artisan accepts, or changes it later. */
const PriceForm: React.FC<{
  job: ServiceJob;
  submitLabel: string;
  onSubmit: (price: number, note: string) => Promise<void>;
  onCancel: () => void;
}> = ({ job, submitLabel, onSubmit, onCancel }) => {
  const id = useId();
  const [price, setPrice] = useState(String(job.price ?? job.calloutFee));
  const [note, setNote] = useState('');
  const { sending, problem, setProblem, send } = useSend(t('That did not work. Please try again.'));

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const value = Number(price);
        if (!(value > 0)) {
          setProblem(t('Enter the price of the job.'));
          return;
        }
        void send(() => onSubmit(value, note.trim()));
      }}
    >
      <label htmlFor={`${id}-price`} className="block text-xs font-bold">
        {t('Your price for the job ({currency})', { currency: job.currency })}
      </label>
      <input
        id={`${id}-price`}
        inputMode="decimal"
        value={price}
        onChange={(event) => {
          setPrice(event.target.value.replace(/[^\d.]/g, ''));
          setProblem('');
        }}
        maxLength={10}
        className={`${BOX} h-11 tabular-nums`}
      />
      <label htmlFor={`${id}-note`} className="block text-xs font-bold">
        {t('Note for the customer (optional)')}
      </label>
      <textarea id={`${id}-note`} value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={300} className={BOX} />
      {problem && <Problem>{problem}</Problem>}
      <div className="flex gap-2">
        <button type="submit" disabled={sending} className={actionButton('green')}>
          {sending ? t('Sending…') : submitLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={sending} className={`${actionButton('quiet')} max-w-28`}>
          {t('Close')}
        </button>
      </div>
    </form>
  );
};

/** The steps that open a small form instead of happening at once. */
const FORMS: Partial<Record<JobAction, { label: () => string; tone: ButtonTone }>> = {
  accept: { label: () => t('Accept'), tone: 'green' },
  decline: { label: () => t('Turn down'), tone: 'red' },
  reprice: { label: () => t('Change the price'), tone: 'quiet' },
  give_up: { label: () => t('I can’t do this job'), tone: 'red' },
  report: { label: () => t('Report a problem'), tone: 'red' },
  review: { label: () => t('Rate this job'), tone: 'navy' },
  pay_online: { label: () => t('Pay with Anbarr Pay'), tone: 'quiet' },
};

const JobCard: React.FC<{
  job: ServiceJob;
  focused: boolean;
  user: UserProfile;
  onStep: (step: BookingStep) => Promise<void>;
  /** Paid, or switched to cash: reads the bookings again. */
  onPaid: () => Promise<void>;
}> = ({ job, focused, user, onStep, onPaid }) => {
  const [open, setOpen] = useState<JobAction | null>(null);
  const [thanked, setThanked] = useState(false);
  const card = useRef<HTMLLIElement>(null);
  const customer = job.side === 'customer';

  useEffect(() => {
    if (focused) card.current?.scrollIntoView({ block: 'start' });
  }, [focused]);
  // A form for a step that is no longer possible must not stay on screen.
  const allowed = job.can.join();
  useEffect(() => {
    setOpen((current) => (current && !allowed.split(',').includes(current) ? null : current));
  }, [allowed]);

  const close = () => setOpen(null);
  const step = async (next: BookingStep) => {
    const from = open;
    await onStep(next);
    // Another form may have been opened while this one was on its way.
    setOpen((now) => (now === from ? null : now));
  };
  const failed = t('That did not work. Please try again.');
  const price = priceOf(job);
  const now = whatNow(job);
  const digits = job.phone.replace(/\D/g, '');
  const state = job.status === 'accepted' && job.money === 'to_pay' ? TO_PAY : STATUS[job.status];
  // One thing at a time: the stars come once the customer has said the job is done.
  const steps = job.can.includes('confirm') ? job.can.filter((action) => action !== 'review') : job.can;

  const button = (action: JobAction) => {
    const form = FORMS[action];
    if (form) {
      return (
        <button key={action} type="button" onClick={() => setOpen(action)} className={actionButton(form.tone)}>
          {form.label()}
        </button>
      );
    }
    if (action === 'pay') {
      return (
        <button key={action} type="button" onClick={() => setOpen('pay')} className={`${actionButton('green')} col-span-full`}>
          {t('Pay {0} with {1}', { '0': price, '1': ONLINE_PAYMENTS.anbarr.name })}
        </button>
      );
    }
    if (action === 'confirm') {
      return (
        <ActionButton
          key={action}
          label={t('Yes, the job is done')}
          tone="green"
          question={job.money === 'held' ? t('This pays {name} {price} now. Confirm only if you are happy with the work.', { name: job.name, price }) : undefined}
          fallback={failed}
          onPress={() => step({ action: 'confirm' })}
        />
      );
    }
    if (action === 'cancel') {
      return (
        <ActionButton
          key={action}
          label={t('Cancel booking')}
          tone="red"
          question={t('Cancel this booking? Anything you paid comes back to you.')}
          fallback={failed}
          onPress={() => step({ action: 'cancel' })}
        />
      );
    }
    if (action === 'start' || action === 'finish') {
      return (
        <ActionButton
          key={action}
          label={action === 'start' ? t('Start the job') : t('The job is finished')}
          tone={action === 'finish' && job.status === 'accepted' ? 'quiet' : 'green'}
          fallback={failed}
          onPress={() => step({ action })}
        />
      );
    }
    return null; // pay_cash sits next to the online payment
  };

  return (
    <li
      ref={card}
      className={`scroll-mt-3 space-y-3 rounded-xl border bg-white p-4 text-sm dark:bg-[#0F1B26] ${
        focused ? 'border-[#00875A] ring-1 ring-[#00875A]' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 font-bold leading-snug">{job.serviceTitle}</h3>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${state.look}`}>{t(state.label)}</span>
        </div>
        <p className={`mt-0.5 text-xs ${MUTED}`}>
          {job.name && `${job.name} · `}
          <span className="font-bold tabular-nums text-[#1A242D] dark:text-slate-200">{price}</span> · {formatNotificationTime(job.createdAt)}
        </p>
      </div>

      {(job.issueDescription || !customer) && (
        <div className="space-y-1 text-xs">
          {job.issueDescription && <p className="whitespace-pre-line">{job.issueDescription}</p>}
          {!customer && job.location && (
            <p className={`flex items-start gap-1 ${MUTED}`}>
              <MapPin className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {job.location}
                {job.preferredTime && ` · ${job.preferredTime}`}
              </span>
            </p>
          )}
        </div>
      )}
      {job.note && <p className="border-l-2 border-[#00875A] pl-2 text-xs">{job.note}</p>}
      {job.reason && CLOSED.includes(job.status) && <p className="text-xs font-semibold">{closedReason(job.reason)}</p>}
      {now && <p className="text-xs font-semibold text-[#0B3B60] dark:text-[#8df7c1]">{now}</p>}

      {!CLOSED.includes(job.status) && digits && (
        <div className="grid grid-cols-2 gap-2">
          <a href={`tel:${job.phone}`} className={actionButton('quiet')}>
            <Phone className="h-4 w-4" aria-hidden="true" />
            {t('Call now')}
          </a>
          <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" className={actionButton('quiet')}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {t('WhatsApp')}
          </a>
        </div>
      )}

      {open === 'accept' || open === 'reprice' ? (
        <PriceForm
          job={job}
          submitLabel={open === 'accept' ? t('Accept') : t('Change the price')}
          onSubmit={(value, note) => step({ action: open === 'accept' ? 'accept' : 'price', price: value, note })}
          onCancel={close}
        />
      ) : open === 'decline' || open === 'give_up' ? (
        <ReasonForm
          label={t('Tell the customer why')}
          submitLabel={open === 'decline' ? t('Turn down') : t('I can’t do this job')}
          fallback={failed}
          onSubmit={(reason) => step({ action: 'decline', reason })}
          onCancel={close}
        />
      ) : open === 'report' ? (
        <ReasonForm
          label={t('What went wrong?')}
          submitLabel={t('Submit report')}
          minimum={{ length: 10, message: t('Tell us what went wrong in at least 10 characters') }}
          fallback={t('Could not report the problem')}
          onSubmit={(reason) => step({ action: 'report', reason })}
          onCancel={close}
        />
      ) : open === 'review' ? (
        <RatingForm
          note={t('How did it go? Your stars and comment show on their page, without your name.')}
          onSubmit={async (rating, comment) => {
            await step({ action: 'review', rating, comment });
            setThanked(true);
          }}
        />
      ) : (open === 'pay' || open === 'pay_online') && job.orderId ? (
        <OnlinePayment
          job
          order={{ id: job.orderId, trackingNumber: job.number ?? '', totalSLE: job.price ?? 0 }}
          initialPayment={null}
          payerPhone={prefillFor(user).phone}
          userId={user.id}
          onDone={() => void onPaid().then(close)}
        />
      ) : (
        steps.length > 0 && <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">{steps.map(button)}</div>
      )}
      {(open === 'pay' || open === 'pay_online' || open === 'review') && (
        <button type="button" onClick={close} className={actionButton('quiet')}>
          {t('Close')}
        </button>
      )}
      {thanked && (
        <p role="status" className="text-xs font-semibold text-[#00704A] dark:text-[#8df7c1]">
          {t('Thank you! Your review is on their page.')}
        </p>
      )}
      {job.number && <p className={`text-[11px] ${MUTED}`}>{job.number}</p>}
    </li>
  );
};

interface BookingsWindowProps {
  user: UserProfile;
  /** The booking to show first, or the order that pays for it (`job-<booking>`). */
  focus?: string | null;
  onClose: () => void;
  /** Opens the list of artisans. */
  onFindArtisan: () => void;
  onMessage: (text: string) => void;
}

/** Everything about hiring in one place: what this person booked, and the jobs they were booked for. */
export const BookingsWindow: React.FC<BookingsWindowProps> = ({ user, focus, onClose, onFindArtisan, onMessage }) => {
  const wanted = focus?.replace(/^job-/, '') ?? null;
  const [mine, setMine] = useState<MyBookings | null>(null);
  const [problem, setProblem] = useState('');
  const [side, setSide] = useState<JobSide | null>(null);
  const [showWallet, setShowWallet] = useState(false);

  const load = useCallback(async () => {
    try {
      setMine(await api.getBookings());
      setProblem('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : t('That did not work. Please try again.'));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, wanted]);
  useVisibilityRefresh(load, 20_000);

  // Another booking was asked for while the window is open: go to its side.
  useEffect(() => setSide(null), [wanted]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const works = Boolean(mine && (mine.isArtisan || mine.jobs.length > 0));
  const shown: JobSide =
    side ??
    (mine && works && (mine.jobs.some((job) => job.id === wanted) || (!wanted && mine.bookings.length === 0)) ? 'artisan' : 'customer');
  const list = mine ? (shown === 'artisan' ? mine.jobs : mine.bookings) : [];

  const take = async (id: string, step: BookingStep) => {
    const { job } = await api.stepBooking(id, step);
    setMine((current) => {
      if (!current) return current;
      const swap = (rows: ServiceJob[]) => rows.map((row) => (row.id === id && row.side === job.side ? job : row));
      return { ...current, bookings: swap(current.bookings), jobs: swap(current.jobs) };
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bookings-title"
      className="fixed inset-0 z-[65] flex flex-col bg-[#FAF9F6] text-[#1A242D] dark:bg-[#091118] dark:text-[#F1F5F9]"
    >
      <header className="shrink-0 bg-[#002541] text-white">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <h2 id="bookings-title" className="flex items-center gap-2 text-base font-bold">
            <CalendarCheck className="h-5 w-5 text-[#8df7c1]" aria-hidden="true" />
            {t('Bookings')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {works && (
          <div role="tablist" aria-label={t('Bookings')} className="mx-auto grid w-full max-w-3xl grid-cols-2 px-4">
            {(['customer', 'artisan'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={shown === option}
                onClick={() => setSide(option)}
                className={`min-h-11 min-w-0 cursor-pointer border-b-2 px-1 py-1 text-sm font-bold leading-tight ${
                  shown === option ? 'border-[#8df7c1] text-white' : 'border-transparent text-[#cce6fe] hover:text-white'
                }`}
              >
                {option === 'customer' ? t('My bookings') : t('My jobs')}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-3 px-3 py-4 sm:px-4">
          {shown === 'artisan' && (
            <section className="rounded-xl border border-[#DCE1E5] bg-white dark:border-[#1E2E3D] dark:bg-[#0F1B26]">
              <button
                type="button"
                onClick={() => setShowWallet((open) => !open)}
                aria-expanded={showWallet}
                className="flex h-12 w-full cursor-pointer items-center gap-2 px-4 text-sm font-bold"
              >
                <Wallet className="h-4 w-4 text-[#00875A]" aria-hidden="true" />
                <span className="flex-1 text-left">{t('Wallet')}</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${showWallet ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {showWallet && (
                <div className="border-t border-[#DCE1E5] p-4 dark:border-[#1E2E3D]">
                  <SellerWalletPanel payoutPhone={prefillFor(user).phone} onMessage={onMessage} />
                </div>
              )}
            </section>
          )}

          {problem && (
            <div className="space-y-2">
              <Problem>{problem}</Problem>
              <button type="button" onClick={() => void load()} className={actionButton('quiet')}>
                {t('Try again')}
              </button>
            </div>
          )}

          {!mine && !problem ? (
            <p role="status" aria-label={t('Bookings')} aria-busy="true" className={`flex justify-center py-16 ${MUTED}`}>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            </p>
          ) : mine && list.length === 0 ? (
            <div className="space-y-4 rounded-xl border border-dashed border-[#c1c8cf] p-8 text-center dark:border-[#1E2E3D]">
              <p className={`text-sm ${MUTED}`}>
                {shown === 'artisan'
                  ? t('No jobs yet. When a customer books you, the request shows here.')
                  : t('Nothing booked yet.')}
              </p>
              {shown === 'customer' && (
                <button type="button" onClick={onFindArtisan} className={`${actionButton('green')} mx-auto max-w-64`}>
                  {t('Hire an artisan')}
                </button>
              )}
            </div>
          ) : (
            <ul className="space-y-3">
              {list.map((job) => (
                <JobCard
                  key={`${job.side}-${job.id}`}
                  job={job}
                  focused={job.id === wanted}
                  user={user}
                  onStep={(step) => take(job.id, step)}
                  onPaid={load}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
