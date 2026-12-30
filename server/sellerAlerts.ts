import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import { pushSender, pushToUser, type PushSender } from './push.js';
import { textSenderFromEnv, type TextSender } from './sellerTexts.js';
import type { SaleLine } from './sellers.js';
import { formatMoneyText, type CurrencyCode } from '../src/lib/westAfrica.js';

/**
 * Buzzes each seller's phone the moment they have an order to pack: a Pay on Delivery order as it
 * is placed, an online order once Anbarr Pay says the money is held. The inbox message and the
 * email still go out as before; this is on top of them.
 *
 * First a notification on every phone where the seller has the ABU app. If none of their phones
 * got it, a WhatsApp message or SMS, when SELLER_ORDER_TEXTS is set up. Each seller is alerted
 * once per order, however many times the payment notice arrives.
 */

export interface NewOrderAlert {
  ownerId: string;
  /** The seller's phone from their store form, for the text fallback. */
  phone: string;
  /** The same words as the inbox message. */
  title: string;
  body: string;
  lines: SaleLine[];
}

export interface AlertDeps {
  push: PushSender | null;
  texts: TextSender | null;
}

export type AlertChannel = 'push' | 'whatsapp' | 'sms' | 'none';

/** Push and texts as the environment sets them up. Built each time, so a changed setting applies at once. */
export function alertDepsFromEnv(): AlertDeps {
  return { push: pushSender(), texts: textSenderFromEnv() };
}

/**
 * Marks this seller as alerted for this order. False when an earlier delivery of the same news
 * already did, or when the database cannot say; then nothing is sent, so nobody is alerted twice.
 */
async function claim(orderId: string, ownerId: string): Promise<boolean> {
  const { error } = await supabaseAdmin.from('seller_order_alerts').insert({ order_id: orderId, owner_id: ownerId, channel: 'none' });
  if (!error) return true;
  if (error.code !== '23505') console.error('[seller alerts] could not record the alert:', error.message);
  return false;
}

async function record(orderId: string, ownerId: string, channel: AlertChannel): Promise<void> {
  if (channel === 'none') return;
  const { error } = await supabaseAdmin
    .from('seller_order_alerts')
    .update({ channel })
    .eq('order_id', orderId)
    .eq('owner_id', ownerId);
  if (error) console.error('[seller alerts] could not record how the seller was reached:', error.message);
}

const itemsText = (lines: SaleLine[]) => lines.map((line) => `${line.quantity} × ${line.title}`).join(', ');
const totalText = (lines: SaleLine[], currency: CurrencyCode) =>
  formatMoneyText(Math.round(lines.reduce((sum, line) => sum + line.quantity * line.unitPriceSLE, 0) * 100) / 100, currency);

/** Alerts one seller. Answers how they were reached. Never throws. */
async function alertOne(
  order: { id: string; trackingNumber: string; currency?: CurrencyCode },
  alert: NewOrderAlert,
  deps: AlertDeps,
): Promise<AlertChannel | 'already'> {
  try {
    if (!(await claim(order.id, alert.ownerId))) return 'already';
    let channel: AlertChannel = 'none';
    const pushed = deps.push
      ? await pushToUser(alert.ownerId, { title: alert.title, body: alert.body, link: '/?inbox=1', channel: 'orders' }, deps.push).catch(
          (err) => (console.error('[seller alerts] push failed:', err instanceof Error ? err.message : err), 0),
        )
      : 0;
    if (pushed > 0) channel = 'push';
    else if (deps.texts && alert.phone) {
      const sent = await deps.texts.send({
        phone: alert.phone,
        trackingNumber: order.trackingNumber,
        items: itemsText(alert.lines),
        total: totalText(alert.lines, order.currency ?? 'SLE'),
      });
      if (sent) channel = deps.texts.channel;
    }
    await record(order.id, alert.ownerId, channel);
    return channel;
  } catch (err) {
    console.error('[seller alerts] could not alert a seller:', err instanceof Error ? err.message : err);
    return 'none';
  }
}

/**
 * Alerts every seller on a new order. Answers, per seller, how they were reached ("already" when
 * an earlier call did). Does nothing at all while neither push nor texts are set up.
 */
export async function alertSellersOfNewOrder(
  order: { id: string; trackingNumber: string; currency?: CurrencyCode },
  alerts: NewOrderAlert[],
  deps: AlertDeps = alertDepsFromEnv(),
): Promise<Map<string, AlertChannel | 'already'>> {
  const reached = new Map<string, AlertChannel | 'already'>();
  if (!alerts.length || (!deps.push && !deps.texts) || !isSupabaseConfigured()) return reached;
  const outcomes = await Promise.all(alerts.map((alert) => alertOne(order, alert, deps)));
  alerts.forEach((alert, index) => reached.set(alert.ownerId, outcomes[index]));
  return reached;
}
