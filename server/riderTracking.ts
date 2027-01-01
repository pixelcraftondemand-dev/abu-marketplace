import { requireRun } from './riderRuns.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

export interface RiderLocation {
  id: string;
  order_id: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: string;
}

export interface RiderPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: string;
}

const CLOSED_ORDER_STATUSES = ['delivered', 'completed', 'cancelled', 'refunded'];

export interface RiderPositionInput {
  orderId: unknown;
  /** The delivery's own code, from the link the rider was sent. */
  code: unknown;
  latitude: unknown;
  longitude: unknown;
  accuracy?: unknown;
}

/**
 * Validates a position upload against the delivery it belongs to.
 *
 * The delivery's code is what the pickup and handover endpoints ask for too, so a position
 * can only be recorded by the courier who was sent that delivery.
 */
export async function recordRiderPosition(input: RiderPositionInput): Promise<RiderLocation> {
  if (!isSupabaseConfigured()) throw new Error('Live tracking is not configured');

  const orderId = typeof input.orderId === 'string' ? input.orderId.trim() : '';
  if (!orderId) throw new Error('Order ID is required');

  const latitude = Number(input.latitude);
  const longitude = Number(input.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new Error('A valid latitude is required');
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error('A valid longitude is required');
  }
  const accuracy = Number(input.accuracy);
  const safeAccuracy = Number.isFinite(accuracy) && accuracy >= 0 ? Math.min(accuracy, 100_000) : null;

  const { status } = await requireRun(orderId, input.code);
  if (CLOSED_ORDER_STATUSES.includes(status)) {
    throw new Error('This delivery is already closed');
  }

  const position = await storeRiderPosition(orderId, latitude, longitude, safeAccuracy);
  if (!position) throw new Error('Could not store rider position');
  return position;
}

/** Store a rider's latest position for an order. */
export async function storeRiderPosition(
  orderId: string,
  latitude: number,
  longitude: number,
  accuracy: number | null
): Promise<RiderLocation | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('rider_locations')
    .insert({
      order_id: orderId,
      latitude,
      longitude,
      accuracy,
    })
    .select()
    .single();
  if (error) {
    console.error('[riderTracking] could not store position:', error.message);
    return null;
  }
  return data as RiderLocation;
}

/** Get the latest rider position for an order. */
export async function getLatestRiderPosition(orderId: string): Promise<RiderLocation | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('rider_locations')
    .select('*')
    .eq('order_id', orderId)
    .order('timestamp', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error('[riderTracking] could not get latest position:', error.message);
    return null;
  }
  return data as RiderLocation | null;
}

/**
 * Get recent rider position history for an order (for route trail). With `since`, only the
 * places after it, so a buyer watching the map downloads each place once.
 */
export async function getRiderPositionHistory(
  orderId: string,
  limit = 50,
  since?: string | null
): Promise<RiderLocation[]> {
  if (!isSupabaseConfigured()) return [];
  let query = supabaseAdmin.from('rider_locations').select('*').eq('order_id', orderId);
  if (since) query = query.gt('timestamp', since);
  const { data, error } = await query.order('timestamp', { ascending: false }).limit(limit);
  if (error) {
    console.error('[riderTracking] could not get position history:', error.message);
    return [];
  }
  return (data || []) as RiderLocation[];
}

/** Statuses that end an order without the parcel arriving at the buyer. */
export const CLOSED_WITHOUT_DELIVERY_STATUSES = ['cancelled', 'refunded'];

/**
 * Drops the courier trail when a status change ends the order before it arrived. A
 * delivered order keeps its trail: the buyer just followed it, and a dispute may need it.
 */
export async function clearRiderPositionsForStatus(
  orderId: string,
  orderStatus: string
): Promise<boolean> {
  if (!CLOSED_WITHOUT_DELIVERY_STATUSES.includes(orderStatus)) return false;
  return clearRiderPositionHistory(orderId);
}

/** Delete rider position history after delivery is completed. */
export async function clearRiderPositionHistory(orderId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const { error } = await supabaseAdmin
    .from('rider_locations')
    .delete()
    .eq('order_id', orderId);
  if (error) {
    console.error('[riderTracking] could not clear position history:', error.message);
    return false;
  }
  return true;
}