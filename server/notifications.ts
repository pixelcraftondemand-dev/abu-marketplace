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
  | 'booking_new'
  | 'booking_cancelled'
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
    'order_delivered',
    'payment_secured',
  ],
  services: ['booking_new', 'booking_cancelled', 'booking_funds_released'],
  payments: [
    'payment_secured',
    'order_paid_in_escrow',
    'order_funds_released',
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