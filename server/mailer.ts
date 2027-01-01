// Load .env before reading any variable (ES imports run before server.ts calls dotenv.config())
import 'dotenv/config';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { EmptyStoreReminderInput } from './emptyStores.js';
import type { AnbarrLinkReminderInput } from './anbarrLinkReminders.js';
import type { LowStockMailInput } from './lowStock.js';
import { ADD_PRODUCT_PARAM } from '../src/lib/emptyStore.js';
import { formatMoneyText, type CurrencyCode } from '../src/lib/westAfrica.js';
import {
  listingShareMessage,
  productShareLink,
  storeShareLink,
  storeShareMessage,
  whatsappShareUrl,
} from '../src/lib/share.js';

export type MailStatus = 'sent' | 'logged' | 'failed';

export interface MailResult {
  status: MailStatus;
  id?: string;
  error?: string;
}

export interface SentMail {
  to: string;
  subject: string;
  kind: StoreMailKind;
  status: MailStatus;
  at: string;
  error?: string;
}

export type StoreMailKind =
  | 'store_submitted'
  | 'store_approved'
  | 'store_rejected'
  | 'store_deleted'
  | 'listing_submitted'
  | 'listing_approved'
  | 'listing_rejected'
  | 'order_confirmation'
  | 'merchant_new_order'
  | 'order_dispatched'
  | 'order_delivered'
  | 'store_empty_reminder'
  | 'artisan_new_booking'
  | 'booking_update'
  | 'ops_alert'
  | 'pack_reminder'
  | 'anbarr_link_reminder'
  | 'low_stock'
  | 'stuck_deliveries';

// The verified Resend sending domain, so the default sender is deliverable.
const FROM =
  process.env.SMTP_FROM ||
  process.env.RESEND_FROM ||
  'ABU Marketplace <no-reply@verification.abumarketplace.shop>';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const BRAND = 'ABU Marketplace';
const SUPPORT_PHONE = '+232 71 110 054';

// Recent messages are kept in memory so the flow can be inspected while SMTP is
// unconfigured. This is a debugging aid, not a queue.
const outbox: SentMail[] = [];
const OUTBOX_LIMIT = 50;

export function recentMail(): SentMail[] {
  return [...outbox].reverse();
}

function remember(mail: SentMail): void {
  outbox.push(mail);
  if (outbox.length > OUTBOX_LIMIT) outbox.shift();
}

let cachedTransport: Transporter | null | undefined;

// Resend speaks plain HTTPS, which avoids SMTP ports that some hosts block.
async function deliverViaResend(
  apiKey: string,
  to: string,
  subject: string,
  kind: StoreMailKind,
  html: string,
  text: string,
): Promise<MailResult> {
  // A submission response must never wait on the mail provider. Ten seconds is long
  // enough for a normal send; after that the application still succeeds and the form
  // reports that the confirmation email could not be delivered.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: FROM, to: [to], subject, html, text }),
      signal: controller.signal,
    });

    const payload: any = await res.json().catch(() => ({}));

    if (!res.ok) {
      const message = payload?.message || payload?.error || `HTTP ${res.status}`;
      console.error(`[mail] FAILED ${kind} -> ${to} via Resend: ${message}`);
      remember({ to, subject, kind, status: 'failed', at: new Date().toISOString(), error: message });
      return { status: 'failed', error: message };
    }

    console.log(`[mail] sent ${kind} -> ${to} via Resend (${payload?.id || 'no id'})`);
    remember({ to, subject, kind, status: 'sent', at: new Date().toISOString() });
    return { status: 'sent', id: payload?.id };
  } catch (err: any) {
    const message = err?.name === 'AbortError' ? 'Mail provider timed out' : err?.message || String(err);
    console.error(`[mail] FAILED ${kind} -> ${to} via Resend: ${message}`);
    remember({ to, subject, kind, status: 'failed', at: new Date().toISOString(), error: message });
    return { status: 'failed', error: message };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Builds the SMTP transport once. Returns null when SMTP is not configured, in
 * which case messages are logged and recorded instead of being delivered.
 */
function transport(): Transporter | null {
  if (cachedTransport !== undefined) return cachedTransport;

  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();

  if (!host || !user || !pass) {
    console.warn(
      '[mail] SMTP is not configured (SMTP_HOST/SMTP_USER/SMTP_PASS). ' +
        'Emails will be logged instead of delivered.',
    );
    cachedTransport = null;
    return null;
  }

  const port = Number(process.env.SMTP_PORT || 587);
  const secure =
    process.env.SMTP_SECURE === 'true' || (process.env.SMTP_SECURE !== 'false' && port === 465);

  cachedTransport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    // Keep a stalled SMTP server from holding the submission request open.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return cachedTransport;
}

async function deliver(to: string, subject: string, kind: StoreMailKind, html: string, text: string): Promise<MailResult> {
  // Prefer Resend when a key is present; fall back to generic SMTP, then to logging.
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    return deliverViaResend(resendKey, to, subject, kind, html, text);
  }

  const mailer = transport();

  if (!mailer) {
    console.log(`[mail] (not sent, SMTP unconfigured) ${kind} -> ${to} :: ${subject}`);
    remember({ to, subject, kind, status: 'logged', at: new Date().toISOString() });
    return { status: 'logged' };
  }

  try {
    const info = await mailer.sendMail({ from: FROM, to, subject, html, text });
    const id = typeof info.messageId === 'string' ? info.messageId : undefined;
    console.log(`[mail] sent ${kind} -> ${to} (${id || 'no messageId'})`);
    remember({ to, subject, kind, status: 'sent', at: new Date().toISOString() });
    return { status: 'sent', id };
  } catch (err: any) {
    const message = err?.message || String(err);
    // Never let a mail failure break a workflow; surface it in the log instead.
    console.error(`[mail] FAILED ${kind} -> ${to}: ${message}`);
    remember({ to, subject, kind, status: 'failed', at: new Date().toISOString(), error: message });
    return { status: 'failed', error: message };
  }
}

/** Escapes a value interpolated into the HTML email body, so an admin note stays text. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout(
  heading: string,
  body: string,
  footer: string,
  eyebrow = 'Merchant Programme',
): string {
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f6f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0">
    <div style="background:#002541;padding:20px 24px;color:#ffffff">
      <div style="font-size:18px;font-weight:700">${BRAND}</div>
      <div style="font-size:12px;opacity:.75;margin-top:4px">${eyebrow}</div>
    </div>
    <div style="padding:24px">
      <h1 style="margin:0 0 12px;font-size:19px;color:#002541">${heading}</h1>
      ${body}
      <p style="margin:24px 0 0;font-size:12px;color:#64748b">${footer}</p>
    </div>
  </div>
</body></html>`;
}

/**
 * Public origin used for every link in an email. APP_URL is the deployment's own
 * value; the live domain is the fallback, and a trailing slash is dropped so paths
 * do not end up with a double slash.
 */
function publicAppBase(): string {
  const configured = process.env.APP_URL?.trim() || '';
  // A localhost address can never open on a customer's phone: the live site uses its own.
  const usable = configured && !(process.env.NODE_ENV === 'production' && /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(configured));
  return (usable ? configured : 'https://www.abumarketplace.shop').replace(/\/+$/, '');
}

export interface StoreMailInput {
  to: string;
  ownerName?: string | null;
  storeName: string;
  storeId?: string;
  /** Public slug, so the approval email can link straight to the live storefront. */
  storeSlug?: string | null;
  note?: string | null;
}

/** Confirmation that the application was received and is queued for review. */
export async function sendStoreSubmitted(input: StoreMailInput): Promise<MailResult> {
  const who = input.ownerName || 'there';
  const subject = `We received your store application: ${input.storeName}`;
  const html = layout(
    'Application received',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Thanks for applying to open <strong>${input.storeName}</strong> on ${BRAND}.
       Your application is now queued for review by our merchant team.
     </p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Reviews usually finish within 1-2 business days. You'll get a separate email
       as soon as a decision is made, so there is nothing else you need to do right now.
     </p>`,
    'You are receiving this because you submitted a store application on ABU Marketplace.',
  );
  const text =
    `Hello ${who},\n\nWe received your application to open "${input.storeName}" on ${BRAND}.\n` +
    `It is queued for review and usually takes 1-2 business days. We will email you again as soon as a decision is made.\n`;

  return deliver(input.to, subject, 'store_submitted', html, text);
}

export interface BuiltEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Builds the approval email without sending it, so an admin can review the exact message
 * (recipient wording, storefront link and note) before the decision is confirmed.
 */
export function buildStoreApprovalEmail(input: StoreMailInput): BuiltEmail {
  const who = input.ownerName || 'there';
  const note = input.note?.trim();
  const appBase = publicAppBase();
  // The store's own public address, so the merchant can open (or share) their storefront.
  const storeUrl = input.storeSlug ? `${appBase}/stores/${encodeURIComponent(input.storeSlug)}` : appBase;
  const subject = `Your store is live: ${input.storeName}`;
  const shareMessage = input.storeSlug ? storeShareMessage(input.storeName, storeShareLink(input.storeSlug)) : null;
  const html = layout(
    'Your store is approved',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Good news — <strong>${input.storeName}</strong> has been approved and is now live on ${BRAND}.
       Buyers can find your storefront in the directory immediately.
     </p>
     <p style="margin:0 0 6px;font-size:14px;line-height:1.6">Your public storefront address:</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       <a href="${escapeHtml(storeUrl)}" style="color:#0B3B60;font-weight:600;word-break:break-all">${escapeHtml(storeUrl)}</a>
     </p>
     ${note ? `<div style="margin:0 0 12px;padding:12px 14px;background:#ecfdf5;border-left:3px solid #059669;border-radius:6px;font-size:14px;line-height:1.6">
       <strong>Note from the review team:</strong> ${escapeHtml(note)}
     </div>` : ''}
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Open your storefront below, then use your merchant hub to add products and start
       receiving orders.
     </p>
     ${shareMessage ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Once your first products are in, send your store to your customers on WhatsApp:
     </p>
     <p style="margin:0 0 16px;font-size:14px;line-height:1.6">${whatsappButton(shareMessage, 'Share your store on WhatsApp')}</p>` : ''}
     <p style="margin:0;font-size:14px;line-height:1.6">
       <a href="${escapeHtml(storeUrl)}"
          style="display:inline-block;background:#0B3B60;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">
         Open your storefront
       </a>
       <a href="${escapeHtml(appBase)}"
          style="display:inline-block;margin-left:12px;color:#0B3B60;text-decoration:underline;font-size:13px;font-weight:600">
         Merchant hub
       </a>
     </p>`,
    'You are receiving this because your store application was approved.',
  );
  const text =
    `Hello ${who},\n\n"${input.storeName}" has been approved and is now live on ${BRAND}.\n` +
    `Your public storefront: ${storeUrl}\n\n` +
    (note ? `Note from the review team: ${note}\n\n` : '') +
    `Open your merchant hub to add products and start receiving orders: ${appBase}\n` +
    (shareMessage ? `\nOnce your first products are in, share your store on WhatsApp: ${whatsappShareUrl(shareMessage)}\n` : '');

  return { subject, html, text };
}

/**
 * A live store with nothing for sale. One button opens the store dashboard on a new
 * product form; the owner is told how many reminders there are, so it never feels endless.
 */
export function buildEmptyStoreReminderEmail(input: EmptyStoreReminderInput): BuiltEmail {
  const who = escapeHtml(input.ownerName || 'there');
  const store = escapeHtml(input.storeName);
  const addUrl = `${publicAppBase()}/?${ADD_PRODUCT_PARAM}=1`;
  const storeUrl = storeShareLink(input.storeSlug);
  const approved = input.approvedAt ? new Date(input.approvedAt) : null;
  const since = approved && !Number.isNaN(approved.getTime())
    ? ` since ${approved.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Freetown' })}`
    : '';
  const last = input.reminderNumber >= input.totalReminders;
  const subject = `${input.storeName} is live, but has nothing for sale yet`;
  const html = layout(
    'Add your first product',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       <strong>${store}</strong> has been live on ${BRAND}${since}, but it has no products yet,
       so buyers who visit cannot order anything.
     </p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Adding one takes a few minutes: a clear photo, the price in leones and how many you have.
       It goes on sale as soon as you save it.
     </p>
     <p style="margin:0 0 16px;font-size:14px;line-height:1.6">
       <a href="${escapeHtml(addUrl)}"
          style="display:inline-block;background:#0B3B60;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">
         Add your first product
       </a>
     </p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Then send your store to your customers on WhatsApp from your store dashboard. Your
       store's address is
       <a href="${escapeHtml(storeUrl)}" style="color:#0B3B60;font-weight:600;word-break:break-all">${escapeHtml(storeUrl)}</a>.
     </p>
     <p style="margin:0;font-size:13px;line-height:1.6;color:#5A6872">
       Need help? Call or WhatsApp us on ${SUPPORT_PHONE}.
     </p>`,
    last
      ? 'This is the last reminder we will send about this.'
      : `Reminder ${input.reminderNumber} of ${input.totalReminders}. They stop as soon as your store has a product.`,
  );
  const text =
    `Hello ${input.ownerName || 'there'},\n\n` +
    `${input.storeName} has been live on ${BRAND}${since}, but it has no products yet, so buyers who visit cannot order anything.\n\n` +
    `Adding one takes a few minutes: a clear photo, the price in leones and how many you have.\n` +
    `Add your first product: ${addUrl}\n\n` +
    `Your store: ${storeUrl}\nNeed help? Call or WhatsApp us on ${SUPPORT_PHONE}.\n\n` +
    (last
      ? 'This is the last reminder we will send about this.\n'
      : `Reminder ${input.reminderNumber} of ${input.totalReminders}. They stop as soon as your store has a product.\n`);
  return { subject, html, text };
}

export async function sendEmptyStoreReminder(input: EmptyStoreReminderInput): Promise<MailResult> {
  const { subject, html, text } = buildEmptyStoreReminderEmail(input);
  return deliver(input.to, subject, 'store_empty_reminder', html, text);
}

/** Acceptance: the store is live and the merchant may start listing products. */
export async function sendStoreApproved(input: StoreMailInput): Promise<MailResult> {
  const { subject, html, text } = buildStoreApprovalEmail(input);
  return deliver(input.to, subject, 'store_approved', html, text);
}

/** Rejection with the reviewer's reason so the merchant can fix and resubmit. */
export async function sendStoreRejected(input: StoreMailInput): Promise<MailResult> {
  const who = input.ownerName || 'there';
  const subject = `Update on your store application: ${input.storeName}`;
  const reason = input.note?.trim() || 'The application did not meet our merchant requirements.';
  const html = layout(
    'Application not approved',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Thank you for applying to open <strong>${input.storeName}</strong> on ${BRAND}.
       After reviewing it, we are not able to approve the store at this time.
     </p>
     <div style="margin:0 0 12px;padding:12px 14px;background:#fef2f2;border-left:3px solid #dc2626;border-radius:6px;font-size:14px;line-height:1.6">
       <strong>Reason:</strong> ${reason}
     </div>
     <p style="margin:0;font-size:14px;line-height:1.6">
       You are welcome to address the points above and submit a new application at any time.
     </p>`,
    'You are receiving this because your store application was reviewed.',
  );
  const text =
    `Hello ${who},\n\nWe reviewed your application for "${input.storeName}" and are not able to approve it at this time.\n\n` +
    `Reason: ${reason}\n\nYou are welcome to address this and submit a new application at any time.\n`;

  return deliver(input.to, subject, 'store_rejected', html, text);
}

export interface StoreDeletedMailInput {
  to: string;
  ownerName?: string | null;
  storeName: string;
  productsRemoved: number;
}

/** What a store owner gets once their store is gone: what went, what stays, and who to call if it was a mistake. */
export function buildStoreDeletedEmail(input: StoreDeletedMailInput): { subject: string; html: string; text: string } {
  const who = input.ownerName || 'there';
  const products =
    input.productsRemoved === 0 ? '' : input.productsRemoved === 1 ? ' and its 1 product' : ` and its ${input.productsRemoved} products`;
  const subject = `Your store has been deleted: ${input.storeName}`;
  const html = layout(
    'Your store has been deleted',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${escapeHtml(who)},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       <strong>${escapeHtml(input.storeName)}</strong>${products} are no longer on ${BRAND}, as you asked.
     </p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Your past sales stay on record with your store name and contact details, in case a buyer needs
       help with an order. Your ABU account still works, and you can open a new store at any time.
     </p>
     <p style="margin:0;font-size:14px;line-height:1.6">
       If you did not do this, call or WhatsApp us straight away on ${SUPPORT_PHONE}.
     </p>`,
    'You are receiving this because your store was deleted from your account.',
  );
  const text =
    `Hello ${who},\n\n${input.storeName}${products} are no longer on ${BRAND}, as you asked.\n\n` +
    'Your past sales stay on record with your store name and contact details, in case a buyer needs help with an order. ' +
    'Your ABU account still works, and you can open a new store at any time.\n\n' +
    `If you did not do this, call or WhatsApp us straight away on ${SUPPORT_PHONE}.\n`;
  return { subject, html, text };
}

export async function sendStoreDeleted(input: StoreDeletedMailInput): Promise<MailResult> {
  const { subject, html, text } = buildStoreDeletedEmail(input);
  return deliver(input.to, subject, 'store_deleted', html, text);
}

export type ListingKind = 'product' | 'service';

export interface ListingMailInput {
  to: string;
  ownerName?: string | null;
  itemName: string;
  kind: ListingKind;
  note?: string | null;
  /** The live product's id, so a single-item approval can link to it and offer sharing. */
  productId?: string | null;
  priceSLE?: number | null;
}

/** A green WhatsApp button for emails; WhatsApp opens with the message ready to send. */
function whatsappButton(message: string, label = 'Share on WhatsApp'): string {
  return `<a href="${escapeHtml(whatsappShareUrl(message))}"
          style="display:inline-block;background:#1DA851;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">
         ${label}
       </a>`;
}

/** Wording differs for a single item and an artisan profile, so build it once. */
function listingCopy(kind: ListingKind) {
  return kind === 'product'
    ? {
        noun: 'single-item listing',
        subjectNoun: 'listing',
        where: 'the marketplace catalog',
        action: 'Open your merchant hub to manage the listing, its stock and pricing.',
      }
    : {
        noun: 'artisan registration',
        subjectNoun: 'artisan profile',
        where: 'the artisan directory',
        action: 'Open your artisan hub to manage availability, skills and your callout fee.',
      };
}

/** Confirmation that a listing or artisan registration is queued for review. */
export async function sendListingSubmitted(input: ListingMailInput): Promise<MailResult> {
  const who = input.ownerName || 'there';
  const copy = listingCopy(input.kind);
  const subject = `We received your ${copy.subjectNoun}: ${input.itemName}`;
  const html = layout(
    'Submission received',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Thanks for submitting your ${copy.noun} <strong>${input.itemName}</strong> to ${BRAND}.
       It is now queued for review by our merchant team.
     </p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Reviews usually finish within 1-2 business days. You'll get a separate email
       as soon as a decision is made, so there is nothing else you need to do right now.
     </p>`,
    'You are receiving this because you submitted a listing on ABU Marketplace.',
  );
  const text =
    `Hello ${who},\n\nWe received your ${copy.noun} "${input.itemName}" on ${BRAND}.\n` +
    `It is queued for review and usually takes 1-2 business days. We will email you again as soon as a decision is made.\n`;

  return deliver(input.to, subject, 'listing_submitted', html, text);
}

/** Builds the listing approval email without sending it, for the admin preview. */
export function buildListingApprovalEmail(input: ListingMailInput): BuiltEmail {
  const who = input.ownerName || 'there';
  const copy = listingCopy(input.kind);
  const note = input.note?.trim();
  const subject = `Your ${copy.subjectNoun} is live: ${input.itemName}`;
  // A single item gets its own address, and a ready WhatsApp message: the fastest way to
  // a first buyer is the seller forwarding it to the people who already know them.
  const listingUrl = input.kind === 'product' && input.productId ? productShareLink(input.productId) : null;
  const shareMessage = listingUrl ? listingShareMessage({ title: input.itemName, priceSLE: input.priceSLE }, listingUrl) : null;
  const html = layout(
    `Your ${copy.subjectNoun} is approved`,
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Good news — your ${copy.noun} <strong>${input.itemName}</strong> has been approved
       and is now live in ${copy.where} on ${BRAND}. Customers can find it immediately.
     </p>
     ${note ? `<div style="margin:0 0 12px;padding:12px 14px;background:#ecfdf5;border-left:3px solid #059669;border-radius:6px;font-size:14px;line-height:1.6">
       <strong>Note from the review team:</strong> ${escapeHtml(note)}
     </div>` : ''}
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">${copy.action}</p>
     ${listingUrl && shareMessage ? `<p style="margin:0 0 6px;font-size:14px;line-height:1.6">Your listing's own link:</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       <a href="${escapeHtml(listingUrl)}" style="color:#0B3B60;font-weight:600;word-break:break-all">${escapeHtml(listingUrl)}</a>
     </p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Send it to your customers and contacts on WhatsApp. They see the photo and price, and
       can order and pay when it is delivered.
     </p>
     <p style="margin:0;font-size:14px;line-height:1.6">
       ${whatsappButton(shareMessage)}
       <a href="${escapeHtml(listingUrl)}"
          style="display:inline-block;margin-left:12px;color:#0B3B60;text-decoration:underline;font-size:13px;font-weight:600">
         See your listing
       </a>
     </p>` : `<p style="margin:0;font-size:14px;line-height:1.6">
       <a href="${escapeHtml(publicAppBase())}"
          style="display:inline-block;background:#0B3B60;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">
         View ${BRAND}
       </a>
     </p>`}`,
    'You are receiving this because your submission was approved.',
  );
  const text =
    `Hello ${who},\n\nYour ${copy.noun} "${input.itemName}" has been approved and is now live in ${copy.where} on ${BRAND}.\n` +
    (note ? `Note from the review team: ${note}\n\n` : '') +
    `${copy.action}\n` +
    (listingUrl && shareMessage
      ? `\nYour listing: ${listingUrl}\nShare it on WhatsApp: ${whatsappShareUrl(shareMessage)}\n`
      : '');

  return { subject, html, text };
}

/** Acceptance: the listing or artisan profile is live and discoverable. */
export async function sendListingApproved(input: ListingMailInput): Promise<MailResult> {
  const { subject, html, text } = buildListingApprovalEmail(input);
  return deliver(input.to, subject, 'listing_approved', html, text);
}

/** Rejection with the reviewer's reason so the merchant can fix and resubmit. */
export async function sendListingRejected(input: ListingMailInput): Promise<MailResult> {
  const who = input.ownerName || 'there';
  const copy = listingCopy(input.kind);
  const subject = `Update on your ${copy.subjectNoun}: ${input.itemName}`;
  const reason = input.note?.trim() || 'The submission did not meet our marketplace requirements.';
  const html = layout(
    'Submission not approved',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Thank you for submitting your ${copy.noun} <strong>${input.itemName}</strong> to ${BRAND}.
       After reviewing it, we are not able to publish it at this time.
     </p>
     <div style="margin:0 0 12px;padding:12px 14px;background:#fef2f2;border-left:3px solid #dc2626;border-radius:6px;font-size:14px;line-height:1.6">
       <strong>Reason:</strong> ${reason}
     </div>
     <p style="margin:0;font-size:14px;line-height:1.6">
       You are welcome to address the points above and submit it again at any time.
     </p>`,
    'You are receiving this because your submission was reviewed.',
  );
  const text =
    `Hello ${who},\n\nWe reviewed your ${copy.noun} "${input.itemName}" and are not able to publish it at this time.\n\n` +
    `Reason: ${reason}\n\nYou are welcome to address this and submit it again at any time.\n`;

  return deliver(input.to, subject, 'listing_rejected', html, text);
}

/** The payment method as a shopper or merchant reads it. */
function paymentLabel(method: string): string {
  if (method === 'cash') return 'Pay on Delivery';
  if (method === 'anbarr') return 'Anbarr Pay';
  if (method === 'orange') return 'Orange Money';
  if (method === 'afrimoney') return 'Afrimoney';
  return 'Mobile Money';
}

export interface OrderMailInput {
  to: string;
  recipientName?: string | null;
  trackingNumber: string;
  totalSLE: number;
  deliveryFeeSLE?: number;
  paymentMethod: string;
  destinationName: string;
  itemCount: number;
  /** The order's currency; Leones when absent. */
  currency?: CurrencyCode;
  /**
   * The buyer's DealGuard delivery key, for an order paid through Anbarr Pay. The buyer gives it
   * to the rider only once the parcel is in their hands; it is what pays the seller.
   */
  deliveryKey?: string | null;
}

/**
 * Builds and sends the receipt for a placed order.
 *
 * This is deliberately independent of order placement: the caller fires it after the
 * order is already persisted and never waits for the result, so an unconfigured Resend
 * key, a provider outage or a bad address can only lose the email, never the sale.
 */
export function buildOrderConfirmationEmail(input: OrderMailInput): BuiltEmail {
  const who = escapeHtml(input.recipientName?.trim() || 'there');
  const money = (amount: number) => formatMoneyText(amount, input.currency ?? 'SLE');
  const paidWith = paymentLabel(input.paymentMethod);
  const itemsLabel = `${input.itemCount} item${input.itemCount === 1 ? '' : 's'}`;
  const subject = `Order confirmed: ${input.trackingNumber} (${money(input.totalSLE)})`;
  const deliveryKey = String(input.deliveryKey || '').trim().toUpperCase();
  const keyHtml = /^[A-Z0-9]{5,6}$/.test(deliveryKey)
    ? `<div style="margin:0 0 16px;padding:14px 16px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;font-size:14px;line-height:1.7">
       <div><strong>Your delivery key:</strong>
         <span style="font-family:monospace;font-size:20px;font-weight:700;letter-spacing:4px">${escapeHtml(deliveryKey)}</span></div>
       <div style="font-size:13px">DealGuard holds your payment until your order arrives. Give this key to the rider
         only when the parcel is in your hands. Never share it before then, not even with someone who says they are from ${BRAND}.</div>
     </div>`
    : '';
  const keyText = keyHtml
    ? `Your delivery key: ${deliveryKey}
` +
      `DealGuard holds your payment until your order arrives. Give this key to the rider only when the parcel is in your hands.

`
    : '';

  const html = layout(
    'Your order is confirmed',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Thank you for shopping on ${BRAND}. We have your order and the merchant is preparing it.
     </p>
     <div style="margin:0 0 16px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:14px;line-height:1.7">
       <div><strong>Tracking number:</strong> ${escapeHtml(input.trackingNumber)}</div>
       <div><strong>Items:</strong> ${itemsLabel}</div>
       <div><strong>Delivery to:</strong> ${escapeHtml(input.destinationName)}</div>
       <div><strong>Payment:</strong> ${paidWith}</div>
       <div><strong>Total:</strong> ${money(input.totalSLE)}</div>
     </div>
     ${keyHtml}
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Keep this tracking number. You can check the delivery status at any time from
       <a href="${publicAppBase()}/" style="color:#00684a">${BRAND}</a> under "Track Order".
     </p>
     <p style="margin:0;font-size:13px;line-height:1.6;color:#475569">
       Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.
     </p>`,
    'You are receiving this because you placed an order on ABU Marketplace.',
    'Order confirmation',
  );

  const text =
    `Hello ${input.recipientName?.trim() || 'there'},\n\n` +
    `Your ABU Marketplace order is confirmed.\n\n` +
    `Tracking number: ${input.trackingNumber}\n` +
    `Items: ${itemsLabel}\n` +
    `Delivery to: ${input.destinationName}\n` +
    `Payment: ${paidWith}\n` +
    `Total: ${money(input.totalSLE)}\n\n` +
    keyText +
    `Track it from the Track Order button on ${publicAppBase()}.\n` +
    `Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.\n`;

  return { subject, html, text };
}

/** Sends the receipt built above; callers fire this after committing the order. */
export async function sendOrderConfirmation(input: OrderMailInput): Promise<MailResult> {
  const email = buildOrderConfirmationEmail(input);
  return deliver(input.to, email.subject, 'order_confirmation', email.html, email.text);
}

export interface MerchantOrderMailInput {
  to: string;
  ownerName?: string | null;
  storeName: string;
  trackingNumber: string;
  recipientName: string;
  phone: string;
  destinationName: string;
  items: Array<{ title: string; quantity: number; unitPriceSLE: number }>;
  /** This store's own share of the order, never the whole multi-store total. */
  totalSLE: number;
  paymentMethod: string;
  /** The order's currency; Leones when absent. */
  currency?: CurrencyCode;
}

/**
 * Builds the "you have a new order" notice for one store, without sending it.
 *
 * A multi-store order emails each merchant only their own lines, so a store is never
 * asked to pack — or paid for — another merchant's goods.
 */
export function buildMerchantNewOrderEmail(input: MerchantOrderMailInput): BuiltEmail {
  const who = escapeHtml(input.ownerName?.trim() || 'there');
  const money = (amount: number) => formatMoneyText(amount, input.currency ?? 'SLE');
  const itemCount = input.items.reduce((sum, item) => sum + item.quantity, 0);
  const subject = `New order ${input.trackingNumber}: ${itemCount} item${itemCount === 1 ? '' : 's'} for ${input.storeName}`;
  const rows = input.items
    .map(
      (item) =>
        `<tr>
          <td style="padding:6px 0;font-size:13px;line-height:1.5">${escapeHtml(item.title)}</td>
          <td style="padding:6px 0;font-size:13px;text-align:center">${item.quantity}</td>
          <td style="padding:6px 0;font-size:13px;text-align:right;white-space:nowrap">${money(
            item.unitPriceSLE * item.quantity,
          )}</td>
        </tr>`,
    )
    .join('');

  const html = layout(
    'You have a new order',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Someone bought from <strong>${escapeHtml(input.storeName)}</strong> on ${BRAND}.
       Pack it, then update the tracking from your inbox so the buyer can follow it.
     </p>
     <div style="margin:0 0 16px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;line-height:1.7">
       <div><strong>Tracking number:</strong> ${escapeHtml(input.trackingNumber)}</div>
       <div><strong>Recipient:</strong> ${escapeHtml(input.recipientName)} · ${escapeHtml(input.phone)}</div>
       <div><strong>Deliver to:</strong> ${escapeHtml(input.destinationName)}</div>
       <div><strong>Payment:</strong> ${paymentLabel(input.paymentMethod)}</div>
     </div>
     <table style="width:100%;border-collapse:collapse;margin:0 0 12px">
       <thead>
         <tr style="border-bottom:1px solid #e2e8f0;text-align:left">
           <th style="padding:6px 0;font-size:11px;text-transform:uppercase;color:#64748b">Item</th>
           <th style="padding:6px 0;font-size:11px;text-transform:uppercase;color:#64748b;text-align:center">Qty</th>
           <th style="padding:6px 0;font-size:11px;text-transform:uppercase;color:#64748b;text-align:right">Line total</th>
         </tr>
       </thead>
       <tbody>${rows}</tbody>
       <tfoot>
         <tr style="border-top:1px solid #e2e8f0">
           <td colspan="2" style="padding:8px 0;font-size:13px;font-weight:700">Your total</td>
           <td style="padding:8px 0;font-size:13px;font-weight:700;text-align:right">${money(input.totalSLE)}</td>
         </tr>
       </tfoot>
     </table>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       <a href="${escapeHtml(publicAppBase())}/?inbox=1"
          style="display:inline-block;background:#0B3B60;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">
         Open your inbox
       </a>
     </p>
     <p style="margin:0;font-size:13px;line-height:1.6;color:#475569">
       Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.
     </p>`,
    'You are receiving this because someone bought something you are selling.',
    'New order',
  );

  const text =
    `Hello ${input.ownerName?.trim() || 'there'},\n\n` +
    `Someone bought from "${input.storeName}" on ${BRAND}.\n\n` +
    `Tracking number: ${input.trackingNumber}\n` +
    `Recipient: ${input.recipientName} · ${input.phone}\n` +
    `Deliver to: ${input.destinationName}\n` +
    `Payment: ${paymentLabel(input.paymentMethod)}\n` +
    `Your total: ${money(input.totalSLE)}\n\n` +
    input.items
      .map((item) => `- ${item.quantity} x ${item.title} (${money(item.unitPriceSLE * item.quantity)})`)
      .join('\n') +
    `\n\nPack it, then update the tracking from your inbox: ${publicAppBase()}/?inbox=1\n` +
    `Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.\n`;

  return { subject, html, text };
}

/** Sends the new-order notice built above; callers fire this after committing the order. */
export async function sendMerchantNewOrder(input: MerchantOrderMailInput): Promise<MailResult> {
  const email = buildMerchantNewOrderEmail(input);
  return deliver(input.to, email.subject, 'merchant_new_order', email.html, email.text);
}

export interface ArtisanBookingMailInput {
  to: string;
  ownerName?: string | null;
  serviceTitle: string;
  customerName: string;
  customerPhone: string;
  location: string;
  preferredTime?: string | null;
  issueDescription?: string | null;
  /** The listing's own fee, already formatted in its currency. */
  feeText: string;
  /** The customer wants to pay with Anbarr Pay rather than in cash. */
  paysOnline?: boolean;
  /** Opens the request itself; without one the link opens the services page. */
  bookingId?: string | null;
}

/** A button in an email. `link` is a path on this site. */
function button(label: string, link: string): string {
  return `<p style="margin:0 0 16px">
       <a href="${publicAppBase()}${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#00875A;color:#ffffff;border-radius:8px;font-size:14px;font-weight:700;text-decoration:none">${escapeHtml(label)}</a>
     </p>`;
}

/**
 * Builds the "someone wants to book you" notice for an artisan, without sending it. It carries
 * the customer's number, so they can talk before the artisan accepts or turns it down.
 */
export function buildArtisanBookingEmail(input: ArtisanBookingMailInput): BuiltEmail {
  const who = escapeHtml(input.ownerName?.trim() || 'there');
  const subject = `New booking request: ${input.serviceTitle}`;
  const rows = [
    ['Customer', `${input.customerName} · ${input.customerPhone}`],
    ['Where', input.location],
    ['When', input.preferredTime?.trim() || 'Not given: ask the customer'],
    ['The job', input.issueDescription?.trim() || 'Not described: ask the customer'],
    [
      'Your fee',
      input.paysOnline
        ? `${input.feeText}, paid with Anbarr Pay and held by DealGuard until the job is done`
        : `${input.feeText}, paid to you in cash`,
    ],
  ];
  const link = input.bookingId ? `/?booking=${input.bookingId}` : '/services';
  const html = layout(
    'You have a booking request',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Someone wants to book <strong>${escapeHtml(input.serviceTitle)}</strong> on ${BRAND}.
       Accept it at your price or turn it down. You can call them first.
     </p>
     <div style="margin:0 0 16px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;line-height:1.7">
       ${rows.map(([label, value]) => `<div><strong>${label}:</strong> ${escapeHtml(value)}</div>`).join('\n       ')}
     </div>
     ${button('Answer the customer', link)}
     <p style="margin:0;font-size:13px;line-height:1.6;color:#475569">
       Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.
     </p>`,
    'You are receiving this because you offer a service on ABU Marketplace.',
    'New booking',
  );
  const text =
    `Hello ${input.ownerName?.trim() || 'there'},\n\n` +
    `Someone wants to book "${input.serviceTitle}" on ${BRAND}. Accept it at your price or turn it down. You can call them first.\n\n` +
    rows.map(([label, value]) => `${label}: ${value}`).join('\n') +
    `\n\nAnswer the customer: ${publicAppBase()}${link}\n` +
    `Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.\n`;
  return { subject, html, text };
}

export interface BookingUpdateMailInput {
  to: string;
  name?: string | null;
  title: string;
  body: string;
  button: string;
  /** A path on this site. */
  link: string;
  side: 'customer' | 'artisan';
}

/** Builds an email about a booking: the same words as in the person's ABU inbox, and one button. */
export function buildBookingUpdateEmail(input: BookingUpdateMailInput): BuiltEmail {
  const who = input.name?.trim() || 'there';
  const html = layout(
    escapeHtml(input.title),
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${escapeHtml(who)},</p>
     <p style="margin:0 0 16px;font-size:14px;line-height:1.6">${escapeHtml(input.body)}</p>
     ${button(input.button, input.link)}
     <p style="margin:0;font-size:13px;line-height:1.6;color:#475569">
       Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.
     </p>`,
    input.side === 'customer'
      ? 'You are receiving this because you booked an artisan on ABU Marketplace.'
      : 'You are receiving this because you offer a service on ABU Marketplace.',
    'Your booking',
  );
  const text =
    `Hello ${who},\n\n${input.body}\n\n${input.button}: ${publicAppBase()}${input.link}\n\n` +
    `Questions? Call our Freetown support desk on ${SUPPORT_PHONE}.\n`;
  return { subject: input.title, html, text };
}

export async function sendBookingUpdate(input: BookingUpdateMailInput): Promise<MailResult> {
  const email = buildBookingUpdateEmail(input);
  return deliver(input.to, email.subject, 'booking_update', email.html, email.text);
}

export async function sendArtisanNewBooking(input: ArtisanBookingMailInput): Promise<MailResult> {
  const email = buildArtisanBookingEmail(input);
  return deliver(input.to, email.subject, 'artisan_new_booking', email.html, email.text);
}

export interface OrderStatusMailInput {
  to: string;
  recipientName?: string | null;
  trackingNumber: string;
  status: 'dispatched' | 'delivered';
  destinationName: string;
  riderName?: string;
  riderPhone?: string;
  /** Who closed the delivery: the buyer, the rider or the merchant. */
  confirmedBy?: string;
}

/**
 * Builds the "your parcel is on its way" / "your parcel arrived" email.
 *
 * The buyer is told only what helps them receive the goods: the tracking number, the
 * destination, and who is carrying it. No prices, no other buyers, no courier data that
 * is not already on the tracker.
 */
export function buildOrderStatusEmail(input: OrderStatusMailInput): BuiltEmail {
  const who = escapeHtml(input.recipientName?.trim() || 'there');
  const tracking = escapeHtml(input.trackingNumber);
  const destination = escapeHtml(input.destinationName);
  const rider = input.riderName?.trim()
    ? `${escapeHtml(input.riderName.trim())}${input.riderPhone ? ` · ${escapeHtml(input.riderPhone)}` : ''}`
    : '';
  const dispatched = input.status === 'dispatched';

  const subject = dispatched
    ? `On the way: ${input.trackingNumber}`
    : `Delivered: ${input.trackingNumber}`;

  const body = dispatched
    ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Good news — your order <strong>${tracking}</strong> has been dispatched and is on
       its way to <strong>${destination}</strong>.
     </p>
     ${rider ? `<div style="margin:0 0 12px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:14px;line-height:1.6">
       <strong>Your rider:</strong> ${rider}
     </div>` : ''}
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Keep your phone nearby. Pay on Delivery orders are paid in cash only after you have
       inspected the goods.
     </p>`
    : `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">Hello ${who},</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Your order <strong>${tracking}</strong> was delivered to
       <strong>${destination}</strong>${input.confirmedBy ? ` and confirmed by the ${input.confirmedBy}` : ''}.
     </p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6">
       Open the tracker to rate the store — your stars help other buyers in Sierra Leone
       choose well.
     </p>`;

  const html = layout(
    dispatched ? 'Your order is on its way' : 'Your order was delivered',
    body,
    'You are receiving this because you placed an order on ABU Marketplace.',
    'Order updates',
  );

  const text = dispatched
    ? `Hello ${input.recipientName?.trim() || 'there'},\n\n` +
      `Your order ${input.trackingNumber} has been dispatched and is on its way to ${input.destinationName}.\n` +
      (rider ? `Your rider: ${input.riderName}${input.riderPhone ? ` · ${input.riderPhone}` : ''}\n` : '') +
      `\nPay on Delivery orders are paid in cash only after you have inspected the goods.\n`
    : `Hello ${input.recipientName?.trim() || 'there'},\n\n` +
      `Your order ${input.trackingNumber} was delivered to ${input.destinationName}` +
      `${input.confirmedBy ? ` and confirmed by the ${input.confirmedBy}` : ''}.\n\n` +
      `Open the tracker to rate the store — your stars help other buyers choose well.\n`;

  return { subject, html, text };
}

/** Sends the status email built above; callers fire this after committing the change. */
export async function sendOrderStatusUpdate(input: OrderStatusMailInput): Promise<MailResult> {
  const email = buildOrderStatusEmail(input);
  return deliver(input.to, email.subject, input.status === 'dispatched' ? 'order_dispatched' : 'order_delivered', email.html, email.text);
}

export interface OpsAlertMailInput {
  to: string;
  unitName: string;
  severity: string;
  title: string;
  detail: string;
  advice: string;
}

/** Tells the owner about an urgent alert from the operations watch. Admin mailboxes only. */
export function buildOpsAlertEmail(input: OpsAlertMailInput): BuiltEmail {
  const urgent = input.severity === 'critical' ? 'Urgent' : 'Important';
  const subject = `${urgent}: ${input.title}`;
  const html = layout(
    escapeHtml(input.title),
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">${escapeHtml(input.detail)}</p>
     <p style="margin:0 0 12px;font-size:14px;line-height:1.6"><strong>What to do:</strong> ${escapeHtml(input.advice)}</p>
     <p style="margin:0 0 16px;font-size:13px;color:#475569">Raised by ${escapeHtml(input.unitName)}.</p>
     <a href="${escapeHtml(publicAppBase())}"
        style="display:inline-block;background:#0B3B60;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">
       Open ABU, then Admin, then Operations
     </a>`,
    'You are receiving this because you are an ABU admin.',
    'Operations',
  );
  const text =
    `${input.title}\n\n${input.detail}\n\nWhat to do: ${input.advice}\n\n` +
    `Raised by ${input.unitName}. Open ABU, then Admin, then Operations: ${publicAppBase()}\n`;
  return { subject, html, text };
}

export async function sendOpsAlert(input: OpsAlertMailInput): Promise<MailResult> {
  const email = buildOpsAlertEmail(input);
  return deliver(input.to, email.subject, 'ops_alert', email.html, email.text);
}

const paragraph = (html: string) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6">${html}</p>`;
const freetownDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Freetown' });

export interface PackReminderMailInput {
  to: string;
  ownerName?: string | null;
  trackingNumber: string;
  items: Array<{ title: string; quantity: number }>;
  /** DealGuard holds the payment. */
  held: boolean;
  reminderNumber: number;
  totalReminders: number;
}

/** A seller has not packed an order yet. */
export function buildPackReminderEmail(input: PackReminderMailInput): BuiltEmail {
  const items = input.items.map((item) => `${item.quantity} × ${item.title}`).join(', ');
  const last = input.reminderNumber >= input.totalReminders;
  const subject = `Order ${input.trackingNumber} is waiting to be packed`;
  const inboxUrl = `${publicAppBase()}/?inbox=1`;
  const lead = input.held ? 'is paid for, and the money is held safely by DealGuard, but it is' : 'is';
  const html = layout(
    'An order is waiting for you',
    paragraph(`Hello ${escapeHtml(input.ownerName || 'there')},`) +
      paragraph(`Order <strong>${escapeHtml(input.trackingNumber)}</strong> (${escapeHtml(items)}) ${lead} not packed yet.`) +
      paragraph('Pack it and update the tracking, or tell the buyer you cannot send it, from your inbox.') +
      button('Open my inbox', '/?inbox=1') +
      (last ? paragraph('We have also told the buyer that they can cancel and get their money back.') : ''),
    `Reminder ${input.reminderNumber} of ${input.totalReminders} about this order.`,
    'Orders',
  );
  const text =
    `Hello ${input.ownerName || 'there'},\n\n` +
    `Order ${input.trackingNumber} (${items}) ${lead} not packed yet.\n` +
    `Pack it and update the tracking, or tell the buyer you cannot send it: ${inboxUrl}\n\n` +
    (last ? 'We have also told the buyer that they can cancel and get their money back.\n\n' : '') +
    `Reminder ${input.reminderNumber} of ${input.totalReminders} about this order.\n`;
  return { subject, html, text };
}

export async function sendPackReminder(input: PackReminderMailInput): Promise<MailResult> {
  const email = buildPackReminderEmail(input);
  return deliver(input.to, email.subject, 'pack_reminder', email.html, email.text);
}

/** A seller still has no approved Anbarr Pay link, and their listings hide on the deadline. */
export function buildAnbarrLinkReminderEmail(input: AnbarrLinkReminderInput): BuiltEmail {
  const day = freetownDay(input.hideFrom);
  const names = input.sellerNames.length ? input.sellerNames.join(', ') : 'your listings';
  const hidden = input.daysLeft <= 0;
  const when = input.daysLeft === 1 ? 'tomorrow' : `in ${input.daysLeft} days`;
  const subject = hidden
    ? 'Your ABU listings are hidden until you link Anbarr Pay'
    : `Link Anbarr Pay before ${day} to keep selling on ABU`;
  const steps =
    'Open ABU, go to your seller hub and enter the phone number or email your Anbarr Pay wallet uses. Then approve the link in the Anbarr Pay app with your PIN.';
  const html = layout(
    hidden ? 'Your listings are hidden for now' : `Link Anbarr Pay before ${escapeHtml(day)}`,
    paragraph(`Hello ${escapeHtml(input.ownerName || 'there')},`) +
      (hidden
        ? paragraph(
            `From today, buyers cannot see or order <strong>${escapeHtml(names)}</strong>, because your ABU account has no approved Anbarr Pay link. They come back as soon as you link one.`,
          )
        : paragraph(
            `<strong>${escapeHtml(names)}</strong> will be hidden from buyers ${when}, on ${escapeHtml(day)}, unless you link a verified Anbarr Pay account. Your ABU earnings are paid into that account.`,
          )) +
      paragraph(escapeHtml(steps)) +
      button('Open ABU', '/') +
      `<p style="margin:0;font-size:13px;line-height:1.6;color:#5A6872">Need help? Call or WhatsApp us on ${SUPPORT_PHONE}.</p>`,
    hidden ? 'This is the last reminder we will send about this.' : 'These reminders stop as soon as your link is approved.',
  );
  const text =
    `Hello ${input.ownerName || 'there'},\n\n` +
    (hidden
      ? `From today, buyers cannot see or order ${names}, because your ABU account has no approved Anbarr Pay link. They come back as soon as you link one.\n\n`
      : `${names} will be hidden from buyers ${when}, on ${day}, unless you link a verified Anbarr Pay account. Your ABU earnings are paid into that account.\n\n`) +
    `${steps}\n${publicAppBase()}\n\nNeed help? Call or WhatsApp us on ${SUPPORT_PHONE}.\n`;
  return { subject, html, text };
}

export async function sendAnbarrLinkReminder(input: AnbarrLinkReminderInput): Promise<MailResult> {
  const email = buildAnbarrLinkReminderEmail(input);
  return deliver(input.to, email.subject, 'anbarr_link_reminder', email.html, email.text);
}

/** Items that are running low or sold out. */
export function buildLowStockEmail(input: LowStockMailInput): BuiltEmail {
  const out = input.items.filter((item) => item.stock <= 0);
  const low = input.items.filter((item) => item.stock > 0);
  const subject = out.length && !low.length ? 'An item has sold out on ABU' : 'Some of your items are running low on ABU';
  const list = (items: typeof input.items, label: (item: (typeof input.items)[number]) => string) =>
    `<ul style="margin:0 0 12px;padding-left:20px;font-size:14px;line-height:1.6">${items
      .map((item) => `<li>${escapeHtml(label(item))}</li>`)
      .join('')}</ul>`;
  const html = layout(
    subject,
    paragraph(`Hello ${escapeHtml(input.ownerName || 'there')},`) +
      (out.length ? paragraph('<strong>Sold out</strong>, so buyers cannot order these:') + list(out, (item) => item.title) : '') +
      (low.length ? paragraph('<strong>Almost gone:</strong>') + list(low, (item) => `${item.title}: ${item.stock} left`) : '') +
      paragraph('If you have more, update how many you have from your store dashboard so buyers can keep ordering.') +
      button('Open ABU', '/'),
    `You get this once for each item that drops below ${input.below} or sells out.`,
  );
  const text =
    `Hello ${input.ownerName || 'there'},\n\n` +
    (out.length ? `Sold out: ${out.map((item) => item.title).join(', ')}\n` : '') +
    (low.length ? `Almost gone: ${low.map((item) => `${item.title} (${item.stock} left)`).join(', ')}\n` : '') +
    `\nIf you have more, update how many you have from your store dashboard: ${publicAppBase()}\n`;
  return { subject, html, text };
}

export async function sendLowStock(input: LowStockMailInput): Promise<MailResult> {
  const email = buildLowStockEmail(input);
  return deliver(input.to, email.subject, 'low_stock', email.html, email.text);
}

export interface StuckDeliveriesMailInput {
  to: string;
  parcels: Array<{ trackingNumber: string; hoursWithRider: number; riderName: string | null; riderPhone: string | null }>;
}

/** Parcels that have been with a rider too long. Admin mailboxes only. */
export function buildStuckDeliveriesEmail(input: StuckDeliveriesMailInput): BuiltEmail {
  const count = input.parcels.length;
  const subject = count === 1 ? 'A parcel has been with the rider too long' : `${count} parcels have been with the rider too long`;
  const line = (parcel: StuckDeliveriesMailInput['parcels'][number]) => {
    const rider = [parcel.riderName, parcel.riderPhone].filter(Boolean).join(', ');
    return `Order ${parcel.trackingNumber}: ${parcel.hoursWithRider} hours with ${rider || 'the rider'}`;
  };
  const html = layout(
    escapeHtml(subject),
    paragraph('These parcels were handed to a rider and are still not delivered:') +
      `<ul style="margin:0 0 12px;padding-left:20px;font-size:14px;line-height:1.6">${input.parcels
        .map((parcel) => `<li>${escapeHtml(line(parcel))}</li>`)
        .join('')}</ul>` +
      paragraph('Call the rider and the buyer. If a parcel is lost, cancel the order so the buyer gets their money back.') +
      paragraph('Each one is also open in ABU under Admin, then Operations, in Delivery Watch.') +
      button('Open ABU', '/'),
    'You are receiving this because you are an ABU admin. Each parcel is reported once.',
    'Operations',
  );
  const text =
    `${subject}\n\n${input.parcels.map(line).join('\n')}\n\n` +
    `Call the rider and the buyer. If a parcel is lost, cancel the order so the buyer gets their money back.\n` +
    `Each one is also open in ABU under Admin, then Operations, in Delivery Watch: ${publicAppBase()}\n`;
  return { subject, html, text };
}

export async function sendStuckDeliveries(input: StuckDeliveriesMailInput): Promise<MailResult> {
  const email = buildStuckDeliveriesEmail(input);
  return deliver(input.to, email.subject, 'stuck_deliveries', email.html, email.text);
}
