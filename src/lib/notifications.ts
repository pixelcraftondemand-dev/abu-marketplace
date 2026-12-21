import type { NotificationCategory } from '../services/api';
import { activeLanguage, i18nKey, t } from './i18n';
import { DATE_LOCALE } from './westAfrica';

/** Short, human-friendly age for an inbox row: "Just now", "5m ago", "5 Dec". */
export function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return t('Just now');
  if (minutes < 60) return t('{minutes}m ago', { minutes });

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('{hours}h ago', { hours });

  const days = Math.floor(hours / 24);
  if (days < 7) return t('{days}d ago', { days });

  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return date.toLocaleDateString(DATE_LOCALE[activeLanguage()], options);
}

/** The inbox tabs, in the order they are shown. */
export const NOTIFICATION_FILTERS: Array<{ id: NotificationCategory; label: string }> = [
  { id: 'all', label: i18nKey('All') },
  { id: 'orders', label: i18nKey('Orders') },
  { id: 'services', label: i18nKey('Services') },
  { id: 'payments', label: i18nKey('Payments') },
  { id: 'system', label: i18nKey('System') },
];
