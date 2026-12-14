import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../services/api';
import { categorizeProduct } from '../lib/autoCategory';
import { rankProducts, rankStores } from '../lib/search';
import type { Category, Product, VendorStore, ViewMode } from '../types';

export type StoreSort = 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'sold';

const STORE_SORTS: StoreSort[] = ['featured', 'price-asc', 'price-desc', 'rating', 'sold'];

export interface StorefrontFilterState {
  q: string;
  category: Category;
  sort: StoreSort;
  stock: boolean;
}

/** Public storefront links look like /stores/<slug>; /store/<slug> is accepted too. */
const STORE_LINK_PATH = /^\/stores?\/([^/]+)\/?$/i;

/** Whether a product belongs to a storefront: store id first, then the full seller name. */
function belongsToStore(product: Product, store: VendorStore): boolean {
  if (product.storeId === store.id) return true;
  const seller = product.sellerName.trim().toLowerCase();
  const name = store.name.trim().toLowerCase();
  return seller === name || seller.includes(name);
}

/** Builds the shareable storefront path, with filters only when they differ from default. */
export function storefrontPath(store: VendorStore, filters: StorefrontFilterState): string {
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

export interface UseStorefrontOptions {
  /** The already-loaded catalog, used by the storefront filter bar while its own read runs. */
  products: Product[];
  /** Approved stores, so a storefront deep link can resolve a slug. */
  stores: VendorStore[];
  /** The stores a search lists: the shopper's own market. Defaults to `stores`. */
  searchStores?: VendorStore[];
  /** Opening a storefront leaves whatever view the visitor was on. */
  activeView: ViewMode;
  setActiveView: (view: ViewMode) => void;
  /** Canonical path of the current view, restored when a storefront closes. */
  viewPath: string;
}

export interface UseStorefrontResult {
  selectedCategory: Category;
  setSelectedCategory: (category: Category) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  sortBy: StoreSort;
  setSortBy: (sort: StoreSort) => void;
  onlyVerified: boolean;
  setOnlyVerified: (onlyVerified: boolean) => void;
  inStockOnly: boolean;
  setInStockOnly: (inStockOnly: boolean) => void;
  selectedStoreFilter: VendorStore | null;
  setSelectedStoreFilter: (store: VendorStore | null) => void;
  storeCatalog: Product[] | null;
  isStoreCatalogLoading: boolean;
  /** True once the open storefront's catalog read has settled, so the empty layout never
   *  flashes before that read has even started. */
  hasLoadedStoreCatalog: boolean;
  storefrontItems: Product[];
  filteredProducts: Product[];
  storefrontCategories: Category[];
  matchingStores: VendorStore[];
  isSectionedHome: boolean;
  /** Shareable URL for the open storefront and its active filters. */
  storefrontSharePath: string | null;
}

/**
 * Everything the marketplace catalog needs to filter, search and open a storefront: the
 * filter state, the store's own catalog, and the address-bar sync that makes a filtered
 * storefront linkable and shareable.
 */
export function useStorefront({
  products,
  stores,
  searchStores = stores,
  activeView,
  setActiveView,
  viewPath,
}: UseStorefrontOptions): UseStorefrontResult {
  // Filters open straight from a shared storefront URL on first paint.
  const initialFilters = useMemo(() => storefrontFiltersFromLocation(), []);
  const [selectedCategory, setSelectedCategory] = useState<Category>(
    initialFilters?.category ?? 'All',
  );
  const [searchQuery, setSearchQuery] = useState(initialFilters?.q ?? '');
  // Filtering follows the typed text a beat behind, so the box never stutters on a slow phone.
  const deferredQuery = useDeferredValue(searchQuery);
  const [selectedStoreFilter, setSelectedStoreFilter] = useState<VendorStore | null>(null);
  // A selected storefront renders its own catalog from the store API, so items are not
  // guessed from the seller name on marketplace products.
  const [storeCatalog, setStoreCatalog] = useState<Product[] | null>(null);
  const [isStoreCatalogLoading, setIsStoreCatalogLoading] = useState(false);
  const [hasLoadedStoreCatalog, setHasLoadedStoreCatalog] = useState(false);
  const [sortBy, setSortBy] = useState<StoreSort>(initialFilters?.sort ?? 'featured');
  const [onlyVerified, setOnlyVerified] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(initialFilters?.stock ?? false);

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
  }, [stores, setActiveView]);

  // Load the selected store's catalog from the store API. A late answer for a store the
  // shopper has already navigated away from is dropped, so it cannot replace the view.
  useEffect(() => {
    if (!selectedStoreFilter) {
      setStoreCatalog(null);
      setIsStoreCatalogLoading(false);
      setHasLoadedStoreCatalog(false);
      return;
    }
    let cancelled = false;
    setIsStoreCatalogLoading(true);
    setHasLoadedStoreCatalog(false);
    const key = selectedStoreFilter.slug || selectedStoreFilter.id;
    void api.getStore(key).then((result) => {
      if (cancelled) return;
      setStoreCatalog(
        result
          ? result.products.map((product) => ({
              ...product,
              category: categorizeProduct({
                category: product.category,
                title: product.title,
                description: product.description,
              }),
            }))
          : null,
      );
      setIsStoreCatalogLoading(false);
      setHasLoadedStoreCatalog(true);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedStoreFilter]);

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
      window.history.replaceState({}, '', viewPath);
    }
  }, [selectedStoreFilter, searchQuery, selectedCategory, sortBy, inStockOnly, viewPath]);

  // Back/Forward into a shared storefront URL restores the store and the filters it names.
  useEffect(() => {
    const applyStorefrontFromUrl = () => {
      const slug = storeSlugFromLocation();
      if (!slug) return;
      const store = stores.find(
        (candidate) => candidate.slug.toLowerCase() === slug.toLowerCase(),
      );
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
  }, [stores, setActiveView]);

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
    // A search scores each product once and leads with the closest match; an explicit
    // sort below still wins over relevance.
    const searched = deferredQuery.trim() ? rankProducts(source, deferredQuery) : source;
    const filtered = searched.filter((p) => {
        // Store filter if set. Approved stores list their items against their own id or
        // full shop name, so compare both instead of a truncated name prefix.
        if (selectedStoreFilter && !belongsToStore(p, selectedStoreFilter)) return false;
        // Category filter
        if (selectedCategory !== 'All' && p.category !== selectedCategory) {
          return false;
        }
        // Verified only
        if (onlyVerified && !p.isVerifiedSeller) return false;
        // In stock only
        if (inStockOnly && p.stockCount <= 0) return false;

        return true;
      });
    if (sortBy === 'featured') return filtered;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'price-asc') return a.priceSLE - b.priceSLE;
      if (sortBy === 'price-desc') return b.priceSLE - a.priceSLE;
      if (sortBy === 'rating') return b.rating - a.rating;
      if (sortBy === 'sold') return b.soldCount - a.soldCount;
      return 0;
    });
  }, [
    products,
    storefrontItems,
    selectedCategory,
    deferredQuery,
    onlyVerified,
    inStockOnly,
    sortBy,
    selectedStoreFilter,
  ]);

  // Search covers the store directory too: an approved store may not have listed a
  // product yet, so its shop name has to be findable on its own.
  const matchingStores = useMemo(
    () => (deferredQuery.trim() ? rankStores(searchStores, deferredQuery) : []),
    [searchStores, deferredQuery],
  );

  // Categories actually stocked by the selected storefront, so its filter can never
  // dead-end on a category the shop does not sell.
  const storefrontCategories = useMemo(() => {
    if (!selectedStoreFilter) return [];
    return [...new Set(storefrontItems.map((p) => p.category))].sort() as Category[];
  }, [selectedStoreFilter, storefrontItems]);

  // Sections for Minimalist Screenshot Layout when on default "All" view without active
  // search or store filter.
  const isSectionedHome =
    activeView === 'marketplace' &&
    selectedCategory === 'All' &&
    !searchQuery.trim() &&
    !selectedStoreFilter &&
    !onlyVerified &&
    !inStockOnly &&
    sortBy === 'featured';

  const storefrontSharePath = useMemo(
    () =>
      selectedStoreFilter
        ? storefrontPath(selectedStoreFilter, {
            q: searchQuery,
            category: selectedCategory,
            sort: sortBy,
            stock: inStockOnly,
          })
        : null,
    [selectedStoreFilter, searchQuery, selectedCategory, sortBy, inStockOnly],
  );

  return {
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    sortBy,
    setSortBy,
    onlyVerified,
    setOnlyVerified,
    inStockOnly,
    setInStockOnly,
    selectedStoreFilter,
    setSelectedStoreFilter,
    storeCatalog,
    isStoreCatalogLoading,
    hasLoadedStoreCatalog,
    storefrontItems,
    filteredProducts,
    storefrontCategories,
    matchingStores,
    isSectionedHome,
    storefrontSharePath,
  };
}
