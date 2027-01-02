import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useAuth, useUser } from '@clerk/react';
import { 
  Header 
} from './components/Header';
import { 
  CategoryIconRow 
} from './components/CategoryIconRow';
import { 
  ProductCard 
} from './components/ProductCard';
import { 
  StoreReviewsFeed 
} from './components/StoreReviewsFeed';
import { WelcomeGreeting } from './components/WelcomeGreeting';
import { StoreSpotlight } from './components/StoreSpotlight';
import { StorefrontCatalogSkeleton, StorefrontEmptyState } from './components/StorefrontEmptyState';
import { MarketplaceCatalogSkeleton, MarketplaceEmptyState } from './components/MarketplaceEmptyState';
import { 
  Footer 
} from './components/Footer';
import { MobileBottomBar } from './components/MobileBottomBar';
import { AuthHealthBanner } from './components/AuthHealthBanner';
import { OrderMilestoneToast } from './components/OrderMilestoneToast';
import { IntentChooser, IntentSwitcher } from './components/IntentChooser';
import { ComingSoonPage } from './components/ComingSoonPage';
import { lazyNamed, MountWhenOpened, DeferredView, WhenIdle } from './components/Deferred';
// The assistant loads once the shop has painted and the phone is idle.
const ChatbotWidget = lazyNamed(() => import('./components/ChatbotWidget'), 'ChatbotWidget');
import {
  applyTheme,
  getThemePreference,
  resolveTheme,
  saveThemePreference,
  systemPrefersDark,
  watchSystemTheme,
  type ThemePreference,
} from './lib/theme';
import { getProductOptions, isSoldOut, roomInCart } from './lib/productOptions';
import { HOMEPAGE_SECTION_CATEGORIES } from './lib/categories';
import { useCart } from './hooks/useCart';
import type { ListingPatch } from './components/AdminCMSModal';
import type { SaleChanged } from './components/SaleTracking';
import { isSavedProduct, useSavedList } from './hooks/useSavedList';
import { useStorefront } from './hooks/useStorefront';
import { useVisibilityRefresh } from './hooks/useVisibilityRefresh';
import { useNotifications } from './hooks/useNotifications';
import { usePageMeta } from './hooks/usePageMeta';
import { useBuyerOrders } from './hooks/useBuyerOrders';
import { categorizeProduct } from './lib/autoCategory';
import { readCatalogCache, writeCatalogCache } from './lib/catalogCache';
import {
  countryAt,
  detectCoordinates,
  nearestDeliveryLocation,
  readLocatedCountry,
  readSavedLocationId,
  saveLocatedCountry,
  saveLocationId,
} from './lib/deliveryLocation';
import {
  buildApplicationInbox,
  readInboxReadIds,
  saveInboxReadIds,
} from './lib/applicationInbox';
import { buildOrderInbox, saleState } from './lib/orderInbox';
import { readRunKey } from './lib/riderRuns';
import { isBookingNotification, isOrderMilestoneNotification, isSaleNotification } from './lib/orderMilestones';
import { ADD_PRODUCT_PARAM, isEmptyStoreReminder } from './lib/emptyStore';
import { rankServices, suggestQuery } from './lib/search';
import {
  MarketProvider,
  arrivalFor,
  deliveryLabel,
  inMarket,
  marketForLocation,
  readComingSoonSeen,
  saveComingSoonSeen,
  savedDestination,
  type MarketContextValue,
} from './lib/market';
import {
  automaticLanguage,
  browserLanguage,
  isRightToLeft,
  saveCurrency,
  savedCurrency,
  isLanguageCode,
  languageIsLoaded,
  loadLanguage,
  saveLanguage,
  savedLanguage,
  setActiveLanguage,
  type LanguageCode,
} from './lib/i18n';
import {
  countryInfo,
  countryDestinationId,
  formatMoney,
  isLaunched,
  LAUNCHED_COUNTRIES,
  listingCountry,
  listingCurrency,
  toLaunchedCountries,
  type CountryCode,
  type CurrencyCode,
} from './lib/westAfrica';
import { mergeInboxMessages } from './lib/inbox';

import { 
  Category,
  Product, 
  LocationNode, 
  Order, 
  VendorStore,
  BlueCollarService,
  UserProfile,
  ViewMode,
  VisitorIntent
} from './types';
import { SIERRA_LEONE_LOCATIONS } from './data/mockData';
import {
  api,
  setClerkTokenProvider,
  type AppNotification,
  type MerchantSaleRow,
  type StoreSubmission,
} from './services/api';
import { forgetThisPhone, startPhoneAlerts } from './lib/phoneAlerts';
import { 
  PackageSearch,
  Search,
  Link2,
  CheckCircle2,
  Building2,
  Star,
  Wrench,
  ArrowRight,
  X,
  Sparkles,
  Sun,
  Smartphone,
  Headphones,
  UtensilsCrossed,
  ShieldCheck,
  Armchair,
  Baby,
  Trophy,
  Hammer,
  Bike,
  BookOpen,
  ShoppingBag,
  PackagePlus
} from 'lucide-react';
import { countryLabel, t } from './lib/i18n';
import { checkoutOutcome, forgetUnpaidCheckout, loadUnpaidCheckout, rememberUnpaidCheckout } from './lib/unpaidCheckout';
import { orderIdFromPath } from './lib/paymentMethods';
import { sizedImage } from './lib/imageUrl';

// Panels most shoppers never open load on first use instead of in the main bundle.
const CheckoutModal = lazyNamed(() => import('./components/CheckoutModal'), 'CheckoutModal');
const OrderTrackingModal = lazyNamed(() => import('./components/OrderTrackingModal'), 'OrderTrackingModal');
const RiderRunQueue = lazyNamed(() => import('./components/RiderRunQueue'), 'RiderRunQueue');
const MerchantHubModal = lazyNamed(() => import('./components/MerchantHubModal'), 'MerchantHubModal');
const ServiceBookingModal = lazyNamed(() => import('./components/ServiceBookingModal'), 'ServiceBookingModal');
const BookingsWindow = lazyNamed(() => import('./components/BookingsWindow'), 'BookingsWindow');
const BlueCollarServicesView = lazyNamed(() => import('./components/BlueCollarServicesView'), 'BlueCollarServicesView');
const StoresDirectoryView = lazyNamed(() => import('./components/StoresDirectoryView'), 'StoresDirectoryView');
const PropertyVehiclesView = lazyNamed(() => import('./components/PropertyVehiclesView'), 'PropertyVehiclesView');
const LegalModal = lazyNamed(() => import('./components/LegalModal'), 'LegalModal');
const AdminCMSModal = lazyNamed(() => import('./components/AdminCMSModal'), 'AdminCMSModal');
const AdminDisputes = lazyNamed(() => import('./components/AdminDisputes'), 'AdminDisputes');
const AdminStoreApprovals = lazyNamed(() => import('./components/AdminStoreApprovals'), 'AdminStoreApprovals');
const ApplicationInbox = lazyNamed(() => import('./components/ApplicationInbox'), 'ApplicationInbox');
const BulkOrders = lazyNamed(() => import('./components/BulkOrders'), 'BulkOrders');
const PhotographyCreditsView = lazyNamed(() => import('./components/PhotographyCreditsView'), 'default');
const PrivacyPolicyView = lazyNamed(() => import('./components/AccountInfoPages'), 'PrivacyPolicyView');
const DeleteAccountInfoView = lazyNamed(() => import('./components/AccountInfoPages'), 'DeleteAccountInfoView');
// Dialogs and drawers that open on a tap, kept out of the first download so the shop shows
// sooner on a phone. Each one is fetched in the background once the page is up.
const loadProductDetail = () => import('./components/ProductDetailModal');
const ProductDetailModal = lazyNamed(loadProductDetail, 'ProductDetailModal');
const loadCartDrawer = () => import('./components/CartDrawer');
const CartDrawer = lazyNamed(loadCartDrawer, 'CartDrawer');
const WishlistDrawer = lazyNamed(() => import('./components/WishlistDrawer'), 'WishlistDrawer');
const OrderConfirmationModal = lazyNamed(() => import('./components/OrderConfirmationModal'), 'OrderConfirmationModal');
const LocationPickerModal = lazyNamed(() => import('./components/LocationPickerModal'), 'LocationPickerModal');
const loadAuthModal = () => import('./components/WhatsAppAuthModal');
const WhatsAppAuthModal = lazyNamed(loadAuthModal, 'WhatsAppAuthModal');
const NotificationInbox = lazyNamed(() => import('./components/NotificationInbox'), 'NotificationInbox');

/** Fetches the dialogs a shopper is most likely to open next, once the page has settled. */
function prefetchLikelyDialogs(): () => void {
  // One that does not arrive now is asked for again when it is opened.
  const load = () => {
    for (const dialog of [loadProductDetail, loadCartDrawer, loadAuthModal]) dialog().catch(() => {});
  };
  const timer = window.setTimeout(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(load, { timeout: 5000 });
    else load();
  }, 3000);
  return () => window.clearTimeout(timer);
}

// A shared product link opens on that product, so its dialog is fetched alongside the app.
if (typeof window !== 'undefined' && sharedProductIdFrom(window.location)) loadProductDetail().catch(() => {});

/** Addresses that belong to the property track (short stays, estates, land, vehicles). */
const PROPERTY_PATHS = ['/property', '/properties', '/real-estate', '/vehicles', '/land', '/stays'];

const VISITOR_INTENT_KEY = 'abu_visitor_intent';

/** Reads the saved experience from a previous visit, or null for a first-time visitor. */
function readStoredIntent(): VisitorIntent | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(VISITOR_INTENT_KEY);
    return saved === 'buyer' || saved === 'service' || saved === 'seller' ? saved : null;
  } catch {
    return null;
  }
}

const DELETE_AFTER_SIGN_IN_KEY = 'abu_delete_account_next';

/** Clears the wish to delete the account after signing in; true when there was one. */
function forgetDeleteAfterSignIn(): boolean {
  try {
    const wanted = sessionStorage.getItem(DELETE_AFTER_SIGN_IN_KEY) === '1';
    sessionStorage.removeItem(DELETE_AFTER_SIGN_IN_KEY);
    return wanted;
  } catch {
    return false;
  }
}

/** Canonical URL for each browse view. Everything else keeps whatever path it already has. */
const VIEW_PATHS: Record<string, string> = {
  marketplace: '/',
  services: '/services',
  stores: '/stores',
  property: '/property',
  credits: '/credits',
  privacy: '/privacy',
  'delete-account': '/delete-account',
};

/** The product a shared link points at: /p/<id>, or the older ?product=<id>. */
function sharedProductIdFrom(location: Location): string | null {
  const match = location.pathname.match(/^\/p\/([^/]+)\/?$/);
  if (match) return decodeURIComponent(match[1]);
  return new URLSearchParams(location.search).get('product');
}

/** Both the canonical paths and the older aliases resolve to the same view. */
const viewFromPath = (path: string): ViewMode | null => {
  if (path === '/' || path === '/marketplace') return 'marketplace';
  if (path === '/services' || path === '/artisans') return 'services';
  if (path === '/stores' || path === '/showrooms') return 'stores';
  if (PROPERTY_PATHS.includes(path)) return 'property';
  if (path === '/credits' || path === '/photography-credits') return 'credits';
  if (path === '/privacy' || path === '/privacy-policy') return 'privacy';
  if (path === '/delete-account') return 'delete-account';
  return null;
};

export default function App() {
  const { getToken, isLoaded: clerkLoaded, isSignedIn, signOut } = useAuth();
  const { user } = useUser();
  const clerkUser = useMemo<UserProfile | null>(() => user
    ? {
        id: user.id,
        name: user.fullName || user.primaryEmailAddress?.emailAddress?.split('@')[0] || 'Shopper',
        email: user.primaryEmailAddress?.emailAddress,
        provider: 'clerk',
        isVerified: true,
        avatar: user.imageUrl,
        role: 'buyer',
        joinedAt: user.createdAt?.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) || '',
      }
    : null, [user]);

  useEffect(() => {
    setClerkTokenProvider(isSignedIn ? getToken : null);
    return () => setClerkTokenProvider(null);
  }, [getToken, isSignedIn]);

  // In the ABU app, a seller's phone rings when they get an order (src/lib/phoneAlerts.ts).
  useEffect(() => {
    if (!isSignedIn) return;
    return startPhoneAlerts({
      ask: () => api.shouldAskForPhoneAlerts(),
      save: (token, platform) => api.savePushDevice(token, platform),
      open: (link) => {
        if (new URL(link, window.location.origin).searchParams.get('inbox') === '1') setWantsInbox(true);
        else window.location.assign(link);
      },
    });
  }, [isSignedIn]);

  // Light, dark, or (by default) whatever the phone or computer is set to.
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => getThemePreference());
  const [systemDark, setSystemDark] = useState(() => systemPrefersDark());
  useEffect(() => watchSystemTheme(setSystemDark), []);
  const theme = resolveTheme(themePreference, systemDark);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleChangeTheme = (next: ThemePreference) => {
    saveThemePreference(next);
    setThemePreference(next);
  };

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  // The profile API fills `currentUser` a tick after Clerk knows about the session.
  // Every gate reads this value instead, so a freshly signed-in visitor is not sent
  // back to the sign-in dialog when they immediately open "Create Shop".
  const activeUser = currentUser ?? clerkUser;
  // True when the visitor asked to open the merchant hub while still signed out, so
  // the hub can open as soon as the session lands instead of asking them to click twice.
  const [pendingMerchantHub, setPendingMerchantHub] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  // Direct URL Path Routing (/login, /register, /auth, /account, /signin, /signup)
  const [isWhatsAppAuthOpen, setIsWhatsAppAuthOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      return ['/login', '/register', '/auth', '/account', '/signin', '/signup', '/sso-callback'].includes(path);
    }
    return false;
  });

  const [authInitialTab, setAuthInitialTab] = useState<'phone' | 'email'>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      if (['/login', '/register', '/signin', '/signup'].includes(path)) return 'email';
    }
    return 'phone';
  });

  const [authInitialEmailMode, setAuthInitialEmailMode] = useState<'signin' | 'signup'>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      if (path === '/register' || path === '/signup') return 'signup';
    }
    return 'signin';
  });

  // "Delete my account" on /delete-account opens the account window on its delete step. A
  // visitor who must sign in first may be sent back to this page by the sign-in, so the wish
  // is kept for this tab until they are signed in or close the window.
  const [authStartsWithDelete, setAuthStartsWithDelete] = useState(false);
  const handleOpenDeleteAccount = () => {
    setAuthStartsWithDelete(true);
    if (!activeUser) {
      try {
        sessionStorage.setItem(DELETE_AFTER_SIGN_IN_KEY, '1');
      } catch {
        // Private mode: the wish lasts until a reload.
      }
      setAuthInitialTab('email');
      setAuthInitialEmailMode('signin');
    }
    setIsWhatsAppAuthOpen(true);
  };

  const handleOpenAuth = (mode: 'login' | 'register' | 'phone' = 'phone') => {
    if (mode === 'login') {
      setAuthInitialTab('email');
      setAuthInitialEmailMode('signin');
      if (typeof window !== 'undefined') window.history.pushState({}, '', '/login');
    } else if (mode === 'register') {
      setAuthInitialTab('email');
      setAuthInitialEmailMode('signup');
      if (typeof window !== 'undefined') window.history.pushState({}, '', '/register');
    } else {
      setAuthInitialTab('phone');
      if (typeof window !== 'undefined') window.history.pushState({}, '', '/auth');
    }
    setIsWhatsAppAuthOpen(true);
  };

  const handleOpenAuthModal = (mode: 'signin' | 'signup' = 'signin') => {
    handleOpenAuth(mode === 'signup' ? 'register' : 'login');
  };

  const handleOpenMerchantHub = (tab: 'store' | 'single_product' | 'service' | 'applications' | 'dashboard' = 'store') => {
    // Seller tools are unlocked only by the Selling experience. This guard keeps every
    // entry point (store buttons, footer link, chatbot) behind that choice, including ones
    // added later.
    // Offering a service belongs to both the Services and Selling experiences; the store
    // and product tracks stay in Selling only.
    const servicePath = tab === 'service' && intent === 'service';
    if (intent !== 'seller' && !servicePath) {
      showToast(t('Switch to the Services or Selling experience to use seller tools'));
      return;
    }
    // Remember the requested tab so the hub opens on it after a pending sign-in lands.
    setMerchantHubTab(tab);
    if (!activeUser) {
      setPendingMerchantHub(true);
      handleOpenAuth('login');
      return;
    }
    setIsMerchantHubOpen(true);
  };

  const handleCloseAuth = () => {
    setIsWhatsAppAuthOpen(false);
    setAuthStartsWithDelete(false);
    if (!activeUser) forgetDeleteAfterSignIn();
    // Dismissing the dialog without a session abandons the pending "Create Shop" too.
    if (!activeUser) setPendingMerchantHub(false);
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      if (['/login', '/register', '/auth', '/account', '/signin', '/signup', '/sso-callback'].includes(path)) {
        window.history.pushState({}, '', '/');
      }
    }
  };

  // CMS State & URL Routing (/cms, /admin)
  const [isCMSOpen, setIsCMSOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      return ['/cms', '/admin'].includes(path);
    }
    return false;
  });

  const handleOpenCMS = () => {
    if (!activeUser || !isAdmin) {
      if (!activeUser) handleOpenAuth('login');
      else showToast(t('Admin access required'));
      return;
    }
    setIsCMSOpen(true);
    if (typeof window !== 'undefined') window.history.pushState({}, '', '/cms');
  };

  // Store approval queue (merchant applications awaiting an admin decision)
  const [isApprovalsOpen, setIsApprovalsOpen] = useState(false);
  const handleOpenApprovals = () => setIsApprovalsOpen(true);
  // Reaching the review queue from inside the CMS closes the CMS first, so the
  // admin never ends up with two admin panels stacked on top of each other.
  const handleOpenApprovalsFromCMS = () => {
    handleCloseCMS();
    setIsApprovalsOpen(true);
  };
  const handleCloseApprovals = () => setIsApprovalsOpen(false);

  // Buyer disputes are reviewed from the same admin area, one panel at a time.
  const [isDisputesOpen, setIsDisputesOpen] = useState(false);
  const handleOpenDisputesFromCMS = () => {
    handleCloseCMS();
    setIsDisputesOpen(true);
  };
  const handleCloseDisputes = () => setIsDisputesOpen(false);

  const handleCloseCMS = () => {
    setIsCMSOpen(false);
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      if (['/cms', '/admin'].includes(path)) {
        window.history.pushState({}, '', VIEW_PATHS[activeView] ?? '/');
      }
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname.toLowerCase();
      if (path === '/login' || path === '/signin' || path === '/sso-callback') {
        setAuthInitialTab('email');
        setAuthInitialEmailMode('signin');
        setIsWhatsAppAuthOpen(true);
      } else if (path === '/register' || path === '/signup') {
        setAuthInitialTab('email');
        setAuthInitialEmailMode('signup');
        setIsWhatsAppAuthOpen(true);
      } else if (path === '/auth' || path === '/account') {
        setAuthInitialTab('phone');
        setIsWhatsAppAuthOpen(true);
      } else if (path === '/cms' || path === '/admin') {
        setIsCMSOpen(true);
      } else {
        // Back/forward between browse views, including deep links into /property.
        const view = viewFromPath(path);
        if (view) {
          setActiveView(view);
          // Leaving a storefront URL closes the storefront rather than keeping a filtered
          // catalog under a non-store address bar.
          setSelectedStoreFilter(null);
        }
        setIsWhatsAppAuthOpen(false);
        setIsCMSOpen(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // User's approved shop state (persisted)
  const [userStore, setUserStore] = useState<VendorStore | null>(() => {
    try {
      const saved = localStorage.getItem('abu_user_shop');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // The review team's note that came with the approved store, surfaced in the seller bar.
  const [userStoreNote, setUserStoreNote] = useState<string | null>(null);

  // Every application this account has submitted, used for status and the inbox.
  const [myApplications, setMyApplications] = useState<StoreSubmission[]>([]);
  const [merchantInboxOrders, setMerchantInboxOrders] = useState<MerchantSaleRow[]>([]);
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  // The seller's bulk order screen, opened from the inbox when one tap per order is too slow.
  const [isBulkOrdersOpen, setIsBulkOrdersOpen] = useState(false);
  const [inboxReadIds, setInboxReadIds] = useState<Record<string, true>>({});

  useEffect(() => {
    if (!activeUser) {
      setInboxReadIds({});
      setMerchantInboxOrders([]);
      return;
    }
    setInboxReadIds(readInboxReadIds(activeUser.id));
  }, [activeUser?.id]);

  const inboxMessages = useMemo(
    () =>
      mergeInboxMessages([
        ...buildApplicationInbox(myApplications, inboxReadIds),
        ...buildOrderInbox(merchantInboxOrders, inboxReadIds),
      ]),
    [myApplications, merchantInboxOrders, inboxReadIds],
  );
  const inboxUnreadCount = useMemo(
    () => inboxMessages.filter((message) => message.unread).length,
    [inboxMessages],
  );

  // Notification center: the latest rows feed the header dropdown and badge, while the
  // full inbox pages and filters on its own.
  const notifications = useNotifications(Boolean(activeUser));
  const [isNotificationInboxOpen, setIsNotificationInboxOpen] = useState(false);

  // The order milestone popup: one notice at a time, shown for notifications that arrive
  // while this buyer is on the site. The first read only records a baseline, so signing in
  // never greets anyone with a pile of old milestones.
  const [milestoneNotice, setMilestoneNotice] = useState<AppNotification | null>(null);
  const seenMilestoneIds = useRef<Set<string> | null>(null);
  const dismissMilestone = useCallback(() => setMilestoneNotice(null), []);
  // Set while the receipt, the tracker or the bookings are open: they show the news themselves,
  // and the popup would only cover it.
  const newsIsOnScreen = useRef({ order: false, booking: false });

  useEffect(() => {
    seenMilestoneIds.current = null;
    setMilestoneNotice(null);
  }, [activeUser?.id]);

  useEffect(() => {
    if (!notifications.hasLoaded) return;
    const milestones = notifications.items.filter(isOrderMilestoneNotification);
    if (seenMilestoneIds.current === null) {
      seenMilestoneIds.current = new Set(milestones.map((item) => item.id));
      return;
    }
    const fresh = milestones.find(
      (item) => !seenMilestoneIds.current!.has(item.id) && !item.read_at,
    );
    for (const item of milestones) seenMilestoneIds.current.add(item.id);
    const { order, booking } = newsIsOnScreen.current;
    if (fresh && !(isBookingNotification(fresh) ? booking : order && fresh.entity_type === 'order')) {
      setMilestoneNotice(fresh);
    }
  }, [notifications.items, notifications.hasLoaded]);

  /** Persists that this merchant has seen everything currently in the inbox. */
  const markInboxRead = useCallback(() => {
    if (!activeUser) return;
    const next: Record<string, true> = { ...inboxReadIds };
    for (const message of inboxMessages) next[message.id] = true;
    setInboxReadIds(next);
    saveInboxReadIds(activeUser.id, next);
  }, [activeUser, inboxReadIds, inboxMessages]);

  const isShopApproved = Boolean(userStore || activeUser?.role === 'merchant');

  /**
   * Re-reads this account's applications so a store approved by an admin shows up as
   * "My Store" without waiting for a full reload. A failed read keeps whatever approval
   * state the page already had, so an outage never demotes a live store.
   */
  const refreshMyStore = useCallback(async () => {
    if (!activeUser) return;
    try {
      const applications = await api.getMyStoreApplications();
      setMyApplications(applications);
      // Anyone with something on sale gets their orders here: a store, or one listed product.
      if (applications.some((row) => row.status === 'approved' && row.kind !== 'service')) {
        try {
          setMerchantInboxOrders(await api.getMerchantOrderInbox());
        } catch {
          // A failed read keeps the last known list; the next quiet refresh tries again.
        }
      } else {
        setMerchantInboxOrders([]);
      }
      const approved = applications.find((row) => row.kind === 'store' && row.status === 'approved');
      if (!approved) {
        setUserStore(null);
        setUserStoreNote(null);
        try {
          localStorage.removeItem('abu_user_shop');
        } catch {
          // Storage can be blocked; the in-memory state is still correct.
        }
        return;
      }
      const live = await api.getStores();
      const store =
        live.find((candidate) => candidate.slug === approved.slug) ||
        live.find((candidate) => candidate.id === approved.created_store_id);
      if (!store) return;
      setUserStore(store);
      setUserStoreNote(approved.review_note ?? null);
      try {
        localStorage.setItem('abu_user_shop', JSON.stringify(store));
      } catch {
        // Storage can be blocked; the in-memory state is still correct.
      }
    } catch {
      // Keep the cached approval state when the marketplace cannot be reached.
    }
  }, [activeUser]);

  useEffect(() => {
    if (!activeUser) return;
    void refreshMyStore();
  }, [activeUser, refreshMyStore]);

  // An admin decision can land while the merchant keeps browsing, so the queue is
  // re-read when the tab regains focus and quietly once a minute.
  useVisibilityRefresh(refreshMyStore);

  const newSalesCount = merchantInboxOrders.filter((order) => saleState(order) === 'placed').length;

  /** Opens the inbox and clears the sale messages it answers from the bell. */
  const openInbox = useCallback(() => {
    setIsInboxOpen(true);
    void refreshMyStore();
    for (const item of notifications.items) {
      if (isSaleNotification(item) && !item.read_at) {
        void notifications.markRead(item.id).catch(() => undefined);
      }
    }
  }, [notifications, refreshMyStore]);

  // A sale message means there is an order to show, so pull it in at once.
  const latestSaleId = notifications.items.find(isSaleNotification)?.id;
  useEffect(() => {
    if (latestSaleId) void refreshMyStore();
  }, [latestSaleId]);

  // The email about a sale links here with ?inbox=1.
  const [wantsInbox, setWantsInbox] = useState(
    () => new URLSearchParams(window.location.search).get('inbox') === '1',
  );
  const askedToSignIn = useRef(false);
  useEffect(() => {
    if (!wantsInbox || !clerkLoaded) return;
    if (!activeUser) {
      // Asked once; closing the sign-in box must not bring it straight back.
      if (!askedToSignIn.current) setIsWhatsAppAuthOpen(true);
      askedToSignIn.current = true;
      return;
    }
    setWantsInbox(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('inbox');
    window.history.replaceState({}, '', url);
    openInbox();
  }, [wantsInbox, clerkLoaded, activeUser, openInbox]);

  /** A seller moved an order on from their inbox: show it at once, then read the list again. */
  const handleSaleChanged = useCallback<SaleChanged>(
    (orderId, change, message) => {
      setMerchantInboxOrders((previous) =>
        previous.map((order) => (order.orderId === orderId ? { ...order, ...change } : order)),
      );
      if (message) showToast(message);
      void refreshMyStore();
    },
    [refreshMyStore],
  );

  /**
   * Runs whenever the merchant hub re-reads the application queue (opening it or pressing
   * Refresh). If that read contains an approved store the page has not picked up yet, the
   * account's store state is refreshed too, so a decision made while the hub stayed open
   * lands everywhere without closing it.
   */
  const handleApplicationsUpdated = useCallback(
    (applications: StoreSubmission[]) => {
      setMyApplications(applications);
      const approved = applications
        .filter((row) => row.kind === 'store' && row.status === 'approved')
        .sort((a, b) =>
          (b.reviewed_at || b.created_at).localeCompare(a.reviewed_at || a.created_at),
        )[0];
      if (!approved) return;
      // An edited note is worth re-reading even when the store itself is unchanged.
      const noteChanged = (approved.review_note ?? null) !== userStoreNote;
      if (approved.slug === userStore?.slug && !noteChanged) return;
      void refreshMyStore();
    },
    [userStore?.slug, userStoreNote, refreshMyStore],
  );

  /**
   * Re-reads the public catalog after an admin decision or while the tab sits idle, so a
   * newly approved store or product goes live without a full page reload. Products are
   * only replaced by a non-empty answer, so a transient API failure cannot blank a catalog
   * that is already on screen.
   */
  const refreshCatalog = useCallback(async () => {
    try {
      const [remoteProducts, remoteStores, remoteServices] = await Promise.all([
        api.getProducts(),
        api.getStores(),
        api.getServices(),
      ]);
      if (Array.isArray(remoteProducts) && remoteProducts.length > 0) {
        setProducts(remoteProducts.map((product) => ({
          ...product,
          category: categorizeProduct({
            category: product.category,
            title: product.title,
            description: product.description,
          }),
        })));
      }
      // Accept an empty list too, so a directory that loses its last store does not keep
      // showing the previous one.
      if (Array.isArray(remoteStores)) setStores(remoteStores);
      if (Array.isArray(remoteServices)) setServices(remoteServices);
    } catch {
      // Keep the current catalog when the API is unreachable.
    }
  }, []);

  // An approval can land while a shopper keeps browsing, so the catalog is refreshed on
  // focus and once a minute; without this it only appeared after a full reload.
  useVisibilityRefresh(refreshCatalog);

  // 1. Navigation View Mode ('marketplace' | 'services' | 'stores' | 'property')
  const [activeView, setActiveView] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'marketplace';
    // A reload on /services, /stores or a property deep link reopens that view.
    return viewFromPath(window.location.pathname.toLowerCase()) ?? 'marketplace';
  });

  // The visitor's chosen experience. First-time visitors are asked once; afterwards the
  // choice is remembered and can be switched from the experience bar.
  const [intent, setIntent] = useState<VisitorIntent | null>(() => readStoredIntent());
  // Only the home page asks. A visitor who opened a shared link to a store, the services
  // directory or another page came for that page, so it is shown straight away.
  const [isIntentChooserOpen, setIsIntentChooserOpen] = useState<boolean>(() => {
    if (readStoredIntent() !== null) return false;
    if (typeof window === 'undefined') return true;
    const path = window.location.pathname.replace(/\/+$/, '');
    return path === '' && !window.location.search;
  });

  // Keep the address bar on the current view, so switching views is linkable and a
  // reload lands where the visitor was. Paths this app does not own (auth screens,
  // /cms, legal pages) are left alone and simply do not map to a view.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const path = window.location.pathname.toLowerCase();
    const currentView = viewFromPath(path);
    const target = VIEW_PATHS[activeView];
    if (!currentView || !target || currentView === activeView || path === target) return;
    window.history.pushState({}, '', target);
  }, [activeView]);


  // 2. Core Datasets — the catalog comes from the API; nothing is seeded client-side.
  // The old local CMS cache is ignored so previously seeded demo products cannot
  // reappear for returning visitors.
  // A repeat visit shows the last catalog at once; fresh data replaces it as it arrives.
  const [cachedCatalog] = useState(() => readCatalogCache());
  const [products, setProducts] = useState<Product[]>(() => cachedCatalog?.products ?? []);
  // The directory holds approved merchants only; nothing is seeded client-side. Loading is
  // tracked separately so the first paint shows "loading" rather than an empty directory.
  const [stores, setStores] = useState<VendorStore[]>(() => cachedCatalog?.stores ?? []);
  const [isStoresLoading, setIsStoresLoading] = useState(() => !cachedCatalog?.stores);
  // The artisan directory is approved-listing-only too; nothing is seeded client-side.
  const [isProductsLoading, setIsProductsLoading] = useState(() => !cachedCatalog?.products?.length);
  const [services, setServices] = useState<BlueCollarService[]>(() => cachedCatalog?.services ?? []);
  const [currentLocation, setCurrentLocation] = useState<LocationNode>(SIERRA_LEONE_LOCATIONS[0]);
  // Today's exchange rates and the visitor's country from their connection.
  const [locale, setLocale] = useState<Awaited<ReturnType<typeof api.getLocale>>>(null);
  // The country the shopper's own location put them in, once they allowed it.
  const [locatedCountry, setLocatedCountry] = useState<CountryCode | null>(() => readLocatedCountry());
  // The currency for estimates: the shopper's choice, else their location's or market's.
  const [currencyChoice, setCurrencyChoice] = useState<CurrencyCode | null>(() => savedCurrency());
  const [languageChoice, setLanguageChoice] = useState<LanguageCode | null>(() => savedLanguage());
  // The shop language: the shopper's own choice, else their location's, else their
  // browser's, else the language of the country they shop in, else English.
  const [language, setLanguageState] = useState<LanguageCode>(() => {
    const chosen = savedLanguage();
    if (chosen) return chosen;
    const located = readLocatedCountry();
    if (located) return automaticLanguage(countryInfo(located).language);
    const fromBrowser = browserLanguage();
    if (fromBrowser) return fromBrowser;
    const destination = savedDestination(readSavedLocationId());
    return destination?.country ? countryInfo(destination.country).language : 'en';
  });
  const [textVersion, setTextVersion] = useState(0);
  // Every t() call in this render reads it, so it is set before any child renders.
  setActiveLanguage(language);
  /** A language the shopper picked, or null for automatic (from where they are). */
  const chooseLanguage = useCallback((next: LanguageCode | null) => {
    if (next !== null && !isLanguageCode(next)) return;
    saveLanguage(next);
    setLanguageChoice(next);
    if (next) {
      setLanguageState(next);
      return;
    }
    const located = readLocatedCountry();
    setLanguageState(
      located ? automaticLanguage(countryInfo(located).language) : browserLanguage() ?? 'en',
    );
  }, []);
  const chooseCurrency = useCallback((next: CurrencyCode | null) => {
    saveCurrency(next);
    setCurrencyChoice(next);
  }, []);
  /** Shopping in a new country switches to its language, unless the shopper chose one. */
  const followCountryLanguage = useCallback((country: Parameters<typeof countryInfo>[0]) => {
    if (savedLanguage() || readLocatedCountry()) return;
    setLanguageState(automaticLanguage(countryInfo(country).language));
  }, []);
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.dir = isRightToLeft(language) ? 'rtl' : 'ltr';
  }, [language]);
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = language;
    if (languageIsLoaded(language)) return;
    let live = true;
    let retry: number | undefined;
    // The words come as their own download, which a weak phone connection can drop. The
    // shop stays readable in English meanwhile, tries again a few times, and once more
    // when the connection comes back.
    const attempt = (triesLeft: number) => {
      loadLanguage(language)
        .then(() => {
          if (live) setTextVersion((version) => version + 1);
        })
        .catch(() => {
          if (live && triesLeft > 0) retry = window.setTimeout(() => attempt(triesLeft - 1), (4 - triesLeft) * 3000);
        });
    };
    attempt(3);
    const onOnline = () => {
      if (live && !languageIsLoaded(language)) attempt(0);
    };
    window.addEventListener('online', onOnline);
    return () => {
      live = false;
      window.clearTimeout(retry);
      window.removeEventListener('online', onOnline);
    };
  }, [language]);
  // The countries ABU has launched in, as the server last said (the built-in switches
  // until it answers).
  const launched = useMemo(
    () => (locale?.launched ? toLaunchedCountries(locale.launched) : LAUNCHED_COUNTRIES),
    [locale],
  );
  // A visitor from a country ABU has not launched in sees the coming-soon page first.
  const [comingSoonCountry, setComingSoonCountry] = useState<CountryCode | null>(null);
  /**
   * The shopper allowed their location: their language and currency follow the country it
   * is in (a language or currency they picked before goes back to automatic).
   */
  const adoptLocatedCountry = useCallback((country: CountryCode) => {
    saveLocatedCountry(country);
    setLocatedCountry(country);
    saveLanguage(null);
    setLanguageChoice(null);
    saveCurrency(null);
    setCurrencyChoice(null);
    setLanguageState(automaticLanguage(countryInfo(country).language));
  }, []);
  /** "Use my location": asks once, then sets language, currency and where to deliver. */
  const locateMe = useCallback(async (): Promise<CountryCode | null> => {
    const position = await detectCoordinates();
    const country = position ? countryAt(position) : null;
    if (!position || !country) return null;
    adoptLocatedCountry(country);
    if (country === 'SL') {
      const area = nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, position);
      if (area) {
        setCurrentLocation(area);
        saveLocationId(area.id);
      }
    } else if (isLaunched(country, launched)) {
      const destination = savedDestination(countryDestinationId(country));
      if (destination) {
        setCurrentLocation(destination);
        saveLocationId(destination.id);
      }
    }
    return country;
  }, [adoptLocatedCountry, launched]);
  // Where the shopper delivers to decides their market: its country and currency.
  const market = useMemo<MarketContextValue>(
    () =>
      marketForLocation(currentLocation, {
        language,
        rates: locale?.rates ?? null,
        ratesAsOf: locale?.ratesAsOf ?? null,
        ratesSource: locale?.ratesSource ?? null,
        launched,
        setLanguage: chooseLanguage,
        languageChoice,
        currencyChoice,
        setCurrency: chooseCurrency,
        locatedCountry,
        locateMe,
        textVersion,
      }),
    [currentLocation, locale, launched, language, chooseLanguage, languageChoice, currencyChoice, chooseCurrency, locatedCountry, locateMe, textVersion],
  );
  // Each launched country is its own market: the shop, its search and the store and
  // technician directories show only that country's sellers. Seller and admin tools
  // keep the full lists.
  const marketProducts = useMemo(() => inMarket(products, market.country), [products, market.country]);
  const marketStores = useMemo(() => inMarket(stores, market.country), [stores, market.country]);
  const marketServices = useMemo(() => inMarket(services, market.country), [services, market.country]);
  // A shared storefront link opens from any launched market; one in a country ABU has not
  // launched in does not.
  const launchedStores = useMemo(
    () => stores.filter((store) => isLaunched(listingCountry(store), launched)),
    [stores, launched],
  );

  // Storefront filters, the open store's own catalog and the address-bar sync.
  const {
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    sortBy,
    setSortBy,
    inStockOnly,
    setInStockOnly,
    selectedStoreFilter,
    setSelectedStoreFilter,
    storeCatalog,
    hasLoadedStoreCatalog,
    storefrontItems,
    filteredProducts,
    storefrontCategories,
    matchingStores,
    isSectionedHome,
    storefrontSharePath,
  } = useStorefront({
    products: marketProducts,
    stores: launchedStores,
    searchStores: marketStores,
    activeView,
    setActiveView,
    viewPath: VIEW_PATHS[activeView] ?? '/',
  });

  // The header bar promises products, stores and services, so a search lists matching
  // technicians too, and a search on another page brings the visitor to the results.
  const matchingServices = useMemo(
    () => (searchQuery.trim() ? rankServices(marketServices, searchQuery) : []),
    [marketServices, searchQuery],
  );
  const [servicesSearchSeed, setServicesSearchSeed] = useState('');
  const handleHeaderSearch = useCallback(
    (query: string) => {
      setSearchQuery(query);
      if (query.trim() && activeView !== 'marketplace') setActiveView('marketplace');
    },
    [activeView, setSearchQuery],
  );
  const openServicesForSearch = useCallback(() => {
    setServicesSearchSeed(searchQuery.trim());
    setActiveView('services');
  }, [searchQuery]);
  // When nothing at all matches, offer the closest spelling the catalog actually has.
  const searchSuggestion = useMemo(() => {
    if (!searchQuery.trim() || selectedStoreFilter) return null;
    if (filteredProducts.length > 0 || matchingStores.length > 0 || matchingServices.length > 0) return null;
    return suggestQuery(searchQuery, [
      ...marketProducts.map((product) => `${product.title} ${product.category}`),
      ...marketStores.map((store) => store.name),
      ...marketServices.map((service) => `${service.title} ${service.tradeCategory}`),
    ]);
  }, [searchQuery, selectedStoreFilter, filteredProducts, matchingStores, matchingServices, marketProducts, marketStores, marketServices]);


  // Cart & Wishlist
  const {
    cartItems,
    addLine,
    updateQuantity: handleUpdateQuantity,
    removeLine: handleRemoveFromCart,
    clear: clearCart,
    removeOrdered,
    totalCount: totalCartCount,
    totalAmount: totalCartAmount,
  } = useCart(products);
  const [wishlist, setWishlist] = useSavedList<Product>('abu_wishlist', isSavedProduct);

  // Modals & Drawers
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  // Title, description and canonical address for search engines and shared links.
  usePageMeta({
    view: activeView,
    store: selectedStoreFilter,
    product: selectedProduct,
    routeKey: `${isWhatsAppAuthOpen}:${isCMSOpen}`,
  });
  const [selectedServiceToBook, setSelectedServiceToBook] = useState<BlueCollarService | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  // A shopper who opens the cart is likely to check out next: fetch that code now so the
  // checkout opens instantly on a slow connection instead of showing a spinner.
  useEffect(() => {
    if (isCartOpen) void import('./components/CheckoutModal');
  }, [isCartOpen]);
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
  const [isMerchantHubOpen, setIsMerchantHubOpen] = useState(false);
  const [merchantHubTab, setMerchantHubTab] = useState<'store' | 'single_product' | 'service' | 'applications' | 'dashboard'>('store');

  // Continue into the merchant hub once the sign-in that "Create Shop" triggered lands.
  useEffect(() => {
    if (!activeUser || !pendingMerchantHub) return;
    setPendingMerchantHub(false);
    setIsMerchantHubOpen(true);
  }, [activeUser, pendingMerchantHub]);
  const [isOrderTrackingOpen, setIsOrderTrackingOpen] = useState(false);
  // A rider arrives by the link they were sent, /?run=<order>.<code>, with no account.
  const [openedRun] = useState(() =>
    typeof window === 'undefined' ? null : readRunKey(new URLSearchParams(window.location.search).get('run')),
  );
  const [isRiderQueueOpen, setIsRiderQueueOpen] = useState(openedRun !== null);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [activeLegalDocId, setActiveLegalDocId] = useState('terms-of-service');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  // The order whose live status the shopper just tapped through to. Kept apart from
  // confirmedOrder so closing the tracker does not reopen the confirmation receipt.
  const [trackingOrder, setTrackingOrder] = useState<Order | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);

  // Orders placed in this tab plus the buyer's persisted history. The union feeds both the
  // inbox cards and the tracker, so an order placed yesterday is still one tap away.
  const buyerOrders = useBuyerOrders(Boolean(activeUser));
  const allOrders = useMemo(() => {
    const merged = new Map<string, Order>();
    // The saved copy wins: it has moved on since the order was placed in this tab. The order
    // behind a hired job is shown with the bookings.
    for (const order of [...orders, ...buyerOrders.orders]) {
      if (order.kind !== 'service') merged.set(order.id, order);
    }
    return [...merged.values()].sort((a, b) => (b.placedAt || '').localeCompare(a.placedAt || ''));
  }, [buyerOrders.orders, orders]);
  const milestoneOrder = useMemo(
    () =>
      milestoneNotice?.entity_id
        ? allOrders.find((order) => order.id === milestoneNotice.entity_id) || null
        : null,
    [milestoneNotice, allOrders],
  );

  // Toast Notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Sync with backend API on mount. Each part shows as soon as it arrives, so one slow
  // reply never holds back the rest, and each is saved for the next visit.
  useEffect(() => {
    const categorized = (list: Product[]) =>
      list.map((product) => ({
        ...product,
        category: categorizeProduct({
          category: product.category,
          title: product.title,
          description: product.description,
        }),
      }));
    void api
      .getProducts()
      .then((remoteProducts) => {
        if (remoteProducts && remoteProducts.length > 0) {
          const list = categorized(remoteProducts);
          setProducts(list);
          writeCatalogCache({ products: list });
        }
      })
      .catch((e) => console.warn('Backend hydration notice:', e))
      .finally(() => setIsProductsLoading(false));
    void api
      .getLocations()
      .then((remoteLocations) => {
        if (remoteLocations && remoteLocations.length > 0) {
          // Server-rate versions of whichever destination is current, so a detected or
          // restored location is not reverted to the default while this fetch is in flight.
          setCurrentLocation((current) => remoteLocations.find((l) => l.id === current.id) ?? current);
        }
      })
      .catch((e) => console.warn('Backend hydration notice:', e));
    void api
      .getStores()
      .then((remoteStores) => {
        // An empty answer is also what a dropped connection gives, so it does not wipe a
        // saved directory; the idle refresh accepts it once the network is back.
        if (Array.isArray(remoteStores) && (remoteStores.length > 0 || !cachedCatalog?.stores?.length)) {
          setStores(remoteStores);
          writeCatalogCache({ stores: remoteStores });
        }
      })
      .catch((e) => console.warn('Backend hydration notice:', e))
      .finally(() => setIsStoresLoading(false));
    void api
      .getServices()
      .then((remoteServices) => {
        if (remoteServices && remoteServices.length > 0) {
          setServices(remoteServices);
          writeCatalogCache({ services: remoteServices });
        }
      })
      .catch((e) => console.warn('Backend hydration notice:', e));
  }, []);

  useEffect(() => {
    if (!clerkLoaded) return;
    setCurrentUser(clerkUser);
    if (!clerkUser) {
      setIsAdmin(false);
      return;
    }
    void api.getCurrentUser().then((session) => {
      setIsAdmin(session.isAdmin);
      if (session.user) {
        setCurrentUser({
          ...clerkUser,
          ...session.user,
          avatar: session.user.image || clerkUser.avatar,
          joinedAt: session.user.createdAt
            ? new Date(session.user.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
            : clerkUser.joinedAt,
        } as UserProfile);
      }
    }).catch((error) => {
      setIsAdmin(false);
      console.warn('Could not hydrate Clerk profile:', error);
    });
  }, [clerkLoaded, clerkUser]);

  // Once a session exists, stop treating the auth routes as the current page. Without
  // this the URL stays on /login after a successful sign-in, so the next reload (or
  // back navigation) re-opens the sign-in dialog for a user who is already signed in.
  useEffect(() => {
    if (!activeUser || typeof window === 'undefined') return;
    const path = window.location.pathname.toLowerCase();
    if (['/login', '/register', '/auth', '/account', '/signin', '/signup', '/sso-callback'].includes(path)) {
      window.history.replaceState({}, '', VIEW_PATHS[activeView] ?? '/');
    }
  }, [currentUser, activeView]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  useEffect(() => prefetchLikelyDialogs(), []);

  // A product link shared on WhatsApp (/p/<id>, or the older ?product=<id>) opens that
  // product, instead of leaving the visitor on the home page to hunt for it.
  useEffect(() => {
    const id = sharedProductIdFrom(window.location);
    if (!id) return;
    void api.getProduct(id).then((product) => {
      if (product) {
        setSelectedProduct(product);
        return;
      }
      window.history.replaceState({}, '', '/');
      showToast(t('That listing is no longer on ABU. Here is what is for sale now.'));
    });
    // Runs once, for the address the visitor arrived on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeProduct = () => {
    setSelectedProduct(null);
    // Closing a shared product returns the address to the shop, so a reload does not
    // reopen it and the next share starts from a clean link.
    if (sharedProductIdFrom(window.location)) window.history.replaceState({}, '', '/');
  };

  // The delivery destination picks itself (rules in arrivalFor): a saved choice from an
  // earlier visit wins; a visitor from another launched country starts in that market; a
  // visitor from a country ABU has not launched in sees the coming-soon page and stays in
  // the Sierra Leone shop; otherwise the browser position picks the nearest delivery hub.
  // Outcomes are stored, so the shopper is never asked twice and a manual pick is never
  // overridden.
  const autoLocationResolvedRef = useRef(false);
  useEffect(() => {
    if (autoLocationResolvedRef.current) return;
    autoLocationResolvedRef.current = true;

    const savedId = readSavedLocationId();
    // A saved market shows at once, by the switches built into this page; the server's
    // launch list, which wins, comes with the visitor's country.
    const saved = savedDestination(savedId);
    if (saved) setCurrentLocation(saved);

    void api.getLocale().then((result) => {
      setLocale(result);
      const arrival = arrivalFor({
        savedId,
        visitorCountry: result?.country ?? null,
        launched: toLaunchedCountries(result?.launched),
        comingSoonSeen: readComingSoonSeen(),
      });
      if (arrival.languageCountry) followCountryLanguage(arrival.languageCountry);
      if (arrival.comingSoon) setComingSoonCountry(arrival.comingSoon);
      const { location } = arrival;
      if (location && location.id !== saved?.id) setCurrentLocation(location);
      // A saved market the server says has not launched (switched off since) is left.
      if (!location && saved) setCurrentLocation(SIERRA_LEONE_LOCATIONS[0]);
      if (location && arrival.isNew) {
        saveLocationId(location.id);
        showToast(t('Shopping in {0} — change it anytime from the location picker.', { '0': countryLabel(location.country ?? 'SL') }));
        return;
      }
      if (!arrival.detectArea) return;
      void detectCoordinates().then((position) => {
        if (!position) return;
        const country = countryAt(position);
        if (country) adoptLocatedCountry(country);
        const detected = nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, position);
        if (!detected) return;
        setCurrentLocation(detected);
        saveLocationId(detected.id);
        showToast(t('Delivering to {0} — change it anytime from the location picker.', { '0': detected.name.split('(')[0].trim() }));
      });
    });
  }, []);

  /** The visitor read the coming-soon page and goes on to the Sierra Leone shop. */
  const closeComingSoon = useCallback(() => {
    if (comingSoonCountry) saveComingSoonSeen(comingSoonCountry);
    setComingSoonCountry(null);
  }, [comingSoonCountry]);

  /** Opens a store's catalog from the homepage shelf or a search result. */
  const handleSelectStore = (store: VendorStore) => {
    setSelectedStoreFilter(store);
    // A shop opens on all of its items; the URL then carries any filters the shopper adds.
    setSelectedCategory('All');
    setActiveView('marketplace');
    showToast(t('Viewing storefront: {name}', { name: store.name }));
  };

  /** Clears only the storefront filters, keeping the shopper inside the store. */
  const handleClearStoreFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
    setInStockOnly(false);
    setSortBy('featured');
  };

  /** Sends a shopper from an empty storefront to the approved-store directory. */
  const handleBrowseVerifiedStores = () => {
    handleClearStoreFilters();
    setSelectedStoreFilter(null);
    setActiveView('stores');
  };

  /** Leaves a storefront for the full marketplace catalog. */
  const handleContinueShopping = () => {
    setSelectedStoreFilter(null);
  };

  /** Copies the current storefront URL, including its active filters. */
  const handleCopyStoreLink = async () => {
    if (!storefrontSharePath || typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${storefrontSharePath}`);
      showToast(t('Storefront link copied'));
    } catch {
      showToast(t('Could not copy the storefront link'));
    }
  };

  /**
   * Applies a marketplace experience. Buying keeps the product catalog, services opens the
   * artisan directory, and selling reveals the store/listing tools. Clearing the store and
   * search state keeps the destination view from inheriting a stale filter.
   */
  /** Dismissed without choosing: browse as a shopper, and stay on the current page. */
  const handleSkipIntent = useCallback(() => {
    setIntent('buyer');
    setIsIntentChooserOpen(false);
    try {
      window.localStorage.setItem(VISITOR_INTENT_KEY, 'buyer');
    } catch {
      // Storage can be blocked; browsing still works for this visit.
    }
  }, []);

  const handleChooseIntent = (next: VisitorIntent) => {
    setIntent(next);
    setIsIntentChooserOpen(false);
    try {
      window.localStorage.setItem(VISITOR_INTENT_KEY, next);
    } catch {
      // Storage can be blocked; the choice still applies for this visit.
    }
    setSelectedStoreFilter(null);
    setSearchQuery('');
    setSelectedCategory('All');
    setActiveView(next === 'service' ? 'services' : 'marketplace');
    showToast(
      next === 'seller'
        ? t('Selling experience: open your store, listings and services')
        : next === 'service'
          ? t('Service experience: find and book certified artisans')
          : t('Buying experience: browse verified products'),
    );
  };

  // A live store with nothing on sale. The dashboard's own count is fresher than the public
  // store list, which is cached for a short while after a product is saved.
  const [ownStoreOnSale, setOwnStoreOnSale] = useState<number | null>(null);
  const [startAddingProduct, setStartAddingProduct] = useState(false);
  const [emptyStoreBannerHidden, setEmptyStoreBannerHidden] = useState(false);
  const storeIsEmpty = Boolean(userStore) && (ownStoreOnSale ?? userStore?.productCount ?? 1) === 0;

  /** Opens the seller tools from any page: switches to Selling, and signs in first when needed. */
  const openSellerTools = (tab: 'single_product' | 'dashboard') => {
    if (intent !== 'seller') handleChooseIntent('seller');
    setMerchantHubTab(tab);
    if (!activeUser) {
      setPendingMerchantHub(true);
      handleOpenAuth('login');
      return;
    }
    setIsMerchantHubOpen(true);
  };

  /** Opens the store dashboard on a new product form, from a reminder or the banner. */
  const openAddProduct = () => {
    setStartAddingProduct(true);
    openSellerTools('dashboard');
  };

  // The empty-store reminder email links here with ?add-product=1.
  const [wantsAddProduct, setWantsAddProduct] = useState(
    () => new URLSearchParams(window.location.search).get(ADD_PRODUCT_PARAM) === '1',
  );
  useEffect(() => {
    if (!wantsAddProduct || !clerkLoaded) return;
    setWantsAddProduct(false);
    const url = new URL(window.location.href);
    url.searchParams.delete(ADD_PRODUCT_PARAM);
    window.history.replaceState({}, '', url);
    openAddProduct();
    // Runs once for the address the owner arrived on, after sign-in state is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsAddProduct, clerkLoaded]);

  /** Seller tools stay hidden outside the Selling experience, so guide the visitor there. */
  const handleSellerOnlyHint = () => {
    showToast(t('Switch to the Selling experience to open the seller hub'));
  };

  // Categories list
  const categories: Category[] = [
    'All',
    'Groceries & Non-Perishables',
    'Home & Office Furniture',
    'Appliances & Utensils',
    'Beauty, Perfumes & Hygiene',
    'Baby & Kids Toys',
    'Fashion & Footwear',
    'Sports Gears & Jerseys',
    'Power Tools & Safety Gear',
    'Vehicles & E-Bikes',
    'Books, Art & Stationery',
    'Solar & Power',
    'Phones & Tablets',
    'Electronics & Audio',
    'Home & Living',
    'Others',
  ];

  // Product counts per category
  const productCounts = useMemo(() => {
    const counts: Record<Category, number> = {
      'All': marketProducts.length,
      'Groceries & Non-Perishables': 0,
      'Home & Office Furniture': 0,
      'Appliances & Utensils': 0,
      'Beauty, Perfumes & Hygiene': 0,
      'Baby & Kids Toys': 0,
      'Fashion & Footwear': 0,
      'Sports Gears & Jerseys': 0,
      'Power Tools & Safety Gear': 0,
      'Vehicles & E-Bikes': 0,
      'Books, Art & Stationery': 0,
      'Solar & Power': 0,
      'Phones & Tablets': 0,
      'Electronics & Audio': 0,
      'Home & Living': 0,
      'Blue Collar Services': marketServices.length,
      'Others': 0,
    };
    marketProducts.forEach((p) => {
      if (counts[p.category] !== undefined) {
        counts[p.category] += 1;
      }
    });
    return counts;
  }, [marketProducts, marketServices]);

  // Approved merchant shopfronts, newest decision first, lead the homepage shelf so a
  // merchant who was just approved is visible without a manual search.
  const homeStores = useMemo(() => {
    const approvedAt = (store: VendorStore) => {
      const time = store.createdAt ? Date.parse(store.createdAt) : NaN;
      return Number.isNaN(time) ? 0 : time;
    };
    return [...marketStores].sort((a, b) => approvedAt(b) - approvedAt(a));
  }, [marketStores]);

  // Every live listing belongs on the homepage. Products in a category without its own
  // section ("Others" or an older label) are collected here so they cannot go missing.
  const moreProducts = useMemo(
    () => marketProducts.filter((p) => !HOMEPAGE_SECTION_CATEGORIES.includes(p.category)),
    [marketProducts],
  );

  const fashionProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Fashion & Footwear'), [marketProducts]);
  const solarProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Solar & Power'), [marketProducts]);
  const phoneProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Phones & Tablets'), [marketProducts]);
  const homeProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Home & Living'), [marketProducts]);
  const techProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Electronics & Audio'), [marketProducts]);
  const groceryProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Groceries & Non-Perishables'), [marketProducts]);
  const furnitureProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Home & Office Furniture'), [marketProducts]);
  const applianceProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Appliances & Utensils'), [marketProducts]);
  const beautyProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Beauty, Perfumes & Hygiene'), [marketProducts]);
  const babyProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Baby & Kids Toys'), [marketProducts]);
  const sportsProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Sports Gears & Jerseys'), [marketProducts]);
  const toolsProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Power Tools & Safety Gear'), [marketProducts]);
  const vehicleProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Vehicles & E-Bikes'), [marketProducts]);
  const booksArtProducts = useMemo(() => marketProducts.filter((p) => p.category === 'Books, Art & Stationery'), [marketProducts]);

  const handleLogout = () => {
    void forgetThisPhone((token) => api.forgetPushDevice(token));
    void signOut();
    setCurrentUser(null);
    setIsAdmin(false);
    // The note belongs to the outgoing account and must not linger for the next visitor.
    setUserStoreNote(null);
    showToast(t('Signed out of account session'));
  };

  /** Opens the privacy policy or the delete-account page at its own address, from the top. */
  const openInfoPage = (view: 'privacy' | 'delete-account') => {
    setActiveView(view);
    if (typeof window === 'undefined') return;
    const target = VIEW_PATHS[view];
    if (window.location.pathname !== target) window.history.pushState({}, '', target);
    window.scrollTo({ top: 0 });
  };

  const handleAccountDeleted = () => {
    setIsWhatsAppAuthOpen(false);
    setAuthStartsWithDelete(false);
    // The session ended with the account; signing out only clears what this device still holds.
    void forgetThisPhone((token) => api.forgetPushDevice(token));
    void signOut().catch(() => undefined);
    setCurrentUser(null);
    setIsAdmin(false);
    setUserStoreNote(null);
    showToast(t('Your account has been deleted'));
  };

  // Back from signing in on the way to deleting the account: carry on where they were.
  useEffect(() => {
    if (!activeUser || !forgetDeleteAfterSignIn()) return;
    setAuthStartsWithDelete(true);
    setIsWhatsAppAuthOpen(true);
  }, [activeUser]);

  // Cart Handlers
  /**
   * One country per basket: an order is delivered inside its sellers' country and paid
   * in its currency, so items from two countries cannot share a checkout.
   */
  const fitsCartCountry = (product: Product): boolean => {
    const basketCountry = cartItems.length ? listingCountry(cartItems[0].product) : null;
    const itemCountry = listingCountry(product);
    if (!basketCountry || basketCountry === itemCountry) return true;
    showToast(
      t('Your basket has items from {0}. Orders are delivered inside one country, so check out or empty it before adding items from {1}.', { '0': countryLabel(basketCountry), '1': countryLabel(itemCountry) }),
    );
    return false;
  };

  /** False, with a word to the shopper, when they already have every one the seller has. */
  const fitsStock = (product: Product): boolean => {
    if (roomInCart(cartItems, product) > 0) return true;
    showToast(isSoldOut(product) ? t('Sold out') : t('Your cart has all {count} of these.', { count: product.stockCount }));
    return false;
  };

  const handleAddToCart = (
    product: Product,
    quantity: number = 1,
    e?: React.MouseEvent,
    variant?: string,
  ): boolean => {
    if (e) e.stopPropagation();
    // A clothing listing cannot be ordered in an unspecified size: open the product
    // page so the shopper picks one instead of dropping a size-less line in the cart.
    const options = getProductOptions(product);
    if (options && !variant) {
      setSelectedProduct(product);
      showToast(t('Choose a {0} before adding to cart', { '0': t(options.label).toLowerCase() }));
      return false;
    }
    if (!fitsCartCountry(product) || !fitsStock(product)) return false;
    addLine(product, quantity, variant);
    showToast(
      t('Added "{0}..."{1} to cart', { '0': product.title.slice(0, 24), '1': variant ? ` (${variant})` : '' }),
    );
    return true;
  };

  const handleFastBuy = (
    product: Product,
    quantity: number,
    variant?: string,
  ) => {
    const options = getProductOptions(product);
    if (options && !variant) {
      setSelectedProduct(product);
      showToast(t('Choose a {0} before ordering', { '0': t(options.label).toLowerCase() }));
      return;
    }
    if (!fitsCartCountry(product)) return;
    // Instant checkout tops up the cart instead of replacing it, so anything the shopper
    // added earlier is still in the order they are about to place. The last one can already be
    // in there, and then there is nothing to add.
    addLine(product, quantity, variant);
    setIsCheckoutOpen(true);
  };

  // Wishlist Handlers
  const isWishlisted = (product: Product) => {
    return wishlist.some((p) => p.id === product.id);
  };

  const handleToggleWishlist = (product: Product, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isWishlisted(product)) {
      setWishlist((prev) => prev.filter((p) => p.id !== product.id));
      showToast(t('Removed from wishlist'));
    } else {
      setWishlist((prev) => [...prev, product]);
      showToast(t('Saved to wishlist'));
    }
  };

  const handleRemoveFromWishlist = (product: Product) => {
    setWishlist((prev) => prev.filter((p) => p.id !== product.id));
  };

  // Order Placement Success
  const handleOrderSuccess = (newOrder: Order) => {
    setOrders((prev) => [newOrder, ...prev]);
    // Paid after waiting: only what that order was for leaves the basket.
    const unpaid = loadUnpaidCheckout(activeUser?.id);
    if (unpaid?.order.id === newOrder.id) {
      removeOrdered(unpaid.lines);
      forgetUnpaidCheckout();
    } else if (!settledOrders.current.has(newOrder.id)) {
      clearCart();
    }
    setIsCheckoutOpen(false);
    setConfirmedOrder(newOrder);
    // Pull the receipt notification now rather than at the next quiet poll, so the inbox
    // and the first milestone popup are immediate.
    void buyerOrders.refresh();
    void notifications.refresh();
  };

  /** Saved, with its online payment still open: the basket stays until the money arrives. */
  const handleOrderPlaced = (order: Order) => {
    if (activeUser) rememberUnpaidCheckout(activeUser.id, order, cartItems);
    void buyerOrders.refresh();
  };

  // The payment can also arrive while the checkout is closed: on Anbarr Pay's page, or in the
  // tracker. The basket is emptied then, and kept if the order was called off instead.
  const settledOrders = useRef(new Set<string>());
  useEffect(() => {
    const unpaid = loadUnpaidCheckout(activeUser?.id);
    const order = unpaid && buyerOrders.orders.find((candidate) => candidate.id === unpaid.order.id);
    if (!unpaid || !order) return;
    const outcome = checkoutOutcome(order);
    if (outcome === 'waiting') return;
    if (outcome === 'settled') {
      settledOrders.current.add(order.id);
      removeOrdered(unpaid.lines);
    }
    forgetUnpaidCheckout();
  }, [buyerOrders.orders, activeUser?.id, removeOrdered]);

  // An /order/<id> address opens that order's tracker. Anbarr Pay sends the buyer back to
  // one, whether they paid or changed their mind.
  const [linkedOrderId, setLinkedOrderId] = useState(() =>
    typeof window === 'undefined' ? null : orderIdFromPath(window.location.pathname),
  );
  const activeUserId = activeUser?.id;

  // The bookings window: null while closed, otherwise the booking to show first ('' for none).
  // Emails and notifications about a job link here with ?booking=<id>.
  const [bookingsAt, setBookingsAt] = useState<string | null>(null);
  const [wantsBookings, setWantsBookings] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('booking'),
  );
  useEffect(() => {
    newsIsOnScreen.current = { order: confirmedOrder !== null || isOrderTrackingOpen, booking: bookingsAt !== null };
  }, [confirmedOrder, isOrderTrackingOpen, bookingsAt]);
  /** Asks for a sign-in first when needed, then opens the bookings. */
  const openBookings = (bookingId = '') => {
    if (activeUser) return setBookingsAt(bookingId);
    setWantsBookings(bookingId);
    handleOpenAuthModal('signin');
  };
  useEffect(() => {
    if (wantsBookings === null || !clerkLoaded) return;
    if (!activeUserId) {
      // Asked once; closing the sign-in box must not bring it straight back.
      if (!askedToSignIn.current) handleOpenAuthModal('signin');
      askedToSignIn.current = true;
      return;
    }
    setWantsBookings(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('booking');
    window.history.replaceState({}, '', url);
    setBookingsAt(wantsBookings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsBookings, clerkLoaded, activeUserId]);

  const trackOrder = (order: Order) => {
    setTrackingOrder(order);
    setIsOrderTrackingOpen(true);
  };

  /** Opens what a notification is about; false when it is only news, with nothing to show. */
  const openNotification = (notification: AppNotification): boolean => {
    const about = notification.entity_id;
    if (isSaleNotification(notification)) openInbox();
    else if (isEmptyStoreReminder(notification)) openAddProduct();
    else if (isBookingNotification(notification) && about) setBookingsAt(about);
    else if (notification.entity_type === 'order' && about) {
      const order = allOrders.find((candidate) => candidate.id === about);
      if (order) trackOrder(order);
      else setLinkedOrderId(about);
    } else return false;
    setIsNotificationInboxOpen(false);
    return true;
  };

  useEffect(() => {
    if (!linkedOrderId || !clerkLoaded) return;
    if (!activeUserId) {
      handleOpenAuthModal('signin');
      return;
    }
    // The order behind a job: paying for one also comes back to /order/<id>.
    if (linkedOrderId.startsWith('job-')) {
      setLinkedOrderId(null);
      window.history.replaceState({}, '', '/');
      setBookingsAt(linkedOrderId);
      return;
    }
    let live = true;
    void api.getOrders().then((mine) => {
      if (!live) return;
      setLinkedOrderId(null);
      window.history.replaceState({}, '', '/');
      const order = mine.find((candidate) => candidate.id === linkedOrderId);
      if (!order) {
        showToast(t('We could not open that order just now. Look for it under your orders.'));
        return;
      }
      trackOrder(order);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedOrderId, clerkLoaded, activeUserId]);

  /** Shows a changed or removed listing at once, ahead of the next read of the catalog. */
  const handleListingChanged = (id: string, patch: ListingPatch | null) => {
    const apply = <T extends { id: string }>(list: T[]): T[] =>
      patch ? list.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)) : list.filter((entry) => entry.id !== id);
    setProducts(apply);
    setServices(apply);
  };

  return (
    <MarketProvider value={market}>
    <div className="min-h-svh bg-[#FAF9F6] dark:bg-[#091118] text-[#1A242D] dark:text-[#F1F5F9] flex flex-col font-sans antialiased relative transition-colors duration-200 w-full max-w-full overflow-x-hidden pb-16 md:pb-0">
      {/* First focusable element on the page: jumps keyboard visitors past the
          header and its controls and into the content. */}
      <a href="#main-content" className="skip-link">{t('Skip to main content')}</a>

      {/* 1. Header with ABU Logo and 3-Track Mode navigation */}
      <Header
        currentLocation={currentLocation}
        onOpenLocationPicker={() => setIsLocationPickerOpen(true)}
        onOpenAuth={handleOpenAuthModal}
        cartCount={totalCartCount}
        wishlistCount={wishlist.length}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenWishlist={() => setIsWishlistOpen(true)}
        onOpenMerchantHub={handleOpenMerchantHub}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
        onOpenBookings={() => openBookings()}
        searchQuery={searchQuery}
        onSearchChange={handleHeaderSearch}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
        activeView={activeView}
        onSelectView={setActiveView}
        currentUser={activeUser}
        isShopApproved={isShopApproved}
        themePreference={themePreference}
        intent={intent}
        onSelectIntent={handleChooseIntent}
        onChangeTheme={handleChangeTheme}
        onOpenCMS={isAdmin ? handleOpenCMS : undefined}
        isAdmin={isAdmin}
        isAuthLoading={!clerkLoaded}
        notifications={
          activeUser
            ? {
                unreadCount: notifications.unreadCount,
                items: notifications.items,
                isLoading: notifications.isLoading,
                onOpenAll: () => setIsNotificationInboxOpen(true),
                onMarkAllRead: notifications.markAllRead,
                onRead: notifications.markRead,
                onOpen: openNotification,
              }
            : undefined
        }
      />

      {/* Admins need to know when the API cannot verify sessions; the banner also uses
          Clerk public metadata so the warning survives a failed profile load. */}
      <AuthHealthBanner isAdmin={isAdmin || user?.publicMetadata?.role === 'admin'} />

      {/* Primary Semantic H1 for SEO Ranking (#1 for ABU, abu, Marketplace) */}
      <h1 className="sr-only">{t('ABU Marketplace: buy, sell and hire in Sierra Leone')}</h1>

      {/* Everything below the header is the page's main landmark. */}
      <main id="main-content" tabIndex={-1} className="flex-1 scroll-mt-20">
      {/* Chosen experience bar: visible on every view so shoppers can switch easily. */}
      {/* On phones the switch lives in the header menu instead. */}
      {intent && (
        <div className="max-sm:hidden">
          <IntentSwitcher intent={intent} onSelect={handleChooseIntent} />
        </div>
      )}

      {activeUser && newSalesCount > 0 && (
        <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-3">
          <button
            type="button"
            onClick={openInbox}
            className="flex min-h-12 w-full items-center gap-2.5 rounded-lg bg-[#00875A] px-3.5 py-2.5 text-left text-white transition-colors hover:bg-[#00704A] cursor-pointer"
          >
            <ShoppingBag className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-sm font-bold">
              {newSalesCount === 1 ? t('You have a new order to pack') : t('You have {newSalesCount} new orders to pack', { newSalesCount })}
            </span>
            <span className="shrink-0 text-xs font-bold underline">{t('Open inbox')}</span>
          </button>
        </div>
      )}

      {activeUser && userStore && storeIsEmpty && newSalesCount === 0 && !emptyStoreBannerHidden && (
        <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-3">
          <div className="flex min-h-12 w-full items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-50">
            <PackagePlus className="h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-bold">{userStore.name}{' '}{t('has nothing for sale yet.')}</span>{' '}
              {t('Buyers cannot order until you add a product.')}
            </p>
            <button
              type="button"
              onClick={openAddProduct}
              className="shrink-0 rounded bg-[#0B3B60] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#002541] dark:bg-[#00875A] cursor-pointer"
            >
              {t('Add a product')}
            </button>
            <button
              type="button"
              onClick={() => setEmptyStoreBannerHidden(true)}
              aria-label={t('Hide this reminder')}
              className="shrink-0 rounded p-1 text-amber-900 hover:bg-amber-100 dark:text-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* VIEW: BLUE-COLLAR SERVICES */}
      {activeView === 'services' && (
        <DeferredView>
        <BlueCollarServicesView
          services={marketServices}
          onBookService={(srv) => setSelectedServiceToBook(srv)}
          onOpenRegisterModal={() => handleOpenMerchantHub('service')}
          onOpenBookings={() => openBookings()}
          showRegisterCta={intent === 'seller'}
          initialQuery={servicesSearchSeed}
          key={servicesSearchSeed}
        />
        </DeferredView>
      )}

      {/* VIEW: STORES DIRECTORY */}
      {activeView === 'stores' && (
        <DeferredView>
        <StoresDirectoryView
          // Stores with something to buy first; the newest-first order holds within each group.
          stores={[...marketStores].sort(
            (a, b) => Number((b.productCount ?? 0) > 0) - Number((a.productCount ?? 0) > 0),
          )}
          onSelectStore={handleSelectStore}
          onOpenCreateStore={() => handleOpenMerchantHub('store')}
          showCreateStoreCta={intent === 'seller'}
          isLoading={isStoresLoading}
        />
        </DeferredView>
      )}

      {/* VIEW: PROPERTY, LAND & VEHICLES */}
      {activeView === 'property' && (
        <DeferredView>
          <PropertyVehiclesView onOpenCredits={() => setActiveView('credits')} onSellVehicle={() => openSellerTools('single_product')} />
        </DeferredView>
      )}

      {/* VIEW: PHOTOGRAPHY CREDITS (licences behind openly licensed listing photos) */}
      {activeView === 'credits' && <DeferredView><PhotographyCreditsView onBack={() => setActiveView('property')} /></DeferredView>}

      {/* VIEW: PRIVACY POLICY AND ACCOUNT DELETION (the pages the app store listings link to) */}
      {activeView === 'privacy' && (
        <DeferredView><PrivacyPolicyView onOpenDeleteAccount={() => openInfoPage('delete-account')} /></DeferredView>
      )}
      {activeView === 'delete-account' && (
        <DeferredView>
          <DeleteAccountInfoView
            isSignedIn={Boolean(activeUser)}
            onDeleteAccount={handleOpenDeleteAccount}
            onOpenPrivacy={() => openInfoPage('privacy')}
          />
        </DeferredView>
      )}

      {/* VIEW: MARKETPLACE PRODUCTS (CLEAN, MINIMALIST SHOP-BY-CATEGORY LAYOUT) */}
      {activeView === 'marketplace' && (
        <>
          {/* Seller shortcuts are part of the Selling experience only: a visitor shopping
              or hiring services never sees "Create Store" or listing tools. */}
          {intent === 'seller' && !activeUser && (
            <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-3">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#00875A]/35 bg-[#EEFCF4] px-3 py-2 shadow-2xs dark:border-[#00875A]/50 dark:bg-[#112A1E]">
                <p className="mr-auto min-w-0 text-[11px] font-semibold text-[#00704A] dark:text-[#8df7c1]">
                  {t('Selling on ABU: open a verified store, list products or offer artisan services.')}
                </p>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('store')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#00875A] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#00704A] cursor-pointer"
                >
                  <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('Start selling')}
                </button>
              </div>
            </div>
          )}
          {activeUser && intent === 'seller' && (
            <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E3E9EF] bg-white px-3.5 py-2.5 shadow-[var(--shadow-card)] dark:border-[#1C2C3A] dark:bg-[#0F1B26]">
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub(isShopApproved ? 'dashboard' : 'store')}
                  className="ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#00875A] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#00704A] cursor-pointer"
                >
                  <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {isShopApproved ? t('My Store') : t('Create Store')}
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('single_product')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#00875A]/45 px-3 text-[11px] font-bold text-[#00704A] transition-colors hover:bg-[#00875A]/10 dark:text-[#8df7c1] cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('List Product')}
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('service')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#00875A]/45 px-3 text-[11px] font-bold text-[#00704A] transition-colors hover:bg-[#00875A]/10 dark:text-[#8df7c1] cursor-pointer"
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('Offer Service')}
                </button>
                {userStore && userStoreNote && (
                  <p className="w-full min-w-0 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <span className="font-bold">{t('Note from the review team:')}</span>{' '}
                    <span className="break-words">{userStoreNote}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* A warm, time-aware hello for whoever is browsing the home page. */}
          {/* Phones skip it so products come first. */}
          {isSectionedHome && (
            <div className="max-sm:hidden">
              <WelcomeGreeting name={activeUser?.name} />
            </div>
          )}

          {/* "Shop by Category" Only - Clean, Distraction-Free Navigation */}
          <CategoryIconRow
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            activeView={activeView}
            onSelectView={setActiveView}
          />

          {/* Storefront banner + controls: search, category, sort and stock filters all
              operate on this store's own catalog. */}
          {selectedStoreFilter && (
            <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-2">
              <div className="bg-white dark:bg-[#0F1B26] border border-[#E3E9EF] dark:border-[#1C2C3A] rounded-xl shadow-[var(--shadow-card)] p-3.5">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 overflow-hidden rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-[#F8F9FA] dark:bg-[#0E1720]">
                    <img
                      src={sizedImage(selectedStoreFilter.logo, 128)}
                      width={48}
                      height={48}
                      alt={selectedStoreFilter.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src =
                          'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect fill="%230b3b60" width="100" height="100"/><text fill="%23ffffff" font-family="sans-serif" font-size="28" font-weight="bold" x="50%" y="60%" text-anchor="middle">ABU</text></svg>';
                      }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Building2 className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8] shrink-0" aria-hidden="true" />
                      <span className="font-bold text-xs sm:text-sm text-[#0B3B60] dark:text-[#38BDF8] truncate">
                        {selectedStoreFilter.name}
                      </span>
                      {selectedStoreFilter.isVerified && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00875A] shrink-0" aria-label={t('Verified store')} />
                      )}
                    </div>
                    <p className="text-[11px] text-[#5B6874] dark:text-slate-400 truncate">
                      {[selectedStoreFilter.tagline, selectedStoreFilter.locationHub].filter(Boolean).join(' · ')}
                    </p>
                    <p className="flex items-center gap-1 text-[10px] text-[#5B6874] dark:text-slate-400">
                      {selectedStoreFilter.reviewsCount > 0 ? (
                        <>
                          <Star className="w-3 h-3 fill-[#d97706] text-[#d97706]" aria-hidden="true" />
                          <span className="font-semibold text-[#d97706]">
                            {selectedStoreFilter.rating.toFixed(2)}
                          </span>
                          <span>
                            {selectedStoreFilter.reviewsCount === 1
                              ? t('from {count} buyer rating', { count: selectedStoreFilter.reviewsCount })
                              : t('from {count} buyer ratings', { count: selectedStoreFilter.reviewsCount })}
                          </span>
                        </>
                      ) : (
                        <span>{t('No buyer ratings yet')}</span>
                      )}
                    </p>
                    <p className="text-[10px] text-[#5B6874] dark:text-slate-400">
                      {t('Showing {shown} of {total} items in this storefront', { shown: filteredProducts.length, total: storefrontItems.length })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyStoreLink}
                    title={t('Copy a shareable link to this storefront and its filters')}
                    aria-label={t('Copy storefront link')}
                    className="bg-[#F4F6F8] dark:bg-[#1E2E3D] hover:bg-slate-200 dark:hover:bg-[#2A3E50] text-[#0B3B60] dark:text-[#38BDF8] h-7 w-7 rounded flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setSelectedStoreFilter(null)}
                    className="bg-[#F4F6F8] dark:bg-[#1E2E3D] hover:bg-slate-200 dark:hover:bg-[#2A3E50] text-[#1A242D] dark:text-slate-200 px-2.5 py-1 rounded font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('Show All Products')}</span>
                    <span className="sm:hidden">{t('All')}</span>
                  </button>
                </div>

                <div className="mt-2.5 pt-2.5 border-t border-[#E7ECF0] dark:border-[#1E2E3D] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <div className="relative flex items-center">
                    <Search className="w-3.5 h-3.5 text-[#71787f] absolute left-2.5 pointer-events-none" aria-hidden="true" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('Search in {name}...', { name: selectedStoreFilter.name })}
                      aria-label={t('Search in {name}', { name: selectedStoreFilter.name })}
                      className="w-full h-8 pl-8 pr-7 bg-[#F4F6F8] dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#71787f] text-xs rounded border border-transparent focus:border-[#0B3B60] dark:focus:border-[#38BDF8] focus:bg-white dark:focus:bg-[#111D27]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                        aria-label={t('Clear store search')}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value as Category)}
                    aria-label={t('Filter by category')}
                    className="h-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] px-2 text-xs font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
                  >
                    <option value="All">{t('All categories (')}{storefrontItems.length})</option>
                    {storefrontCategories.map((cat) => {
                      const count = storefrontItems.filter((p) => p.category === cat).length;
                      return (
                        <option key={cat} value={cat}>
                          {t(cat)} ({count})
                        </option>
                      );
                    })}
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    aria-label={t('Sort store items')}
                    className="h-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] px-2 text-xs font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
                  >
                    <option value="featured">{t('Sort: Featured')}</option>
                    <option value="price-asc">{t('Price: Low to High')}</option>
                    <option value="price-desc">{t('Price: High to Low')}</option>
                    <option value="rating">{t('Top Rated')}</option>
                    <option value="sold">{t('Best Selling')}</option>
                  </select>

                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inStockOnly}
                        onChange={(e) => setInStockOnly(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#00875A] cursor-pointer"
                      />
                      {t('In stock only')}
                    </label>
                    {(searchQuery || selectedCategory !== 'All' || inStockOnly || sortBy !== 'featured') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedCategory('All');
                          setInStockOnly(false);
                          setSortBy('featured');
                        }}
                        className="text-[11px] font-semibold text-[#0B3B60] dark:text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        {t('Clear filters')}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* What buyers who received this store's goods said about it. */}
              <StoreReviewsFeed store={selectedStoreFilter} />
            </div>
          )}

          {/* Sectioned Feed matching Screenshot */}
          {isSectionedHome ? (
            isProductsLoading ? (
              <MarketplaceCatalogSkeleton />
            ) : marketProducts.length === 0 ? (
              <>
                <MarketplaceEmptyState
                  onStartSelling={() => handleOpenMerchantHub('store')}
                  onBrowseStores={handleBrowseVerifiedStores}
                  onBrowseServices={() => setActiveView('services')}
                  storesLoading={isStoresLoading}
                />
                {/* An approved store is worth showing even before it lists its first
                    product, so the directory is not hidden behind the catalog empty state. */}
                {homeStores.length > 0 && (
                  <div className="mx-auto w-full max-w-[1440px] px-3 pb-8 sm:px-6">
                    <StoreSpotlight
                      stores={homeStores}
                      title={t('Verified Stores & Showrooms')}
                      subtitle={t('Newly approved merchants appear first')}
                      onSelectStore={handleSelectStore}
                      onViewAll={() => setActiveView('stores')}
                    />
                  </div>
                )}
              </>
            ) : (
            <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 py-5 space-y-8 sm:space-y-10 overflow-hidden">
              {/* SECTION 1: Top Picks */}
              <section className="w-full">
                <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                  <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight min-w-0 truncate">
                    {t('Latest on ABU')}
                  </h2>
                  <button
                    onClick={() => setSortBy('featured')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {t('View All')}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                  {marketProducts.slice(0, 6).map((prod, idx) => (
                    <ProductCard
                      key={prod.id}
                      product={prod}
                      priority={idx < 4}
                      onSelect={(p) => setSelectedProduct(p)}
                      onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                      isWishlisted={isWishlisted(prod)}
                      onToggleWishlist={handleToggleWishlist}
                    />
                  ))}
                </div>
              </section>

              {/* SECTION: Verified Storefronts (newly approved merchants lead). A store
                  with nothing to buy yet stays in the store directory, not on the home page. */}
              <StoreSpotlight
                stores={homeStores.filter((store) => (store.productCount ?? 0) > 0)}
                title={t('Verified Stores & Showrooms')}
                subtitle={t('Newly approved merchants appear first')}
                onSelectStore={handleSelectStore}
                onViewAll={() => setActiveView('stores')}
              />

              {/* SECTION 2: Fashion & Footwear (West African Couture & Leather) */}
              {fashionProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Sparkles className="w-4 h-4 text-[#D84315] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Fashion & Footwear Spotlight')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Fashion & Footwear')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{fashionProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {fashionProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION 3: Solar & Power Backup */}
              {solarProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Sun className="w-4 h-4 text-[#FF6600] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Solar & Power Backup Systems')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Solar & Power')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{solarProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {solarProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION 4: Phones & Technology */}
              {phoneProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Smartphone className="w-4 h-4 text-[#00875A] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Phones & Mobile Tech')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Phones & Tablets')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{phoneProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {phoneProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION 5: Audio & Gear */}
              {techProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Headphones className="w-4 h-4 text-[#7A1CAC] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Electronics & Audio Gear')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Electronics & Audio')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{techProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {techProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION 6: Home & Kitchen Living */}
              {homeProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <UtensilsCrossed className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Home & Kitchen Living')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Home & Living')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{homeProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {homeProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Groceries & Non-Perishable Foods */}
              {groceryProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <ShoppingBag className="w-4 h-4 text-[#059669] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Groceries, Pantry Foods & Beverages')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Groceries & Non-Perishables')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{groceryProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {groceryProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Appliances, Kitchen Utensils & Cleaning */}
              {applianceProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <UtensilsCrossed className="w-4 h-4 text-[#EA580C] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Kitchen Utensils, Cookware & Home Appliances')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Appliances & Utensils')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{applianceProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {applianceProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Home & Office Furniture */}
              {furnitureProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Armchair className="w-4 h-4 text-[#B6501E] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Home & Office Furniture (Lumbar Chairs & Desks)')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Home & Office Furniture')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{furnitureProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {furnitureProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Vehicles & E-Mobility */}
              {vehicleProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Bike className="w-4 h-4 text-[#0D9488] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Vehicles, E-Bikes & Electric Scooters')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Vehicles & E-Bikes')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{vehicleProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {vehicleProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Power Tools & Construction Safety */}
              {toolsProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Hammer className="w-4 h-4 text-[#E11D48] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Power Tools & Certified Safety Gear (Boots & Vests)')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Power Tools & Safety Gear')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{toolsProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {toolsProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Sports Gears & Jerseys */}
              {sportsProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Trophy className="w-4 h-4 text-[#10B981] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Sports Gears & Official Leone Stars Match Jerseys')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Sports Gears & Jerseys')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{sportsProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {sportsProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Books, Art & Stationery */}
              {booksArtProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <BookOpen className="w-4 h-4 text-[#4F46E5] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Books, Sierra Leone Fine Art & Stationery Supplies')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Books, Art & Stationery')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{booksArtProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {booksArtProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Beauty, Perfumes & Personal Hygiene */}
              {beautyProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Sparkles className="w-4 h-4 text-[#EC4899] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Skincare, Arabian Oud Perfumes & Hygiene')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Beauty, Perfumes & Hygiene')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{beautyProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {beautyProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: Baby Care & STEM Kids Toys */}
              {babyProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <Baby className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('Baby Essentials & Educational Kids Toys')}
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Baby & Kids Toys')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {t('View All (')}{babyProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {babyProducts.slice(0, 6).map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION: live listings outside the standard categories */}
              {moreProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <ShoppingBag className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        {t('More From The Marketplace')}
                      </h2>
                    </div>
                    <span className="text-xs font-semibold text-[#5B6874] dark:text-slate-400 shrink-0 whitespace-nowrap">
                      {moreProducts.length} {moreProducts.length === 1 ? 'listing' : 'listings'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4 w-full">
                    {moreProducts.map((prod) => (
                      <ProductCard
                        key={prod.id}
                        product={prod}
                        onSelect={(p) => setSelectedProduct(p)}
                        onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                        isWishlisted={isWishlisted(prod)}
                        onToggleWishlist={handleToggleWishlist}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION 7: Certified Blue-Collar Technicians Strip */}
              {marketServices.length > 0 && (
              <section className="bg-white dark:bg-[#0F1B26] rounded-xl border border-[#E3E9EF] dark:border-[#1C2C3A] p-4 sm:p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-center justify-between mb-3 gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <Wrench className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8] shrink-0" />
                    <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                      {t('Blue-Collar Artisans On Call')}
                    </h2>
                  </div>
                  <button
                    onClick={() => setActiveView('services')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <span>{t('View All Artisans')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {marketServices.slice(0, 3).map((srv) => (
                    <div
                      key={srv.id}
                      className="p-3 rounded border border-[#E7ECF0] dark:border-[#1E2E3D] bg-[#FAF9F6] dark:bg-[#0E1720] flex items-center justify-between gap-3 hover:border-[#0B3B60] dark:hover:border-[#38BDF8] transition-colors"
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-[#0B3B60] dark:text-[#38BDF8] bg-white dark:bg-[#15222E] px-1.5 py-0.5 rounded border border-[#E7ECF0] dark:border-[#223547]">
                          {srv.tradeCategory}
                        </span>
                        <h3 className="font-bold text-xs text-[#1A242D] dark:text-[#F1F5F9] mt-1 truncate">
                          {srv.providerName}
                        </h3>
                        <div className="text-[11px] text-[#5B6874] dark:text-slate-400">
                          {t('Consultation:')}{' '}<strong className="text-[#0B3B60] dark:text-[#38BDF8]">{formatMoney(srv.calloutFeeSLE, listingCurrency(srv))}</strong> · {srv.locationHub}
                        </div>
                      </div>

                      <button
                        onClick={() => setSelectedServiceToBook(srv)}
                        className="px-2.5 py-1.5 bg-[#0B3B60] hover:bg-[#002541] dark:bg-[#00875A] dark:hover:bg-[#00704A] text-white rounded text-xs font-bold shrink-0 transition-colors cursor-pointer"
                      >
                        {t('Book')}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
              )}
            </div>
            )
          ) : (
            /* Filtered Catalog Grid */
            <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 py-3">
              {/* Stores matching the search, shown without needing a listed product */}
              {!selectedStoreFilter && searchQuery.trim() && matchingStores.length > 0 && (
                <div className="mb-4">
                  <StoreSpotlight
                    stores={matchingStores}
                    title={t('Stores matching “{0}”', { '0': searchQuery.trim() })}
                    subtitle={t('Browse a merchant’s storefront directly')}
                    onSelectStore={handleSelectStore}
                    onViewAll={() => setActiveView('stores')}
                  />
                </div>
              )}

              {/* Technicians matching the search: the header bar searches services too */}
              {!selectedStoreFilter && searchQuery.trim() && matchingServices.length > 0 && (
                <section
                  aria-label={t('Services matching {0}', { '0': searchQuery.trim() })}
                  className="mb-4 rounded-2xl border border-[#E3E9EF] dark:border-[#1C2C3A] bg-white dark:bg-[#0F1B26] p-3 sm:p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-sm font-bold text-[#12202C] dark:text-[#F1F5F9] flex items-center gap-1.5">
                      <Wrench className="w-4 h-4 text-[#00875A]" aria-hidden="true" />
                      {t('Services matching “{query}”', { query: searchQuery.trim() })}
                    </h3>
                    <button
                      type="button"
                      onClick={openServicesForSearch}
                      className="text-xs font-semibold text-[#0B3B60] dark:text-[#38BDF8] hover:underline cursor-pointer shrink-0"
                    >
                      {t('See all {count}', { count: matchingServices.length })}
                    </button>
                  </div>
                  <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {matchingServices.slice(0, 4).map((service) => (
                      <li key={service.id}>
                        <button
                          type="button"
                          onClick={openServicesForSearch}
                          className="w-full text-left rounded-xl border border-[#E3E9EF] dark:border-[#1C2C3A] px-3 py-2 hover:border-[#00875A] cursor-pointer"
                        >
                          <span className="block text-xs font-bold text-[#12202C] dark:text-[#F1F5F9] truncate">{service.title}</span>
                          <span className="block text-[11px] text-[#5C6B79] dark:text-slate-400 truncate">
                            {service.providerName} · {service.locationHub}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Filter feedback row */}
              <div className="flex items-center justify-between mb-3 text-xs text-[#5B6874] dark:text-slate-400">
                <div>
                  {selectedStoreFilter
                    ? filteredProducts.length === 1
                      ? t('Showing 1 item at {store}', { store: selectedStoreFilter.name })
                      : t('Showing {count} items at {store}', { count: filteredProducts.length, store: selectedStoreFilter.name })
                    : filteredProducts.length === 1
                      ? t('Showing 1 item in {category}', { category: t(selectedCategory) })
                      : t('Showing {count} items in {category}', { count: filteredProducts.length, category: t(selectedCategory) })}
                  {searchQuery.trim() && matchingStores.length > 0 && (
                    <> · {matchingStores.length === 1 ? t('1 store') : t('{count} stores', { count: matchingStores.length })}</>
                  )}
                </div>
                {selectedCategory !== 'All' && (
                  <button
                    onClick={() => setSelectedCategory('All')}
                    className="text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer"
                  >
                    {t('Clear Filter')}
                  </button>
                )}
              </div>

              {selectedStoreFilter && filteredProducts.length === 0 ? (
                !hasLoadedStoreCatalog ? (
                  <StorefrontCatalogSkeleton />
                ) : (
                  <StorefrontEmptyState
                    store={selectedStoreFilter}
                    filtered={storefrontItems.length > 0}
                    onClearFilters={handleClearStoreFilters}
                    onBrowseStores={handleBrowseVerifiedStores}
                    onContinueShopping={handleContinueShopping}
                  />
                )
              ) : filteredProducts.length === 0 ? (
                <div className="bg-white dark:bg-[#0F1B26] rounded-2xl border border-[#E3E9EF] dark:border-[#1C2C3A] p-12 text-center my-4 shadow-[var(--shadow-card)]">
                  <PackageSearch className="w-12 h-12 text-gray-300 dark:text-slate-600 mx-auto mb-2" />
                  <h3 className="font-bold text-sm text-[#12202C] dark:text-[#F1F5F9] mb-1">
                    {matchingStores.length > 0 || matchingServices.length > 0 ? t('No products match this search') : t('No items found matching criteria')}
                  </h3>
                  {matchingStores.length > 0 && (
                    <p className="text-xs text-[#5C6B79] dark:text-slate-400">
                      {t('The matching stores above are live — visit one to see what they offer.')}
                    </p>
                  )}
                  {searchSuggestion && (
                    <p className="text-xs text-[#5C6B79] dark:text-slate-400 mt-1">
                      {t('Did you mean')}{' '}
                      <button
                        type="button"
                        onClick={() => setSearchQuery(searchSuggestion)}
                        className="font-bold text-[#0B3B60] dark:text-[#38BDF8] underline cursor-pointer"
                      >
                        {searchSuggestion}
                      </button>
                      ?
                    </p>
                  )}
                  <button
                    onClick={() => {
                      setSelectedCategory('All');
                      setSearchQuery('');
                    }}
                    className="px-3.5 py-1.5 bg-[#0B3B60] dark:bg-[#00875A] text-white rounded-full text-xs font-bold hover:bg-[#002541] dark:hover:bg-[#00704A] mt-2 cursor-pointer"
                  >
                    {t('Reset Filter')}
                  </button>
                </div>
              ) : (
                <div
                  id="catalog-results"
                  className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-4 scroll-mt-24"
                >
                  {filteredProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onSelect={(p) => setSelectedProduct(p)}
                      onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
                      isWishlisted={isWishlisted(product)}
                      onToggleWishlist={handleToggleWishlist}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      </main>

      {/* Floating Mobile Cart (Positioned above MobileBottomBar on mobile) */}
      {cartItems.length > 0 && (
        <div
          // Sits on top of the bottom bar: its 60px row and the padding under it.
          style={{ bottom: 'calc(60px + max(0.375rem, env(safe-area-inset-bottom, 0.375rem)))' }}
          className="md:hidden fixed left-0 right-0 z-30 bg-[#002541]/95 dark:bg-[#091118]/95 backdrop-blur-md text-white px-3 sm:px-4 py-2 shadow-[0_-2px_10px_rgb(var(--shadow-tint)/0.2)] flex items-center justify-between border-t border-[#144b77] transition-all"
        >
          <div>
            <div className="text-[10px] text-[#7ba7cf] font-semibold uppercase tracking-wide">
              {totalCartCount === 1 ? t('1 item in cart') : t('{count} items in cart', { count: totalCartCount })}
            </div>
            <div className="text-xs sm:text-sm font-extrabold tabular-nums text-white">
              {formatMoney(totalCartAmount, cartItems.length ? listingCurrency(cartItems[0].product) : market.currency)}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              onClick={() => setIsCartOpen(true)}
              className="px-2.5 sm:px-3 py-1.5 bg-[#082d49] border border-[#144b77] hover:bg-[#0b3b60] rounded text-xs font-bold transition-colors cursor-pointer"
            >
              {t('View Cart')}
            </button>
            <button
              onClick={() => setIsCheckoutOpen(true)}
              className="px-3.5 sm:px-4 py-1.5 bg-[#00875A] hover:bg-[#00704a] text-white rounded text-xs font-extrabold shadow-sm transition-colors cursor-pointer"
            >
              {t('Checkout')}
            </button>
          </div>
        </div>
      )}

      {/* Institutional Trust Footer */}
      <Footer
        onOpenLocationPicker={() => setIsLocationPickerOpen(true)}
        onOpenMerchantHub={handleOpenMerchantHub}
        canSellIntent={intent === 'seller'}
        isAuthenticated={Boolean(activeUser)}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
        onOpenRiderQueue={() => setIsRiderQueueOpen(true)}
        onOpenLegal={(docId) => {
          if (docId === 'privacy-policy') return openInfoPage('privacy');
          if (docId) setActiveLegalDocId(docId);
          setIsLegalModalOpen(true);
        }}
        onOpenDeleteAccount={() => openInfoPage('delete-account')}
        onOpenCMS={isAdmin ? handleOpenCMS : undefined}
        onOpenStoreApprovals={isAdmin ? handleOpenApprovals : undefined}
      />

      {/* Mobile Bottom Navigation Dock */}
      <MobileBottomBar
        activeView={activeView}
        onSelectView={setActiveView}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
        cartCount={totalCartCount}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
      />

      {/* Modals & Slide-Overs */}
      {selectedProduct && (
        <MountWhenOpened open>
        <ProductDetailModal
          product={selectedProduct}
          onClose={closeProduct}
          onAddToCart={(prod, qty, variant) => handleAddToCart(prod, qty, undefined, variant)}
          onFastBuy={handleFastBuy}
          currentLocation={currentLocation}
          onOpenLocationPicker={() => setIsLocationPickerOpen(true)}
          isWishlisted={isWishlisted(selectedProduct)}
          onToggleWishlist={handleToggleWishlist}
        />
        </MountWhenOpened>
      )}

      {/* Blue-Collar Service Booking Modal */}
      {selectedServiceToBook && (
        <MountWhenOpened open>
        <ServiceBookingModal
          service={selectedServiceToBook}
          onClose={() => setSelectedServiceToBook(null)}
          onBookingSuccess={(msg) => showToast(msg)}
          currentUser={activeUser}
          onOpenAuth={() => handleOpenAuthModal('signin')}
          onOpenBookings={openBookings}
        />
        </MountWhenOpened>
      )}

      {/* What this person booked, and the jobs they were booked for */}
      {bookingsAt !== null && activeUser && (
        <MountWhenOpened open>
          <BookingsWindow
            user={activeUser}
            focus={bookingsAt || null}
            onClose={() => setBookingsAt(null)}
            onFindArtisan={() => {
              setBookingsAt(null);
              setActiveView('services');
            }}
            onMessage={showToast}
          />
        </MountWhenOpened>
      )}

      {/* Cart Drawer */}
      <MountWhenOpened open={isCartOpen}>
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveFromCart}
        onProceedToCheckout={() => setIsCheckoutOpen(true)}
        currentLocation={currentLocation}
      />
      </MountWhenOpened>

      {/* Wishlist Drawer */}
      <MountWhenOpened open={isWishlistOpen}>
      <WishlistDrawer
        isOpen={isWishlistOpen}
        onClose={() => setIsWishlistOpen(false)}
        wishlist={wishlist.map((saved) => products.find((product) => product.id === saved.id) ?? saved)}
        onRemoveFromWishlist={handleRemoveFromWishlist}
        onAddToCart={(p) => handleAddToCart(p, 1)}
      />
      </MountWhenOpened>

      {/* Multi-Step Checkout Modal */}
      <MountWhenOpened open={isCheckoutOpen}>
        <CheckoutModal
          isOpen={isCheckoutOpen}
          onClose={() => setIsCheckoutOpen(false)}
          cartItems={cartItems}
          currentLocation={currentLocation}
          onOrderSuccess={handleOrderSuccess}
          onOrderPlaced={handleOrderPlaced}
          currentUser={activeUser}
          onOpenAuth={() => handleOpenAuthModal('signin')}
        />
      </MountWhenOpened>

      {/* Notification center: order, payment, service and system updates. */}
      <MountWhenOpened open={isNotificationInboxOpen}>
      <NotificationInbox
        isOpen={isNotificationInboxOpen}
        onClose={() => setIsNotificationInboxOpen(false)}
        orders={activeUser ? allOrders : undefined}
        onOpenOrder={(order) => {
          setIsNotificationInboxOpen(false);
          trackOrder(order);
        }}
        onMarkAllRead={notifications.markAllRead}
        onRead={notifications.markRead}
        onOpen={openNotification}
      />
      </MountWhenOpened>

      {/* Merchant application inbox: receipts and review decisions. */}
      <MountWhenOpened open={isInboxOpen}>
        <ApplicationInbox
          isOpen={isInboxOpen}
          onClose={() => {
            markInboxRead();
            setIsInboxOpen(false);
          }}
          messages={inboxMessages}
          unreadCount={inboxUnreadCount}
          onMarkAllRead={markInboxRead}
          onOpenApplications={() => {
            markInboxRead();
            setIsInboxOpen(false);
            handleOpenMerchantHub('applications');
          }}
          onSaleChanged={handleSaleChanged}
          onOpenBulk={merchantInboxOrders.length === 0 ? undefined : () => {
            markInboxRead();
            setIsInboxOpen(false);
            setIsBulkOrdersOpen(true);
          }}
          onOpenOrder={!userStore ? undefined : () => {
            markInboxRead();
            setIsInboxOpen(false);
            // A sale notification belongs to the seller workspace even when the owner was
            // browsing the marketplace as a buyer.
            if (intent !== 'seller') handleChooseIntent('seller');
            setMerchantHubTab('dashboard');
            setIsMerchantHubOpen(true);
          }}
        />
      </MountWhenOpened>

      <MountWhenOpened open={isBulkOrdersOpen}>
        <BulkOrders
          isOpen={isBulkOrdersOpen}
          onClose={() => setIsBulkOrdersOpen(false)}
          onChanged={() => void refreshMyStore()}
          storeName={userStore?.name}
        />
      </MountWhenOpened>

      {/* Minimalist Authentication Modal (Google, Facebook, Apple) */}
      <MountWhenOpened open={isWhatsAppAuthOpen}>
      <WhatsAppAuthModal
        isOpen={isWhatsAppAuthOpen}
        onClose={handleCloseAuth}
        currentUser={activeUser}
        onLogout={handleLogout}
        onOpenTerms={() => setIsLegalModalOpen(true)}
        onOpenPrivacy={() => setIsLegalModalOpen(true)}
        onOpenAdmin={isAdmin ? handleOpenCMS : undefined}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
        onOpenBookings={() => openBookings()}
        onOpenWishlist={() => setIsWishlistOpen(true)}
        wishlistCount={wishlist.length}
        intent={intent}
        onSelectIntent={handleChooseIntent}
        initialTab={authInitialTab}
        initialEmailMode={authInitialEmailMode}
        startWithDelete={authStartsWithDelete}
        onAccountDeleted={handleAccountDeleted}
      />
      </MountWhenOpened>

      {/* Order Confirmation Receipt Modal */}
      <MountWhenOpened open={confirmedOrder !== null}>
      <OrderConfirmationModal
        order={confirmedOrder}
        onClose={() => setConfirmedOrder(null)}
        onTrackOrder={(order) => {
          setConfirmedOrder(null);
          trackOrder(order);
        }}
      />
      </MountWhenOpened>

      {/* Live Order Tracker Modal */}
      {isOrderTrackingOpen && (
        <MountWhenOpened open>
        <OrderTrackingModal
          orders={allOrders}
          activeOrder={trackingOrder}
          currentUser={activeUser}
          onClose={() => {
            setIsOrderTrackingOpen(false);
            setTrackingOrder(null);
          }}
          onOrderChanged={() => {
            void buyerOrders.refresh();
            void notifications.refresh();
          }}
        />
        </MountWhenOpened>
      )}

      {/* A rider's deliveries, each opened from the link they were sent */}
      <MountWhenOpened open={isRiderQueueOpen}>
        <RiderRunQueue
          isOpen={isRiderQueueOpen}
          opened={openedRun}
          onClose={() => {
            setIsRiderQueueOpen(false);
            if (openedRun) window.history.replaceState({}, '', '/');
          }}
          onShowToast={showToast}
        />
      </MountWhenOpened>


      {/* 3-Track Merchant Hub: Create Store, Single Item, Blue-Collar Service */}
      <MountWhenOpened open={isMerchantHubOpen}>
        <MerchantHubModal
          isOpen={isMerchantHubOpen}
          onClose={() => {
            setIsMerchantHubOpen(false);
            setStartAddingProduct(false);
            // An approval, or a product saved from the dashboard, may have landed while the
            // hub was open, so pick both the merchant's store and the public catalog up.
            void refreshMyStore();
            void refreshCatalog();
          }}
          onOpenCMS={isAdmin ? handleOpenCMS : undefined}
          currentUser={activeUser}
          stores={stores}
          onListingChanged={handleListingChanged}
          initialTab={merchantHubTab}
          inboxUnreadCount={inboxUnreadCount}
          onOpenInbox={() => {
            setIsMerchantHubOpen(false);
            openInbox();
          }}
          startAddingProduct={startAddingProduct}
          onStoreProductCount={setOwnStoreOnSale}
          onApplicationsUpdated={handleApplicationsUpdated}
          onViewStorefront={(store) => {
            setIsMerchantHubOpen(false);
            handleSelectStore(store);
          }}
        />
      </MountWhenOpened>

      {/* Location Picker Modal */}
      {isLocationPickerOpen && (
        <MountWhenOpened open>
        <LocationPickerModal
          currentLocation={currentLocation}
          onSelectLocation={(loc) => {
            setCurrentLocation(loc);
            saveLocationId(loc.id);
            followCountryLanguage(loc.country ?? 'SL');
            showToast(
              loc.country
                ? t('Shopping in {0}: sellers there deliver and you pay on delivery', { '0': countryLabel(loc.country) })
                : t('Delivery destination set to {name}', { name: loc.name }),
            );
          }}
          onClose={() => setIsLocationPickerOpen(false)}
        />
        </MountWhenOpened>
      )}

      {/* Legal & Trust Center Modal */}
      <MountWhenOpened open={isLegalModalOpen}>
        <LegalModal
          isOpen={isLegalModalOpen}
          initialDocId={activeLegalDocId}
          onClose={() => setIsLegalModalOpen(false)}
        />
      </MountWhenOpened>

      {/* Functional & Responsive Q&A Chatbot */}
      <WhenIdle>
      <ChatbotWidget
        onOpenMerchantHub={intent === 'seller' ? handleOpenMerchantHub : handleSellerOnlyHint}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
        onOpenLocationPicker={() => setIsLocationPickerOpen(true)}
        onSelectCategory={(cat) => {
          setSelectedCategory(cat);
          setActiveView('marketplace');
        }}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenAuth={() => handleOpenAuth('login')}
        onAddToCart={(p) => handleAddToCart(p, 1)}
        onBookService={(srv) => setSelectedServiceToBook(srv)}
        userName={activeUser?.name?.trim().split(/\s+/)[0] || undefined}
      />
      </WhenIdle>

      {/* Administrative Content Management System (CMS) */}
      <MountWhenOpened open={isCMSOpen && isAdmin}>
        <AdminCMSModal
          isOpen={isCMSOpen && isAdmin}
          onClose={handleCloseCMS}
          products={products}
          stores={stores}
          services={services}
          onListingChanged={handleListingChanged}
          onAddProduct={() => {
            handleCloseCMS();
            setMerchantHubTab('single_product');
            setIsMerchantHubOpen(true);
          }}
          onShowToast={showToast}
          onOpenStoreApprovals={handleOpenApprovalsFromCMS}
          onOpenDisputes={handleOpenDisputesFromCMS}
        />
      </MountWhenOpened>

      {/* First-visit experience chooser (also the gate for seller-only tools). */}
      <IntentChooser
        isOpen={isIntentChooserOpen}
        intent={intent}
        onChoose={handleChooseIntent}
        onSkip={handleSkipIntent}
      />

      {/* A visitor from a country ABU has not launched in: "coming soon", then this shop. */}
      {comingSoonCountry && <ComingSoonPage country={comingSoonCountry} onBrowse={closeComingSoon} />}

      {/* Buyer dispute queue */}
      <MountWhenOpened open={isDisputesOpen && isAdmin}>
        <AdminDisputes
          isOpen={isDisputesOpen && isAdmin}
          onClose={handleCloseDisputes}
          onShowToast={showToast}
        />
      </MountWhenOpened>

      {/* Store application review queue */}
      <MountWhenOpened open={isApprovalsOpen}>
        <AdminStoreApprovals
          isOpen={isApprovalsOpen}
          onClose={handleCloseApprovals}
          onShowToast={showToast}
          onReviewed={() => {
            void refreshCatalog();
          }}
        />
      </MountWhenOpened>

      {/* Toast Notification */}
      {milestoneNotice && (
        <OrderMilestoneToast
          notification={milestoneNotice}
          order={milestoneOrder}
          action={{
            label: isSaleNotification(milestoneNotice)
              ? t('Open inbox')
              : isBookingNotification(milestoneNotice)
                ? t('Open booking')
                : t('Track order'),
            run: () => {
              dismissMilestone();
              openNotification(milestoneNotice);
            },
          }}
          onDismiss={dismissMilestone}
        />
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 sm:bottom-22 right-4 sm:right-6 z-[80] bg-[#002541] text-white px-4 py-2.5 rounded shadow-xl border border-[#144b77] flex items-center gap-2.5 text-xs animate-in slide-in-from-bottom duration-200 max-w-[calc(100vw-2rem)]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#8df7c1] shrink-0" />
          <span className="font-semibold">{toastMessage}</span>
        </div>
      )}
    </div>
    </MarketProvider>
  );
}
