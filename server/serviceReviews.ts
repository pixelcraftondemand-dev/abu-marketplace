import type { BlueCollarService } from '../src/types.js';
import { createNotification } from './notifications.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Customer reviews of artisans.
 *
 * An artisan's stars come only from customers they did a job for through ABU: one review per
 * booking, written by the person who made it. Until someone has, the artisan shows 0 stars and
 * 0 reviews, never a made-up number. Jobs done are counted the same way.
 */

export interface ServiceScore {
  rating: number;
  reviews: number;
  /** Jobs completed through ABU. */
  jobs: number;
}

export interface ServiceReview {
  rating: number;
  comment: string;
  createdAt: string;
}

/** The work was done, or support sided with the customer: both are worth telling the next one. */
export const REVIEWABLE_STATUSES: readonly string[] = ['done', 'completed', 'refunded'];

export const MAX_REVIEW_COMMENT = 500;

/** A review the person can put right; anything else thrown here is a failure. */
export class ReviewError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ReviewError';
  }
}

/** The 1 to 5 star value, or null when it is not one. */
export function starValue(input: unknown): number | null {
  const value = Number(input);
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

/** The listing as shoppers see it: its stars and job count come only from real customers. */
export function honestService<T extends BlueCollarService>(service: T, score?: ServiceScore): T {
  return {
    ...service,
    rating: score && score.reviews > 0 ? score.rating : 0,
    reviewCount: score?.reviews ?? 0,
    completedJobs: score?.jobs ?? 0,
  };
}

let cache: { at: number; map: Map<string, ServiceScore> } | null = null;
const CACHE_MS = 60_000;

/** The real stars, reviews and finished jobs of every artisan listing that has any. */
export async function serviceScores(): Promise<Map<string, ServiceScore>> {
  if (!isSupabaseConfigured()) return new Map();
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.map;
  const { data, error } = await supabaseAdmin.rpc('service_scores');
  if (error) {
    // Scores that cannot be read show as none, never as a made-up number.
    console.error('[service-reviews] could not load scores:', error.message);
    return cache?.map ?? new Map();
  }
  const rows = (data || []) as Array<{ service_id: string; rating: number | string; reviews: number | string; jobs: number | string }>;
  const map = new Map(
    rows.map((row) => [row.service_id, { rating: Number(row.rating) || 0, reviews: Number(row.reviews) || 0, jobs: Number(row.jobs) || 0 }]),
  );
  cache = { at: Date.now(), map };
  return map;
}

/** The latest reviews of one artisan listing: stars, comment and date, never who wrote them. */
export async function serviceReviewFeed(serviceId: string, limit = 20): Promise<ServiceReview[]> {
  if (!isSupabaseConfigured() || !serviceId) return [];
  const { data, error } = await supabaseAdmin
    .from('service_reviews')
    .select('rating, comment, created_at')
    .eq('service_id', serviceId)
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 50));
  if (error) throw new Error(`Could not load reviews: ${error.message}`);
  return ((data || []) as Array<{ rating: number | string; comment: string | null; created_at: string }>).map((row) => ({
    rating: Number(row.rating) || 0,
    comment: (row.comment || '').trim(),
    createdAt: row.created_at,
  }));
}

export interface ServiceReviewInput {
  bookingId: string;
  customerId: string;
  rating: unknown;
  comment?: string;
}

/**
 * Saves the customer's review of one job. Only the person who booked it can review it, only once,
 * only after the work, and never their own service.
 */
export async function recordServiceReview(input: ServiceReviewInput): Promise<{ serviceId: string; rating: number }> {
  if (!isSupabaseConfigured()) throw new Error('the database is not configured');
  const rating = starValue(input.rating);
  if (rating === null) throw new ReviewError(400, 'Choose a rating between 1 and 5 stars');

  const { data: booking, error } = await supabaseAdmin
    .from('service_bookings')
    .select('id, service_id, service_title, customer_id, artisan_id, status')
    .eq('id', input.bookingId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the booking: ${error.message}`);
  const row = booking as {
    id: string;
    service_id: string;
    service_title: string;
    customer_id: string;
    artisan_id: string | null;
    status: string;
  } | null;
  // Someone else's booking reads the same as a missing one.
  if (!row || row.customer_id !== input.customerId) throw new ReviewError(404, 'We could not find that booking.');
  if (row.artisan_id === input.customerId) throw new ReviewError(400, 'You cannot review your own service.');
  if (!REVIEWABLE_STATUSES.includes(row.status)) {
    throw new ReviewError(409, 'You can review an artisan once the job is done.');
  }

  const comment = (input.comment || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_REVIEW_COMMENT);
  const { error: insertError } = await supabaseAdmin.from('service_reviews').insert({
    booking_id: row.id,
    service_id: row.service_id,
    customer_id: input.customerId,
    rating,
    comment: comment || null,
  });
  if (insertError) {
    if (insertError.code === '23505') throw new ReviewError(409, 'You have already reviewed this job.');
    throw new Error(`Could not save your review: ${insertError.message}`);
  }
  cache = null;
  if (row.artisan_id) {
    await createNotification(
      row.artisan_id,
      'booking_completed',
      'You have a new review',
      `${rating} ${rating === 1 ? 'star' : 'stars'} for ${row.service_title}.${comment ? ` “${comment}”` : ''}`,
      { entityType: 'booking', entityId: row.id, link: `/?booking=${row.id}` },
    );
  }
  return { serviceId: row.service_id, rating };
}
