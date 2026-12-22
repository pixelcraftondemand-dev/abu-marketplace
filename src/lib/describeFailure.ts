import { ApiError } from '../services/api';
import { t } from './i18n';

/**
 * What to tell a seller when a call failed. `action` completes "we could not …". A server that
 * is down or a session it cannot check reads differently from a form it refused, whose own words
 * say what to fix.
 */
export function describeFailure(error: unknown, action: string): string {
  const status = error instanceof ApiError ? error.status : null;
  const message = error instanceof Error ? error.message : '';
  if (status === 401 || /sign in|token/i.test(message)) {
    return t('The marketplace could not verify this request, so we could not {action}. Refresh the page and try again.', { action: t(action) });
  }
  if (status === null || status >= 500) {
    return t('The marketplace is temporarily unavailable, so we could not {action}. Please try again in a moment.', { action: t(action) });
  }
  return message || t('Could not {action}.', { action: t(action) });
}
