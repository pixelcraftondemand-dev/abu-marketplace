import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/** Notification types */
export type NotificationType =
  | 'order_new'
  | 'order_paid_in_escrow'
  | 'order_confirmed'
  | 'order_packed'
  | 'order_handed_to_rider'
  | 'order_in_transit'
  | 'order_cancelled'
  | 'order_disputed'
  | 'order_funds_released'
  | 'order_refunded'
  | 'booking_new'
  | 'booking_accepted'
  | 'booking_declined'
  | 'booking_paid'
  | 'booking_started'
  | 'booking_done'
  | 'booking_completed'
  | 'booking_cancelled'
  | 'booking_disputed'
  | 'booking_funds_released'
  | 'payment_secured'
  | 'order_delivered'
  | 'system';

/** The inbox tabs. Each one maps to the notification types it shows. */
export type NotificationCategory = 'all' | 'orders' | 'services' | 'payments' | 'system';

const CATEGORY_TYPES: Record<Exclude<NotificationCategory, 'all'>, NotificationType[]> = {
  orders: [
    'order_new',
    'order_paid_in_escrow',
    'order_confirmed',
    'order_packed',
    'order_handed_to_rider',
    'order_in_transit',
    'order_cancelled',
    'order_disputed',
    'order_funds_released',
    'order_refunded',
    'order_delivered',
    'payment_secured',
  ],
  services: [
    'booking_new',
    'booking_accepted',
    'booking_declined',
    'booking_paid',
    'booking_started',
    'booking_done',
    'booking_completed',
    'booking_cancelled',
    'booking_disputed',
    'booking_funds_released',
  ],
  payments: [
    'payment_secured',
    'order_paid_in_escrow',
    'order_funds_released',
    'order_refunded',
    'booking_paid',
    'booking_funds_released',
  ],
  system: ['system'],
};

/** Narrows an untrusted query string to a category the inbox can show. */
export function parseNotificationCategory(value: unknown): NotificationCategory | null {
  return value === 'all' || value === 'orders' || value === 'services' || value === 'payments' || value === 'system'
    ? value
    : null;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
}

/** Create a notification for a user. Server-side only. */
export async function createNotification(
  userId: string,
  type: NotificationType,
  title: string,
  body: string,
  options?: {
    link?: string;
    entityType?: string;
    entityId?: string;
  },
): Promise<NotificationRow | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .insert({
      user_id: userId,
      type,
      title,
      body,
      link: options?.link || null,
      entity_type: options?.entityType || null,
      entity_id: options?.entityId || null,
    })
    .select('*')
    .single();
  if (error) {
    console.error('[notifications] could not create notification:', error.message);
    return null;
  }
  return data as NotificationRow;
}

/**
 * How many notifications about one thing a user already has, and when the latest came.
 * Reminders use it to space themselves out; a failed read throws so nothing is resent.
 */
export async function notificationHistory(
  userId: string,
  entityType: string,
  entityId: string,
): Promise<{ count: number; lastAt: string | null }> {
  if (!isSupabaseConfigured()) throw new Error('The database is not configured');
  const { data, error, count } = await supabaseAdmin
    .from('notifications')
    .select('created_at', { count: 'exact' })
    .eq('user_id', userId)
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not read notifications: ${error.message}`);
  const rows = (data || []) as Array<{ created_at: string }>;
  return { count: count ?? rows.length, lastAt: rows[0]?.created_at ?? null };
}

export type OrderMilestone = 'placed' | 'packed' | 'dispatched' | 'delivered';

/**
 * The one line a buyer sees as their parcel moves. The popup in the storefront and the
 * inbox row come from the same copy, so they can never disagree.
 */
export const ORDER_MILESTONE_COPY: Record<
  OrderMilestone,
  { type: NotificationType; title: string; body: string }
> = {
  placed: {
    type: 'order_new',
    title: 'Order received',
    body: 'We have your order. You will hear from us at every step until it reaches you.',
  },
  packed: {
    type: 'order_packed',
    title: 'Order packed',
    body: 'Your order is packed and waiting for the courier to collect it.',
  },
  dispatched: {
    type: 'order_in_transit',
    title: 'Rider on the way',
    body: 'Your parcel has left the store and is on its way to you.',
  },
  delivered: {
    type: 'order_delivered',
    title: 'Delivered',
    body: 'Your order has been delivered. We hope you enjoy it.',
  },
};

/**
 * Records one delivery milestone for the order's buyer. Called from every path that moves
 * an order (checkout, merchant dashboard, rider pickup, handover), so a shopper following
 * an order gets the same update whichever screen moved it.
 */
export async function notifyBuyerOfMilestone(
  orderId: string,
  milestone: OrderMilestone,
  options: { buyerId?: string | null } = {},
): Promise<NotificationRow | null> {
  if (!isSupabaseConfigured()) return null;

  let buyerId = options.buyerId || null;
  if (!buyerId) {
    const { data, error } = await supabaseAdmin
      .from('orders')
      .select('buyer_id')
      .eq('id', orderId)
      .maybeSingle();
    if (error) {
      console.error('[notifications] could not load the order buyer:', error.message);
      return null;
    }
    buyerId = data?.buyer_id || null;
  }
  // A guest order has no account to notify; the receipt email is its only update.
  if (!buyerId) return null;

  const copy = ORDER_MILESTONE_COPY[milestone];
  return createNotification(buyerId, copy.type, copy.title, copy.body, {
    link: `/order/${orderId}`,
    entityType: 'order',
    entityId: orderId,
  });
}

/** List notifications for a user, newest first. */
export async function listNotifications(
  userId: string,
  options?: { limit?: number; offset?: number; type?: string; category?: NotificationCategory },
): Promise<{ notifications: NotificationRow[]; total: number; unreadCount: number }> {
  if (!isSupabaseConfigured()) return { notifications: [], total: 0, unreadCount: 0 };

  const limit = options?.limit ?? 50;
  const offset = options?.offset ?? 0;

  let query = supabaseAdmin
    .from('notifications')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (options?.type) {
    query = query.eq('type', options.type);
  } else if (options?.category && options.category !== 'all') {
    query = query.in('type', CATEGORY_TYPES[options.category]);
  }

  const { data, error, count } = await query;
  if (error) {
    console.error('[notifications] could not list notifications:', error.message);
    return { notifications: [], total: 0, unreadCount: 0 };
  }

  // Get unread count separately
  const { count: unreadCount, error: unreadError } = await supabaseAdmin
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('read_at', null);

  if (unreadError) {
    console.error('[notifications] could not count unread:', unreadError.message);
  }

  return {
    notifications: (data || []) as NotificationRow[],
    total: count || 0,
    unreadCount: unreadCount || 0,
  };
}

/** Mark a single notification as read. */
export async function markNotificationRead(
  userId: string,
  notificationId: string,
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const { error } = await supabaseAdmin
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('user_id', userId)
    .is('read_at', null);
  if (error) {
    console.error('[notifications] could not mark read:', error.message);
    return false;
  }
  return true;
}

/** Mark all notifications for a user as read. */
export async function markAllNotificationsRead(userId: string): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null)
    .select('id');
  if (error) {
    console.error('[notifications] could not mark all read:', error.message);
    return 0;
  }
  return (data || []).length;
}

/** Get unread count for a user. */
export async function getUnreadNotificationCount(userId: string): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  const { count, error } = await supabaseAdmin
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('read_at', null);
  if (error) {
    console.error('[notifications] could not count unread:', error.message);
    return 0;
  }
  return count || 0;
}
