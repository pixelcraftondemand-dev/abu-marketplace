import type { MerchantSaleRow, StoreSubmission } from '../services/api';

/** One row in the storefront inbox: an application update or a store order. */
export interface InboxMessage {
  id: string;
  kind: 'application' | 'order';
  title: string;
  body: string;
  date: string;
  unread: boolean;
  /** Application messages only. */
  applicationId?: string;
  applicationKind?: StoreSubmission['kind'];
  status?: StoreSubmission['status'];
  /** An approved product or store: its public link and a ready WhatsApp message. */
  share?: { link: string; message: string };
  /** Order messages only. */
  orderId?: string;
  trackingNumber?: string;
  orderStatus?: MerchantSaleRow['status'];
  sale?: MerchantSaleRow;
}

/** Newest first, with a hard cap so the header inbox stays small. */
export function mergeInboxMessages(messages: InboxMessage[], limit = 40): InboxMessage[] {
  return [...messages].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}
