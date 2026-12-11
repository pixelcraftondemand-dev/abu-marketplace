import React, { useState, useMemo, useEffect, useCallback, useRef, lazy } from 'react';
import { useAuth, useUser } from '@clerk/react';
import { 
  Header 
} from './components/Header';
import { 
  CategoryIconRow,
  categoryLabel
} from './components/CategoryIconRow';
import { 
  ProductCard 
} from './components/ProductCard';
import { 
  ProductDetailModal 
} from './components/ProductDetailModal';
import { 
  CartDrawer 
} from './components/CartDrawer';
import { 
  OrderConfirmationModal 
} from './components/OrderConfirmationModal';
import { 
  StoreReviewsFeed 
} from './components/StoreReviewsFeed';
import { 
  LocationPickerModal 
} from './components/LocationPickerModal';
import { 
  WishlistDrawer 
} from './components/WishlistDrawer';
import { ArtisanStrip, HomeHero, ProductShelf, SectionHeading, SellBand } from './components/HomeFeed';
import { InstallApp } from './components/InstallApp';
import { StoreSpotlight } from './components/StoreSpotlight';
import { StorefrontCatalogSkeleton, StorefrontEmptyState } from './components/StorefrontEmptyState';
import { MarketplaceCatalogSkeleton, MarketplaceEmptyState } from './components/MarketplaceEmptyState';
import { 
  ChatbotWidget 
} from './components/ChatbotWidget';
import { 
  Footer 
} from './components/Footer';
import { 
  WhatsAppAuthModal 
} from './components/WhatsAppAuthModal';
import { MobileBottomBar } from './components/MobileBottomBar';
import { AuthHealthBanner } from './components/AuthHealthBanner';
import { NotificationInbox } from './components/NotificationInbox';
import { OrderMilestoneToast } from './components/OrderMilestoneToast';
import { lazyNamed, MountWhenOpened, DeferredView } from './components/Deferred';
import { getInitialTheme, applyTheme, ThemeMode } from './lib/theme';
import { getProductOptions } from './lib/productOptions';
import { PRODUCT_CATEGORIES } from './lib/categories';
import { buildGreeting, firstName } from './lib/greeting';
import { useCart } from './hooks/useCart';
import { isSavedProduct, useSavedList } from './hooks/useSavedList';
import { useStorefront } from './hooks/useStorefront';
import { useVisibilityRefresh } from './hooks/useVisibilityRefresh';
import { useNotifications } from './hooks/useNotifications';
import { useBuyerOrders } from './hooks/useBuyerOrders';
import { categorizeProduct } from './lib/autoCategory';
import {
  detectDeliveryLocation,
  readSavedLocationId,
  saveLocationId,
} from './lib/deliveryLocation';
import {
  buildApplicationInbox,
  readInboxReadIds,
  saveInboxReadIds,
} from './lib/applicationInbox';
import { buildOrderInbox } from './lib/orderInbox';
import { isOrderMilestoneNotification } from './lib/orderMilestones';
import { mergeInboxMessages } from './lib/inbox';

import { 
  Category,
  Product, 
  LocationNode, 
  Order, 
  MobileMoneyProvider,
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
  ShoppingBag
} from 'lucide-react';

// Panels most shoppers never open load on first use instead of in the main bundle.
const CheckoutModal = lazyNamed(() => import('./components/CheckoutModal'), 'CheckoutModal');
const OrderTrackingModal = lazyNamed(() => import('./components/OrderTrackingModal'), 'OrderTrackingModal');
const RiderRunQueue = lazyNamed(() => import('./components/RiderRunQueue'), 'RiderRunQueue');
const MerchantHubModal = lazyNamed(() => import('./components/MerchantHubModal'), 'MerchantHubModal');
const ServiceBookingModal = lazyNamed(() => import('./components/ServiceBookingModal'), 'ServiceBookingModal');
const BlueCollarServicesView = lazyNamed(() => import('./components/BlueCollarServicesView'), 'BlueCollarServicesView');
const StoresDirectoryView = lazyNamed(() => import('./components/StoresDirectoryView'), 'StoresDirectoryView');
const PropertyVehiclesView = lazyNamed(() => import('./components/PropertyVehiclesView'), 'PropertyVehiclesView');
const LegalModal = lazyNamed(() => import('./components/LegalModal'), 'LegalModal');
const AdminCMSModal = lazyNamed(() => import('./components/AdminCMSModal'), 'AdminCMSModal');
const AdminDisputes = lazyNamed(() => import('./components/AdminDisputes'), 'AdminDisputes');
const AdminStoreApprovals = lazyNamed(() => import('./components/AdminStoreApprovals'), 'AdminStoreApprovals');
const ApplicationInbox = lazyNamed(() => import('./components/ApplicationInbox'), 'ApplicationInbox');
const PhotographyCreditsView = lazy(() => import('./components/PhotographyCreditsView'));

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

/** Canonical URL for each browse view. Everything else keeps whatever path it already has. */
const VIEW_PATHS: Record<string, string> = {
  marketplace: '/',
  services: '/services',
  stores: '/stores',
  property: '/property',
  credits: '/credits',
};

/** Both the canonical paths and the older aliases resolve to the same view. */
const viewFromPath = (path: string): ViewMode | null => {
  if (path === '/' || path === '/marketplace') return 'marketplace';
  if (path === '/services' || path === '/artisans') return 'services';
  if (path === '/stores' || path === '/showrooms') return 'stores';
  if (PROPERTY_PATHS.includes(path)) return 'property';
  if (path === '/credits' || path === '/photography-credits') return 'credits';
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

  // Theme state (persisted in localStorage and synced with HTML document)
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      return next;
    });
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

  const rememberIntent = (next: VisitorIntent) => {
    setIntent(next);
    try {
      window.localStorage.setItem(VISITOR_INTENT_KEY, next);
    } catch {
      // Storage can be blocked; the choice still applies for this visit.
    }
  };

  const handleOpenMerchantHub = (tab: 'store' | 'single_product' | 'service' | 'applications' | 'dashboard' = 'store') => {
    // Asking for a seller tool is the choice to sell: turn the seller tools on and carry on
    // to what they asked for.
    rememberIntent('seller');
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
      else showToast('Admin access required');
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

  useEffect(() => {
    seenMilestoneIds.current = null;
    setMilestoneNotice(null);
  }, [activeUser?.id]);

  useEffect(() => {
    const milestones = notifications.items.filter(isOrderMilestoneNotification);
    if (milestones.length === 0) return;
    if (seenMilestoneIds.current === null) {
      seenMilestoneIds.current = new Set(milestones.map((item) => item.id));
      return;
    }
    const fresh = milestones.find(
      (item) => !seenMilestoneIds.current!.has(item.id) && !item.read_at,
    );
    for (const item of milestones) seenMilestoneIds.current.add(item.id);
    if (fresh) setMilestoneNotice(fresh);
  }, [notifications.items]);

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
      const approved = applications.find((row) => row.kind === 'store' && row.status === 'approved');
      if (!approved) {
        setUserStore(null);
        setUserStoreNote(null);
        setMerchantInboxOrders([]);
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
        // Live orders feed the header inbox; a failed read keeps the last known list.
        setMerchantInboxOrders(await api.getMerchantOrderInbox());
      } catch {
        // The dashboard still loads orders on its own.
      }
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

  // Everyone starts as a shopper. Choosing "Start selling" anywhere turns on the seller
  // tools, and the choice is remembered until they go back to shopping.
  const [intent, setIntent] = useState<VisitorIntent>(() => readStoredIntent() ?? 'buyer');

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
  const [products, setProducts] = useState<Product[]>([]);
  // The directory holds approved merchants only; nothing is seeded client-side. Loading is
  // tracked separately so the first paint shows "loading" rather than an empty directory.
  const [stores, setStores] = useState<VendorStore[]>([]);
  const [isStoresLoading, setIsStoresLoading] = useState(true);
  // The artisan directory is approved-listing-only too; nothing is seeded client-side.
  const [isProductsLoading, setIsProductsLoading] = useState(true);
  const [services, setServices] = useState<BlueCollarService[]>([]);
  const [currentLocation, setCurrentLocation] = useState<LocationNode>(SIERRA_LEONE_LOCATIONS[0]);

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
    products,
    stores,
    activeView,
    setActiveView,
    viewPath: VIEW_PATHS[activeView] ?? '/',
  });


  // Cart & Wishlist
  const {
    cartItems,
    addLine,
    updateQuantity: handleUpdateQuantity,
    removeLine: handleRemoveFromCart,
    clear: clearCart,
    totalCount: totalCartCount,
    totalAmount: totalCartAmount,
  } = useCart(products);
  const [wishlist, setWishlist] = useSavedList<Product>('abu_wishlist', isSavedProduct);

  // Modals & Drawers
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedServiceToBook, setSelectedServiceToBook] = useState<BlueCollarService | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  // A shopper who opens the cart is likely to check out next: fetch that code now so the
  // checkout opens instantly on a slow connection instead of showing a spinner.
  useEffect(() => {
    if (isCartOpen) void import('./components/CheckoutModal');
  }, [isCartOpen]);
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutInitialMethod, setCheckoutInitialMethod] = useState<MobileMoneyProvider>('orange');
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
  const [isRiderQueueOpen, setIsRiderQueueOpen] = useState(false);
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
    for (const order of [...buyerOrders.orders, ...orders]) merged.set(order.id, order);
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

  // Sync with backend API on mount
  useEffect(() => {
    async function loadBackendData() {
      try {
        const [remoteProducts, remoteLocations, remoteStores, remoteServices] = await Promise.all([
          api.getProducts(),
          api.getLocations(),
          api.getStores(),
          api.getServices(),
        ]);
        if (remoteProducts && remoteProducts.length > 0) {
          setProducts(remoteProducts.map((product) => ({
            ...product,
            category: categorizeProduct({
              category: product.category,
              title: product.title,
              description: product.description,
            }),
          })));
        }
        if (remoteLocations && remoteLocations.length > 0) {
          // Server-rate versions of whichever destination is current, so a detected or
          // restored location is not reverted to the default while this fetch is in flight.
          setCurrentLocation((current) => remoteLocations.find((l) => l.id === current.id) ?? current);
        }
        if (Array.isArray(remoteStores)) {
          setStores(remoteStores);
        }
        if (remoteServices && remoteServices.length > 0) {
          setServices(remoteServices);
        }

      } catch (e) {
        console.warn('Backend hydration notice:', e);
      } finally {
        setIsStoresLoading(false);
        setIsProductsLoading(false);
      }
    }
    loadBackendData();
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

  // The delivery destination picks itself: a saved choice from an earlier visit wins,
  // otherwise the browser position is matched to the nearest delivery hub. Both outcomes
  // are stored, so the shopper is never asked twice and a manual pick is never overridden.
  const autoLocationResolvedRef = useRef(false);
  useEffect(() => {
    if (autoLocationResolvedRef.current) return;
    autoLocationResolvedRef.current = true;

    const savedId = readSavedLocationId();
    const saved = savedId
      ? SIERRA_LEONE_LOCATIONS.find((location) => location.id === savedId)
      : undefined;
    if (saved) {
      setCurrentLocation(saved);
      return;
    }

    void detectDeliveryLocation(SIERRA_LEONE_LOCATIONS).then((detected) => {
      if (!detected) return;
      setCurrentLocation(detected);
      saveLocationId(detected.id);
      showToast(`Delivering to ${detected.name.split('(')[0].trim()} — change it anytime from the location picker.`);
    });
  }, []);

  /** Opens a store's catalog from the homepage shelf or a search result. */
  const handleSelectStore = (store: VendorStore) => {
    setSelectedStoreFilter(store);
    // A shop opens on all of its items; the URL then carries any filters the shopper adds.
    setSelectedCategory('All');
    setActiveView('marketplace');
    showToast(`Viewing storefront: ${store.name}`);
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
      showToast('Storefront link copied');
    } catch {
      showToast('Could not copy the storefront link');
    }
  };

  /**
   * Applies a marketplace experience. Buying keeps the product catalog, services opens the
   * artisan directory, and selling reveals the store/listing tools. Clearing the store and
   * search state keeps the destination view from inheriting a stale filter.
   */
  const handleChooseIntent = (next: VisitorIntent) => {
    rememberIntent(next);
    setSelectedStoreFilter(null);
    setSearchQuery('');
    setSelectedCategory('All');
    setActiveView(next === 'service' ? 'services' : 'marketplace');
    window.scrollTo({ top: 0 });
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
      'All': products.length,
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
      'Blue Collar Services': services.length,
      'Others': 0,
    };
    products.forEach((p) => {
      if (counts[p.category] !== undefined) {
        counts[p.category] += 1;
      }
    });
    return counts;
  }, [products, services]);

  // Approved merchant shopfronts, newest decision first, lead the homepage shelf so a
  // merchant who was just approved is visible without a manual search.
  const homeStores = useMemo(() => {
    const approvedAt = (store: VendorStore) => {
      const time = store.createdAt ? Date.parse(store.createdAt) : NaN;
      return Number.isNaN(time) ? 0 : time;
    };
    return [...stores].sort((a, b) => approvedAt(b) - approvedAt(a));
  }, [stores]);

  // The home page leads with what sells, then the best-stocked aisles. Everything else is one
  // tap away in the category row or under "Shop all products".
  const bestSellers = useMemo(
    () =>
      [...products]
        .filter((p) => p.stockCount > 0)
        .sort((a, b) => b.soldCount - a.soldCount || b.rating - a.rating),
    [products],
  );
  const homeShelves = useMemo(() => {
    const shownAbove = new Set(bestSellers.slice(0, 11).map((p) => p.id));
    return PRODUCT_CATEGORIES.map((category) => ({
        category,
        // Lead each aisle with items the best-seller grid has not already shown.
        items: products
          .filter((p) => p.category === category)
          .sort((a, b) => Number(shownAbove.has(a.id)) - Number(shownAbove.has(b.id))),
      }))
        .filter((shelf) => shelf.items.length >= 3)
        .sort((a, b) => b.items.length - a.items.length)
        .slice(0, 4);
  }, [products, bestSellers]);

  /** "All" is the way back to the front page, so it also drops the sort order. */
  const handleBrowseCategory = (category: Category) => {
    setSelectedCategory(category);
    if (category === 'All') {
      setSortBy('featured');
      setSearchQuery('');
      setSelectedStoreFilter(null);
    }
  };
  const handleShopAll = () => {
    setSelectedCategory('All');
    setSortBy('sold');
    window.scrollTo({ top: 0 });
  };
  const handleOpenAisle = (category: Category) => {
    setSelectedCategory(category);
    window.scrollTo({ top: 0 });
  };

  const handleLogout = () => {
    void signOut();
    setCurrentUser(null);
    setIsAdmin(false);
    // The note belongs to the outgoing account and must not linger for the next visitor.
    setUserStoreNote(null);
    showToast('Signed out of account session');
  };

  // Cart Handlers
  const handleAddToCart = (
    product: Product,
    quantity: number = 1,
    e?: React.MouseEvent,
    variant?: string,
  ) => {
    if (e) e.stopPropagation();
    // A clothing listing cannot be ordered in an unspecified size: open the product
    // page so the shopper picks one instead of dropping a size-less line in the cart.
    const options = getProductOptions(product);
    if (options && !variant) {
      setSelectedProduct(product);
      showToast(`Choose a ${options.label.toLowerCase()} before adding to cart`);
      return;
    }
    addLine(product, quantity, variant);
    showToast(
      `Added "${product.title.slice(0, 24)}..."${variant ? ` (${variant})` : ''} to cart`,
    );
  };

  const handleFastBuy = (
    product: Product,
    quantity: number,
    paymentMethod: MobileMoneyProvider,
    variant?: string,
  ) => {
    const options = getProductOptions(product);
    if (options && !variant) {
      setSelectedProduct(product);
      showToast(`Choose a ${options.label.toLowerCase()} before ordering`);
      return;
    }
    // Instant checkout tops up the cart instead of replacing it, so anything the shopper
    // added earlier is still in the order they are about to place.
    addLine(product, quantity, variant);
    setCheckoutInitialMethod(paymentMethod);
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
      showToast('Removed from wishlist');
    } else {
      setWishlist((prev) => [...prev, product]);
      showToast('Saved to wishlist');
    }
  };

  const handleRemoveFromWishlist = (product: Product) => {
    setWishlist((prev) => prev.filter((p) => p.id !== product.id));
  };

  // Order Placement Success
  const handleOrderSuccess = (newOrder: Order) => {
    setOrders((prev) => [newOrder, ...prev]);
    clearCart();
    setIsCheckoutOpen(false);
    setConfirmedOrder(newOrder);
    // Pull the receipt notification now rather than at the next quiet poll, so the inbox
    // and the first milestone popup are immediate.
    void buyerOrders.refresh();
    void notifications.refresh();
  };

  // Creation track handlers
  const handleAddNewProduct = (newProd: Product) => {
    const normalized = {
      ...newProd,
      category: categorizeProduct({
        category: newProd.category,
        title: newProd.title,
        description: newProd.description,
      }),
    };
    setProducts((prev) => [normalized, ...prev]);
    showToast(`"${newProd.title.slice(0, 24)}..." is now listed live!`);
  };

  const handleAddNewStore = (newStore: VendorStore) => {
    setStores((prev) => [newStore, ...prev]);
    setUserStore(newStore);
    try {
      localStorage.setItem('abu_user_shop', JSON.stringify(newStore));
    } catch (e) {
      console.error(e);
    }
    showToast(`Store "${newStore.name}" approved! Access it anytime via "My Shop".`);
    setActiveView('stores');
  };

  const handleAddNewService = (newSrv: BlueCollarService) => {
    setServices((prev) => [newSrv, ...prev]);
    showToast(`Artisan "${newSrv.providerName}" registered!`);
    setActiveView('services');
  };

  // CMS Handlers
  const handleUpdateProductCMS = (updated: Product) => {
    setProducts((prev) => {
      const next = prev.map((p) => (p.id === updated.id ? updated : p));
      try {
        localStorage.setItem('abu_cms_products', JSON.stringify(next));
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  };

  const handleCreateProductCMS = (newProd: Product) => {
    const normalized = {
      ...newProd,
      category: categorizeProduct({
        category: newProd.category,
        title: newProd.title,
        description: newProd.description,
      }),
    };
    setProducts((prev) => {
      const next = [normalized, ...prev];
      try {
        localStorage.setItem('abu_cms_products', JSON.stringify(next));
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  };

  const handleDeleteProductCMS = (productId: string) => {
    setProducts((prev) => {
      const next = prev.filter((p) => p.id !== productId);
      try {
        localStorage.setItem('abu_cms_products', JSON.stringify(next));
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  };

  const handleResetCatalogCMS = () => {
    try {
      localStorage.removeItem('abu_cms_products');
    } catch (e) {
      console.error(e);
    }
    setProducts([]);
  };

  const renderCard = (product: Product, priority = false) => (
    <ProductCard
      product={product}
      priority={priority}
      onSelect={setSelectedProduct}
      onAddToCart={(p, e) => handleAddToCart(p, 1, e)}
      isWishlisted={isWishlisted(product)}
      onToggleWishlist={handleToggleWishlist}
    />
  );

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#091118] text-[#1A242D] dark:text-[#F1F5F9] flex flex-col font-sans antialiased relative transition-colors duration-200 w-full max-w-full overflow-x-hidden pb-16 md:pb-0">
      {/* First focusable element on the page: jumps keyboard visitors past the
          header and its controls and into the content. */}
      <a href="#main-content" className="skip-link">Skip to main content</a>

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
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        selectedCategory={selectedCategory}
        onSelectCategory={handleBrowseCategory}
        activeView={activeView}
        onSelectView={setActiveView}
        currentUser={activeUser}
        isShopApproved={isShopApproved}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenCMS={isAdmin ? handleOpenCMS : undefined}
        isAdmin={isAdmin}
        isAuthLoading={!clerkLoaded}
        inboxUnreadCount={inboxUnreadCount}
        notifications={
          activeUser
            ? {
                unreadCount: notifications.unreadCount,
                items: notifications.items,
                isLoading: notifications.isLoading,
                onOpenAll: () => setIsNotificationInboxOpen(true),
                onMarkAllRead: notifications.markAllRead,
                onRead: notifications.markRead,
              }
            : undefined
        }
        onOpenInbox={
          activeUser
            ? () => {
                setIsInboxOpen(true);
                void refreshMyStore();
              }
            : undefined
        }
      />

      {/* Admins need to know when the API cannot verify sessions; the banner also uses
          Clerk public metadata so the warning survives a failed profile load. */}
      <AuthHealthBanner isAdmin={isAdmin || user?.publicMetadata?.role === 'admin'} />

      {/* Primary Semantic H1 for SEO Ranking (#1 for ABU, abu, Marketplace) */}
      <h1 className="sr-only">ABU Marketplace (abu) — Sierra Leone&apos;s #1 Online Marketplace</h1>

      {/* Everything below the header is the page's main landmark. */}
      <main id="main-content" tabIndex={-1} className="flex-1 scroll-mt-20 focus:outline-none">
      {/* VIEW: BLUE-COLLAR SERVICES */}
      {activeView === 'services' && (
        <DeferredView>
        <BlueCollarServicesView
          services={services}
          onBookService={(srv) => setSelectedServiceToBook(srv)}
          onOpenRegisterModal={() => handleOpenMerchantHub('service')}
          showRegisterCta={intent === 'seller'}
        />
        </DeferredView>
      )}

      {/* VIEW: STORES DIRECTORY */}
      {activeView === 'stores' && (
        <DeferredView>
        <StoresDirectoryView
          stores={stores}
          onSelectStore={handleSelectStore}
          onOpenCreateStore={() => handleOpenMerchantHub('store')}
          showCreateStoreCta={intent === 'seller'}
          isLoading={isStoresLoading}
        />
        </DeferredView>
      )}

      {/* VIEW: PROPERTY, LAND & VEHICLES */}
      {activeView === 'property' && <DeferredView><PropertyVehiclesView onOpenCredits={() => setActiveView('credits')} /></DeferredView>}

      {/* VIEW: PHOTOGRAPHY CREDITS (licences behind the seeded listing photos) */}
      {activeView === 'credits' && <DeferredView><PhotographyCreditsView onBack={() => setActiveView('property')} /></DeferredView>}

      {/* VIEW: MARKETPLACE PRODUCTS (CLEAN, MINIMALIST SHOP-BY-CATEGORY LAYOUT) */}
      {activeView === 'marketplace' && (
        <>
          {/* Seller shortcuts appear only once someone has chosen to sell. */}
          {intent === 'seller' && (
            <section
              aria-label="Seller tools"
              className="border-b border-[#E9EDF0] bg-[#F1F7F4] dark:border-[#1C2C3A] dark:bg-[#0E1F1A]"
            >
              <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-sm sm:px-6">
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub(activeUser && isShopApproved ? 'dashboard' : 'store')}
                  className="h-10 rounded-full bg-[#00704A] px-5 font-semibold text-white transition-colors hover:bg-[#00563A] cursor-pointer"
                >
                  {activeUser && isShopApproved ? 'My store' : 'Open a store'}
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('single_product')}
                  className="h-10 font-semibold text-[#00563A] underline-offset-4 hover:underline dark:text-[#8df7c1] cursor-pointer"
                >
                  List a product
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('service')}
                  className="h-10 font-semibold text-[#00563A] underline-offset-4 hover:underline dark:text-[#8df7c1] cursor-pointer"
                >
                  Offer a service
                </button>
                <button
                  type="button"
                  onClick={() => handleChooseIntent('buyer')}
                  className="h-10 text-[#4B5B66] underline-offset-4 hover:underline dark:text-slate-300 sm:ml-auto cursor-pointer"
                >
                  Back to shopping
                </button>
                {activeUser && userStore && userStoreNote && (
                  <p className="w-full min-w-0 break-words text-sm leading-relaxed text-[#12202C] dark:text-slate-200">
                    <span className="font-semibold">Note from the review team:</span> {userStoreNote}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* A storefront has its own category filter, so the row steps aside there. */}
          {!selectedStoreFilter && products.length > 0 && (
            <CategoryIconRow
              selectedCategory={selectedCategory}
              onSelectCategory={handleBrowseCategory}
              activeView={activeView}
              onSelectView={setActiveView}
              productCounts={productCounts}
            />
          )}

          {/* Storefront banner + controls: search, category, sort and stock filters all
              operate on this store's own catalog. */}
          {selectedStoreFilter && (
            <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-2">
              <div className="bg-white dark:bg-[#0F1B26] border border-[#E3E9EF] dark:border-[#1C2C3A] rounded-xl shadow-[var(--shadow-card)] p-3.5">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 overflow-hidden rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-[#F8F9FA] dark:bg-[#0E1720]">
                    <img
                      src={selectedStoreFilter.logo}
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
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00875A] shrink-0" aria-label="Verified store" />
                      )}
                    </div>
                    <p className="text-[11px] text-[#5A6872] dark:text-slate-400 truncate">
                      {selectedStoreFilter.tagline} · {selectedStoreFilter.locationHub}
                    </p>
                    <p className="flex items-center gap-1 text-[10px] text-[#5A6872] dark:text-slate-400">
                      {selectedStoreFilter.reviewsCount > 0 ? (
                        <>
                          <Star className="w-3 h-3 fill-[#d97706] text-[#d97706]" aria-hidden="true" />
                          <span className="font-semibold text-[#d97706]">
                            {selectedStoreFilter.rating.toFixed(2)}
                          </span>
                          <span>
                            from {selectedStoreFilter.reviewsCount} buyer rating
                            {selectedStoreFilter.reviewsCount === 1 ? '' : 's'}
                          </span>
                        </>
                      ) : (
                        <span>No buyer ratings yet</span>
                      )}
                    </p>
                    <p className="text-[10px] text-[#5A6872] dark:text-slate-400">
                      Showing {filteredProducts.length} of {storefrontItems.length} items in this storefront
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyStoreLink}
                    title="Copy a shareable link to this storefront and its filters"
                    aria-label="Copy storefront link"
                    className="bg-[#F4F6F8] dark:bg-[#1E2E3D] hover:bg-slate-200 dark:hover:bg-[#2A3E50] text-[#0B3B60] dark:text-[#38BDF8] h-7 w-7 rounded flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setSelectedStoreFilter(null)}
                    className="bg-[#F4F6F8] dark:bg-[#1E2E3D] hover:bg-slate-200 dark:hover:bg-[#2A3E50] text-[#1A242D] dark:text-slate-200 px-2.5 py-1 rounded font-semibold text-[11px] flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Show All Products</span>
                    <span className="sm:hidden">All</span>
                  </button>
                </div>

                <div className="mt-2.5 pt-2.5 border-t border-[#E7ECF0] dark:border-[#1E2E3D] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <div className="relative flex items-center">
                    <Search className="w-3.5 h-3.5 text-[#73777f] absolute left-2.5 pointer-events-none" aria-hidden="true" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={`Search in ${selectedStoreFilter.name}...`}
                      aria-label={`Search in ${selectedStoreFilter.name}`}
                      className="w-full h-8 pl-8 pr-7 bg-[#F4F6F8] dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#73777f] text-xs rounded border border-transparent focus:border-[#0B3B60] dark:focus:border-[#38BDF8] focus:bg-white dark:focus:bg-[#111D27] focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                        aria-label="Clear store search"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value as Category)}
                    aria-label="Filter by category"
                    className="h-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] px-2 text-xs font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
                  >
                    <option value="All">All categories ({storefrontItems.length})</option>
                    {storefrontCategories.map((cat) => {
                      const count = storefrontItems.filter((p) => p.category === cat).length;
                      return (
                        <option key={cat} value={cat}>
                          {cat} ({count})
                        </option>
                      );
                    })}
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    aria-label="Sort store items"
                    className="h-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] px-2 text-xs font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
                  >
                    <option value="featured">Sort: Featured</option>
                    <option value="price-asc">Price: Low to High</option>
                    <option value="price-desc">Price: High to Low</option>
                    <option value="rating">Top Rated</option>
                    <option value="sold">Best Selling</option>
                  </select>

                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inStockOnly}
                        onChange={(e) => setInStockOnly(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#00875A] cursor-pointer"
                      />
                      In stock only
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
                        Clear filters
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
            ) : products.length === 0 ? (
              <>
                <MarketplaceEmptyState
                  onStartSelling={() => handleChooseIntent('seller')}
                  onBrowseStores={handleBrowseVerifiedStores}
                  onBrowseServices={() => setActiveView('services')}
                  storesLoading={isStoresLoading}
                />
                {/* An approved store is worth showing even before it lists its first
                    product, so the directory is not hidden behind the catalog empty state. */}
                {homeStores.length > 0 && (
                  <div className="mx-auto w-full max-w-[1280px] px-4 pb-12 sm:px-6">
                    <StoreSpotlight
                      stores={homeStores}
                      title="Verified stores"
                      onSelectStore={handleSelectStore}
                      onViewAll={() => setActiveView('stores')}
                    />
                  </div>
                )}
              </>
            ) : (
            <div className="mx-auto w-full max-w-[1280px] space-y-12 px-4 pb-12 pt-4 sm:space-y-16 sm:px-6 sm:pt-6">
              <HomeHero
                product={bestSellers[0] ?? products[0]}
                greeting={
                  firstName(activeUser?.name)
                    ? buildGreeting({ name: activeUser?.name }).salutation
                    : undefined
                }
                onSelect={setSelectedProduct}
                onShopAll={handleShopAll}
              />

              {bestSellers.length > 1 && (
                <section aria-label="Products">
                  <SectionHeading title={bestSellers.some((p) => p.soldCount > 0) ? 'Best sellers' : 'In the shop now'} action="Shop all" onAction={handleShopAll} />
                  <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-5">
                    {bestSellers.slice(1, 11).map((product, index) => (
                      <div key={product.id} className={index > 5 ? 'hidden lg:block' : undefined}>
                        {renderCard(product, index < 4)}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {homeShelves.slice(0, 2).map((shelf) => (
                <ProductShelf
                  key={shelf.category}
                  title={categoryLabel(shelf.category)}
                  products={shelf.items}
                  onViewAll={() => handleOpenAisle(shelf.category)}
                  renderCard={renderCard}
                />
              ))}

              <StoreSpotlight
                stores={homeStores}
                title="Verified stores"
                limit={3}
                onSelectStore={handleSelectStore}
                onViewAll={() => setActiveView('stores')}
              />

              {homeShelves.slice(2).map((shelf) => (
                <ProductShelf
                  key={shelf.category}
                  title={categoryLabel(shelf.category)}
                  products={shelf.items}
                  onViewAll={() => handleOpenAisle(shelf.category)}
                  renderCard={renderCard}
                />
              ))}

              <ArtisanStrip
                services={services}
                onBook={setSelectedServiceToBook}
                onViewAll={() => setActiveView('services')}
              />

              <InstallApp />

              {intent !== 'seller' && <SellBand onStart={() => handleChooseIntent('seller')} />}
            </div>
            )
          ) : (
            /* Filtered Catalog Grid */
            <div className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 sm:py-8">
              {/* Stores matching the search, shown without needing a listed product */}
              {!selectedStoreFilter && searchQuery.trim() && matchingStores.length > 0 && (
                <div className="mb-4">
                  <StoreSpotlight
                    stores={matchingStores}
                    title={`Stores matching “${searchQuery.trim()}”`}
                    subtitle="Browse a merchant's storefront directly"
                    onSelectStore={handleSelectStore}
                    onViewAll={() => setActiveView('stores')}
                  />
                </div>
              )}

              <div className="mb-5 flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-xl font-semibold tracking-tight text-[#12202C] dark:text-[#F1F5F9] sm:text-2xl">
                    {searchQuery.trim()
                      ? `Results for “${searchQuery.trim()}”`
                      : selectedStoreFilter
                        ? 'In this store'
                        : selectedCategory === 'All'
                          ? 'All products'
                          : selectedCategory}
                  </h2>
                  <p className="mt-0.5 text-sm text-[#5B6B78] dark:text-slate-400">
                    {filteredProducts.length} item{filteredProducts.length === 1 ? '' : 's'}
                  </p>
                </div>
                {/* A storefront has its own sort control in its filter bar. */}
                {!selectedStoreFilter && filteredProducts.length > 1 && (
                  <select
                    value={sortBy}
                    onChange={(event) => setSortBy(event.target.value as typeof sortBy)}
                    aria-label="Sort products"
                    className="h-10 shrink-0 rounded-full border border-[#C9D3DB] bg-transparent px-3 text-sm font-medium text-[#12202C] dark:border-slate-600 dark:bg-[#0F1B26] dark:text-slate-100 cursor-pointer"
                  >
                    {(selectedCategory !== 'All' || searchQuery.trim()) && <option value="featured">Featured</option>}
                    <option value="sold">Best selling</option>
                    <option value="price-asc">Lowest price</option>
                    <option value="price-desc">Highest price</option>
                    <option value="rating">Top rated</option>
                  </select>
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
                    {matchingStores.length > 0 ? 'No products match this search' : 'No items found matching criteria'}
                  </h3>
                  {matchingStores.length > 0 && (
                    <p className="text-xs text-[#5B6B78] dark:text-slate-400">
                      The matching stores above are live — visit one to see what they offer.
                    </p>
                  )}
                  <button
                    onClick={() => {
                      setSelectedCategory('All');
                      setSearchQuery('');
                    }}
                    className="px-3.5 py-1.5 bg-[#0B3B60] dark:bg-[#00875A] text-white rounded-full text-xs font-bold hover:bg-[#002541] dark:hover:bg-[#00704A] mt-2 cursor-pointer"
                  >
                    Reset Filter
                  </button>
                </div>
              ) : (
                <div
                  id="catalog-results"
                  className="grid scroll-mt-32 grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-5"
                >
                  {filteredProducts.map((product, index) => (
                    <React.Fragment key={product.id}>{renderCard(product, index < 4)}</React.Fragment>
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
          className="md:hidden fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] left-0 right-0 z-30 bg-[#002541]/95 dark:bg-[#091118]/95 backdrop-blur-md text-white px-3 sm:px-4 py-2 shadow-[0_-2px_10px_rgba(0,0,0,0.2)] flex items-center justify-between border-t border-[#144b77] transition-all"
        >
          <div>
            <div className="text-[10px] text-[#7fa6d0] font-semibold uppercase tracking-wide">
              {totalCartCount} item{totalCartCount > 1 ? 's' : ''} in cart
            </div>
            <div className="text-xs sm:text-sm font-extrabold tabular-nums text-white">
              SLE {new Intl.NumberFormat('en-US').format(totalCartAmount)}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              onClick={() => setIsCartOpen(true)}
              className="px-2.5 sm:px-3 py-1.5 bg-[#082d49] border border-[#144b77] hover:bg-[#0b3b60] rounded text-xs font-bold transition-colors cursor-pointer"
            >
              View Cart
            </button>
            <button
              onClick={() => setIsCheckoutOpen(true)}
              className="px-3.5 sm:px-4 py-1.5 bg-[#00875A] hover:bg-[#00704a] text-white rounded text-xs font-extrabold shadow-sm transition-colors cursor-pointer"
            >
              Checkout
            </button>
          </div>
        </div>
      )}

      {/* Institutional Trust Footer */}
      <Footer
        onOpenLocationPicker={() => setIsLocationPickerOpen(true)}
        onOpenMerchantHub={handleOpenMerchantHub}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
        onOpenRiderQueue={() => setIsRiderQueueOpen(true)}
        onOpenLegal={(docId) => {
          if (docId) setActiveLegalDocId(docId);
          setIsLegalModalOpen(true);
        }}
        onOpenCMS={isAdmin ? handleOpenCMS : undefined}
        onOpenStoreApprovals={isAdmin ? handleOpenApprovals : undefined}
      />

      {/* Mobile Bottom Navigation Dock */}
      <MobileBottomBar
        activeView={activeView}
        onSelectView={setActiveView}
        onSelectCategory={handleBrowseCategory}
        cartCount={totalCartCount}
        onOpenCart={() => setIsCartOpen(true)}
        currentUser={activeUser}
        onOpenWhatsAppAuth={handleOpenAuthModal}
      />

      {/* Modals & Slide-Overs */}
      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={(prod, qty, variant) => handleAddToCart(prod, qty, undefined, variant)}
          onFastBuy={handleFastBuy}
          currentLocation={currentLocation}
          onOpenLocationPicker={() => setIsLocationPickerOpen(true)}
          isWishlisted={isWishlisted(selectedProduct)}
          onToggleWishlist={handleToggleWishlist}
        />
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
        />
        </MountWhenOpened>
      )}

      {/* Cart Drawer */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveFromCart}
        onProceedToCheckout={() => setIsCheckoutOpen(true)}
        currentLocation={currentLocation}
      />

      {/* Wishlist Drawer */}
      <WishlistDrawer
        isOpen={isWishlistOpen}
        onClose={() => setIsWishlistOpen(false)}
        wishlist={wishlist}
        onRemoveFromWishlist={handleRemoveFromWishlist}
        onAddToCart={(p) => handleAddToCart(p, 1)}
      />

      {/* Multi-Step Checkout Modal */}
      <MountWhenOpened open={isCheckoutOpen}>
        <CheckoutModal
          isOpen={isCheckoutOpen}
          onClose={() => setIsCheckoutOpen(false)}
          cartItems={cartItems}
          currentLocation={currentLocation}
          initialPaymentMethod={checkoutInitialMethod}
          onOrderSuccess={handleOrderSuccess}
          currentUser={activeUser}
          onOpenAuth={() => handleOpenAuthModal('signin')}
        />
      </MountWhenOpened>

      {/* Notification center: order, payment, service and system updates. */}
      <NotificationInbox
        isOpen={isNotificationInboxOpen}
        onClose={() => setIsNotificationInboxOpen(false)}
        orders={activeUser ? allOrders : undefined}
        onOpenOrder={(order) => {
          setIsNotificationInboxOpen(false);
          setTrackingOrder(order);
          setIsOrderTrackingOpen(true);
        }}
        onMarkAllRead={notifications.markAllRead}
        onRead={notifications.markRead}
      />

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
          onOpenOrder={() => {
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

      {/* Minimalist Authentication Modal (Google, Facebook, Apple) */}
      <WhatsAppAuthModal
        isOpen={isWhatsAppAuthOpen}
        onClose={handleCloseAuth}
        currentUser={activeUser}
        onLogout={handleLogout}
        onOpenTerms={() => setIsLegalModalOpen(true)}
        onOpenPrivacy={() => setIsLegalModalOpen(true)}
        onOpenAdmin={isAdmin ? handleOpenCMS : undefined}
        initialTab={authInitialTab}
        initialEmailMode={authInitialEmailMode}
      />

      {/* Order Confirmation Receipt Modal */}
      <OrderConfirmationModal
        order={confirmedOrder}
        onClose={() => setConfirmedOrder(null)}
        onTrackOrder={(order) => {
          setConfirmedOrder(null);
          setTrackingOrder(order);
          setIsOrderTrackingOpen(true);
        }}
      />

      {/* Live Order Tracker Modal */}
      {isOrderTrackingOpen && (
        <MountWhenOpened open>
        <OrderTrackingModal
          orders={allOrders}
          activeOrder={trackingOrder}
          currentUser={activeUser}
          onOpenRiderQueue={() => {
            setIsOrderTrackingOpen(false);
            setIsRiderQueueOpen(true);
          }}
          onClose={() => {
            setIsOrderTrackingOpen(false);
            setTrackingOrder(null);
          }}
        />
        </MountWhenOpened>
      )}

      {/* A courier's assigned runs, read by the dispatch phone number */}
      <MountWhenOpened open={isRiderQueueOpen}>
        <RiderRunQueue
          isOpen={isRiderQueueOpen}
          onClose={() => setIsRiderQueueOpen(false)}
          onShowToast={showToast}
        />
      </MountWhenOpened>


      {/* 3-Track Merchant Hub: Create Store, Single Item, Blue-Collar Service */}
      <MountWhenOpened open={isMerchantHubOpen}>
        <MerchantHubModal
          isOpen={isMerchantHubOpen}
          onClose={() => {
            setIsMerchantHubOpen(false);
            // An approval, or a product saved from the dashboard, may have landed while the
            // hub was open, so pick both the merchant's store and the public catalog up.
            void refreshMyStore();
            void refreshCatalog();
          }}
          onAddProduct={handleAddNewProduct}
          onAddStore={handleAddNewStore}
          onAddService={handleAddNewService}
          onOpenCMS={isAdmin ? handleOpenCMS : undefined}
          currentUser={activeUser}
          products={products}
          stores={stores}
          onOpenAuth={() => handleOpenAuth('login')}
          initialTab={merchantHubTab}
          onApplicationsUpdated={handleApplicationsUpdated}
          onViewStorefront={(store) => {
            setIsMerchantHubOpen(false);
            handleSelectStore(store);
          }}
        />
      </MountWhenOpened>

      {/* Location Picker Modal */}
      {isLocationPickerOpen && (
        <LocationPickerModal
          currentLocation={currentLocation}
          onSelectLocation={(loc) => {
            setCurrentLocation(loc);
            saveLocationId(loc.id);
            showToast(`Delivery destination set to ${loc.name}`);
          }}
          onClose={() => setIsLocationPickerOpen(false)}
        />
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
      <ChatbotWidget
        onOpenMerchantHub={handleOpenMerchantHub}
        raised={cartItems.length > 0}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
        onOpenLocationPicker={() => setIsLocationPickerOpen(true)}
        onSelectCategory={(cat) => {
          setSelectedCategory(cat);
          setActiveView('marketplace');
        }}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenAuth={() => handleOpenAuth('login')}
      />

      {/* Administrative Content Management System (CMS) */}
      <MountWhenOpened open={isCMSOpen && isAdmin}>
        <AdminCMSModal
          isOpen={isCMSOpen && isAdmin}
          onClose={handleCloseCMS}
          products={products}
          stores={stores}
          services={services}
          onUpdateProduct={handleUpdateProductCMS}
          onCreateProduct={handleCreateProductCMS}
          onDeleteProduct={handleDeleteProductCMS}
          onResetCatalog={handleResetCatalogCMS}
          onShowToast={showToast}
          onOpenStoreApprovals={handleOpenApprovalsFromCMS}
          onOpenDisputes={handleOpenDisputesFromCMS}
        />
      </MountWhenOpened>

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
          onTrack={() => {
            if (milestoneOrder) {
              setTrackingOrder(milestoneOrder);
              setIsOrderTrackingOpen(true);
            }
            dismissMilestone();
          }}
          onDismiss={dismissMilestone}
        />
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom,0px))] md:bottom-22 right-4 sm:right-6 z-50 bg-[#002541] text-white px-4 py-2.5 rounded shadow-xl border border-[#144b77] flex items-center gap-2.5 text-xs animate-in slide-in-from-bottom duration-200 max-w-[calc(100vw-2rem)]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#8df7c1] shrink-0" />
          <span className="font-semibold">{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
