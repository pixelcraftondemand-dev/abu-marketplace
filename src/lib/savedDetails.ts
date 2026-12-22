/**
 * Details a signed-in person typed into checkout or a booking, kept on this device so the next
 * form starts filled in. Each account has its own copy, so on a shared phone nobody sees
 * someone else's details, and signed-out visitors get nothing filled from storage.
 */
export interface SavedDetails {
  name?: string;
  phone?: string;
  address?: string;
  landmark?: string;
  /** The number of their Anbarr Pay account, when it is not the one they are called on. */
  wallet?: string;
}

const KEY = 'abu_saved_details:';

export function loadSavedDetails(userId: string | undefined | null): SavedDetails {
  if (!userId || typeof localStorage === 'undefined') return {};
  try {
    const value = JSON.parse(localStorage.getItem(KEY + userId) || '{}');
    return value && typeof value === 'object' ? (value as SavedDetails) : {};
  } catch {
    return {};
  }
}

export function rememberDetails(userId: string | undefined | null, details: SavedDetails): void {
  if (!userId || typeof localStorage === 'undefined') return;
  const next: SavedDetails = { ...loadSavedDetails(userId) };
  for (const [field, value] of Object.entries(details) as [keyof SavedDetails, string | undefined][]) {
    const clean = value?.trim();
    if (clean) next[field] = clean.slice(0, 200);
  }
  try {
    localStorage.setItem(KEY + userId, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the form simply starts empty next time.
  }
}

interface ProfileLike {
  id: string;
  name?: string;
  whatsappNumber?: string;
  phoneNumber?: string;
  email?: string;
}

/** What a form can start with: the last details used on this device, then the account's own. */
export function prefillFor(user: ProfileLike | null | undefined): Required<Omit<SavedDetails, 'wallet'>> & { email: string } {
  const saved = loadSavedDetails(user?.id);
  return {
    name: saved.name || user?.name?.trim() || '',
    phone: saved.phone || user?.whatsappNumber || user?.phoneNumber || '',
    address: saved.address || '',
    landmark: saved.landmark || '',
    email: user?.email || '',
  };
}
