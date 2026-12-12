import type { AppNotification } from '../services/api';

/**
 * A store that is live with nothing for sale loses every buyer who visits it. Its owner is
 * reminded in the app (a banner and a notification) and by email, and every reminder leads
 * to the same place: the store dashboard with a new product form open.
 */

/** Marks the reminder notification, and counts the reminders already sent to a store. */
export const EMPTY_STORE_REMINDER = 'store_empty_reminder';

/** `/?add-product=1` opens the store dashboard on a new product. */
export const ADD_PRODUCT_PARAM = 'add-product';

export function isEmptyStoreReminder(notification: Pick<AppNotification, 'entity_type'>): boolean {
  return notification.entity_type === EMPTY_STORE_REMINDER;
}
