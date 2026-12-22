import type { Express, Request, Response } from 'express';
import { AnbarrPayError } from './anbarrPay.js';
import { OrderFlowError } from './orderFlow.js';
import { PaymentRequestError } from './payments.js';
import { pickAllowed, rateLimit, sanitizeLongText, sanitizePhone, sanitizeText } from './security.js';
import {
  bookingReachedArtisan,
  findBookableService,
  findSameRequest,
  notifyArtisanOfBooking,
  recordBookingDelivery,
  saveBooking,
} from './serviceBookings.js';
import { jobRefusal, type Person, type ServiceJobs } from './serviceJobs.js';
import { recordServiceReview, ReviewError, serviceReviewFeed, serviceScores } from './serviceReviews.js';
import { isSupabaseConfigured, supabaseAdmin, withAuthCode } from './supabase.js';
import type { BlueCollarService, JobSide } from '../src/types.js';
import { validateBooking } from '../src/lib/serviceForms.js';
import { listingCountry, listingCurrency } from '../src/lib/westAfrica.js';

/**
 * Hiring an artisan, over HTTP: sending the request, everything either side does with it
 * afterwards (server/serviceJobs.ts), and the reviews.
 */

interface BookingRouteDeps {
  jobs: ServiceJobs;
  actorOf: (req: Request) => Promise<{ id: string; email?: string | null } | null>;
  /** Anbarr Pay is switched on for this deployment. */
  onlineAllowed: () => boolean;
  /** Services that only live in this server's memory (local development). */
  unlisted: () => BlueCollarService[];
}

const emailOrNull = (value: unknown): string | null => {
  const email = String(value || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254 ? email : null;
};

export function installBookingRoutes(app: Express, { jobs, actorOf, onlineAllowed, unlisted }: BookingRouteDeps): void {
  /** The signed-in person, or null once the request has been answered. */
  async function signedIn(req: Request, res: Response): Promise<Person | null> {
    const actor = await actorOf(req);
    if (!actor) {
      res.status(401).json(withAuthCode(req, { success: false, error: 'Please sign in to continue' }));
      return null;
    }
    if (!isSupabaseConfigured()) {
      res.status(503).json({ success: false, error: 'Bookings are unavailable right now. Please try again shortly.', code: 'UNAVAILABLE' });
      return null;
    }
    return { id: actor.id, email: actor.email };
  }

  function failed(res: Response, error: unknown, side: JobSide) {
    if (error instanceof OrderFlowError) {
      return res.status(error.status).json({ success: false, error: jobRefusal(error, side), code: error.code });
    }
    if (error instanceof PaymentRequestError || error instanceof ReviewError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    if (error instanceof AnbarrPayError) {
      console.error('[bookings]', error.message);
      return res.status(503).json({ success: false, error: error.shopperMessage, code: 'PAYMENT_GATEWAY' });
    }
    console.error('[bookings]', error);
    return res.status(500).json({ success: false, error: 'That did not go through. Please try again.' });
  }

  app.post('/api/services/book', async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'book', 15, 10 * 60 * 1000)) return;
    // A booking shares the customer's number and address with the artisan; it needs an account.
    const actor = await actorOf(req);
    if (!actor) {
      return res.status(401).json(withAuthCode(req, { success: false, error: 'Please sign in to book a service' }));
    }
    const body = pickAllowed(req.body, [
      'serviceId', 'customerName', 'customerPhone', 'location', 'preferredTime', 'issueDescription', 'paymentMethod',
    ]);
    const request = {
      customerName: sanitizeText(body.customerName, 120),
      customerPhone: sanitizePhone(body.customerPhone),
      location: sanitizeText(body.location, 160),
      preferredTime: sanitizeText(body.preferredTime, 80),
      issueDescription: sanitizeLongText(body.issueDescription, 1000),
      paymentMethod: body.paymentMethod === 'anbarr' ? ('anbarr' as const) : ('cash' as const),
    };

    try {
      const found = await findBookableService(String(body.serviceId || ''), unlisted());
      if (!found) return res.status(404).json({ success: false, error: 'This artisan is no longer listed.' });
      if (found.service.isAvailableNow === false) {
        return res.status(409).json({
          success: false,
          error: 'This artisan is not taking jobs just now. Please choose another.',
          code: 'NOT_TAKING_JOBS',
        });
      }
      const errors = validateBooking(request, listingCountry(found.service));
      const firstError = Object.values(errors)[0];
      if (firstError) return res.status(400).json({ success: false, error: firstError, fields: errors });
      if (request.paymentMethod === 'anbarr' && !(onlineAllowed() && listingCurrency(found.service) === 'SLE')) {
        return res.status(400).json({
          success: false,
          error: 'Anbarr Pay is not available for this artisan yet. Choose to pay in cash.',
          code: 'PAYMENT_METHOD_UNAVAILABLE',
        });
      }

      const reply = (bookingId: string | null, status: number, delivery?: unknown) =>
        res.status(status).json({
          success: true,
          data: {
            bookingId,
            serviceId: found.service.id,
            providerName: found.service.providerName,
            providerPhone: found.service.phone,
            ...(delivery ? { delivery } : {}),
          },
        });

      // Sent twice (a second tap, a slow connection): the artisan has it already.
      const same = await findSameRequest(found, request, actor.id);
      if (same) return reply(same, 200);

      // Saved first, so a booking never exists only in a message; a failed save stops here.
      const saved = await saveBooking(found, request, { id: actor.id, email: emailOrNull(actor.email) });
      const delivery = await notifyArtisanOfBooking(found, request, saved?.id ?? null);
      await recordBookingDelivery(saved?.id ?? null, delivery);
      if (!bookingReachedArtisan(delivery)) {
        console.error('[services] booking reached nobody:', found.service.id, delivery);
        return res.status(503).json({
          success: false,
          error: 'We could not pass your request to this artisan just now. Call them directly, or try again later.',
          code: 'ARTISAN_UNREACHABLE',
        });
      }
      reply(saved?.id ?? null, 201, delivery);
    } catch (err) {
      console.error('[services] booking failed:', err);
      res.status(500).json({ success: false, error: 'We could not send your request. Please try again.' });
    }
  });

  /** What this person booked, and the jobs they were asked to do. */
  app.get('/api/bookings', async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'bookings-read', 120, 60 * 1000)) return;
    try {
      const me = await signedIn(req, res);
      if (!me) return;
      const [bookings, work, listings] = await Promise.all([
        jobs.list(me.id, 'customer'),
        jobs.list(me.id, 'artisan'),
        supabaseAdmin.from('store_submissions').select('id').eq('owner_id', me.id).eq('kind', 'service').limit(1),
      ]);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, data: { bookings, jobs: work, isArtisan: work.length > 0 || Boolean(listings.data?.length) } });
    } catch (err) {
      failed(res, err, 'customer');
    }
  });

  const note = (value: unknown) => sanitizeLongText(value, 300);
  type Act = (id: string, me: Person, body: Record<string, unknown>) => Promise<Record<string, unknown> | void>;
  /** Each button on a job, and who may press it. */
  const actions: Record<string, { side: JobSide; run: Act }> = {
    accept: { side: 'artisan', run: (id, me, body) => jobs.accept(id, me, { price: body.price, note: note(body.note) }) },
    decline: { side: 'artisan', run: (id, me, body) => jobs.decline(id, me, note(body.reason)) },
    price: { side: 'artisan', run: (id, me, body) => jobs.reprice(id, me, { price: body.price, note: note(body.note) }) },
    start: { side: 'artisan', run: (id, me) => jobs.start(id, me) },
    finish: { side: 'artisan', run: (id, me) => jobs.finish(id, me) },
    cancel: { side: 'customer', run: (id, me) => jobs.cancel(id, me) },
    confirm: { side: 'customer', run: (id, me) => jobs.confirm(id, me) },
    report: {
      side: 'customer',
      run: async (id, me, body) => {
        const reason = sanitizeLongText(body.reason, 1000);
        if (reason.length < 10) throw new OrderFlowError(400, 'REASON_TOO_SHORT', 'Tell us what went wrong in a sentence or two.');
        await jobs.report(id, me, reason);
      },
    },
    review: {
      side: 'customer',
      run: async (id, me, body) => {
        await jobs.view(id, me, 'customer'); // their own booking, or 404
        await recordServiceReview({ bookingId: id, customerId: me.id, rating: body.rating, comment: sanitizeLongText(body.comment, 500) });
      },
    },
  };

  /** Presses one of those buttons, and answers with the job as it now is. */
  app.post('/api/bookings/:id/:action', async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'booking-action', 60, 10 * 60 * 1000, 'route')) return;
    const action = Object.hasOwn(actions, req.params.action) ? actions[req.params.action] : null;
    if (!action) return res.status(404).json({ success: false, error: 'Not found' });
    try {
      const me = await signedIn(req, res);
      if (!me) return;
      const outcome = await action.run(req.params.id, me, (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>);
      res.json({ success: true, data: await jobs.view(req.params.id, me, action.side), ...(outcome ? { outcome } : {}) });
    } catch (err) {
      failed(res, err, action.side);
    }
  });

  /** An artisan's reviews from customers they worked for, the newest first. */
  app.get('/api/services/:serviceId/reviews', async (req: Request, res: Response) => {
    try {
      const [reviews, scores] = await Promise.all([serviceReviewFeed(req.params.serviceId), serviceScores()]);
      const score = scores.get(req.params.serviceId);
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=300');
      res.json({ success: true, data: reviews, summary: { rating: score?.rating ?? 0, reviews: score?.reviews ?? 0, jobs: score?.jobs ?? 0 } });
    } catch (err) {
      console.error('[services] reviews failed:', err);
      res.status(500).json({ success: false, error: 'Could not load the reviews. Please try again.' });
    }
  });
}
