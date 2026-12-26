import { afterReply } from './background.js';
import { AUTO_RELEASE_AFTER_MS } from './dealGuard.js';
import { sendBookingUpdate } from './mailer.js';
import { createNotification, notificationHistory, type NotificationType } from './notifications.js';
import { isHeld, OrderFlowError, orderStep, type FlowOrder, type JobEvent, type OrderFlow } from './orderFlow.js';
import { trackingNumber } from './orders.js';
import type { SaleDetails } from './sellers.js';
import { REVIEWABLE_STATUSES } from './serviceReviews.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import type { BlueCollarService, JobAction, JobSide, ServiceJob } from '../src/types.js';
import { internationalPhone } from '../src/lib/serviceForms.js';
import { COUNTRIES, countryDestinationId, currencyOf, formatMoneyText, listingCountry, type CountryCode, type CurrencyCode } from '../src/lib/westAfrica.js';

/**
 * Hiring an artisan, once the request has been sent (server/serviceBookings.ts): the answer, the
 * price, the work, and what the customer and the artisan are told along the way.
 *
 * An accepted job has an order of kind 'service', so its money is looked after by
 * server/orderFlow.ts exactly like the money for goods. What is different about a job lives here:
 * who may do what and when, the words, and the requests nobody answers. The steps that change
 * something run in the database (migration 20261222100000_service_jobs.sql), which also keeps the
 * booking in step with its order.
 */

interface BookingRow {
  id: string;
  service_id: string;
  service_title: string;
  artisan_id: string | null;
  artisan_email: string | null;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  location: string;
  preferred_time: string | null;
  issue_description: string | null;
  callout_fee: number | string;
  currency: string;
  status: ServiceJob['status'];
  order_id: string | null;
  payment_method: ServiceJob['paymentMethod'];
  price: number | string | null;
  artisan_note: string | null;
  reason: string | null;
  closed_by: ServiceJob['closedBy'] | null;
  created_at: string;
  updated_at: string;
}

type JobOrder = Pick<
  FlowOrder,
  'id' | 'tracking_number' | 'order_status' | 'payment_method' | 'payment_status' | 'total_sle' | 'refunded_amount' | 'refund_due' | 'escrow_status' | 'escrow_hold_id'
> & { delivered_at: string | null; delivery_confirmed_by: string | null };

const JOB_ORDER_COLUMNS =
  'id, tracking_number, order_status, payment_method, payment_status, total_sle, refunded_amount, refund_due, ' +
  'escrow_status, escrow_hold_id, delivered_at, delivery_confirmed_by';

export interface Person {
  id: string;
  email?: string | null;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** A customer waiting for an answer: the artisan is reminded daily, and the request then closes. */
const ANSWER_WITHIN_MS = 3 * DAY_MS;
const REMIND_EVERY_MS = DAY_MS;
const MAX_JOB_REMINDERS = 3;
/** After this long a paid job nobody started is for the customer or support, not for reminders. */
const REMIND_UNTIL_MS = 14 * DAY_MS;
/** A finished job may be reported for this long; the database checks the same. */
const REPORT_WITHIN_MS = 14 * DAY_MS;
const MAX_PRICE = 1_000_000;

// ---- Refusals --------------------------------------------------------------------------------

/** The steps of a request that has no order yet refuse with these. */
const REQUEST_REFUSALS: Record<string, [status: number, message: string]> = {
  BOOKING_NOT_FOUND: [404, 'We could not find that booking.'],
  BOOKING_CANCELLED: [409, 'This booking has been cancelled.'],
  ALREADY_ANSWERED: [409, 'This booking has already been answered. Refresh to see where it stands.'],
  NOT_ACCEPTED: [409, 'Accept the job first.'],
  PRICE_FIXED: [409, 'The job has started, so its price is fixed. For extra work, ask the customer to book you again.'],
  PRICE_PAID: [409, 'The customer has already paid, so the price is fixed. For extra work, ask them to book you again.'],
};

/** The same refusals as for a parcel, in words that fit a job. */
const JOB_WORDS: Record<string, string | Record<JobSide, string>> = {
  ORDER_NOT_FOUND: 'We could not find that booking.',
  NOT_THE_BUYER: 'We could not find that booking.',
  ALREADY_CANCELLED: 'This booking is already cancelled.',
  IN_DISPUTE: 'A problem was reported on this job. ABU support is looking into it.',
  ALREADY_DELIVERED: 'This job is already finished.',
  ALREADY_PROCESSED:
    'The artisan has already started, so this booking can no longer be cancelled. If something is wrong, report a problem and ABU support will step in.',
  ALREADY_SENT: 'This job is already finished, so it can no longer be turned down.',
  NOTHING_TO_DECLINE: 'This job is already closed.',
  PAYMENT_NOT_HELD: 'This booking is paid and needs support to cancel. Report a problem and we will sort it out.',
  NOT_PAID: {
    customer: 'This job has not been paid for yet.',
    artisan: 'The customer has not paid yet. Wait for the payment before you start.',
  },
  NOT_ON_ITS_WAY: 'This job cannot be confirmed yet.',
  ORDER_CHANGED: 'This job has just changed. Refresh and try again.',
  DISPUTE_OPEN: 'This job already has an open report. ABU support is reviewing it.',
  CANCEL_INSTEAD: 'The artisan has not started yet, so you can cancel. Anything you paid comes straight back.',
  ALREADY_DECIDED: 'ABU support has already decided on this job. Contact support if something is still wrong.',
  TOO_LATE: 'This job was finished more than 14 days ago. Please contact ABU support.',
};

/** What a refusal reads like on a job's screen. */
export function jobRefusal(error: OrderFlowError, side: JobSide): string {
  const words = JOB_WORDS[error.code];
  return words === undefined ? error.message : typeof words === 'string' ? words : words[side];
}

const notFound = () => new OrderFlowError(404, 'BOOKING_NOT_FOUND', REQUEST_REFUSALS.BOOKING_NOT_FOUND[1]);

async function requestStep<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseAdmin.rpc(name, args);
  if (!error) return data as T;
  const known = REQUEST_REFUSALS[error.message];
  if (known) throw new OrderFlowError(known[0], error.message, known[1]);
  throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code, details: error.details });
}

// ---- What each side is told -----------------------------------------------------------------

/** Everything worth telling: what happens to the order (JobEvent), and what happens around it. */
export type JobNews =
  | Exclude<JobEvent, 'sold' | 'reminder' | 'not_delivered'>
  | 'accepted'
  | 'turned_down'
  | 'withdrawn'
  | 'repriced'
  | 'cash'
  | 'started'
  | 'finished'
  | 'unanswered'
  | 'answer_reminder'
  | 'start_reminder'
  | 'not_started'
  | 'pay_reminder';

export interface JobFacts {
  title: string;
  artisan: string;
  customer: string;
  customerPhone: string;
  /** The agreed price, and what moved just now, already written as money. */
  price: string;
  amount: string;
  moved: boolean;
  online: boolean;
  held: boolean;
  note: string;
  reason: string;
}

export interface JobMessage {
  type: NotificationType;
  title: string;
  body: string;
  /** Set when the person must act or would not look by themselves: it is emailed too, with this button. */
  button?: string;
}

const sentence = (text: string) => (text ? ` ${text}${/[.!?]$/.test(text) ? '' : '.'}` : '');
const quoted = (text: string) => (text ? ` “${text}”` : '');

export function jobMessages(news: JobNews, f: JobFacts): Partial<Record<JobSide, JobMessage>> {
  const back = f.moved ? ` Your ${f.amount} is going back to you.` : ' Nothing was charged.';
  switch (news) {
    case 'accepted':
      return {
        customer: {
          type: 'booking_accepted',
          title: `${f.artisan} accepted your booking`,
          body:
            `${f.title} for ${f.price}.` +
            (f.online
              ? ' Pay with Anbarr Pay so they can start. DealGuard holds your money until the job is done.'
              : ' Pay them in cash when the job is done.') +
            quoted(f.note),
          button: f.online ? 'Pay for the job' : 'See your booking',
        },
      };
    case 'turned_down':
      return {
        customer: {
          type: 'booking_declined',
          title: `${f.artisan} cannot take this job`,
          body: `${f.title}.${sentence(f.reason)} You can book another artisan any time.`,
          button: 'Find another artisan',
        },
      };
    case 'withdrawn':
      return {
        artisan: {
          type: 'booking_cancelled',
          title: 'Booking cancelled',
          body: `${f.customer} no longer needs ${f.title}.`,
        },
      };
    case 'repriced':
      return {
        customer: {
          type: 'booking_accepted',
          title: 'The price has changed',
          body:
            `${f.artisan} now asks ${f.price} for ${f.title}.${quoted(f.note)}` +
            (f.online ? ' Pay to go ahead, or cancel the booking.' : ' If you do not agree, cancel the booking.'),
          button: 'See the new price',
        },
      };
    case 'paid':
      return {
        artisan: {
          type: 'booking_paid',
          title: 'The customer has paid',
          body: `DealGuard is holding ${f.amount} for ${f.title}. You can start. It reaches your ABU wallet when the job is done.`,
          button: 'Open the job',
        },
        customer: {
          type: 'booking_paid',
          title: 'Payment received',
          body: `DealGuard is holding ${f.amount} for ${f.title}. ${f.artisan} is paid when you confirm the job is done.`,
          button: 'See your booking',
        },
      };
    case 'cash':
      return {
        artisan: {
          type: 'booking_accepted',
          title: 'The customer will pay in cash',
          body: `${f.customer} will pay ${f.price} in cash for ${f.title} when the job is done.`,
        },
      };
    case 'started':
      return {
        customer: { type: 'booking_started', title: `${f.artisan} has started`, body: `${f.title} is under way.` },
      };
    case 'finished':
      return {
        customer: {
          type: 'booking_done',
          title: 'Is the job done?',
          body:
            `${f.artisan} says ${f.title} is finished. Confirm it if you are happy.` +
            (f.held
              ? ' If something is wrong, report it within 3 days. After that they are paid.'
              : ' If something is wrong, report it.'),
          button: 'Confirm or report',
        },
      };
    case 'delivered':
      return {
        artisan: {
          type: 'booking_completed',
          title: 'The customer confirmed the job',
          body: `${f.customer} says ${f.title} is done.`,
        },
      };
    case 'released':
      return {
        artisan: {
          type: 'booking_funds_released',
          title: 'Money in your wallet',
          body: `${f.amount} for ${f.title} is in your ABU wallet.`,
        },
      };
    case 'cancelled':
      return {
        artisan: {
          type: 'booking_cancelled',
          title: 'Booking cancelled',
          body: `${f.customer} cancelled ${f.title}. You do not need to go.`,
          button: 'See the booking',
        },
        customer: { type: 'booking_cancelled', title: 'Booking cancelled', body: `You cancelled ${f.title}.${back}` },
      };
    case 'unpaid':
      return {
        customer: {
          type: 'booking_cancelled',
          title: 'Booking cancelled',
          body: `${f.title} was not paid for within 7 days, so the booking is cancelled. Nothing was charged. You can book again any time.`,
        },
        artisan: {
          type: 'booking_cancelled',
          title: 'Booking cancelled',
          body: `${f.customer} did not pay for ${f.title}, so the booking is cancelled.`,
        },
      };
    case 'declined':
      return {
        customer: {
          type: 'booking_cancelled',
          title: `${f.artisan} cannot do the job`,
          body: `${f.title}.${sentence(f.reason)}${back} You can book another artisan any time.`,
          button: 'Find another artisan',
        },
      };
    case 'refunded':
      return {
        customer: {
          type: 'order_refunded',
          title: 'Your money is back',
          body: `${f.amount} for ${f.title} is back in your Anbarr Pay wallet.`,
        },
      };
    case 'disputed':
      return {
        artisan: {
          type: 'booking_disputed',
          title: 'Your customer reported a problem',
          body:
            `${f.title}:${quoted(f.reason)} ` +
            (f.held ? 'DealGuard keeps the payment held until ABU support decides.' : 'ABU support will contact you both.'),
          button: 'Open the job',
        },
        customer: {
          type: 'booking_disputed',
          title: 'We are looking into it',
          body:
            `ABU support has your report about ${f.title}.` +
            (f.held ? ` ${f.artisan} is not paid until it is settled.` : ' We will contact you both.'),
        },
      };
    case 'dispute_closed':
      return { artisan: { type: 'booking_disputed', title: 'The report is closed', body: f.reason } };
    case 'unanswered':
      return {
        customer: {
          type: 'booking_cancelled',
          title: `${f.artisan} did not answer`,
          body: `Your request for ${f.title} is closed. You can book another artisan any time.`,
          button: 'Find another artisan',
        },
        artisan: {
          type: 'booking_cancelled',
          title: 'A booking request has closed',
          body: `${f.customer} waited 3 days for an answer about ${f.title}, so the request is closed.`,
        },
      };
    case 'answer_reminder':
      return {
        artisan: {
          type: 'booking_new',
          title: 'A customer is waiting for your answer',
          body: `${f.customer} (${f.customerPhone}) wants to book ${f.title}. Accept it or turn it down.`,
          button: 'Answer the customer',
        },
      };
    case 'start_reminder':
      return {
        artisan: {
          type: 'booking_paid',
          title: 'A paid job is waiting',
          body: `${f.customer} has paid ${f.price} for ${f.title}. Press Start when you begin, or tell them you cannot do it.`,
          button: 'Open the job',
        },
      };
    case 'not_started':
      return {
        customer: {
          type: 'system',
          title: 'Your job has not started yet',
          body: `We have reminded ${f.artisan} about ${f.title}. You can keep waiting, or cancel and get your money back.`,
          button: 'See your booking',
        },
      };
    case 'pay_reminder':
      return {
        customer: {
          type: 'booking_accepted',
          title: `${f.artisan} is waiting for your payment`,
          body: `Pay ${f.price} for ${f.title} so they can start. DealGuard holds your money until the job is done.`,
          button: 'Pay for the job',
        },
      };
  }
}

// ---- Reading ---------------------------------------------------------------------------------

async function loadBooking(id: string): Promise<BookingRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await supabaseAdmin.from('service_bookings').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(`Could not load the booking: ${error.message}`);
  return (data as BookingRow | null) ?? null;
}

async function bookingOfOrder(orderId: string): Promise<BookingRow | null> {
  const { data, error } = await supabaseAdmin.from('service_bookings').select('*').eq('order_id', orderId).maybeSingle();
  if (error) throw new Error(`Could not load the booking: ${error.message}`);
  return (data as BookingRow | null) ?? null;
}

/** The listings behind a set of jobs, taken down or not: they carry the artisan's name and number. */
async function listingsOf(serviceIds: string[]): Promise<Map<string, BlueCollarService>> {
  const ids = [...new Set(serviceIds)];
  if (!ids.length) return new Map();
  const { data, error } = await supabaseAdmin
    .from('store_submissions')
    .select('created_store_id, payload')
    .eq('kind', 'service')
    .in('created_store_id', ids);
  if (error) throw new Error(`Could not load the artisan: ${error.message}`);
  return new Map(
    ((data || []) as Array<{ created_store_id: string; payload: BlueCollarService | null }>)
      .filter((row) => row.payload)
      .map((row) => [row.created_store_id, row.payload as BlueCollarService]),
  );
}

const currency = (row: BookingRow) => row.currency as CurrencyCode;
const amountOf = (value: number | string | null | undefined) => Math.round((Number(value) || 0) * 100) / 100;
const isPaid = (order: JobOrder) => ['paid', 'authorized', 'completed'].includes(order.payment_status || '');

/** Where the customer's money is. */
function moneyOf(row: BookingRow, order: JobOrder | null): ServiceJob['money'] {
  if (!order) return 'none';
  if (order.refund_due) return 'returning';
  if (order.escrow_status === 'refunded') return 'returned';
  if (order.escrow_status === 'released') return 'released';
  if (order.escrow_status === 'held') return 'held';
  if ((order.payment_method || row.payment_method) === 'cash') return 'cash';
  if (isPaid(order)) return 'held';
  return ['cancelled', 'refunded'].includes(order.order_status) ? 'none' : 'to_pay';
}

interface Seen {
  reviewed: boolean;
  /** A problem was reported on it before. */
  reported: boolean;
  onlineAllowed: boolean;
  now: number;
}

/** What this person may do next. The database has the last word; this only decides which buttons show. */
function actionsFor(side: JobSide, row: BookingRow, order: JobOrder | null, seen: Seen): JobAction[] {
  const waiting = row.status === 'requested' || row.status === 'undelivered';
  if (side === 'artisan') {
    if (waiting) return ['accept', 'decline'];
    if (!order) return [];
    const online = order.payment_method !== 'cash';
    const ready = !online || isPaid(order);
    if (row.status === 'accepted') return [...(ready ? (['start', 'finish'] as const) : []), ...(online && ready ? [] : (['reprice'] as const)), 'give_up'];
    if (row.status === 'started') return ['finish', 'give_up'];
    return [];
  }
  if (waiting) return ['cancel'];
  if (!order) return [];
  const online = order.payment_method !== 'cash';
  const ready = !online || isPaid(order);
  const actions: JobAction[] = [];
  if (row.status === 'accepted') {
    if (!ready) actions.push('pay', 'pay_cash');
    else actions.push('confirm');
    if (!online && seen.onlineAllowed) actions.push('pay_online');
    actions.push('cancel');
  }
  if (row.status === 'started' || row.status === 'done') actions.push('confirm', 'report');
  if (row.status === 'completed' && !seen.reported) {
    if (seen.now - Date.parse(order.delivered_at || row.updated_at) < REPORT_WITHIN_MS) actions.push('report');
  }
  const own = row.artisan_id === row.customer_id;
  if (REVIEWABLE_STATUSES.includes(row.status) && !seen.reviewed && !own) actions.push('review');
  return actions;
}

function toJob(
  row: BookingRow,
  side: JobSide,
  order: JobOrder | null,
  listing: BlueCollarService | undefined,
  seen: Seen,
): ServiceJob {
  const money = moneyOf(row, order);
  const autoPay = row.status === 'done' && money === 'held' && order?.delivered_at;
  const artisanPhone = listing ? internationalPhone(listing.phone, listingCountry(listing)) || listing.phone : '';
  return {
    id: row.id,
    side,
    status: row.status,
    serviceId: row.service_id,
    serviceTitle: row.service_title,
    name: side === 'customer' ? listing?.providerName || row.service_title : row.customer_name,
    phone: side === 'customer' ? artisanPhone : row.customer_phone,
    ...(side === 'customer' && listing?.avatar ? { avatar: listing.avatar } : {}),
    location: row.location,
    ...(row.preferred_time ? { preferredTime: row.preferred_time } : {}),
    ...(row.issue_description ? { issueDescription: row.issue_description } : {}),
    calloutFee: amountOf(row.callout_fee),
    price: row.price === null ? null : amountOf(row.price),
    currency: currency(row),
    paymentMethod: order ? (order.payment_method === 'cash' ? 'cash' : 'anbarr') : row.payment_method,
    money,
    refunded: order ? amountOf(order.refunded_amount) : 0,
    orderId: row.order_id,
    number: order?.tracking_number ?? null,
    ...(row.artisan_note ? { note: row.artisan_note } : {}),
    ...(row.reason ? { reason: row.reason } : {}),
    ...(row.closed_by ? { closedBy: row.closed_by } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    releaseAt: autoPay ? new Date(Date.parse(order!.delivered_at!) + AUTO_RELEASE_AFTER_MS).toISOString() : null,
    can: actionsFor(side, row, order, { ...seen, onlineAllowed: seen.onlineAllowed && currency(row) === 'SLE' }),
    reviewed: seen.reviewed,
  };
}

// ---- Telling people --------------------------------------------------------------------------

async function tell(
  row: BookingRow,
  news: JobNews,
  details: { amount?: number; reason?: string; held?: boolean; entityType?: string; only?: JobSide; unnamed?: boolean } = {},
): Promise<void> {
  const listing = (await listingsOf([row.service_id])).get(row.service_id);
  const price = amountOf(row.price ?? row.callout_fee);
  const amount = amountOf(details.amount);
  const messages = jobMessages(news, {
    title: row.service_title,
    artisan: (!details.unnamed && listing?.providerName) || 'The artisan',
    customer: details.unnamed ? 'The customer' : row.customer_name,
    customerPhone: row.customer_phone,
    price: formatMoneyText(price, currency(row)),
    amount: formatMoneyText(amount, currency(row)),
    moved: amount > 0,
    online: row.payment_method !== 'cash',
    held: Boolean(details.held),
    note: row.artisan_note || '',
    reason: details.reason || '',
  });
  const link = `/?booking=${row.id}`;
  await Promise.all(
    (Object.entries(messages) as Array<[JobSide, JobMessage]>).map(async ([side, message]) => {
      if (details.only && side !== details.only) return;
      const userId = side === 'customer' ? row.customer_id : row.artisan_id;
      const email = side === 'customer' ? row.customer_email : row.artisan_email;
      if (message.button && email) {
        afterReply(
          sendBookingUpdate({
            to: email,
            name: side === 'customer' ? row.customer_name : listing?.providerName,
            title: message.title,
            body: message.body,
            button: message.button,
            link: message.button === 'Find another artisan' ? '/services' : link,
            side,
          }),
          'booking email',
        );
      }
      if (!userId) return;
      await createNotification(userId, message.type, message.title, message.body, {
        link,
        entityType: details.entityType ?? 'booking',
        entityId: row.id,
      });
    }),
  );
}

/** Called by server/orderFlow.ts whenever something happens to a job's order or its money. */
export async function tellJob(event: JobEvent, order: FlowOrder, details: SaleDetails = {}): Promise<void> {
  if (event === 'sold' || event === 'reminder' || event === 'not_delivered') return;
  const row = await bookingOfOrder(order.id);
  if (!row) return;
  await tell(row, event, {
    amount: details.amountSLE,
    reason: details.reason,
    held: details.held ?? isHeld(order),
  });
}

/**
 * Someone is deleting their ABU account (server/accountDeletion.ts, which first makes sure no job
 * is under way). Requests still waiting for an answer are closed and the other person is told.
 * Finished jobs stay in the other person's list, without anything that says who this one was, and
 * the messages about them go: those carry names, numbers and addresses.
 * Returns how many bookings they were part of.
 */
export async function forgetPerson(userId: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('service_bookings')
    .select('*')
    .or(`customer_id.eq.${userId},artisan_id.eq.${userId}`);
  if (error) throw new Error(error.message);
  const rows = (data || []) as BookingRow[];
  if (!rows.length) return 0;
  const messages = await supabaseAdmin.from('notifications').delete().in('entity_id', rows.map((row) => row.id));
  if (messages.error) throw new Error(messages.error.message);
  for (const row of rows) {
    if (row.status !== 'requested' && row.status !== 'undelivered') continue;
    const side: JobSide = row.customer_id === userId ? 'customer' : 'artisan';
    await requestStep('close_booking_request', { p_booking_id: row.id, p_closed_by: side, p_actor_id: userId, p_reason: '' });
    await tell(row, side === 'customer' ? 'withdrawn' : 'turned_down', { only: side === 'customer' ? 'artisan' : 'customer', unnamed: true });
  }
  const [asCustomer, asArtisan] = await Promise.all([
    supabaseAdmin
      .from('service_bookings')
      .update({
        customer_id: 'deleted',
        customer_name: '',
        customer_phone: '',
        customer_email: null,
        location: '',
        preferred_time: null,
        issue_description: null,
      })
      .eq('customer_id', userId),
    supabaseAdmin
      .from('service_bookings')
      .update({ artisan_id: null, artisan_email: null, artisan_note: null })
      .eq('artisan_id', userId),
  ]);
  const problem = asCustomer.error || asArtisan.error;
  if (problem) throw new Error(problem.message);
  return rows.length;
}

// ---- Doing -----------------------------------------------------------------------------------

export interface JobSweep {
  reminded: number;
  closed: number;
  completed: number;
  failed: number;
}

export interface ServiceJobsDeps {
  flow: Pick<OrderFlow, 'cancelOrder' | 'confirmDelivery' | 'declineOrder' | 'reportProblem' | 'settle' | 'stopPayment'>;
  /** Anbarr Pay can be offered for a job today. */
  onlineAllowed: () => boolean;
  now?: () => number;
}

export function createServiceJobs({ flow, onlineAllowed, now = Date.now }: ServiceJobsDeps) {
  const iso = (ms: number) => new Date(ms).toISOString();

  async function toJobs(rows: BookingRow[], side: JobSide): Promise<ServiceJob[]> {
    if (!rows.length) return [];
    const orderIds = rows.map((row) => row.order_id).filter((id): id is string => Boolean(id));
    const [orders, disputes, listings, reviews] = await Promise.all([
      orderIds.length ? supabaseAdmin.from('orders').select(JOB_ORDER_COLUMNS).in('id', orderIds) : { data: [], error: null },
      orderIds.length ? supabaseAdmin.from('disputes').select('order_id').in('order_id', orderIds) : { data: [], error: null },
      listingsOf(rows.map((row) => row.service_id)),
      supabaseAdmin.from('service_reviews').select('booking_id').in('booking_id', rows.map((row) => row.id)),
    ]);
    const problem = orders.error || disputes.error || reviews.error;
    if (problem) throw new Error(`Could not load your bookings: ${problem.message}`);
    const orderById = new Map((orders.data as unknown as JobOrder[]).map((order) => [order.id, order]));
    const reported = new Set((disputes.data as Array<{ order_id: string }>).map((row) => row.order_id));
    const reviewed = new Set((reviews.data as Array<{ booking_id: string }>).map((row) => row.booking_id));
    return rows.map((row) =>
      toJob(row, side, (row.order_id && orderById.get(row.order_id)) || null, listings.get(row.service_id), {
        reviewed: reviewed.has(row.id),
        reported: reported.has(row.order_id || ''),
        onlineAllowed: onlineAllowed(),
        now: now(),
      }),
    );
  }

  const columnFor = (side: JobSide) => (side === 'customer' ? 'customer_id' : 'artisan_id');

  /** This person's bookings (as a customer) or jobs (as an artisan), the newest first. */
  async function list(userId: string, side: JobSide, limit = 60): Promise<ServiceJob[]> {
    const { data, error } = await supabaseAdmin
      .from('service_bookings')
      .select('*')
      .eq(columnFor(side), userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(`Could not load your bookings: ${error.message}`);
    return toJobs((data || []) as BookingRow[], side);
  }

  /** One of this person's own jobs; anyone else's reads as missing. */
  async function mine(id: string, person: Person, side: JobSide): Promise<BookingRow> {
    const row = await loadBooking(id);
    if (!row || row[columnFor(side)] !== person.id) throw notFound();
    return row;
  }

  async function view(id: string, person: Person, side: JobSide): Promise<ServiceJob> {
    return (await toJobs([await mine(id, person, side)], side))[0];
  }

  function readPrice(value: unknown): number {
    const price = Math.round(Number(value) * 100) / 100;
    if (value === '' || value === null || !Number.isFinite(price) || price <= 0) {
      throw new OrderFlowError(400, 'BAD_PRICE', 'Enter your price for this job.');
    }
    if (price > MAX_PRICE) throw new OrderFlowError(400, 'BAD_PRICE', 'That price is too high. Check it and try again.');
    return price;
  }

  /** The job's country, which decides the currency its order is in. */
  async function countryOf(row: BookingRow): Promise<CountryCode> {
    const listing = (await listingsOf([row.service_id])).get(row.service_id);
    if (listing && currencyOf(listingCountry(listing)) === row.currency) return listingCountry(listing);
    return COUNTRIES.find((country) => currencyOf(country.code) === row.currency)?.code ?? 'SL';
  }

  /** The artisan takes the job at a price. The customer agrees by paying, or by letting them start. */
  async function accept(id: string, artisan: Person, input: { price: unknown; note: string }): Promise<void> {
    const row = await mine(id, artisan, 'artisan');
    const price = readPrice(input.price ?? row.callout_fee);
    const destination = countryDestinationId(await countryOf(row));
    for (let tries = 1; ; tries += 1) {
      try {
        await requestStep<string>('accept_booking', {
          p_booking_id: row.id,
          p_artisan_id: artisan.id,
          p_price: price,
          p_note: input.note,
          p_tracking_number: trackingNumber(),
          p_destination_id: destination,
        });
        break;
      } catch (err) {
        // Two orders drew the same number: draw another.
        if ((err as { code?: string }).code !== '23505' || tries >= 3) throw err;
      }
    }
    const accepted = (await loadBooking(row.id)) ?? row;
    await told('accepted', tell(accepted, 'accepted'));
  }

  /** Before accepting: "no". Afterwards: "I cannot do it after all", and the customer is paid back. */
  async function decline(id: string, artisan: Person, reason: string): Promise<void> {
    const row = await mine(id, artisan, 'artisan');
    if (!row.order_id) {
      await requestStep('close_booking_request', {
        p_booking_id: row.id,
        p_closed_by: 'artisan',
        p_actor_id: artisan.id,
        p_reason: reason,
      });
      await told('turned down', tell(row, 'turned_down', { reason }));
      return;
    }
    await flow.declineOrder(row.order_id, [row.service_id], { id: artisan.id, role: 'artisan' }, { reason });
  }

  async function reprice(id: string, artisan: Person, input: { price: unknown; note: string }): Promise<void> {
    const row = await mine(id, artisan, 'artisan');
    const price = readPrice(input.price);
    if (!row.order_id) throw new OrderFlowError(409, 'NOT_ACCEPTED', REQUEST_REFUSALS.NOT_ACCEPTED[1]);
    if (price === amountOf(row.price)) throw new OrderFlowError(400, 'SAME_PRICE', 'That is already the price.');
    // Nobody may pay the old price once the new one is in.
    if (!(await flow.stopPayment(row.order_id))) throw new OrderFlowError(409, 'PRICE_PAID', REQUEST_REFUSALS.PRICE_PAID[1]);
    await requestStep('reprice_job', { p_booking_id: row.id, p_artisan_id: artisan.id, p_price: price, p_note: input.note });
    const changed = (await loadBooking(row.id)) ?? row;
    await told('new price', tell(changed, 'repriced'));
  }

  /** Moves the job one stage on. */
  async function advance(row: BookingRow, artisan: Person, to: 'dispatched' | 'delivered'): Promise<void> {
    if (!row.order_id) throw new OrderFlowError(409, 'NOT_ACCEPTED', REQUEST_REFUSALS.NOT_ACCEPTED[1]);
    if (row.payment_method !== 'cash' && row.status === 'accepted') {
      // The news of a payment can be late; ask before telling the artisan to wait for it.
      await flow.settle(row.order_id).catch(() => null);
    }
    await orderStep('advance_order_lines', {
      p_order_id: row.order_id,
      p_seller_ids: [row.service_id],
      p_from: row.status === 'started' ? 'dispatched' : 'placed',
      p_to: to,
      p_actor_id: artisan.id,
      p_actor_role: 'artisan',
      p_message: to === 'dispatched' ? 'The artisan started the job' : 'The artisan finished the job',
      p_rider_name: null,
      p_rider_phone: null,
    });
  }

  async function start(id: string, artisan: Person): Promise<void> {
    const row = await mine(id, artisan, 'artisan');
    if (row.status === 'started') return; // pressed twice
    await advance(row, artisan, 'dispatched');
    await told('started', tell(row, 'started'));
  }

  /** The artisan says it is finished. The customer has three days to agree or to report a problem. */
  async function finish(id: string, artisan: Person): Promise<void> {
    const row = await mine(id, artisan, 'artisan');
    if (row.status === 'done') return;
    await advance(row, artisan, 'delivered');
    await told('finished', tell(row, 'finished', { held: row.payment_method !== 'cash' }));
  }

  /** The customer changes their mind, which they may do until the artisan has started. */
  async function cancel(id: string, customer: Person): Promise<{ refund: 'none' | 'returned' | 'pending' }> {
    let row = await mine(id, customer, 'customer');
    if (!row.order_id) {
      try {
        await requestStep('close_booking_request', {
          p_booking_id: row.id,
          p_closed_by: 'customer',
          p_actor_id: customer.id,
          p_reason: '',
        });
        await told('withdrawn', tell(row, 'withdrawn'));
        return { refund: 'none' };
      } catch (err) {
        // Accepted in this very moment: then it is a job, and cancelling it goes the other way.
        row = await mine(id, customer, 'customer');
        if (!row.order_id) throw err;
      }
    }
    return flow.cancelOrder(row.order_id, customer.id);
  }

  /** The customer is happy: the job is complete and DealGuard pays the artisan. */
  async function confirm(id: string, customer: Person): Promise<{ paid: 'none' | 'released' | 'release_pending' }> {
    const row = await mine(id, customer, 'customer');
    if (!row.order_id) throw new OrderFlowError(409, 'NOT_ON_ITS_WAY', JOB_WORDS.NOT_ON_ITS_WAY as string);
    const { escrow } = await flow.confirmDelivery(row.order_id, { by: 'customer', actorId: customer.id });
    return { paid: escrow as 'none' | 'released' | 'release_pending' };
  }

  async function report(id: string, customer: Person, reason: string): Promise<void> {
    const row = await mine(id, customer, 'customer');
    if (!row.order_id) throw new OrderFlowError(409, 'CANCEL_INSTEAD', JOB_WORDS.CANCEL_INSTEAD as string);
    await flow.reportProblem(row.order_id, customer.id, reason);
  }

  /** The customer switched an accepted job to cash (server.ts, the payment routes). */
  async function paidInCash(orderId: string): Promise<void> {
    const row = await bookingOfOrder(orderId);
    if (row) await told('cash', tell(row, 'cash'));
  }

  /** A message that fails must not undo, or hide, what has already happened to the job. */
  async function told(label: string, work: Promise<void>): Promise<void> {
    try {
      await work;
    } catch (err) {
      console.error(`[bookings] telling people (${label}) failed:`, err instanceof Error ? err.message : err);
    }
  }

  /**
   * Requests nobody answered, paid jobs nobody started, bookings waiting for their payment, and
   * cash jobs the customer never confirmed. Safe to run anywhere, any number of times.
   */
  async function sweep(): Promise<JobSweep> {
    const summary: JobSweep = { reminded: 0, closed: 0, completed: 0, failed: 0 };
    if (!isSupabaseConfigured()) return summary;
    const t = now();
    const attempt = async (label: string, id: string, work: () => Promise<void>) => {
      try {
        await work();
      } catch (err) {
        if (err instanceof OrderFlowError) return; // it moved on by itself
        summary.failed += 1;
        console.error(`[bookings] sweep: ${label}:`, id, err instanceof Error ? err.message : err);
      }
    };
    const pick = async (label: string, query: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
      const { data, error } = await query;
      if (!error) return (data as any[]) || [];
      console.error(`[bookings] sweep could not list ${label}:`, error.message);
      summary.failed += 1;
      return [];
    };
    /** At most one of these a day, and only so many. Says which one it was, or 0 for none. */
    const remind = async (row: BookingRow, side: JobSide, news: JobNews, kind: string, most: number): Promise<number> => {
      const userId = side === 'customer' ? row.customer_id : row.artisan_id;
      if (!userId) return 0;
      const history = await notificationHistory(userId, kind, row.id);
      if (history.count >= most) return 0;
      if (history.lastAt !== null && t - Date.parse(history.lastAt) < REMIND_EVERY_MS) return 0;
      await tell(row, news, { entityType: kind });
      summary.reminded += 1;
      return history.count + 1;
    };

    const waiting = await pick(
      'requests',
      supabaseAdmin
        .from('service_bookings')
        .select('*')
        .in('status', ['requested', 'undelivered'])
        .lt('updated_at', iso(t - REMIND_EVERY_MS))
        .order('updated_at')
        .limit(200),
    );
    for (const row of waiting as BookingRow[]) {
      await attempt('request', row.id, async () => {
        if (t - Date.parse(row.updated_at) < ANSWER_WITHIN_MS) {
          await remind(row, 'artisan', 'answer_reminder', 'booking_answer_reminder', 2);
          return;
        }
        await requestStep('close_booking_request', { p_booking_id: row.id, p_closed_by: 'system', p_actor_id: null, p_reason: 'unanswered' });
        summary.closed += 1;
        await told('unanswered', tell(row, 'unanswered'));
      });
    }

    const accepted = await pick(
      'jobs to start or pay',
      supabaseAdmin
        .from('service_bookings')
        .select('*')
        .eq('status', 'accepted')
        .eq('payment_method', 'anbarr')
        .lt('updated_at', iso(t - REMIND_EVERY_MS))
        .gt('created_at', iso(t - REMIND_UNTIL_MS))
        .order('updated_at')
        .limit(200),
    );
    if (accepted.length) {
      const orders = await pick(
        'orders of jobs',
        supabaseAdmin
          .from('orders')
          .select(JOB_ORDER_COLUMNS)
          .in('id', accepted.map((row: BookingRow) => row.order_id).filter(Boolean)),
      );
      const orderById = new Map((orders as JobOrder[]).map((order) => [order.id, order]));
      for (const row of accepted as BookingRow[]) {
        const order = orderById.get(row.order_id || '');
        if (!order || order.order_status !== 'placed') continue;
        await attempt('reminder', row.id, async () => {
          if (order.escrow_status !== 'held') {
            await remind(row, 'customer', 'pay_reminder', 'booking_pay_reminder', 2);
            return;
          }
          const sent = await remind(row, 'artisan', 'start_reminder', 'booking_start_reminder', MAX_JOB_REMINDERS);
          if (sent === MAX_JOB_REMINDERS) await tell(row, 'not_started');
        });
      }
    }

    // A cash job the customer neither confirmed nor reported is taken as done.
    const { data: quiet, error } = await supabaseAdmin
      .from('orders')
      .update({ order_status: 'completed', updated_at: iso(t) })
      .eq('kind', 'service')
      .eq('order_status', 'delivered')
      .eq('payment_method', 'cash')
      .eq('delivery_confirmed_by', 'merchant')
      .lt('delivered_at', iso(t - AUTO_RELEASE_AFTER_MS))
      .select('id');
    if (error) {
      summary.failed += 1;
      console.error('[bookings] sweep could not complete quiet jobs:', error.message);
    }
    summary.completed = quiet?.length ?? 0;
    return summary;
  }

  return { accept, cancel, confirm, decline, finish, list, paidInCash, report, reprice, start, sweep, view };
}

export type ServiceJobs = ReturnType<typeof createServiceJobs>;
