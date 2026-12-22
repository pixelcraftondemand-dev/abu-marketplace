import { i18nKey } from './i18n';

/**
 * What deleting an ABU account does, in the words the account screen and the public
 * /delete-account page both show, so the two can never disagree. server/accountDeletion.ts
 * does what these lines say.
 */

export type DeletionBlockerCode =
  | 'STAFF_ACCOUNT'
  | 'ORDER_IN_PROGRESS'
  | 'LIVE_STORE'
  | 'LISTING_SALE_IN_PROGRESS'
  | 'MONEY_IN_WALLET';

/** Something to finish before the account can go. */
export interface DeletionBlocker {
  code: DeletionBlockerCode;
  count: number;
}

export const DELETION_REMOVES = [
  i18nKey('Your profile: your name, email address, phone number and picture'),
  i18nKey('Your sign-in, so nobody can use the account again'),
  i18nKey('Your notifications'),
  i18nKey('Your name, phone number and address in artisan bookings'),
  i18nKey('Your reviews and star ratings'),
  i18nKey('Items you listed for sale on your own, and your store applications'),
];

export const DELETION_KEEPS = [
  i18nKey(
    'Your past orders, their payments and any disputes about them, without your name, email address, phone number or delivery address. The stores that sold them keep a record of what was sold, for how much and when.',
  ),
  i18nKey('Past artisan jobs, without your details. The other person keeps what the job was, its price and its date.'),
];

/** What must be finished first, worded for the shopper. Some lines take the number of orders. */
export const DELETION_FIRST = [
  i18nKey('An order that has not been delivered and completed yet, unless it was cancelled or refunded'),
  i18nKey('A live store: delete it first, in My Store, then Store settings'),
  i18nKey('A sale of an item you listed that has not been delivered yet'),
  i18nKey('Money in your ABU wallet, or on its way to it'),
];

interface BlockerText {
  title: string;
  titleMany?: string;
  fix: string;
}

export const BLOCKER_TEXT: Record<DeletionBlockerCode, BlockerText> = {
  STAFF_ACCOUNT: {
    title: i18nKey('This is an ABU staff account'),
    fix: i18nKey('Staff accounts are closed by the ABU team, not from the shop.'),
  },
  ORDER_IN_PROGRESS: {
    title: i18nKey('You have an order in progress'),
    titleMany: i18nKey('You have {count} orders in progress'),
    fix: i18nKey('Wait until it is delivered and completed, or cancelled, then try again.'),
  },
  LIVE_STORE: {
    title: i18nKey('You have a live store'),
    fix: i18nKey('Delete it first: open My Store, then Store settings. Its past sales stay in the order history.'),
  },
  LISTING_SALE_IN_PROGRESS: {
    title: i18nKey('Someone is waiting for an item you sold'),
    titleMany: i18nKey('{count} people are waiting for items you sold'),
    fix: i18nKey('Deliver it, or cancel the sale, then try again.'),
  },
  MONEY_IN_WALLET: {
    title: i18nKey('You still have money in your ABU wallet'),
    fix: i18nKey('Take it out first. If DealGuard is still holding a payment for you, wait until it reaches your wallet.'),
  },
};

/** The English title for one blocker; show it with t(). */
export function blockerTitle(blocker: DeletionBlocker): string {
  const text = BLOCKER_TEXT[blocker.code];
  return blocker.count > 1 && text.titleMany ? text.titleMany : text.title;
}
