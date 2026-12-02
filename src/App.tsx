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
  ProductDetailModal 
} from './components/ProductDetailModal';
import { 
  CartDrawer 
} from './components/CartDrawer';
import { 
  CheckoutModal 
} from './components/CheckoutModal';
import { 
  OrderConfirmationModal 
} from './components/OrderConfirmationModal';
import { 
  OrderTrackingModal 
} from './components/OrderTrackingModal';
import { 
  MerchantHubModal 
} from './components/MerchantHubModal';
import { 
  LocationPickerModal 
} from './components/LocationPickerModal';
import { 
  WishlistDrawer 
} from './components/WishlistDrawer';
import { 
  BlueCollarServicesView 
} from './components/BlueCollarServicesView';
import { WelcomeGreeting } from './components/WelcomeGreeting';
import { 
  ServiceBookingModal 
} from './components/ServiceBookingModal';
import { 
  StoresDirectoryView 
} from './components/StoresDirectoryView';
import { StoreSpotlight } from './components/StoreSpotlight';
import { StorefrontCatalogSkeleton, StorefrontEmptyState } from './components/StorefrontEmptyState';
import { MarketplaceCatalogSkeleton, MarketplaceEmptyState } from './components/MarketplaceEmptyState';
import { 
  PropertyVehiclesView 
} from './components/PropertyVehiclesView';
import PhotographyCreditsView from './components/PhotographyCreditsView';
import { 
  ChatbotWidget 
} from './components/ChatbotWidget';
import { 
  Footer 
} from './components/Footer';
import { 
  WhatsAppAuthModal 
} from './components/WhatsAppAuthModal';
import { LegalModal } from './components/LegalModal';
import { MobileBottomBar } from './components/MobileBottomBar';
import { AdminCMSModal } from './components/AdminCMSModal';
import { AdminStoreApprovals } from './components/AdminStoreApprovals';
import { AuthHealthBanner } from './components/AuthHealthBanner';
import { ApplicationInbox } from './components/ApplicationInbox';
import { IntentChooser, IntentSwitcher } from './components/IntentChooser';
import { getInitialTheme, applyTheme, ThemeMode } from './lib/theme';
import { cartItemKey, getProductOptions, withAddedCartLine } from './lib/productOptions';
import { productMatchesQuery, productSearchScore, storeMatchesQuery } from './lib/search';
import { HOMEPAGE_SECTION_CATEGORIES } from './lib/categories';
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

import { 
  Category,
  Product, 
  CartItem, 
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
import { api, setClerkTokenProvider, type StoreSubmission } from './services/api';
import { 
  PackageSearch,
  Search,
  Link2,
  CheckCircle2,
  Building2,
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

/** Addresses that belong to the property track (short stays, estates, land, vehicles). */
const PROPERTY_PATHS = ['/property', '/properties', '/real-estate', '/vehicles', '/land', '/stays'];

/** Whether a product belongs to a storefront: store id first, then the full seller name. */
function belongsToStore(product: Product, store: VendorStore): boolean {
  if (product.storeId === store.id) return true;
  const seller = product.sellerName.trim().toLowerCase();
  const name = store.name.trim().toLowerCase();
  return seller === name || seller.includes(name);
}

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

/** Public storefront links look like /stores/<slug>; /store/<slug> is accepted too. */
const STORE_LINK_PATH = /^\/stores?\/([^/]+)\/?$/i;

type StoreSort = 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'sold';
const STORE_SORTS: StoreSort[] = ['featured', 'price-asc', 'price-desc', 'rating', 'sold'];

interface StorefrontFilterState {
  q: string;
  category: Category;
  sort: StoreSort;
  stock: boolean;
}

/** Builds the shareable storefront path, with filters only when they differ from default. */
function storefrontPath(store: VendorStore, filters: StorefrontFilterState): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.category !== 'All') params.set('category', filters.category);
  if (filters.sort !== 'featured') params.set('sort', filters.sort);
  if (filters.stock) params.set('stock', '1');
  const query = params.toString();
  return `/stores/${encodeURIComponent(store.slug)}${query ? `?${query}` : ''}`;
}

/** Reads filters from a storefront URL so a shared link reopens exactly that view. */
function storefrontFiltersFromLocation(): StorefrontFilterState | null {
  if (typeof window === 'undefined' || !storeSlugFromLocation()) return null;
  const params = new URLSearchParams(window.location.search);
  const category = params.get('category');
  const sort = params.get('sort');
  return {
    q: params.get('q') ?? '',
    category: (category || 'All') as Category,
    sort: STORE_SORTS.includes(sort as StoreSort) ? (sort as StoreSort) : 'featured',
    stock: params.get('stock') === '1',
  };
}

const storeSlugFromLocation = (): string | null => {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(STORE_LINK_PATH);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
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

  const handleOpenMerchantHub = (tab: 'store' | 'single_product' | 'service' | 'applications' | 'dashboard' = 'store') => {
    // Seller tools are unlocked only by the Selling experience. This guard keeps every
    // entry point (store buttons, footer link, chatbot) behind that choice, including ones
    // added later.
    // Offering a service belongs to both the Services and Selling experiences; the store
    // and product tracks stay in Selling only.
    const servicePath = tab === 'service' && intent === 'service';
    if (intent !== 'seller' && !servicePath) {
      showToast('Switch to the Services or Selling experience to use seller tools');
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
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [inboxReadIds, setInboxReadIds] = useState<Record<string, true>>({});

  useEffect(() => {
    if (!activeUser) {
      setInboxReadIds({});
      return;
    }
    setInboxReadIds(readInboxReadIds(activeUser.id));
  }, [activeUser?.id]);

  const inboxMessages = useMemo(
    () => buildApplicationInbox(myApplications, inboxReadIds),
    [myApplications, inboxReadIds],
  );
  const inboxUnreadCount = useMemo(
    () => inboxMessages.filter((message) => message.unread).length,
    [inboxMessages],
  );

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

  /**
   * An admin decision can land while the merchant keeps browsing, so the queue is
   * re-read when the tab regains focus and quietly once a minute. This keeps the inbox
   * badge accurate without a reload; failures leave the last known state in place.
   */
  useEffect(() => {
    if (!activeUser) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void refreshMyStore();
    };
    window.addEventListener('focus', refreshIfVisible);
    const timer = window.setInterval(refreshIfVisible, 60_000);
    return () => {
      window.removeEventListener('focus', refreshIfVisible);
      window.clearInterval(timer);
    };
  }, [activeUser, refreshMyStore]);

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

  // An approval can land while a shopper keeps browsing, so the catalog is refreshed
  // when the tab regains focus and quietly once a minute. Without this a newly approved
  // store or product only appeared after a full reload.
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void refreshCatalog();
    };
    window.addEventListener('focus', refreshIfVisible);
    const timer = window.setInterval(refreshIfVisible, 60_000);
    return () => {
      window.removeEventListener('focus', refreshIfVisible);
      window.clearInterval(timer);
    };
  }, [refreshCatalog]);

  // 1. Navigation View Mode ('marketplace' | 'services' | 'stores' | 'property')
  const [activeView, setActiveView] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'marketplace';
    // A reload on /services, /stores or a property deep link reopens that view.
    return viewFromPath(window.location.pathname.toLowerCase()) ?? 'marketplace';
  });

  // The visitor's chosen experience. First-time visitors are asked once; afterwards the
  // choice is remembered and can be switched from the experience bar.
  const [intent, setIntent] = useState<VisitorIntent | null>(() => readStoredIntent());
  const [isIntentChooserOpen, setIsIntentChooserOpen] = useState<boolean>(() => readStoredIntent() === null);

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
  // Filters open straight from a shared storefront URL on first paint.
  const initialStorefrontFilters = useMemo(() => storefrontFiltersFromLocation(), []);
  const [selectedCategory, setSelectedCategory] = useState<Category>(initialStorefrontFilters?.category ?? 'All');
  const [searchQuery, setSearchQuery] = useState(initialStorefrontFilters?.q ?? '');
  const [currentLocation, setCurrentLocation] = useState<LocationNode>(SIERRA_LEONE_LOCATIONS[0]);
  const [selectedStoreFilter, setSelectedStoreFilter] = useState<VendorStore | null>(null);
  // A selected storefront renders its own catalog from the store API, so items are not
  // guessed from the seller name on marketplace products.
  const [storeCatalog, setStoreCatalog] = useState<Product[] | null>(null);
  const [isStoreCatalogLoading, setIsStoreCatalogLoading] = useState(false);

  // A public storefront link (the one in the approval email) opens that store's catalog
  // view directly. The directory loads first, so this applies once the store is known.
  const appliedStoreLinkRef = useRef(false);
  useEffect(() => {
    if (appliedStoreLinkRef.current) return;
    const slug = storeSlugFromLocation();
    if (!slug) return;
    const match = stores.find((store) => store.slug.toLowerCase() === slug.toLowerCase());
    if (!match) return;
    appliedStoreLinkRef.current = true;
    setSelectedStoreFilter(match);
    setActiveView('marketplace');
  }, [stores]);

  // Load the selected store's catalog from the store API. A late answer for a store the
  // shopper has already navigated away from is dropped, so it cannot replace the view.
  useEffect(() => {
    if (!selectedStoreFilter) {
      setStoreCatalog(null);
      setIsStoreCatalogLoading(false);
      return;
    }
    let cancelled = false;
    setIsStoreCatalogLoading(true);
    const key = selectedStoreFilter.slug || selectedStoreFilter.id;
    void api.getStore(key).then((result) => {
      if (cancelled) return;
      setStoreCatalog(result
        ? result.products.map((product) => ({
            ...product,
            category: categorizeProduct({
              category: product.category,
              title: product.title,
              description: product.description,
            }),
          }))
        : null);
      setIsStoreCatalogLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedStoreFilter]);
  
  // Filtering & Sorting
  const [sortBy, setSortBy] = useState<StoreSort>(initialStorefrontFilters?.sort ?? 'featured');
  const [onlyVerified, setOnlyVerified] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(initialStorefrontFilters?.stock ?? false);

  // Keep the address bar in step with the storefront: /stores/<slug> carries the search,
  // category, sort and stock filters, so the link can be shared or reloaded as-is. Filter
  // changes replace the entry; opening a store adds one so Back returns to the directory.
  const storeUrlRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (selectedStoreFilter) {
      const next = storefrontPath(selectedStoreFilter, {
        q: searchQuery,
        category: selectedCategory,
        sort: sortBy,
        stock: inStockOnly,
      });
      const current = `${window.location.pathname}${window.location.search}`;
      if (current !== next) {
        window.history[storeUrlRef.current ? 'replaceState' : 'pushState']({}, '', next);
      }
      storeUrlRef.current = selectedStoreFilter.slug;
      return;
    }
    if (storeUrlRef.current) {
      storeUrlRef.current = null;
      window.history.replaceState({}, '', VIEW_PATHS[activeView] ?? '/');
    }
  }, [selectedStoreFilter, searchQuery, selectedCategory, sortBy, inStockOnly, activeView]);

  // Back/Forward into a shared storefront URL restores the store and the filters it names.
  useEffect(() => {
    const applyStorefrontFromUrl = () => {
      const slug = storeSlugFromLocation();
      if (!slug) return;
      const store = stores.find((candidate) => candidate.slug.toLowerCase() === slug.toLowerCase());
      if (!store) return;
      const filters = storefrontFiltersFromLocation();
      if (filters) {
        setSearchQuery(filters.q);
        setSelectedCategory(filters.category);
        setSortBy(filters.sort);
        setInStockOnly(filters.stock);
      }
      setSelectedStoreFilter(store);
      setActiveView('marketplace');
    };
    window.addEventListener('popstate', applyStorefrontFromUrl);
    return () => window.removeEventListener('popstate', applyStorefrontFromUrl);
  }, [stores]);

  // Cart & Wishlist
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [wishlist, setWishlist] = useState<Product[]>([]);

  // Modals & Drawers
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedServiceToBook, setSelectedServiceToBook] = useState<BlueCollarService | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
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
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [activeLegalDocId, setActiveLegalDocId] = useState('terms-of-service');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  // The order whose live status the shopper just tapped through to. Kept apart from
  // confirmedOrder so closing the tracker does not reopen the confirmation receipt.
  const [trackingOrder, setTrackingOrder] = useState<Order | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);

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
    if (!selectedStoreFilter || typeof window === 'undefined') return;
    const path = storefrontPath(selectedStoreFilter, {
      q: searchQuery,
      category: selectedCategory,
      sort: sortBy,
      stock: inStockOnly,
    });
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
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
        ? 'Selling experience: open your store, listings and services'
        : next === 'service'
          ? 'Service experience: find and book certified artisans'
          : 'Buying experience: browse verified products',
    );
  };

  /** Seller tools stay hidden outside the Selling experience, so guide the visitor there. */
  const handleSellerOnlyHint = () => {
    showToast('Switch to the Selling experience to open the seller hub');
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

  // Items the selected storefront has right now. The server catalog is authoritative once
  // it arrives; until then the already-loaded products that belong to the store keep the
  // filter bar and counts truthful instead of reading zero during the request.
  const storefrontItems = useMemo(() => {
    if (!selectedStoreFilter) return [];
    if (storeCatalog) return storeCatalog;
    return products.filter((p) => belongsToStore(p, selectedStoreFilter));
  }, [selectedStoreFilter, storeCatalog, products]);

  // Filtered & Sorted products. A chosen storefront uses its own items; the global product
  // list only fills in while that read is in flight or unavailable.
  const filteredProducts = useMemo(() => {
    const source = selectedStoreFilter ? storefrontItems : products;
    return source.filter((p) => {
      // Store filter if set. Approved stores list their items against their own id or
      // full shop name, so compare both instead of a truncated name prefix.
      if (selectedStoreFilter && !belongsToStore(p, selectedStoreFilter)) return false;
      // Category filter
      if (selectedCategory !== 'All' && p.category !== selectedCategory) {
        return false;
      }
      // Search query: whole-word matching keeps "rice" from finding "price".
      if (searchQuery.trim() && !productMatchesQuery(p, searchQuery)) return false;
      // Verified only
      if (onlyVerified && !p.isVerifiedSeller) return false;
      // In stock only
      if (inStockOnly && p.stockCount <= 0) return false;

      return true;
    }).sort((a, b) => {
      // An active search leads with the closest match; an explicit sort still wins.
      if (searchQuery.trim() && sortBy === 'featured') {
        return productSearchScore(b, searchQuery) - productSearchScore(a, searchQuery);
      }
      if (sortBy === 'price-asc') return a.priceSLE - b.priceSLE;
      if (sortBy === 'price-desc') return b.priceSLE - a.priceSLE;
      if (sortBy === 'rating') return b.rating - a.rating;
      if (sortBy === 'sold') return b.soldCount - a.soldCount;
      return 0;
    });
  }, [products, storeCatalog, selectedCategory, searchQuery, onlyVerified, inStockOnly, sortBy, selectedStoreFilter]);

  // Search covers the store directory too: an approved store may not have listed a
  // product yet, so its shop name has to be findable on its own.
  const matchingStores = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return stores.filter((store) => storeMatchesQuery(store, q));
  }, [stores, searchQuery]);

  // Approved merchant shopfronts, newest decision first, lead the homepage shelf so a
  // merchant who was just approved is visible without a manual search.
  const homeStores = useMemo(() => {
    const approvedAt = (store: VendorStore) => {
      const time = store.createdAt ? Date.parse(store.createdAt) : NaN;
      return Number.isNaN(time) ? 0 : time;
    };
    return [...stores].sort((a, b) => approvedAt(b) - approvedAt(a));
  }, [stores]);

  // Categories actually stocked by the selected storefront, so its filter can never
  // dead-end on a category the shop does not sell.
  const storefrontCategories = useMemo(() => {
    if (!selectedStoreFilter) return [];
    return [...new Set(storefrontItems.map((p) => p.category))].sort();
  }, [selectedStoreFilter, storefrontItems]);

  // Sections for Minimalist Screenshot Layout when on default "All" view without active search/store filter
  const isSectionedHome = activeView === 'marketplace' && selectedCategory === 'All' && !searchQuery.trim() && !selectedStoreFilter && !onlyVerified && !inStockOnly && sortBy === 'featured';

  // Every live listing belongs on the homepage. Products in a category without its own
  // section ("Others" or an older label) are collected here so they cannot go missing.
  const moreProducts = useMemo(
    () => products.filter((p) => !HOMEPAGE_SECTION_CATEGORIES.includes(p.category)),
    [products],
  );

  const fashionProducts = useMemo(() => products.filter((p) => p.category === 'Fashion & Footwear'), [products]);
  const solarProducts = useMemo(() => products.filter((p) => p.category === 'Solar & Power'), [products]);
  const phoneProducts = useMemo(() => products.filter((p) => p.category === 'Phones & Tablets'), [products]);
  const homeProducts = useMemo(() => products.filter((p) => p.category === 'Home & Living'), [products]);
  const techProducts = useMemo(() => products.filter((p) => p.category === 'Electronics & Audio'), [products]);
  const groceryProducts = useMemo(() => products.filter((p) => p.category === 'Groceries & Non-Perishables'), [products]);
  const furnitureProducts = useMemo(() => products.filter((p) => p.category === 'Home & Office Furniture'), [products]);
  const applianceProducts = useMemo(() => products.filter((p) => p.category === 'Appliances & Utensils'), [products]);
  const beautyProducts = useMemo(() => products.filter((p) => p.category === 'Beauty, Perfumes & Hygiene'), [products]);
  const babyProducts = useMemo(() => products.filter((p) => p.category === 'Baby & Kids Toys'), [products]);
  const sportsProducts = useMemo(() => products.filter((p) => p.category === 'Sports Gears & Jerseys'), [products]);
  const toolsProducts = useMemo(() => products.filter((p) => p.category === 'Power Tools & Safety Gear'), [products]);
  const vehicleProducts = useMemo(() => products.filter((p) => p.category === 'Vehicles & E-Bikes'), [products]);
  const booksArtProducts = useMemo(() => products.filter((p) => p.category === 'Books, Art & Stationery'), [products]);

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
    setCartItems((prev) => withAddedCartLine(prev, product, quantity, variant));
    showToast(
      `Added "${product.title.slice(0, 24)}..."${variant ? ` (${variant})` : ''} to cart`,
    );
  };

  const handleUpdateQuantity = (lineKey: string, quantity: number) => {
    if (quantity <= 0) {
      handleRemoveFromCart(lineKey);
      return;
    }
    setCartItems((prev) =>
      prev.map((item) =>
        cartItemKey(item) === lineKey ? { ...item, quantity } : item
      )
    );
  };

  const handleRemoveFromCart = (lineKey: string) => {
    setCartItems((prev) => prev.filter((item) => cartItemKey(item) !== lineKey));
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
    setCartItems((prev) => withAddedCartLine(prev, product, quantity, variant));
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
    setCartItems([]);
    setIsCheckoutOpen(false);
    setConfirmedOrder(newOrder);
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

  const totalCartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalCartAmount = cartItems.reduce(
    (sum, item) => sum + item.product.priceSLE * item.quantity,
    0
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
        onSelectCategory={setSelectedCategory}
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
      {/* Chosen experience bar: visible on every view so shoppers can switch easily. */}
      {intent && <IntentSwitcher intent={intent} onSelect={handleChooseIntent} />}

      {/* VIEW: BLUE-COLLAR SERVICES */}
      {activeView === 'services' && (
        <BlueCollarServicesView
          services={services}
          onBookService={(srv) => setSelectedServiceToBook(srv)}
          onOpenRegisterModal={() => handleOpenMerchantHub('service')}
          showRegisterCta={intent !== 'buyer'}
        />
      )}

      {/* VIEW: STORES DIRECTORY */}
      {activeView === 'stores' && (
        <StoresDirectoryView
          stores={stores}
          onSelectStore={handleSelectStore}
          onOpenCreateStore={() => setIsMerchantHubOpen(true)}
          showCreateStoreCta={intent === 'seller'}
          isLoading={isStoresLoading}
        />
      )}

      {/* VIEW: PROPERTY, LAND & VEHICLES */}
      {activeView === 'property' && <PropertyVehiclesView onOpenCredits={() => setActiveView('credits')} />}

      {/* VIEW: PHOTOGRAPHY CREDITS (licences behind the seeded listing photos) */}
      {activeView === 'credits' && <PhotographyCreditsView onBack={() => setActiveView('property')} />}

      {/* VIEW: MARKETPLACE PRODUCTS (CLEAN, MINIMALIST SHOP-BY-CATEGORY LAYOUT) */}
      {activeView === 'marketplace' && (
        <>
          {/* Seller shortcuts are part of the Selling experience only: a visitor shopping
              or hiring services never sees "Create Store" or listing tools. */}
          {intent === 'seller' && !activeUser && (
            <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-3">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#00875A]/35 bg-[#F0FBF6] px-3 py-2 shadow-2xs dark:border-[#00875A]/50 dark:bg-[#0E2A22]">
                <p className="mr-auto min-w-0 text-[11px] font-semibold text-[#00704A] dark:text-[#8df7c1]">
                  Selling on ABU: open a verified store, list products or offer artisan services.
                </p>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('store')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#00875A] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#00704A] cursor-pointer"
                >
                  <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Start selling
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
                  {isShopApproved ? 'My Store' : 'Create Store'}
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('single_product')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#00875A]/45 px-3 text-[11px] font-bold text-[#00704A] transition-colors hover:bg-[#00875A]/10 dark:text-[#8df7c1] cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                  List Product
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenMerchantHub('service')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#00875A]/45 px-3 text-[11px] font-bold text-[#00704A] transition-colors hover:bg-[#00875A]/10 dark:text-[#8df7c1] cursor-pointer"
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  Offer Service
                </button>
                {userStore && userStoreNote && (
                  <p className="w-full min-w-0 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <span className="font-bold">Note from the review team:</span>{' '}
                    <span className="break-words">{userStoreNote}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* A warm, time-aware hello for whoever is browsing the home page. */}
          {isSectionedHome && <WelcomeGreeting name={activeUser?.name} />}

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
            </div>
          )}

          {/* Sectioned Feed matching Screenshot */}
          {isSectionedHome ? (
            isProductsLoading ? (
              <MarketplaceCatalogSkeleton />
            ) : products.length === 0 ? (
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
                      title="Verified Stores & Showrooms"
                      subtitle="Newly approved merchants appear first"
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
                    Top Picks & Best Sellers
                  </h2>
                  <button
                    onClick={() => setSortBy('sold')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    View All
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
                  {products.slice(0, 6).map((prod, idx) => (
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

              {/* SECTION: Verified Storefronts (newly approved merchants lead) */}
              <StoreSpotlight
                stores={homeStores}
                title="Verified Stores & Showrooms"
                subtitle="Newly approved merchants appear first"
                onSelectStore={handleSelectStore}
                onViewAll={() => setActiveView('stores')}
              />

              {/* SECTION 2: Fashion & Footwear (West African Couture & Leather) */}
              <section className="w-full">
                <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <Sparkles className="w-4 h-4 text-[#D84315] shrink-0" />
                    <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                      Fashion & Footwear Spotlight
                    </h2>
                  </div>
                  <button
                    onClick={() => setSelectedCategory('Fashion & Footwear')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    View All ({fashionProducts.length})
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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

              {/* SECTION 3: Solar & Power Backup */}
              <section className="w-full">
                <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <Sun className="w-4 h-4 text-[#FF6600] shrink-0" />
                    <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                      Solar & Power Backup Systems
                    </h2>
                  </div>
                  <button
                    onClick={() => setSelectedCategory('Solar & Power')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    View All ({solarProducts.length})
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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

              {/* SECTION 4: Phones & Technology */}
              <section className="w-full">
                <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <Smartphone className="w-4 h-4 text-[#00875A] shrink-0" />
                    <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                      Phones & Mobile Tech
                    </h2>
                  </div>
                  <button
                    onClick={() => setSelectedCategory('Phones & Tablets')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    View All ({phoneProducts.length})
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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

              {/* SECTION 5: Audio & Gear */}
              <section className="w-full">
                <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <Headphones className="w-4 h-4 text-[#7A1CAC] shrink-0" />
                    <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                      Electronics & Audio Gear
                    </h2>
                  </div>
                  <button
                    onClick={() => setSelectedCategory('Electronics & Audio')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    View All ({techProducts.length})
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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

              {/* SECTION 6: Home & Kitchen Living */}
              <section className="w-full">
                <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <UtensilsCrossed className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8] shrink-0" />
                    <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                      Home & Kitchen Living
                    </h2>
                  </div>
                  <button
                    onClick={() => setSelectedCategory('Home & Living')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    View All ({homeProducts.length})
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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

              {/* SECTION: Groceries & Non-Perishable Foods */}
              {groceryProducts.length > 0 && (
                <section className="w-full">
                  <div className="flex items-center justify-between mb-3 border-b border-[#E7ECF0] dark:border-[#1E2E3D] pb-2 gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                      <ShoppingBag className="w-4 h-4 text-[#059669] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        Groceries, Pantry Foods & Beverages
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Groceries & Non-Perishables')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({groceryProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        Kitchen Utensils, Cookware & Home Appliances
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Appliances & Utensils')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({applianceProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                      <Armchair className="w-4 h-4 text-[#B45309] shrink-0" />
                      <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                        Home & Office Furniture (Lumbar Chairs & Desks)
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Home & Office Furniture')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({furnitureProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        Vehicles, E-Bikes & Electric Scooters
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Vehicles & E-Bikes')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({vehicleProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        Power Tools & Certified Safety Gear (Boots & Vests)
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Power Tools & Safety Gear')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({toolsProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        Sports Gears & Official Leone Stars Match Jerseys
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Sports Gears & Jerseys')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({sportsProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        Books, Sierra Leone Fine Art & Stationery Supplies
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Books, Art & Stationery')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({booksArtProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        Skincare, Arabian Oud Perfumes & Hygiene
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Beauty, Perfumes & Hygiene')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({beautyProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        Baby Essentials & Educational Kids Toys
                      </h2>
                    </div>
                    <button
                      onClick={() => setSelectedCategory('Baby & Kids Toys')}
                      className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      View All ({babyProducts.length})
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
                        More From The Marketplace
                      </h2>
                    </div>
                    <span className="text-xs font-semibold text-[#5A6872] dark:text-slate-400 shrink-0 whitespace-nowrap">
                      {moreProducts.length} {moreProducts.length === 1 ? 'listing' : 'listings'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3 md:gap-4 w-full">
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
              {services.length > 0 && (
              <section className="bg-white dark:bg-[#0F1B26] rounded-xl border border-[#E3E9EF] dark:border-[#1C2C3A] p-4 sm:p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-center justify-between mb-3 gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                    <Wrench className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8] shrink-0" />
                    <h2 className="abu-section-title text-[15px] sm:text-lg font-extrabold text-[#1A242D] dark:text-[#F1F5F9] tracking-tight truncate">
                      Blue-Collar Artisans On Call
                    </h2>
                  </div>
                  <button
                    onClick={() => setActiveView('services')}
                    className="text-xs text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <span>View All Artisans</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {services.slice(0, 3).map((srv) => (
                    <div
                      key={srv.id}
                      className="p-3 rounded border border-[#E7ECF0] dark:border-[#1E2E3D] bg-[#FAF9F6] dark:bg-[#0E1720] flex items-center justify-between gap-3 hover:border-[#0B3B60] dark:hover:border-[#38BDF8] transition-colors"
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-[#0B3B60] dark:text-[#38BDF8] bg-white dark:bg-[#15222E] px-1.5 py-0.5 rounded border border-[#E7ECF0] dark:border-[#223547]">
                          {srv.tradeCategory}
                        </span>
                        <h4 className="font-bold text-xs text-[#1A242D] dark:text-[#F1F5F9] mt-1 truncate">
                          {srv.providerName}
                        </h4>
                        <div className="text-[11px] text-[#5A6872] dark:text-slate-400">
                          Consultation: <strong className="text-[#0B3B60] dark:text-[#38BDF8]">SLE {srv.calloutFeeSLE}</strong> · {srv.locationHub}
                        </div>
                      </div>

                      <button
                        onClick={() => setSelectedServiceToBook(srv)}
                        className="px-2.5 py-1.5 bg-[#0B3B60] hover:bg-[#002541] dark:bg-[#00875A] dark:hover:bg-[#00704A] text-white rounded text-xs font-bold shrink-0 transition-colors cursor-pointer"
                      >
                        Book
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
                    title={`Stores matching “${searchQuery.trim()}”`}
                    subtitle="Browse a merchant's storefront directly"
                    onSelectStore={handleSelectStore}
                    onViewAll={() => setActiveView('stores')}
                  />
                </div>
              )}

              {/* Filter feedback row */}
              <div className="flex items-center justify-between mb-3 text-xs text-[#5A6872] dark:text-slate-400">
                <div>
                  Showing <strong className="text-[#0B3B60] dark:text-[#38BDF8]">{filteredProducts.length}</strong>{' '}
                  item{filteredProducts.length === 1 ? '' : 's'}
                  {selectedStoreFilter ? (
                    <> at <span className="font-semibold text-[#1A242D] dark:text-slate-200">{selectedStoreFilter.name}</span></>
                  ) : (
                    <> in <span className="font-semibold text-[#1A242D] dark:text-slate-200">{selectedCategory}</span></>
                  )}
                  {searchQuery.trim() && matchingStores.length > 0 && (
                    <> · <strong className="text-[#0B3B60] dark:text-[#38BDF8]">{matchingStores.length}</strong> store{matchingStores.length === 1 ? '' : 's'}</>
                  )}
                </div>
                {selectedCategory !== 'All' && (
                  <button
                    onClick={() => setSelectedCategory('All')}
                    className="text-[#0B3B60] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer"
                  >
                    Clear Filter
                  </button>
                )}
              </div>

              {selectedStoreFilter && filteredProducts.length === 0 ? (
                isStoreCatalogLoading && !storeCatalog ? (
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
          className="md:hidden fixed bottom-14 left-0 right-0 z-30 bg-[#002541]/95 dark:bg-[#091118]/95 backdrop-blur-md text-white px-3 sm:px-4 py-2 shadow-[0_-2px_10px_rgba(0,0,0,0.2)] flex items-center justify-between border-t border-[#144b77] transition-all"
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
        canSellIntent={intent === 'seller'}
        isAuthenticated={Boolean(activeUser)}
        onOpenOrderTracking={() => setIsOrderTrackingOpen(true)}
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
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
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
        <ServiceBookingModal
          service={selectedServiceToBook}
          onClose={() => setSelectedServiceToBook(null)}
          onBookingSuccess={(msg) => showToast(msg)}
        />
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
      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        cartItems={cartItems}
        currentLocation={currentLocation}
        initialPaymentMethod={checkoutInitialMethod}
        onOrderSuccess={handleOrderSuccess}
        currentUser={activeUser}
      />

      {/* Merchant application inbox: receipts and review decisions. */}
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
      />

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
        <OrderTrackingModal
          orders={orders}
          activeOrder={trackingOrder}
          onClose={() => {
            setIsOrderTrackingOpen(false);
            setTrackingOrder(null);
          }}
        />
      )}

      {/* 3-Track Merchant Hub: Create Store, Single Item, Blue-Collar Service */}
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
      <LegalModal
        isOpen={isLegalModalOpen}
        initialDocId={activeLegalDocId}
        onClose={() => setIsLegalModalOpen(false)}
      />

      {/* Functional & Responsive Q&A Chatbot */}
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
      />

      {/* Administrative Content Management System (CMS) */}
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
      />

      {/* First-visit experience chooser (also the gate for seller-only tools). */}
      <IntentChooser
        isOpen={isIntentChooserOpen}
        intent={intent}
        onChoose={handleChooseIntent}
      />

      {/* Store application review queue */}
      <AdminStoreApprovals
        isOpen={isApprovalsOpen}
        onClose={handleCloseApprovals}
        onShowToast={showToast}
        onReviewed={() => {
          void refreshCatalog();
        }}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 sm:bottom-22 right-4 sm:right-6 z-50 bg-[#002541] text-white px-4 py-2.5 rounded shadow-xl border border-[#144b77] flex items-center gap-2.5 text-xs animate-in slide-in-from-bottom duration-200 max-w-[calc(100vw-2rem)]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#8df7c1] shrink-0" />
          <span className="font-semibold">{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
