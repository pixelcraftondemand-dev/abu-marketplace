import { AnbarrPayError, toAnbarrPayout, type AnbarrPayout, type PayoutInput } from './anbarrPay.js';
import { WalletError, type PayoutUpdate, type WalletStore, type Withdrawal } from './sellerWallet.js';

/**
 * Seller withdrawals paid by Anbarr Pay's payout API, from ABU's own Anbarr Pay balance.
 *
 * When a seller asks to move money out, ABU asks Anbarr Pay to send it at once: to the seller's
 * Anbarr Pay wallet (free, done straight away) or to their Orange Money or Afrimoney number
 * (1% cash-out fee, confirmed later by a signed `payout.completed` or `payout.failed` webhook).
 * The withdrawal id is the payout's Idempotency-Key and its reference, so asking again after a
 * lost answer never pays twice.
 *
 * An Anbarr Pay wallet is paid only through the seller's approved wallet link
 * (server/sellerAnbarrLink.ts). Without one, nothing is sent: the request stays `pending` with
 * the reason, and goes out once the seller connects their wallet.
 *
 *   Anbarr Pay processing  → withdrawal `sending`
 *   Anbarr Pay completed   → `paid`, seller told
 *   Anbarr Pay failed      → `failed`, money back in the seller's wallet, seller told
 *   Anbarr Pay refused a number or wallet that does not exist → `failed` as above
 *   Anbarr Pay down, ABU's balance short, a limit reached → stays `pending`; the daily run asks
 *     again, and staff can send it again, pay it by hand or turn it down
 *
 * Configuration:
 *   ABU_AUTO_PAYOUTS       "on" to pay withdrawals through Anbarr Pay (off by default)
 *   ABU_PAYOUT_FEE_BEARER  "abu" (default): ABU pays the 1% mobile-money fee and the seller gets
 *                          the full amount; "seller": the seller's phone gets the amount less 1%
 */

export interface PayoutClient {
  createPayout(input: PayoutInput): Promise<AnbarrPayout>;
  getPayout(payoutId: string): Promise<AnbarrPayout>;
  findPayoutByReference(reference: string): Promise<AnbarrPayout | null>;
}

/** Why an Anbarr Pay withdrawal is waiting: the seller has no approved wallet link. */
export const NO_LINK_REASON = 'Waiting for the seller to connect their Anbarr Pay wallet in the Anbarr Pay app.';

export interface AutoPayoutConfig {
  enabled: boolean;
  feeBearer: 'merchant' | 'recipient';
}

export function autoPayoutConfig(env: Record<string, string | undefined> = process.env): AutoPayoutConfig {
  const enabled = ['on', 'true', '1', 'yes'].includes(String(env.ABU_AUTO_PAYOUTS || '').trim().toLowerCase());
  const bearer = String(env.ABU_PAYOUT_FEE_BEARER || '').trim().toLowerCase();
  return { enabled, feeBearer: bearer === 'seller' || bearer === 'recipient' ? 'recipient' : 'merchant' };
}

/** ABU's withdrawal status for an Anbarr Pay payout status. */
export function updateFor(payout: AnbarrPayout): PayoutUpdate {
  const status = payout.status === 'completed' ? 'paid' : payout.status === 'failed' ? 'failed' : 'sending';
  return {
    status,
    payoutId: payout.id,
    feeSLE: payout.fee,
    failureReason: status === 'failed' ? payout.failureReason || 'Anbarr Pay could not send it.' : undefined,
  };
}

/** Anbarr Pay's error text, if it sent one. */
function detailOf(err: AnbarrPayError): string {
  return String(err.body?.error || err.message || '').slice(0, 300);
}

/**
 * A refusal the seller can put right (a wallet or number that does not exist or is not
 * supported). Anything else, such as ABU's balance or limits, is for staff, not the seller.
 */
function sellerCanFix(err: AnbarrPayError): boolean {
  if (err.status === 404) return true;
  if (err.status !== 400) return false;
  return !/at most|smallest|limit|idempotency/i.test(detailOf(err));
}

export interface WithdrawalPayoutDeps {
  store: WalletStore;
  client: PayoutClient | null;
  config?: () => AutoPayoutConfig;
  /** Tells the seller their withdrawal was paid or failed. */
  notify: (withdrawal: Withdrawal) => Promise<void>;
  log?: (message: string, details?: unknown) => void;
}

export function createWithdrawalPayouts(deps: WithdrawalPayoutDeps) {
  const { store, client } = deps;
  const config = deps.config ?? (() => autoPayoutConfig());
  const log = deps.log ?? ((message: string, details?: unknown) => console.warn(message, details ?? ''));

  /** Automatic payouts are on and Anbarr Pay is configured. */
  const enabled = () => Boolean(client) && config().enabled;

  async function notifyIfFinal(before: Withdrawal['status'], after: Withdrawal | null) {
    if (!after || before === after.status) return;
    if (after.status !== 'paid' && after.status !== 'failed') return;
    await deps.notify(after).catch((err) => log('[wallet] could not notify the seller:', err?.message || err));
  }

  /** Records what Anbarr Pay says about this withdrawal's payout. */
  async function apply(withdrawal: Withdrawal, payout: AnbarrPayout): Promise<Withdrawal> {
    const forThis = payout.reference === withdrawal.id || payout.metadata?.withdrawal_id === withdrawal.id;
    if (!forThis) {
      log('[wallet] Anbarr Pay payout does not belong to this withdrawal', { withdrawal: withdrawal.id, payout: payout.id });
      return withdrawal;
    }
    if (withdrawal.payoutId && withdrawal.payoutId !== payout.id) {
      log('[wallet] a second Anbarr Pay payout for one withdrawal was ignored', { withdrawal: withdrawal.id, payout: payout.id });
      return withdrawal;
    }
    const before = withdrawal.status;
    const changed = await store.applyPayout(withdrawal.id, updateFor(payout));
    await notifyIfFinal(before, changed);
    return changed ?? (await store.getWithdrawal(withdrawal.id)) ?? withdrawal;
  }

  async function failForSeller(withdrawal: Withdrawal, reason: string): Promise<Withdrawal> {
    const before = withdrawal.status;
    const changed = await store.applyPayout(withdrawal.id, { status: 'failed', payoutId: '', feeSLE: 0, failureReason: reason });
    await notifyIfFinal(before, changed);
    return changed ?? (await store.getWithdrawal(withdrawal.id)) ?? withdrawal;
  }

  /** Asks Anbarr Pay to pay a pending withdrawal. Safe to repeat: one withdrawal, one payout. */
  async function send(withdrawal: Withdrawal): Promise<Withdrawal> {
    if (!client) throw new WalletError(503, 'Anbarr Pay is not set up on ABU, so this has to be sent by hand.');
    if (withdrawal.status !== 'pending') return withdrawal;
    let walletLinkId: string | undefined;
    if (withdrawal.destination === 'anbarr') {
      const link = await store.getAnbarrLink(withdrawal.ownerId);
      if (!link || link.status !== 'approved' || !link.linkId) {
        return (await store.markPayoutRequested(withdrawal.id, NO_LINK_REASON)) ?? withdrawal;
      }
      walletLinkId = link.linkId;
    }
    // Noted before asking, so a crash or a lost answer still leads back to the same payout.
    await store.markPayoutRequested(withdrawal.id, withdrawal.failureReason);
    try {
      const payout = await client.createPayout({
        withdrawalId: withdrawal.id,
        amountSLE: withdrawal.amountSLE,
        destination: withdrawal.destination,
        account: withdrawal.account,
        accountName: withdrawal.accountName,
        walletLinkId,
        feeBearer: config().feeBearer,
      });
      return await apply(withdrawal, payout);
    } catch (err) {
      if (!(err instanceof AnbarrPayError)) {
        log('[wallet] payout request failed:', err instanceof Error ? err.message : err);
        return (await store.markPayoutRequested(withdrawal.id, 'Could not reach Anbarr Pay.')) ?? withdrawal;
      }
      const attached = toAnbarrPayout(err.body?.payout);
      if (attached) return apply(withdrawal, attached);
      if (err.status === 409) {
        // Already paid under this reference (an earlier attempt whose answer was lost).
        const existing = await client.findPayoutByReference(withdrawal.id).catch(() => null);
        if (existing) return apply(withdrawal, existing);
      }
      if (walletLinkId && (err.status === 409 || err.status === 410 || err.status === 404) && /wallet link|linked/i.test(detailOf(err))) {
        // Anbarr Pay no longer honours the link (revoked or the account closed): ask the seller to
        // connect again, and keep the request until they do.
        const link = await store.getAnbarrLink(withdrawal.ownerId);
        if (link && link.linkId === walletLinkId) {
          await store.saveAnbarrLink({ ...link, status: 'revoked', updatedAt: new Date().toISOString() });
        }
        return (await store.markPayoutRequested(withdrawal.id, NO_LINK_REASON)) ?? withdrawal;
      }
      if (sellerCanFix(err)) return failForSeller(withdrawal, detailOf(err));
      log('[wallet] Anbarr Pay did not take a payout; it stays for staff:', detailOf(err));
      return (await store.markPayoutRequested(withdrawal.id, detailOf(err) || 'Anbarr Pay did not take the payout.')) ?? withdrawal;
    }
  }

  /** Brings one withdrawal up to date with Anbarr Pay, asking again for one still pending. */
  async function refresh(withdrawal: Withdrawal): Promise<Withdrawal> {
    if (!client) return withdrawal;
    try {
      if (withdrawal.status === 'sending' && withdrawal.payoutId) {
        return await apply(withdrawal, await client.getPayout(withdrawal.payoutId));
      }
      if (withdrawal.status === 'pending' && withdrawal.payoutRequestedAt && enabled()) {
        return await send(withdrawal);
      }
    } catch (err) {
      log('[wallet] could not refresh a withdrawal from Anbarr Pay:', err instanceof Error ? err.message : err);
    }
    return withdrawal;
  }

  /** The daily run: payouts still sending, and requests Anbarr Pay has not taken yet. */
  async function sweep(): Promise<{ checked: number; paid: number; failed: number }> {
    const summary = { checked: 0, paid: 0, failed: 0 };
    if (!client) return summary;
    const [sending, pending] = await Promise.all([store.listAllWithdrawals('sending'), store.listAllWithdrawals('pending')]);
    const due = [...sending, ...pending.filter((w) => w.payoutRequestedAt)].slice(0, 100);
    for (const withdrawal of due) {
      const after = await refresh(withdrawal);
      summary.checked += 1;
      if (after.status === 'paid') summary.paid += 1;
      if (after.status === 'failed') summary.failed += 1;
    }
    return summary;
  }

  /** A signed payout webhook from Anbarr Pay. */
  async function onWebhook(payout: AnbarrPayout): Promise<'applied' | 'unknown'> {
    const id = payout.reference || (typeof payout.metadata?.withdrawal_id === 'string' ? payout.metadata.withdrawal_id : '');
    const withdrawal = id ? await store.getWithdrawal(id) : null;
    if (!withdrawal) return 'unknown';
    await apply(withdrawal, payout);
    return 'applied';
  }

  /**
   * Before staff mark a request paid by hand or turn it down: if ABU already asked Anbarr Pay to
   * pay it, check Anbarr Pay has no live payout for it, so the seller is never paid twice.
   */
  async function guardManualDecision(withdrawal: Withdrawal): Promise<void> {
    if (!withdrawal.payoutRequestedAt) return;
    if (!client) {
      throw new WalletError(409, 'ABU asked Anbarr Pay to pay this request, and Anbarr Pay is not set up now to check it.');
    }
    let existing: AnbarrPayout | null;
    try {
      existing = await client.findPayoutByReference(withdrawal.id);
    } catch {
      throw new WalletError(503, 'Could not check with Anbarr Pay whether it already sent this. Try again in a moment.');
    }
    if (existing && existing.status !== 'failed') {
      await apply(withdrawal, existing);
      throw new WalletError(409, 'Anbarr Pay already has this payout, so it must not be paid by hand. Its status is updated.');
    }
  }

  return { enabled, send, refresh, sweep, onWebhook, guardManualDecision };
}

export type WithdrawalPayouts = ReturnType<typeof createWithdrawalPayouts>;
