/**
 * A faster way to reach a seller about the scheduled nudges (pack this order, low stock, link
 * Anbarr Pay), on top of the inbox message and the email that always go.
 *
 * Nothing is plugged in yet, so today these nudges go by inbox and email only. Phone alerts for
 * new orders are being added separately (server/push.ts and server/sellerAlerts.ts, pull request
 * #24). Once that is merged, one line in server.ts sends these nudges the same way:
 *
 *   useSellerNudgeChannel(async (nudge) =>
 *     (await pushToUser(nudge.ownerId, { title: nudge.title, body: nudge.body, link: nudge.link, channel: 'orders' }, pushSender())) > 0);
 *
 * Each nudge is already sent once only (server/jobRuns.ts), so the channel needs no guard of its own.
 */

export type SellerNudgeKind = 'pack_reminder' | 'low_stock' | 'anbarr_link';

export interface SellerNudge {
  kind: SellerNudgeKind;
  ownerId: string;
  title: string;
  body: string;
  /** Where in ABU the nudge should open. */
  link: string;
  /** The order or deadline it is about, when there is one. */
  entityId?: string;
}

export type SellerNudgeChannel = (nudge: SellerNudge) => Promise<unknown>;

let channel: SellerNudgeChannel | null = null;

/** Plugs in (or, with null, removes) the faster channel. */
export function useSellerNudgeChannel(next: SellerNudgeChannel | null): void {
  channel = next;
}

export function hasSellerNudgeChannel(): boolean {
  return channel !== null;
}

/** Sends the nudge through the plugged-in channel. False when there is none or it failed. Never throws. */
export async function nudgeSeller(nudge: SellerNudge): Promise<boolean> {
  if (!channel) return false;
  try {
    await channel(nudge);
    return true;
  } catch (err) {
    console.error(`[seller-nudges] ${nudge.kind} for ${nudge.ownerId} failed:`, err instanceof Error ? err.message : err);
    return false;
  }
}
