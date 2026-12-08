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

function digitsOnly(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\D/g, '') : '';
}

export interface RiderPositionInput {
  orderId: unknown;
  riderPhone: unknown;
  latitude: unknown;
  longitude: unknown;
  accuracy?: unknown;
}

/**
 * Validates a position upload against the delivery it belongs to.
 *
 * Riders are identified by the phone number the merchant or admin assigned to the run
 * (the same rule the pickup and handover endpoints use), so a position can only be
 * recorded by the courier actually carrying that parcel.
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

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, rider_phone, order_status')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the delivery: ${error.message}`);
  if (!order) throw new Error('That delivery does not exist');

  const assigned = digitsOnly(order.rider_phone);
  if (!assigned) throw new Error('No rider has been assigned to this delivery yet');
  if (digitsOnly(input.riderPhone) !== assigned) {
    throw new Error('That phone number is not the rider assigned to this delivery');
  }
  if (CLOSED_ORDER_STATUSES.includes(order.order_status)) {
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

/** Get recent rider position history for an order (for route trail). */
export async function getRiderPositionHistory(
  orderId: string,
  limit = 50
): Promise<RiderLocation[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabaseAdmin
    .from('rider_locations')
    .select('*')
    .eq('order_id', orderId)
    .order('timestamp', { ascending: false })
    .limit(limit);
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