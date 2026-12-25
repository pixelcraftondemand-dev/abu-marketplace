import { AnbarrPayError, type AnbarrWalletLink } from './anbarrPay.js';
import { WalletError, type AnbarrLink, type WalletStore } from './sellerWallet.js';

/**
 * Connecting a seller's Anbarr Pay wallet, so ABU pays the right account.
 *
 * The seller types the phone number or email on their Anbarr Pay account. ABU asks Anbarr Pay for
 * a wallet link; Anbarr Pay shows the request in that account's app, where the seller approves it
 * with their PIN. Until then the link is `pending` and nothing can be sent to Anbarr Pay. Once it
 * is `approved`, every Anbarr Pay withdrawal goes to that account through the link.
 *
 * Anbarr Pay answers the same way whether or not a number has an account, and asks nobody when a
 * number is shared by several accounts. Such a link simply never gets approved and expires after
 * 30 minutes, and the seller can try again with their email.
 */

export interface WalletLinkClient {
  createWalletLink(account: string, reference: string): Promise<AnbarrWalletLink>;
  getWalletLink(linkId: string): Promise<AnbarrWalletLink>;
  revokeWalletLink(linkId: string): Promise<AnbarrWalletLink>;
}

/** What the seller's wallet page shows about the link. */
export interface PublicAnbarrLink {
  status: AnbarrLink['status'];
  account: string;
  handle: string;
  name: string;
  requestedAt: string;
}

export function publicAnbarrLink(link: AnbarrLink | null): PublicAnbarrLink | null {
  if (!link) return null;
  return { status: link.status, account: link.account, handle: link.handle, name: link.name, requestedAt: link.requestedAt };
}

function cleanAccount(raw: unknown): string {
  const value = String(raw ?? '').trim().slice(0, 120);
  const phone = value.replace(/[\s().-]/g, '');
  if (/^\+?\d{8,15}$/.test(phone)) return phone;
  const email = value.toLowerCase();
  if (/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(email)) return email;
  return '';
}

function fromAnbarr(previous: AnbarrLink, remote: AnbarrWalletLink): AnbarrLink {
  return {
    ...previous,
    status: remote.status,
    handle: remote.status === 'approved' ? remote.handle || '' : previous.handle,
    name: remote.status === 'approved' ? remote.name || '' : previous.name,
    updatedAt: new Date().toISOString(),
  };
}

export function createSellerAnbarrLinks(deps: {
  store: WalletStore;
  client: WalletLinkClient | null;
  log?: (message: string, details?: unknown) => void;
}) {
  const { store, client } = deps;
  const log = deps.log ?? ((message: string, details?: unknown) => console.warn(message, details ?? ''));

  /** Sends a new request to the seller's Anbarr Pay app, replacing any earlier link. */
  async function connect(ownerId: string, body: unknown): Promise<AnbarrLink> {
    if (!client) throw new WalletError(503, 'Anbarr Pay is not set up on ABU right now.');
    const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const account = cleanAccount(input.account);
    if (!account) throw new WalletError(400, 'Enter the phone number or email your Anbarr Pay wallet uses.');

    const previous = await store.getAnbarrLink(ownerId);
    let remote: AnbarrWalletLink;
    try {
      remote = await client.createWalletLink(account, `abu-seller-${ownerId}`);
    } catch (err) {
      log('[wallet] Anbarr Pay did not take a wallet link request:', err instanceof Error ? err.message : err);
      throw new WalletError(503, 'Could not reach Anbarr Pay. Try again in a moment.');
    }
    const now = new Date().toISOString();
    const link: AnbarrLink = {
      ownerId,
      linkId: remote.id,
      status: remote.status,
      account,
      handle: remote.handle || '',
      name: remote.name || '',
      requestedAt: now,
      updatedAt: now,
    };
    await store.saveAnbarrLink(link);
    // The old link stops paying anyone once the seller asks for a new one.
    if (previous && previous.linkId !== link.linkId && (previous.status === 'approved' || previous.status === 'pending')) {
      await client.revokeWalletLink(previous.linkId).catch((err) =>
        log('[wallet] could not revoke an earlier Anbarr Pay link:', err instanceof Error ? err.message : err));
    }
    return link;
  }

  /** The seller's link, brought up to date with Anbarr Pay while it waits for their answer. */
  async function current(ownerId: string): Promise<AnbarrLink | null> {
    const link = await store.getAnbarrLink(ownerId);
    if (!link || link.status !== 'pending' || !client) return link;
    try {
      const updated = fromAnbarr(link, await client.getWalletLink(link.linkId));
      if (updated.status !== link.status) await store.saveAnbarrLink(updated);
      return updated;
    } catch (err) {
      if (err instanceof AnbarrPayError && err.status === 404) {
        const gone = { ...link, status: 'expired' as const, updatedAt: new Date().toISOString() };
        await store.saveAnbarrLink(gone);
        return gone;
      }
      log('[wallet] could not check an Anbarr Pay link:', err instanceof Error ? err.message : err);
      return link;
    }
  }

  /** Stops paying the linked account. Withdrawals already sent are not affected. */
  async function disconnect(ownerId: string): Promise<AnbarrLink | null> {
    const link = await store.getAnbarrLink(ownerId);
    if (!link || link.status === 'revoked') return link;
    if (client && (link.status === 'approved' || link.status === 'pending')) {
      try {
        await client.revokeWalletLink(link.linkId);
      } catch (err) {
        log('[wallet] could not revoke an Anbarr Pay link:', err instanceof Error ? err.message : err);
        throw new WalletError(503, 'Could not reach Anbarr Pay. Try again in a moment.');
      }
    }
    const revoked: AnbarrLink = { ...link, status: 'revoked', updatedAt: new Date().toISOString() };
    await store.saveAnbarrLink(revoked);
    return revoked;
  }

  return { connect, current, disconnect };
}

export type SellerAnbarrLinks = ReturnType<typeof createSellerAnbarrLinks>;
