import { i18nKey } from './i18n';

/**
 * What deleting a store does, in the words its owner reads before they decide.
 * server/storeDeletion.ts does what these lines say.
 */

export type StoreDeletionBlockerCode = 'SALE_IN_PROGRESS' | 'REPORT_OPEN' | 'MONEY_IN_WALLET';

/** Something to finish before the store can go. */
export interface StoreDeletionBlocker {
  code: StoreDeletionBlockerCode;
  count: number;
}

export const STORE_DELETION_REMOVES = [
  i18nKey('Your store page, and its link stops working'),
  i18nKey('Every product in your store'),
  i18nKey('Your store logo, description and payout details'),
];

export const STORE_DELETION_KEEPS = [
  i18nKey('Your past sales, with your store name and contact details, in case a buyer needs help with an order'),
  i18nKey('The reviews buyers left'),
  i18nKey('Your ABU account, your wallet history and anything you sell outside the store'),
];

interface BlockerText {
  title: string;
  titleMany?: string;
  fix: string;
}

export const STORE_BLOCKER_TEXT: Record<StoreDeletionBlockerCode, BlockerText> = {
  SALE_IN_PROGRESS: {
    title: i18nKey('One order is not finished yet'),
    titleMany: i18nKey('{count} orders are not finished yet'),
    fix: i18nKey('Open your orders and deliver each one, or choose “I cannot send it”. Then check again.'),
  },
  REPORT_OPEN: {
    title: i18nKey('A buyer reported a problem with an order'),
    titleMany: i18nKey('Buyers reported a problem with {count} orders'),
    fix: i18nKey('ABU support is looking into it. You can delete your store once it is settled.'),
  },
  MONEY_IN_WALLET: {
    title: i18nKey('You still have money in your ABU wallet'),
    fix: i18nKey('Take it out first. If DealGuard is still holding a payment for you, wait until it reaches your wallet.'),
  },
};

/** The English title for one blocker; show it with t(). */
export function storeBlockerTitle(blocker: StoreDeletionBlocker): string {
  const text = STORE_BLOCKER_TEXT[blocker.code];
  return blocker.count > 1 && text.titleMany ? text.titleMany : text.title;
}
