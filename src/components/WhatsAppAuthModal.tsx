import React, { useState } from 'react';
import { ClerkFailed, ClerkLoaded, ClerkLoading, SignIn, SignUp } from '@clerk/react';
import { CalendarCheck, ChevronRight, Heart, LogOut, PackageSearch, ShieldCheck, Trash2, X } from 'lucide-react';
import type { UserProfile, VisitorIntent } from '../types';
import { IntentSwitcher } from './IntentChooser';
import { InstallAppButton } from './InstallAppButton';
import { AbuLogo } from './AbuLogo';
import { DeleteAccountFlow } from './DeleteAccountFlow';
import { EcommerceDoodles } from './EcommerceDoodles';
import { HappyShopperCart } from './HappyShopperCart';
import { t } from '../lib/i18n';
import { easedFade } from '../lib/easedGradient';

/** Deepens the doodle band towards its foot in the band's own navy, easing in. */
const BAND_SCRIM = easedFade('to bottom', '0 37 65', 0, 0.9);

/**
 * Clerk's look for the sign-in and sign-up forms. @clerk/react 6 reads the variable names below
 * (colorForeground, colorInput, ...); the older names (colorText, colorInputBackground) and the
 * `layout` key are ignored there, which left the form on Clerk's stock styling. Clerk's own
 * styles also win over Tailwind classes passed in `elements`, so the detailed styling of the
 * card, the email box and the buttons lives in index.css under `.abu-auth-form`.
 */
const clerkAppearance = {
  variables: {
    colorPrimary: '#00875A',
    colorPrimaryForeground: '#ffffff',
    colorForeground: '#0d2132',
    colorMutedForeground: '#516171',
    colorBackground: '#ffffff',
    colorInput: '#ffffff',
    colorInputForeground: '#0d2132',
    colorBorder: '#cbd5e1',
    colorRing: 'rgba(0, 135, 90, 0.35)',
    colorDanger: '#c0362c',
    fontFamily: "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', system-ui, sans-serif",
    fontSize: '0.9375rem',
    borderRadius: '0.75rem',
  },
  options: {
    // The dialog's header band already carries the ABU mark, so the form does not repeat it.
    logoPlacement: 'none' as const,
    socialButtonsVariant: 'blockButton' as const,
  },
  elements: {
    rootBox: 'abu-auth-root',
    cardBox: 'abu-auth-cardbox',
  },
};

export interface WhatsAppAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onLogout: () => void;
  onOpenTerms?: () => void;
  onOpenPrivacy?: () => void;
  onOpenAdmin?: () => void;
  /** Account shortcuts, shown once signed in. */
  onOpenOrderTracking?: () => void;
  onOpenBookings?: () => void;
  onOpenWishlist?: () => void;
  wishlistCount?: number;
  intent?: VisitorIntent | null;
  onSelectIntent?: (intent: VisitorIntent) => void;
  initialTab?: string;
  initialEmailMode?: string;
  /** Open straight on "Delete account" once signed in (from the /delete-account page). */
  startWithDelete?: boolean;
  /** The account was deleted: sign this device out. */
  onAccountDeleted?: () => void;
}

export const WhatsAppAuthModal: React.FC<WhatsAppAuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onLogout,
  onOpenOrderTracking,
  onOpenBookings,
  onOpenWishlist,
  wishlistCount = 0,
  intent,
  onSelectIntent,
  onOpenTerms,
  onOpenPrivacy,
  onOpenAdmin,
  initialEmailMode,
  startWithDelete = false,
  onAccountDeleted,
}) => {
  // "Delete account" replaces the account details while it is open; it starts open when the
  // visitor came from the /delete-account page, and closes again with the dialog.
  const [deleting, setDeleting] = useState(startWithDelete);
  const [deleteSeed, setDeleteSeed] = useState({ open: false, start: startWithDelete });
  if (deleteSeed.open !== isOpen || (isOpen && deleteSeed.start !== startWithDelete)) {
    setDeleteSeed({ open: isOpen, start: startWithDelete });
    setDeleting(isOpen && startWithDelete);
  }

  // Sign-in / sign-up switch, seeded from the route that opened the modal. The seed is
  // applied while rendering (not in an effect) so opening the dialog from "Sign Up" paints
  // the sign-up form directly instead of flashing the sign-in form first.
  const seedMode: 'signin' | 'signup' = initialEmailMode === 'signup' ? 'signup' : 'signin';
  const [mode, setMode] = useState<'signin' | 'signup'>(seedMode);
  const [modeSeed, setModeSeed] = useState({ open: false, mode: seedMode });
  if (modeSeed.open !== isOpen || (isOpen && modeSeed.mode !== seedMode)) {
    setModeSeed({ open: isOpen, mode: seedMode });
    if (isOpen) setMode(seedMode);
  }

  /**
   * Switching tabs keeps the address bar in step with the flow on screen, so a reload or a
   * shared link reopens the same form. Only an auth URL the visitor is already on is
   * rewritten; opening the dialog from the catalog leaves the catalog URL alone.
   */
  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next);
    if (typeof window === 'undefined') return;
    const path = window.location.pathname.toLowerCase();
    if (!['/login', '/register', '/auth', '/account', '/signin', '/signup', '/sso-callback'].includes(path)) return;
    window.history.replaceState({}, '', next === 'signup' ? '/register' : '/login');
  };

  if (!isOpen) return null;

  // Send the visitor back to the origin they started on (www in production) instead of
  // the apex domain the Clerk dashboard names, which only redirects again.
  // On the way to deleting the account, come back to the page that explains it.
  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const redirectUrl = origin && startWithDelete ? `${origin}/delete-account` : origin;

  // The scrim is solid rather than a backdrop blur: blurring the whole page behind the
  // dialog forces a fresh full-viewport snapshot on every repaint of the page or dialog.
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Account authentication')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92svh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-slate-200 bg-white shadow-2xl dark:border-[#0E446D] dark:bg-[#00223D]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative flex h-24 items-center justify-center overflow-hidden border-b-2 border-slate-200 bg-[#002541] dark:border-[#144b77]">
          <EcommerceDoodles className="pointer-events-none absolute inset-0 opacity-40" weight="bold" mask={false} simplified />
          <div className="absolute inset-0" style={{ backgroundImage: BAND_SCRIM }} />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close authentication dialog')}
            className="absolute right-3 top-3 z-10 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/70"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="relative z-10 flex items-center gap-2 rounded-full border-2 border-[#00875A] bg-white px-3.5 py-1.5 shadow-lg shadow-[#00172A]/60 dark:border-[#8df7c1] dark:bg-[#00172A]">
            <AbuLogo size={26} className="shrink-0" />
            <div className="flex flex-col leading-none">
              <span className="text-[13px] font-black tracking-tight text-slate-900 dark:text-white">ABU</span>
              <span className="mt-0.5 text-[8px] font-extrabold uppercase tracking-wide text-[#00704A] dark:text-[#8df7c1]">
                {t('Marketplace')}
              </span>
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden p-4 sm:p-6">
          {/* Telegram-style chat doodle wallpaper behind the auth form. Simplified while
              signing in: no blend/mask layers to re-rasterize on each form repaint. */}
          {/* Fainter behind the sign-in form, so the email box sits on a calm surface. */}
          <EcommerceDoodles className={currentUser ? 'opacity-90' : 'opacity-40'} weight="bold" simplified />

          <div className="relative z-10">
            {currentUser && deleting && onAccountDeleted ? (
              <DeleteAccountFlow
                accountLabel={currentUser.email || currentUser.name}
                onBack={() => setDeleting(false)}
                onDeleted={onAccountDeleted}
              />
            ) : currentUser ? (
              <div className="text-center">
                <div className="mb-3 flex items-end justify-center gap-3">
                  <img
                    src={currentUser.avatar}
                    alt=""
                    className="h-16 w-16 rounded-full object-cover ring-4 ring-[#00875A]/50"
                  />
                  <span className="rounded-2xl bg-white/95 px-2 py-1.5 shadow-sm ring-1 ring-[#00875A]/25">
                    <HappyShopperCart className="h-12 w-auto" />
                  </span>
                </div>
                <h2 className="text-lg font-black text-slate-900 dark:text-white">{currentUser.name}</h2>
                {currentUser.email && <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{currentUser.email}</p>}
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800 dark:bg-[#07243B] dark:text-[#8df7c1]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{t('Signed in')}</span>
                </div>
                <div className="mt-5 space-y-1 border-t border-slate-200 pt-4 text-left dark:border-white/10">
                  {onOpenOrderTracking && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenOrderTracking();
                      }}
                      className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-white/5"
                    >
                      <PackageSearch className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                      <span className="flex-1">{t('My orders')}</span>
                      <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    </button>
                  )}
                  {onOpenBookings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenBookings();
                      }}
                      className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-white/5"
                    >
                      <CalendarCheck className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                      <span className="flex-1">{t('Bookings')}</span>
                      <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    </button>
                  )}
                  {onOpenWishlist && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenWishlist();
                      }}
                      className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-white/5"
                    >
                      <Heart className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                      <span className="flex-1">{t('Saved items')}</span>
                      {wishlistCount > 0 && (
                        <span className="min-w-6 rounded-full bg-[#D84315] px-1.5 py-0.5 text-center text-xs font-extrabold text-white">{wishlistCount}</span>
                      )}
                    </button>
                  )}
                  {intent && onSelectIntent && (
                    <div className="pt-2">
                      <p className="px-3 pb-1 text-xs font-bold text-slate-500 dark:text-slate-400">{t('I am here for')}</p>
                      <IntentSwitcher
                        intent={intent}
                        onSelect={(next) => {
                          onClose();
                          onSelectIntent(next);
                        }}
                      />
                    </div>
                  )}
                  <div className="flex justify-center pt-2">
                    <InstallAppButton />
                  </div>
                </div>
                <div className="mt-4 flex flex-col gap-2 border-t border-slate-200 pt-4 dark:border-white/10">
                  {onOpenAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAdmin();
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-[#00875A]/40 bg-[#00875A]/10 px-4 py-2.5 text-xs font-bold text-[#0f6846] hover:bg-[#00875A]/20 dark:text-[#8df7c1]"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>{t('Admin dashboard')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onLogout();
                      onClose();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{t('Sign Out')}</span>
                  </button>
                  <button type="button" onClick={onClose} className="py-2 text-xs font-bold text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
                    {t('Continue Shopping')}
                  </button>
                  {onAccountDeleted && (
                    <button
                      type="button"
                      onClick={() => setDeleting(true)}
                      className="mx-auto flex items-center gap-1.5 py-1 text-[11px] font-bold text-slate-500 hover:text-rose-700 dark:text-slate-400 dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('Delete account')}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* The form's own heading follows each step ("Check your email" and so on),
                    so this one is for screen readers and does not repeat it on screen. */}
                <h2 className="sr-only">
                  {mode === 'signup' ? t('Create your ABU account') : t('Sign in to ABU')}
                </h2>

                {/* Sign In / Sign Up switch */}
                <div
                  role="tablist"
                  aria-label={t('Choose account access')}
                  className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-sm dark:border-white/15 dark:bg-[#07243B]/95"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signin'}
                    aria-controls="abu-auth-panel"
                    onClick={() => switchMode('signin')}
                    className={`min-w-0 rounded-lg px-3 py-2 text-xs font-bold leading-tight transition-colors ${
                      mode === 'signin'
                        ? 'bg-[#00875A] text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
                    }`}
                  >
                    {t('Sign In')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signup'}
                    aria-controls="abu-auth-panel"
                    onClick={() => switchMode('signup')}
                    className={`min-w-0 rounded-lg px-3 py-2 text-xs font-bold leading-tight transition-colors ${
                      mode === 'signup'
                        ? 'bg-[#00875A] text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
                    }`}
                  >
                    {t('Sign Up')}
                  </button>
                </div>

                <div id="abu-auth-panel" role="tabpanel" aria-live="polite" className="relative mx-auto w-full max-w-sm">
                  {/* Clerk's components render nothing until clerk-js has loaded, so a
                      quiet spinner keeps the card from sitting blank on a cold cache. */}
                  <ClerkLoading>
                    <div className="flex min-h-[340px] items-center justify-center rounded-xl border border-slate-200 bg-white dark:border-[#144b77] dark:bg-[#04263F]">
                      <span
                        role="status"
                        aria-label={t('Loading sign in')}
                        className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-700/25 border-t-emerald-700 dark:border-[#8df7c1]/25 dark:border-t-[#8df7c1]"
                      />
                    </div>
                  </ClerkLoading>
                  {/* Clerk errors out instead of rendering a form, e.g. when the production
                      keys are used on a domain they are not registered for. Without this
                      the panel would simply be blank. */}
                  <ClerkFailed>
                    <div className="flex min-h-[340px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-[#144b77] dark:bg-[#04263F]">
                      <p role="alert" className="text-sm font-black text-slate-900 dark:text-white">
                        {t('Sign-in could not start')}
                      </p>
                      <p className="max-w-xs text-xs text-slate-600 dark:text-slate-300">
                        {t('The sign-in service rejected this page. Check your connection and try again.')}
                      </p>
                      <p className="max-w-xs rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
                        {t('The Clerk keys configured for this deployment were rejected on this domain. Check VITE_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY in the deployment environment.')}
                      </p>
                      {typeof window !== 'undefined' && window.location.hostname === 'localhost' && (
                        <a
                          href="https://www.abumarketplace.shop/login"
                          className="max-w-xs text-[11px] font-bold text-emerald-800 underline dark:text-[#8df7c1]"
                        >
                          {t('Sign in on the live site instead')}
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-white/20 dark:text-slate-200 dark:hover:bg-white/10"
                      >
                        {t('Try again')}
                      </button>
                    </div>
                  </ClerkFailed>
                  {/* The card is a white surface in both themes, so the form is pinned
                      to a light colour scheme; otherwise Clerk follows the page's dark
                      scheme and paints white labels and inputs onto the white card. */}
                  <ClerkLoaded>
                    <div className="abu-auth-form" style={{ colorScheme: 'light' }}>
                      {mode === 'signup'
                        ? <SignUp key="signup" routing="hash" appearance={clerkAppearance} fallbackRedirectUrl={redirectUrl} />
                        : <SignIn key="signin" routing="hash" appearance={clerkAppearance} fallbackRedirectUrl={redirectUrl} />}
                    </div>
                  </ClerkLoaded>
                </div>
                <p className="mx-auto mt-4 w-fit rounded-lg bg-white/85 px-2 py-1 text-center text-[11px] text-slate-600 dark:bg-[#07243B]/90 dark:text-slate-200">
                  {t('By continuing, you agree to our')}{' '}
                  <button type="button" onClick={onOpenTerms} className="font-bold underline">{t('Terms')}</button>
                  {' '}{t('and')}{' '}
                  <button type="button" onClick={onOpenPrivacy} className="font-bold underline">{t('Privacy Policy')}</button>.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default WhatsAppAuthModal;
