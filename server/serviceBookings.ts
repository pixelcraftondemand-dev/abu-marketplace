import type { BlueCollarService } from '../src/types.js';
import { formatMoneyText, listingCountry, listingCurrency } from '../src/lib/westAfrica.js';
import { internationalPhone } from '../src/lib/serviceForms.js';
import { sendArtisanNewBooking, type MailStatus } from './mailer.js';
import { createNotification } from './notifications.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Booking an artisan. Each request is saved, then goes straight to the artisan who listed the
 * service, in their ABU inbox and by email, with the customer's number, so they can call to
 * agree a time. A booking that reaches nobody is kept as 'undelivered' for support and refused
 * to the customer, never reported as sent.
 */

export interface ArtisanOwner {
  id: string | null;
  email: string | null;
  name: string | null;
}

export interface BookableService {
  service: BlueCollarService;
  owner: ArtisanOwner | null;
}

type ServiceRow = { owner_id: string | null; owner_email: string | null; owner_name: string | null; payload: BlueCollarService | null };

/** The approved listing with this id and the person who listed it, or null when there is none. */
export async function findBookableService(
  serviceId: string,
  unlisted: BlueCollarService[] = [],
): Promise<BookableService | null> {
  if (isSupabaseConfigured()) {
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      .select('owner_id, owner_email, owner_name, payload')
      .eq('kind', 'service')
      .eq('status', 'approved');
    if (error) throw new Error(`Could not load the artisan: ${error.message}`);
    const row = ((data || []) as ServiceRow[]).find((r) => r.payload && r.payload.id === serviceId);
    if (row?.payload) {
      return { service: row.payload, owner: { id: row.owner_id, email: row.owner_email, name: row.owner_name } };
    }
  }
  const local = unlisted.find((s) => s.id === serviceId);
  return local ? { service: local, owner: null } : null;
}

export interface BookingRequest {
  customerName: string;
  customerPhone: string;
  location: string;
  preferredTime: string;
  issueDescription: string;
}

export interface BookingDelivery {
  inbox: boolean;
  email: MailStatus | 'none';
}

/** True when the artisan will actually see the request. A mail that was only logged does not count. */
export function bookingReachedArtisan(delivery: BookingDelivery): boolean {
  return delivery.inbox || delivery.email === 'sent';
}

/**
 * Saves the request before anyone is told, so no booking exists only in a message. Null when
 * the shop runs without a database (local development); a failed save throws.
 */
export async function saveBooking(
  { service, owner }: BookableService,
  request: BookingRequest,
  customerId: string,
): Promise<{ id: string } | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('service_bookings')
    .insert({
      service_id: service.id,
      service_title: service.title,
      artisan_id: owner?.id ?? null,
      artisan_email: owner?.email ?? null,
      customer_id: customerId,
      customer_name: request.customerName,
      customer_phone: internationalPhone(request.customerPhone, listingCountry(service)) || request.customerPhone,
      location: request.location,
      preferred_time: request.preferredTime || null,
      issue_description: request.issueDescription || null,
      callout_fee: service.calloutFeeSLE,
      currency: listingCurrency(service),
      status: 'requested',
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(`Could not save the booking: ${error?.message ?? 'no row returned'}`);
  return { id: String((data as { id: string }).id) };
}

/**
 * Notes on the saved booking who was told. A failure here is only logged: the artisan has
 * already been told, so the customer's request must still count as sent.
 */
export async function recordBookingDelivery(bookingId: string | null, delivery: BookingDelivery): Promise<void> {
  if (!bookingId || !isSupabaseConfigured()) return;
  const { error } = await supabaseAdmin
    .from('service_bookings')
    .update({
      told_inbox: delivery.inbox,
      told_email: delivery.email,
      status: bookingReachedArtisan(delivery) ? 'requested' : 'undelivered',
      updated_at: new Date().toISOString(),
    })
    .eq('id', bookingId);
  if (error) console.error('[services] could not record who was told about booking', bookingId, error.message);
}

export async function notifyArtisanOfBooking(
  { service, owner }: BookableService,
  request: BookingRequest,
  bookingId: string | null = null,
): Promise<BookingDelivery> {
  const delivery: BookingDelivery = { inbox: false, email: 'none' };
  if (!owner) return delivery;
  const country = listingCountry(service);
  const phone = internationalPhone(request.customerPhone, country) || request.customerPhone;
  const when = request.preferredTime ? ` · ${request.preferredTime}` : '';

  if (owner.id) {
    const row = await createNotification(
      owner.id,
      'booking_new',
      `New booking request: ${service.title}`,
      `${request.customerName} (${phone}) wants you at ${request.location}${when}. Call them to agree a time.`,
      bookingId
        ? { entityType: 'booking', entityId: bookingId, link: '/services' }
        : { entityType: 'service', entityId: service.id, link: '/services' },
    );
    delivery.inbox = Boolean(row);
  }
  if (owner.email) {
    const mail = await sendArtisanNewBooking({
      to: owner.email,
      ownerName: owner.name,
      serviceTitle: service.title,
      customerName: request.customerName,
      customerPhone: phone,
      location: request.location,
      preferredTime: request.preferredTime,
      issueDescription: request.issueDescription,
      feeText: formatMoneyText(service.calloutFeeSLE, listingCurrency(service)),
    });
    delivery.email = mail.status;
  }
  return delivery;
}
