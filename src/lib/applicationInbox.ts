import type { StoreSubmission } from '../services/api';
import { mergeInboxMessages, type InboxMessage } from './inbox';
import { listingShareMessage, productShareLink, storeShareLink, storeShareMessage } from './share';

const KIND_NOUN: Record<StoreSubmission['kind'], string> = {
  store: 'store',
  product: 'product listing',
  service: 'service listing',
};

/**
 * What an approved seller can send on WhatsApp: a product's own page or the store's page.
 * Services have no page of their own yet, so they get none.
 */
export function approvedShare(application: StoreSubmission): InboxMessage['share'] {
  if (application.status !== 'approved') return undefined;
  if (application.kind === 'product' && application.created_store_id) {
    const link = productShareLink(application.created_store_id);
    const payload = application.payload;
    const priceSLE = payload && 'priceSLE' in payload ? Number(payload.priceSLE) : null;
    return { link, message: listingShareMessage({ title: application.name, priceSLE }, link) };
  }
  if (application.kind === 'store' && application.slug) {
    const link = storeShareLink(application.slug);
    return { link, message: storeShareMessage(application.name, link) };
  }
  return undefined;
}

/** server/listingManager.ts writes this on what its owner took down, so it does not read as turned down by ABU. */
const TAKEN_DOWN_BY_OWNER = 'Taken down by you.';

const storageKey = (userId: string) => `abu.application-inbox.read.v1.${userId}`;

/** Reads the ids this account has already seen; storage failures simply mean "nothing read". */
export function readInboxReadIds(userId: string): Record<string, true> {
  if (typeof window === 'undefined' || !userId) return {};
  try {
    const saved = window.localStorage.getItem(storageKey(userId));
    if (!saved) return {};
    const parsed = JSON.parse(saved);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, true>) : {};
  } catch {
    return {};
  }
}

export function saveInboxReadIds(userId: string, ids: Record<string, true>): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(ids));
  } catch {
    // Storage can be blocked; the inbox still works for this session.
  }
}

/**
 * Turns applications into the messages shown in the merchant inbox. Each application
 * contributes a receipt and its latest decision, so an edited note or a new decision
 * after a refresh counts as a fresh, unread message.
 */
export function buildApplicationInbox(
  applications: StoreSubmission[],
  readIds: Record<string, true>,
  limit = 30,
): InboxMessage[] {
  const messages: InboxMessage[] = [];

  for (const application of applications) {
    const noun = KIND_NOUN[application.kind] || 'application';

    if (application.created_at) {
      const receivedId = `${application.id}:received:${application.created_at}`;
      messages.push({
        id: receivedId,
        kind: 'application',
        applicationId: application.id,
        applicationKind: application.kind,
        status: 'pending',
        title: 'Application received',
        body: `We received your ${noun} application for “${application.name}”. Our review team will email you once a decision has been made.`,
        date: application.created_at,
        unread: !readIds[receivedId],
      });
    }

    if (application.status !== 'pending' && application.reviewed_at) {
      const decisionId = `${application.id}:decision:${application.status}:${application.reviewed_at}:${application.updated_at}`;
      const approved = application.status === 'approved';
      const note = application.review_note?.trim();
      const takenDown = !approved && note === TAKEN_DOWN_BY_OWNER;
      const isStore = application.kind === 'store';
      messages.push({
        id: decisionId,
        kind: 'application',
        applicationId: application.id,
        applicationKind: application.kind,
        status: application.status,
        title: approved
          ? 'Application approved'
          : takenDown
            ? isStore ? 'Store deleted' : 'Listing taken down'
            : 'Application rejected',
        body: takenDown
          ? isStore
            ? `You deleted your store “${application.name}”. You can open a new one at any time.`
            : `You took down your ${noun} “${application.name}”.`
          : approved
          ? `Your ${noun} “${application.name}” was approved and is now live in the marketplace.${note ? ` Review team note: ${note}` : ''}`
          : `Your ${noun} application for “${application.name}” was not approved.${note ? ` Reason: ${note}` : ''} You are welcome to address the feedback and submit a new application.`,
        date: application.reviewed_at,
        unread: !readIds[decisionId],
        share: approvedShare(application),
      });
    }
  }

  return mergeInboxMessages(messages, limit);
}
