import type { NotificationCategory } from '../services/api';

/** Short, human-friendly age for an inbox row: "Just now", "5m ago", "5 Dec". */
export function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;

  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return date.toLocaleDateString('en-US', options);
}

/** The inbox tabs, in the order they are shown. */
export const NOTIFICATION_FILTERS: Array<{ id: NotificationCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'orders', label: 'Orders' },
  { id: 'services', label: 'Services' },
  { id: 'payments', label: 'Payments' },
  { id: 'system', label: 'System' },
];
