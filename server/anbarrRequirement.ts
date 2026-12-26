/**
 * Every store owner, and everyone who sells a single product, needs a verified Anbarr Pay
 * account linked to ABU. That is the account their earnings are paid into.
 *
 * How it is applied:
 * - New sellers: an admin cannot approve a store or product application until the owner has
 *   linked an Anbarr Pay account and approved the link in the Anbarr Pay app with their PIN.
 * - Sellers who were approved before this rule: their listings stay up until February 1, 2027
 *   (DEFAULT_GRACE_UNTIL, the date Fouad picked), or the date in ABU_ANBARR_GRACE_UNTIL when
 *   that is set. After that date, the listings of an owner without an approved link are hidden
 *   from the shop and cannot be ordered, until they link one. ABU_ANBARR_GRACE_UNTIL=none means
 *   nothing is ever hidden; the dashboard only reminds them.
 * - ABU_ANBARR_REQUIRED=off turns the whole rule off.
 *
 * Artisans offering services are not covered: they are paid for jobs, and the ask was about
 * store owners.
 *
 * This file has no database import so it can be tested on its own; server.ts passes the reads.
 */

export interface AnbarrRequirementEnv {
  /** "off" turns the rule off. Anything else, or nothing, leaves it on. */
  required?: string;
  /**
   * A date (2027-02-01) or a full ISO time. Listings of owners without a link hide after it.
   * Unset means DEFAULT_GRACE_UNTIL; "none" means nothing is ever hidden.
   */
  graceUntil?: string;
}

/** The day existing sellers without a linked account have their listings hidden. */
export const DEFAULT_GRACE_UNTIL = '2027-02-01';

export interface AnbarrRequirementSettings {
  enabled: boolean;
  /** Milliseconds since 1970, or null for "none" (then nothing is ever hidden). */
  graceUntil: number | null;
  /** True when ABU_ANBARR_GRACE_UNTIL was set to something that is not a date. */
  invalidGrace: boolean;
}

/** The kinds of application that sell goods, and so need an Anbarr Pay account. */
const GOODS_KINDS = new Set(['store', 'product']);

export function appliesToKind(kind: string): boolean {
  return GOODS_KINDS.has(kind);
}

export function readRequirement(env: AnbarrRequirementEnv): AnbarrRequirementSettings {
  const enabled = (env.required ?? '').trim().toLowerCase() !== 'off';
  const raw = (env.graceUntil ?? '').trim() || DEFAULT_GRACE_UNTIL;
  if (raw.toLowerCase() === 'none') return { enabled, graceUntil: null, invalidGrace: false };
  // A bare date starts the rule as that day begins in UTC, which is Freetown time.
  const at = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(`${raw}T00:00:00Z`) : Date.parse(raw);
  if (!Number.isFinite(at)) return { enabled, graceUntil: null, invalidGrace: true };
  return { enabled, graceUntil: at, invalidGrace: false };
}

/** Whether listings of owners without a linked account are hidden at this moment. */
export function hidingStarted(settings: AnbarrRequirementSettings, now: number): boolean {
  return settings.enabled && settings.graceUntil !== null && now >= settings.graceUntil;
}

export interface GoodsSeller {
  sellerId: string;
  ownerId: string;
}

export interface AnbarrRequirementDeps {
  settings: AnbarrRequirementSettings;
  /** Status of the owner's link, freshly checked with Anbarr Pay where possible. */
  linkStatus: (ownerId: string) => Promise<string | null>;
  /** Every owner whose link is approved. */
  approvedOwnerIds: () => Promise<string[]>;
  /** Every live store and single-product seller with its owner. */
  goodsSellers: () => Promise<GoodsSeller[]>;
  now?: () => number;
  /** How long the list of hidden sellers is reused before it is read again. */
  cacheMs?: number;
  log?: (message: string, detail?: unknown) => void;
}

export interface OwnerRequirement {
  /** Whether sellers of goods must link an account (the rule is on). */
  required: boolean;
  /** Whether their link is approved. */
  linked: boolean;
  /** When their listings hide if they still have no link (ISO), or null when no date is set. */
  hideFrom: string | null;
  /** Whether their listings are hidden right now. */
  hidden: boolean;
}

export function createAnbarrRequirement(deps: AnbarrRequirementDeps) {
  const now = deps.now ?? Date.now;
  const cacheMs = deps.cacheMs ?? 60_000;
  const { settings } = deps;
  let cache: { at: number; hidden: Set<string> } | null = null;
  let loading: Promise<Set<string>> | null = null;

  async function ownerLinked(ownerId: string): Promise<boolean> {
    return (await deps.linkStatus(ownerId)) === 'approved';
  }

  async function loadHidden(): Promise<Set<string>> {
    const [owners, sellers] = await Promise.all([deps.approvedOwnerIds(), deps.goodsSellers()]);
    const linked = new Set(owners);
    return new Set(sellers.filter((seller) => !linked.has(seller.ownerId)).map((seller) => seller.sellerId));
  }

  return {
    settings,

    /**
     * Called before an admin approves an application. Returns a sentence for the admin when the
     * owner still has to link an account, or null when the application may go live.
     */
    async approvalBlocker(row: { kind: string; owner_id: string | null }): Promise<string | null> {
      if (!settings.enabled || !appliesToKind(row.kind)) return null;
      if (!row.owner_id) {
        return 'This application has no owner account, so it cannot be linked to an Anbarr Pay account.';
      }
      if (await ownerLinked(row.owner_id)) return null;
      return 'The seller has not linked a verified Anbarr Pay account yet. Ask them to connect it under My listings, then approve.';
    },

    /**
     * Seller ids whose listings are hidden right now. Empty before the grace date, when the rule
     * is off, or when the list cannot be read (a database hiccup never empties the shop).
     */
    async hiddenSellerIds(): Promise<Set<string>> {
      if (!hidingStarted(settings, now())) return new Set();
      if (cache && now() - cache.at < cacheMs) return cache.hidden;
      if (!loading) {
        loading = loadHidden()
          .then((hidden) => {
            cache = { at: now(), hidden };
            return hidden;
          })
          .catch((error) => {
            deps.log?.('[anbarr-requirement] could not read linked sellers; showing every listing', error);
            return cache?.hidden ?? new Set<string>();
          })
          .finally(() => {
            loading = null;
          });
      }
      return loading;
    },

    /** Forgets the hidden list, after a seller links or removes an account. */
    invalidate(): void {
      cache = null;
    },

    /** What the seller's screens show about the rule, given whether their link is approved. */
    forOwner(linked: boolean): OwnerRequirement {
      if (!settings.enabled) return { required: false, linked, hideFrom: null, hidden: false };
      const hideFrom = settings.graceUntil === null ? null : new Date(settings.graceUntil).toISOString();
      return { required: true, linked, hideFrom, hidden: !linked && hidingStarted(settings, now()) };
    },
  };
}

export type AnbarrRequirement = ReturnType<typeof createAnbarrRequirement>;

/** A product's seller id, as order lines record it. */
export function sellerOf(product: { id: string; storeId?: string | null }): string {
  return product.storeId || product.id;
}

/** Drops what hidden sellers have on sale. */
export function withoutHidden<T extends { id: string; storeId?: string | null }>(items: T[], hidden: Set<string>): T[] {
  return hidden.size ? items.filter((item) => !hidden.has(sellerOf(item))) : items;
}
