import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Box,
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  api,
  ApiError,
  type AiProEntitlement,
  type AiProPlan,
  type MerchantOverview,
  type MerchantProduct,
  type MerchantProductInput,
  type MerchantStoreProfile,
  type SellerWallet,
  type TrackingTimeline,
} from '../services/api';
import { prepareStoreLogo, STORE_LOGO_MAX_BYTES } from '../lib/logoImage';
import { PRODUCT_CATEGORIES } from '../lib/categories';
import { suggestCategory } from '../lib/autoCategory';
import {
  listingShareMessage,
  productShareLink,
  storeShareLink,
  storeShareMessage,
  whatsappShareUrl,
} from '../lib/share';
import { ShareOnWhatsApp, WhatsAppMark } from './ShareOnWhatsApp';
import { SellerWalletPanel } from './SellerWalletPanel';
import { JobsStrip, SetupChecklist, WalletCard, setupSteps } from './StoreHomeCards';
import { currencyOf, formatMoney, type CurrencyCode } from '../lib/westAfrica';
import { i18nKey, t } from '../lib/i18n';

/** A failed dashboard call said this to the merchant, with sign-in kept separate from outages. */
function describeFailure(error: unknown, action: string): string {
  const status = error instanceof ApiError ? error.status : null;
  const message = error instanceof Error ? error.message : '';
  if (status === 401 || /sign in|token/i.test(message)) {
    return t('The marketplace could not verify this request, so we could not {action}. Refresh the page and try again.', { action: t(action) });
  }
  if (status === null || status >= 500) {
    return t('The marketplace is temporarily unavailable, so we could not {action}. Please try again in a moment.', { action: t(action) });
  }
  return message || t('Could not {action}.', { action: t(action) });
}

/** An amount in the store's own currency (Leones for a Sierra Leone store). */
const moneyIn = (value: number, currency: CurrencyCode = 'SLE') => formatMoney(Number(value || 0), currency);

/** Colour per fulfilment stage, so a parcel's progress reads at a glance. */
const FULFILMENT_STYLES: Record<string, string> = {
  placed: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  packed: 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-200',
  dispatched: 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-200',
  delivered: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
  cancelled: 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

/** Friendly names for the fulfilment codes the API returns. */
const FULFILMENT_LABELS: Record<string, string> = {
  placed: i18nKey('Placed'),
  packed: i18nKey('Packed'),
  dispatched: i18nKey('With courier'),
  delivered: i18nKey('Delivered'),
  cancelled: i18nKey('Cancelled'),
};

/** The editable profile fields, so "has anything changed?" is one comparison. */
const profileSnapshot = (profile: MerchantStoreProfile) => ({
  tagline: profile.tagline,
  description: profile.description,
  locationHub: profile.locationHub,
  province: profile.province,
  streetAddress: profile.streetAddress,
  phone: profile.phone,
  payoutProvider: profile.payoutProvider,
  payoutPhone: profile.payoutPhone,
  logo: profile.logo,
});

/** Mobile-money wallets Abu pays merchant earnings into. */
const PAYOUT_PROVIDERS = [
  { value: 'orange', label: 'Orange Money' },
  { value: 'afrimoney', label: 'Afrimoney' },
];

const emptyProduct = (category: string): MerchantProductInput => ({
  title: '',
  category,
  priceSLE: 0,
  stockCount: 1,
  isActive: true,
  image: '',
  description: '',
});

type DashboardTab = 'overview' | 'products' | 'wallet' | 'settings';

interface MerchantDashboardProps {
  currentUserEmail?: string;
  onOpenStorefront?: (slug: string) => void;
  /** Open on the Products tab with a new product form, e.g. from an "add a product" reminder. */
  startAdding?: boolean;
  /** Reports how many products the store has whenever the dashboard reads them. */
  onProductCount?: (count: number) => void;
}

/**
 * The merchant's own control room, shown once their store is approved: live-sales
 * figures, catalog management and the store profile the storefront reads.
 */
export const MerchantDashboard: React.FC<MerchantDashboardProps> = ({
  currentUserEmail,
  onOpenStorefront,
  startAdding = false,
  onProductCount,
}) => {
  const [tab, setTab] = useState<DashboardTab>(startAdding ? 'products' : 'overview');
  // Asks the products tab to open a new product form once, then clears.
  const [addRequested, setAddRequested] = useState(startAdding);
  useEffect(() => {
    if (!startAdding) return;
    setTab('products');
    setAddRequested(true);
  }, [startAdding]);
  const [overview, setOverview] = useState<MerchantOverview | null>(null);
  // The wallet card on the home tab; a failed read just leaves it blank.
  const [wallet, setWallet] = useState<SellerWallet | null>(null);
  const ordersRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [orderBusy, setOrderBusy] = useState<string | null>(null);
  const [orderError, setOrderError] = useState('');
  const [orderFilter, setOrderFilter] = useState<'recent' | 'awaiting' | 'placed'>('recent');
  // Courier details are collected at handover, so the buyer's tracker names the rider.
  const [handoverFor, setHandoverFor] = useState<string | null>(null);
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  // Which row has its tracking timeline open, and whether the store was just deleted.
  const [trackedOrder, setTrackedOrder] = useState<string | null>(null);
  const [storeDeleted, setStoreDeleted] = useState(false);
  // A failed delivery attempt is recorded with its reason, not just a status flip.
  const [issueFor, setIssueFor] = useState<string | null>(null);
  const [issueReason, setIssueReason] = useState('');
  const [issueBusy, setIssueBusy] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    setError('');
    try {
      setOverview(await api.getMerchantOverview());
      setState('ready');
      api.getSellerWallet().then(setWallet).catch(() => setWallet(null));
    } catch (err) {
      setError(describeFailure(err, i18nKey('load your store')));
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 4000);
  };

  /** Moves one order to its next stage: placed → packed → dispatched → delivered. */
  const advanceOrder = async (
    orderId: string,
    next: 'placed' | 'packed' | 'dispatched' | 'delivered',
    rider?: { name: string; phone: string },
  ): Promise<boolean> => {
    setOrderBusy(orderId);
    setOrderError('');
    try {
      await api.updateMerchantOrderStatus(orderId, next, rider);
      await load();
      flash(
        next === 'delivered'
          ? t('Order marked as delivered')
          : next === 'packed'
            ? t('Order packed and ready for the courier')
            : next === 'dispatched'
              ? t('Order handed to the courier')
              : t('Order status updated'),
      );
      return true;
    } catch (err) {
      setOrderError(describeFailure(err, i18nKey('update the order')));
      return false;
    } finally {
      setOrderBusy(null);
    }
  };

  const confirmHandover = async (event: React.FormEvent, orderId: string) => {
    event.preventDefault();
    if (!riderName.trim() || !riderPhone.trim()) {
      setOrderError(t('Enter the courier name and phone number before handing over.'));
      return;
    }
    const handedOver = await advanceOrder(orderId, 'dispatched', {
      name: riderName.trim(),
      phone: riderPhone.trim(),
    });
    if (handedOver) {
      setHandoverFor(null);
      setRiderName('');
      setRiderPhone('');
    }
  };

  const reportIssue = async (event: React.FormEvent, orderId: string) => {
    event.preventDefault();
    setOrderError('');
    setIssueBusy(true);
    try {
      await api.reportDeliveryIssue(orderId, issueReason.trim());
      setIssueFor(null);
      setIssueReason('');
      await load();
      flash(t('Delivery problem recorded — the buyer sees it on their tracker'));
    } catch (err) {
      setOrderError(describeFailure(err, i18nKey('record the delivery problem')));
    } finally {
      setIssueBusy(false);
    }
  };

  const store = overview?.store ?? null;
  const storeCurrency = currencyOf(store?.country ?? 'SL');
  const money = (value: number) => moneyIn(value, storeCurrency);
  const products = overview?.products ?? [];
  const sales = overview?.sales ?? null;

  const lowStock = useMemo(
    () => products.filter((product) => product.isActive && product.stockCount <= 3),
    [products],
  );

  // Products on sale, which is what buyers (and the "nothing for sale" reminder) go by.
  const onSaleCount = overview ? products.filter((product) => product.isActive).length : null;
  useEffect(() => {
    if (onSaleCount !== null) onProductCount?.(onSaleCount);
  }, [onSaleCount, onProductCount]);

  const awaitingCount = sales?.awaitingDispatchCount ?? 0;
  const dashboardTabs: Array<[DashboardTab, string, React.ReactNode, string]> = [
    ['overview', t('Home'), <BarChart3 key="a" className="h-4 w-4" />, t('Home')],
    ['products', t('Products ({count})', { count: products.length }), <Package key="b" className="h-4 w-4" />, t('Products')],
    ['wallet', t('Wallet'), <Wallet key="w" className="h-4 w-4" />, t('Wallet')],
    ['settings', t('Store settings'), <Store key="c" className="h-4 w-4" />, t('Settings')],
  ];
  const openAwaiting = () => {
    setOrderFilter('awaiting');
    window.setTimeout(() => ordersRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };
  const shownOrders =
    orderFilter === 'awaiting' ? sales?.awaitingDispatch ?? [] : sales?.recentOrders ?? [];

  if (state === 'loading' && !overview) {
    return (
      <div className="grid place-items-center gap-2 py-16 text-xs text-slate-500 dark:text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        <span>{t('Loading your store…')}</span>
      </div>
    );
  }

  // Only a first load with nothing to show becomes a full-page error; a failed refresh
  // keeps the merchant's loaded figures and reports the problem inline.
  if (state === 'error' && !overview) {
    return (
      <div className="space-y-3 rounded border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
        <p className="flex items-center gap-2 font-bold">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-rose-300 bg-white px-3 font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:bg-transparent dark:text-rose-200"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('Try again')}
        </button>
      </div>
    );
  }

  if (storeDeleted) {
    return (
      <div className="space-y-2 rounded border border-[#DCE1E5] bg-[#f5faff] p-4 text-xs dark:border-[#1E2E3D] dark:bg-[#152738]">
        <p className="flex items-center gap-2 text-sm font-bold text-[#0B3B60] dark:text-white">
          <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          {t('Your store has been deleted')}
        </p>
        <p className="text-slate-600 dark:text-slate-300">
          {t('The storefront, its products and payout details are gone. Your past orders and reviews stay on record for buyers. You can apply for a new store whenever you are ready.')}
        </p>
      </div>
    );
  }

  if (!store) {
    return (
      <div className="rounded border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
        <p className="font-bold">{t('Your store is still under review.')}</p>
        <p className="mt-1">
          {t('You can add products and manage your catalog as soon as an admin approves the application. We will email')}{' '}{currentUserEmail || t('your account')}{' '}{t('when it is live.')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {notice && (
        <div className="flex items-center gap-2 rounded border border-[#00875A] bg-[#eaf5ff] p-2.5 font-bold text-[#00875A] dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {state === 'error' && error && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-rose-300 bg-rose-50 p-2.5 font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-rose-300 bg-white px-2 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:bg-transparent dark:text-rose-200"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            {t('Try again')}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#DCE1E5] bg-[#f5faff] p-3 dark:border-[#1E2E3D] dark:bg-[#152738]">
        <div className="flex items-center gap-2.5">
          <div className="grid h-10 w-10 place-items-center overflow-hidden rounded bg-white dark:bg-[#0E1720]">
            {store.logo ? (
              <img src={store.logo} alt="" className="h-full w-full object-cover" />
            ) : (
              <Store className="h-5 w-5 text-slate-400" aria-hidden="true" />
            )}
          </div>
          <div>
            <p className="text-sm font-bold text-[#0B3B60] dark:text-white">{store.name}</p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              {t('Live at /stores/')}{store.slug}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200">
            {t('Live storefront')}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={state === 'loading'}
            title={t('Refresh sales, orders and catalog')}
            aria-label={t('Refresh store data')}
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#DCE1E5] bg-white text-[#0B3B60] transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${state === 'loading' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
          <ShareOnWhatsApp
            link={storeShareLink(store.slug)}
            message={storeShareMessage(store.name, storeShareLink(store.slug))}
            label={t('Share store')}
            withCopy={false}
            size="md"
          />
          {onOpenStorefront && (
            <button
              type="button"
              onClick={() => onOpenStorefront(store.slug)}
              className="inline-flex h-8 items-center gap-1.5 rounded bg-[#0B3B60] px-3 font-bold text-white hover:bg-[#002541] dark:bg-[#00875A]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              {t('View storefront')}
            </button>
          )}
        </div>
      </div>

      <div className="hidden sm:grid grid-cols-4 gap-1.5 rounded bg-[#eaf5ff] p-1.5 dark:bg-[#152738]">
        {dashboardTabs.map(([value, label, icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded font-bold transition-colors ${
              tab === value
                ? 'bg-[#0B3B60] text-white dark:bg-[#00875A]'
                : 'bg-white text-[#1A242D] hover:bg-slate-50 dark:bg-[#0E1720] dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && sales && onSaleCount === 0 && (
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-50">
          <p className="text-xs font-extrabold">{t('Your store has nothing for sale yet')}</p>
          <p className="mt-1 text-[11px] leading-relaxed">
            {t('Buyers can visit')}{' '}{store.name}{t(', but they cannot order until you add a product. It takes a few minutes: a clear photo, the price and how many you have.')}
          </p>
          <button
            type="button"
            onClick={() => {
              setTab('products');
              setAddRequested(true);
            }}
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded bg-[#0B3B60] px-3 text-[11px] font-bold text-white hover:bg-[#002541] dark:bg-[#00875A]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {products.length === 0 ? t('Add your first product') : t('Add a product')}
          </button>
        </div>
      )}

      {tab === 'overview' && sales && (
        <div className="space-y-3">
          <JobsStrip
            toSend={awaitingCount}
            lowStock={lowStock.length}
            onOpenOrders={openAwaiting}
            onOpenProducts={() => setTab('products')}
          />
          <WalletCard wallet={wallet} onOpen={() => setTab('wallet')} />
          <SetupChecklist
            steps={setupSteps(store, onSaleCount ?? 0, (sales.revenueSLE ?? 0) > 0, {
              settings: () => setTab('settings'),
              addProduct: () => {
                setTab('products');
                setAddRequested(true);
              },
            })}
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Metric label={t('Revenue (30 days)')} value={money(sales.revenueLast30SLE)} icon={<TrendingUp className="h-3.5 w-3.5" />} />
            <Metric label={t('Orders (30 days)')} value={String(sales.ordersLast30)} icon={<ShoppingBag className="h-3.5 w-3.5" />} />
            <Metric label={t('Units sold (30 days)')} value={String(sales.unitsLast30)} icon={<Box className="h-3.5 w-3.5" />} />
            <Metric label={t('Lifetime revenue')} value={money(sales.revenueSLE)} icon={<TrendingUp className="h-3.5 w-3.5" />} />
          </div>

          {lowStock.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
              <p className="min-w-0 flex-1">
                <span className="font-bold">{t('Low stock:')}</span>{' '}
                {lowStock.map((product) => `${product.title} (${product.stockCount})`).join(', ')}
              </p>
              <button
                type="button"
                onClick={() => setTab('products')}
                className="inline-flex h-7 shrink-0 items-center rounded border border-amber-400 bg-white/70 px-2 font-bold text-amber-900 hover:bg-white dark:border-amber-600 dark:bg-transparent dark:text-amber-100 dark:hover:bg-amber-900/40"
              >
                {t('Restock')}
              </button>
            </div>
          )}

          {orderError && (
            <p className="flex items-center gap-1.5 rounded border border-rose-300 bg-rose-50 p-2 font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {orderError}
            </p>
          )}

          {/* One click narrows the list to parcels that still need handing over. */}
          <div ref={ordersRef} className="flex scroll-mt-4 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOrderFilter('recent')}
              aria-pressed={orderFilter === 'recent'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-bold transition-colors ${
                orderFilter === 'recent'
                  ? 'bg-[#0B3B60] text-white dark:bg-[#00875A]'
                  : 'border border-[#DCE1E5] bg-white text-[#1A242D] hover:bg-slate-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {t('Recent sales')}
            </button>
            <button
              type="button"
              onClick={() => setOrderFilter('awaiting')}
              aria-pressed={orderFilter === 'awaiting'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-bold transition-colors ${
                orderFilter === 'awaiting'
                  ? 'bg-[#0B3B60] text-white dark:bg-[#00875A]'
                  : awaitingCount > 0
                    ? 'border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border border-[#DCE1E5] bg-white text-[#1A242D] hover:bg-slate-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Awaiting dispatch')}{awaitingCount > 0 ? ` (${awaitingCount})` : ''}
            </button>
          </div>

          <div className="rounded border border-[#DCE1E5] dark:border-[#1E2E3D]">
            <div className="border-b border-[#DCE1E5] bg-[#f5faff] px-3 py-2 font-bold text-[#0B3B60] dark:border-[#1E2E3D] dark:bg-[#152738] dark:text-white">
              {orderFilter === 'awaiting' ? t('Orders awaiting dispatch') : t('Recent sales')}
            </div>
            {shownOrders.length === 0 ? (
              orderFilter === 'awaiting' ? (
                <p className="px-3 py-6 text-center text-slate-500 dark:text-slate-400">
                  {t('Nothing awaiting dispatch — every order has been handed to a carrier.')}
                </p>
              ) : (
                <div className="px-3 py-6 text-center text-slate-500 dark:text-slate-400">
                  <p>{t('No sales yet. Products you add appear in the marketplace immediately.')}</p>
                  {products.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setTab('products')}
                      className="mt-2 inline-flex h-8 items-center gap-1.5 rounded bg-[#0B3B60] px-3 font-bold text-white hover:bg-[#002541] dark:bg-[#00875A]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('Add your first product')}
                    </button>
                  )}
                </div>
              )
            ) : (
              <ul className="divide-y divide-[#DCE1E5] dark:divide-[#1E2E3D]">
                {shownOrders.map((sale) => (
                  <li key={sale.orderId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold text-[#1A242D] dark:text-slate-100">
                        {sale.itemsSummary} × {sale.quantity}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        {sale.trackingNumber || sale.orderId} · {sale.recipientName || t('Buyer')} ·{' '}
                        {new Date(sale.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    {/* On a phone the controls take their own line, so the item keeps its full width. */}
                    <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${FULFILMENT_STYLES[sale.status] || FULFILMENT_STYLES.placed}`}
                      >
                        {FULFILMENT_LABELS[sale.status] ? t(FULFILMENT_LABELS[sale.status]) : sale.status}
                      </span>
                      <p className="font-bold text-[#00875A]">{money(sale.totalSLE)}</p>
                      {sale.status !== 'delivered' && sale.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={orderBusy === sale.orderId}
                          onClick={() => {
                            if (sale.status === 'packed') {
                              setOrderError('');
                              setRiderName('');
                              setRiderPhone('');
                              setHandoverFor(sale.orderId);
                              return;
                            }
                            void advanceOrder(
                              sale.orderId,
                              sale.status === 'placed' ? 'packed' : 'delivered',
                            );
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded border border-[#0B3B60] px-2 text-[10px] font-bold text-[#0B3B60] hover:bg-[#eaf5ff] disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {orderBusy === sale.orderId ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : sale.status === 'placed' ? (
                            <Package className="h-3 w-3" aria-hidden="true" />
                          ) : sale.status === 'packed' ? (
                            <Truck className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Check className="h-3 w-3" aria-hidden="true" />
                          )}
                          {sale.status === 'placed'
                            ? t('Mark packed')
                            : sale.status === 'packed'
                              ? t('Hand to courier')
                              : t('Mark delivered')}
                        </button>
                      )}
                      {sale.status === 'dispatched' && (
                        <button
                          type="button"
                          onClick={() => {
                            setOrderError('');
                            setIssueReason('');
                            setIssueFor(sale.orderId);
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded border border-rose-300 px-2 text-[10px] font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
                        >
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          {t('Delivery failed')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTrackedOrder(trackedOrder === sale.orderId ? null : sale.orderId)}
                        aria-expanded={trackedOrder === sale.orderId}
                        className="inline-flex h-7 items-center gap-1 rounded border border-[#DCE1E5] px-2 text-[10px] font-bold text-[#0B3B60] hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {trackedOrder === sale.orderId ? t('Hide track') : t('Track')}
                      </button>
                    </div>

                    {/* The same milestone list the buyer sees, so both sides read one story. */}
                    {trackedOrder === sale.orderId && sale.timeline && (
                      <OrderTimeline timeline={sale.timeline} />
                    )}

                    {issueFor === sale.orderId && (
                      <form
                        onSubmit={(event) => void reportIssue(event, sale.orderId)}
                        className="mt-1 flex w-full flex-wrap items-end gap-1.5 rounded border border-rose-300 bg-white p-2 dark:border-rose-800 dark:bg-[#0E1720]"
                      >
                        <input
                          value={issueReason}
                          onChange={(event) => setIssueReason(event.target.value)}
                          maxLength={300}
                          aria-label={t('What went wrong with the delivery')}
                          placeholder={t('What went wrong? e.g. Buyer\'s phone was unreachable')}
                          className="h-8 min-w-0 flex-1 rounded border border-[#DCE1E5] px-2 text-[11px] dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={issueBusy || issueReason.trim().length < 5}
                          className="inline-flex h-8 items-center gap-1 rounded bg-rose-600 px-2.5 text-[10px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {issueBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          )}
                          {t('Record problem')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIssueFor(null)}
                          className="h-8 rounded px-2 text-[10px] font-bold text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {t('Cancel')}
                        </button>
                      </form>
                    )}

                    {/* Courier details are captured at the moment of handover, so the
                        buyer's tracker names the person carrying the parcel. */}
                    {handoverFor === sale.orderId && (
                      <form
                        onSubmit={(event) => void confirmHandover(event, sale.orderId)}
                        className="mt-1 flex w-full flex-wrap items-end gap-1.5 rounded border border-[#DCE1E5] bg-white p-2 dark:border-slate-700 dark:bg-[#0E1720]"
                      >
                        <input
                          value={riderName}
                          onChange={(event) => setRiderName(event.target.value)}
                          maxLength={120}
                          aria-label={t('Courier name')}
                          placeholder={t('Courier name')}
                          className="h-8 min-w-0 flex-1 rounded border border-[#DCE1E5] px-2 text-[11px] dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100"
                        />
                        <input
                          value={riderPhone}
                          onChange={(event) => setRiderPhone(event.target.value)}
                          maxLength={40}
                          inputMode="tel"
                          aria-label={t('Courier phone')}
                          placeholder={t('Courier phone')}
                          className="h-8 min-w-0 flex-1 rounded border border-[#DCE1E5] px-2 text-[11px] dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={
                            orderBusy === sale.orderId ||
                            !riderName.trim() ||
                            !riderPhone.trim()
                          }
                          className="inline-flex h-8 items-center gap-1 rounded bg-[#0B3B60] px-2.5 text-[10px] font-bold text-white hover:bg-[#002541] disabled:opacity-50 dark:bg-[#00875A]"
                        >
                          {orderBusy === sale.orderId ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <Truck className="h-3 w-3" aria-hidden="true" />
                          )}
                          {t('Confirm handover')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setHandoverFor(null)}
                          className="h-8 rounded px-2 text-[10px] font-bold text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {t('Cancel')}
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'products' && (
        <ProductsPanel
          products={products}
          currency={storeCurrency}
          startAdding={addRequested}
          onStartedAdding={() => setAddRequested(false)}
          onSaved={async (message) => {
            flash(message);
            await load();
          }}
        />
      )}

      {tab === 'wallet' && (
        <SellerWalletPanel payoutProvider={store?.payoutProvider} payoutPhone={store?.payoutPhone} onMessage={flash} />
      )}

      {tab === 'settings' && (
        <StoreSettingsPanel
          store={store}
          onSaved={async (message) => {
            flash(message);
            await load();
          }}
          onDeleted={() => setStoreDeleted(true)}
        />
      )}

      {/* Phones: the sections sit in a bar along the bottom, within thumb reach. */}
      <nav
        aria-label={t('Store sections')}
        className="sticky -bottom-4 z-10 -mx-4 grid grid-cols-4 border-t border-[#DCE1E5] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden dark:border-[#1E2E3D] dark:bg-[#0E1720]/95"
      >
        {dashboardTabs.map(([value, , icon, short]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            aria-current={tab === value ? 'page' : undefined}
            className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
              tab === value ? 'text-[#0B3B60] dark:text-[#38BDF8]' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {icon}
            {short}
          </button>
        ))}
      </nav>
    </div>
  );
};

/** Colour per milestone, matched to the status chips on the row. */
const MILESTONE_DOT: Record<string, string> = {
  placed: 'bg-amber-500',
  packed: 'bg-violet-500',
  dispatched: 'bg-sky-500',
  delivered: 'bg-emerald-500',
  cancelled: 'bg-slate-400',
  failed: 'bg-rose-500',
};

/**
 * One parcel's journey. Events come from the server already ordered; the ETA is the
 * destination hub's published transit window, counted from dispatch.
 */
const OrderTimeline: React.FC<{ timeline: TrackingTimeline }> = ({ timeline }) => {
  const format = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : t('Time not recorded');

  return (
    <div className="mt-1 w-full rounded border border-[#DCE1E5] bg-[#f8fbff] p-2 dark:border-slate-700 dark:bg-[#0E1720]">
      <ol className="space-y-1.5">
        {timeline.milestones.map((milestone, index) => (
          <li
            key={`${milestone.status}-${milestone.storeName || ''}-${milestone.at || index}`}
            className="flex items-start gap-2"
          >
            <span
              className={`mt-1 h-2 w-2 shrink-0 rounded-full ${MILESTONE_DOT[milestone.status] || 'bg-slate-400'}`}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[#1A242D] dark:text-slate-100">
                {milestone.label}
                {milestone.storeName ? ` · ${milestone.storeName}` : ''}
              </p>
              {milestone.message && (
                <p className="text-[10px] text-slate-500 dark:text-slate-400">{milestone.message}</p>
              )}
            </div>
            <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
              {format(milestone.at)}
            </span>
          </li>
        ))}
      </ol>
      {timeline.eta && (
        <p className="mt-1.5 border-t border-[#DCE1E5] pt-1.5 text-[10px] font-semibold text-[#0B3B60] dark:border-slate-700 dark:text-slate-200">
          {t('Estimated delivery')}{' '}{format(timeline.eta.from)} — {format(timeline.eta.to)}
        </p>
      )}
    </div>
  );
};

const Metric: React.FC<{ label: string; value: string; icon: React.ReactNode }> = ({ label, value, icon }) => (
  <div className="rounded border border-[#DCE1E5] bg-white p-2.5 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
    <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
      {icon}
      {label}
    </p>
    <p className="mt-1 text-sm font-black text-[#0B3B60] dark:text-white">{value}</p>
  </div>
);

/** Uploads one image, reusing the store logo pipeline for both products and the logo. */
const ImageField: React.FC<{
  value: string;
  onChange: (url: string) => void;
  label?: string;
  noun?: string;
}> = ({ value, onChange, label = i18nKey('Product photo'), noun = 'photo' }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async (file: File) => {
    setError('');
    setBusy(true);
    try {
      const prepared = await prepareStoreLogo(file);
      if (prepared.size > STORE_LOGO_MAX_BYTES) {
        setError(t('That image is still over 4 MB after resizing. Choose a smaller image.'));
        return;
      }
      onChange(await api.uploadStoreLogo(prepared));
    } catch (err) {
      setError(describeFailure(err, i18nKey('upload the image')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="mb-1 block font-bold text-[#1A242D] dark:text-slate-200">{t(label)}</label>
      <div className="flex items-center gap-3">
        <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-5 w-5 text-slate-400" aria-hidden="true" />}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded border border-[#0B3B60] px-2.5 font-bold text-[#0B3B60] hover:bg-[#eaf5ff] disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            {busy ? t('Uploading…') : noun === 'logo' ? (value ? t('Change logo') : t('Upload logo')) : value ? t('Change photo') : t('Upload photo')}
          </button>
          <input
            type="url"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={t('Or paste an image URL')}
            className="h-8 w-full rounded border border-[#DCE1E5] px-2 text-[11px] dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100"
          />
          {error && <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-300">{error}</p>}
        </div>
      </div>
    </div>
  );
};

const fieldClass =
  'h-9 w-full rounded border border-[#DCE1E5] bg-white px-3 text-xs focus:border-[#0B3B60] dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100';

/**
 * Turns a generated data-URL photo into a file the existing image upload route accepts,
 * so an AI photo is stored beside real uploads instead of living inside the product row.
 */
async function dataUrlToImageFile(dataUrl: string): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
  return new File([blob], `ai-product-${Date.now()}.${extension}`, { type: blob.type });
}

const ProductsPanel: React.FC<{
  products: MerchantProduct[];
  /** The store's currency: product prices are entered and shown in it. */
  currency?: CurrencyCode;
  onSaved: (message: string) => Promise<void>;
  /** Open the new product form straight away. */
  startAdding?: boolean;
  onStartedAdding?: () => void;
}> = ({ products, currency = 'SLE', onSaved, startAdding = false, onStartedAdding }) => {
  const money = (value: number) => moneyIn(value, currency);
  const [editing, setEditing] = useState<MerchantProduct | 'new' | null>(null);
  const [draft, setDraft] = useState<MerchantProductInput>(emptyProduct('Phones & Tablets'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  // Abu Merchant Pro: the paid gate in front of the AI description writer and photo maker.
  const [aiPlan, setAiPlan] = useState<AiProPlan | null>(null);
  const [aiPro, setAiPro] = useState<AiProEntitlement | null>(null);
  const [aiBusy, setAiBusy] = useState<'description' | 'image' | null>(null);
  const [aiError, setAiError] = useState('');
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [payPhone, setPayPhone] = useState('');
  const [payProvider, setPayProvider] = useState<'orange' | 'afrimoney'>('orange');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void api.getAiStatus()
      .then(({ plan, pro }) => {
        if (cancelled) return;
        setAiPlan(plan);
        setAiPro(pro);
      })
      .catch(() => {
        // A failed check shows the locked state; only the server can actually unlock.
        if (!cancelled) setAiPro({ active: false, plan: null, activeUntil: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runAi = async (kind: 'description' | 'image') => {
    if (!draft.title.trim()) {
      setAiError(t('Add a product name first, then let AI write around it.'));
      return;
    }
    if (!aiPro?.active) {
      setPaywallOpen(true);
      return;
    }
    setAiError('');
    setAiBusy(kind);
    try {
      if (kind === 'description') {
        const description = await api.generateProductDescription({
          title: draft.title,
          category: draft.category,
          notes: draft.description,
        });
        setDraft((current) => ({ ...current, description }));
      } else {
        const dataUrl = await api.generateProductImage({ title: draft.title, category: draft.category });
        const hostedUrl = await api.uploadStoreLogo(await dataUrlToImageFile(dataUrl));
        setDraft((current) => ({ ...current, image: hostedUrl }));
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setPaywallOpen(true);
        return;
      }
      setAiError(describeFailure(err, kind === 'description' ? i18nKey('write a description') : i18nKey('generate a photo')));
    } finally {
      setAiBusy(null);
    }
  };

  const unlockPro = async () => {
    if (!payPhone.trim()) {
      setPayError(t('Enter the mobile money number to charge.'));
      return;
    }
    setPayError('');
    setPaying(true);
    try {
      setAiPro(await api.startAiUpgrade({ provider: payProvider, phone: payPhone.trim() }));
      setPaywallOpen(false);
      await onSaved(t('{plan} is active — AI tools unlocked.', { plan: aiPlan?.name ?? 'Abu Merchant Pro' }));
    } catch (err) {
      setPayError(describeFailure(err, i18nKey('start the subscription')));
    } finally {
      setPaying(false);
    }
  };

  // The wording the seller already wrote is the best hint about where the item belongs.
  const categorySuggestion = useMemo(() => {
    const result = suggestCategory({ title: draft.title, description: draft.description });
    return result.category === 'Others' ? null : result.category;
  }, [draft.title, draft.description]);

  const openNew = () => {
    setError('');
    // "Others" means "file it for me": the server places the product from its name.
    setDraft(emptyProduct('Others'));
    setEditing('new');
  };
  useEffect(() => {
    if (!startAdding) return;
    openNew();
    onStartedAdding?.();
    // openNew only resets the draft; running it for this request alone is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAdding]);

  const openEdit = (product: MerchantProduct) => {
    setError('');
    setDraft({
      title: product.title,
      category: product.category,
      priceSLE: product.priceSLE,
      stockCount: product.stockCount,
      isActive: product.isActive,
      image: product.image,
      description: product.description,
    });
    setEditing(product);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (editing === 'new') {
        await api.createMerchantProduct(draft);
        await onSaved(t('{title} is now on sale', { title: draft.title }));
      } else if (editing) {
        await api.updateMerchantProduct(editing.id, draft);
        await onSaved(t('{title} updated', { title: draft.title }));
      }
      setEditing(null);
    } catch (err) {
      setError(describeFailure(err, i18nKey('save the product')));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (product: MerchantProduct) => {
    setBusy(true);
    setError('');
    try {
      await api.deleteMerchantProduct(product.id);
      setConfirmDelete(null);
      await onSaved(t('{title} removed from your store', { title: product.title }));
    } catch (err) {
      setError(describeFailure(err, i18nKey('remove the product')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-bold text-[#0B3B60] dark:text-white">{t('Your products')}</h4>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex h-8 items-center gap-1.5 rounded bg-[#0B3B60] px-3 font-bold text-white hover:bg-[#002541] dark:bg-[#00875A]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {t('Add product')}
        </button>
      </div>

      {error && (
        <p className="flex items-center gap-1.5 rounded border border-rose-300 bg-rose-50 p-2 font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {editing && (
        <form onSubmit={save} className="space-y-2.5 rounded border border-[#DCE1E5] bg-[#f8fbff] p-3 dark:border-[#1E2E3D] dark:bg-[#152738]">
          <div className="flex items-center justify-between">
            <h5 className="font-bold text-[#0B3B60] dark:text-white">
              {editing === 'new' ? t('New product') : `Edit ${editing.title}`}
            </h5>
            <button type="button" onClick={() => setEditing(null)} className="text-slate-500 hover:text-slate-800 dark:text-slate-400" aria-label={t('Close product form')}>
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block font-bold">{t('Product name *')}</label>
              <input
                required
                maxLength={200}
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                className={fieldClass}
                placeholder={t('e.g. 200W Monocrystalline Solar Panel')}
              />
            </div>
            <div>
              <label className="mb-1 block font-bold">{t('Category *')}</label>
              <select
                value={draft.category}
                onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                className={fieldClass}
              >
                {Array.from(new Set([draft.category, ...PRODUCT_CATEGORIES])).map((category) => (
                  <option key={category} value={category}>
                    {category === 'Others' ? t('Others (auto-detect)') : t(category)}
                  </option>
                ))}
              </select>
              {categorySuggestion && categorySuggestion !== draft.category ? (
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, category: categorySuggestion })}
                  className="mt-1 block text-left text-[10px] font-semibold text-[#0B3B60] underline decoration-dotted hover:text-[#002541] dark:text-[#8df7c1]"
                >
                  {t('Auto-detected:')}{' '}{categorySuggestion}{' '}{t('— use this')}
                </button>
              ) : (
                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                  {draft.category === 'Others'
                    ? t('We file the product into a section from its name.')
                    : t('Shown in this storefront section.')}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block font-bold">{t('Price (')}{currency}) *</label>
              <input
                required
                type="number"
                min="1"
                step="0.01"
                value={draft.priceSLE || ''}
                onChange={(event) => setDraft({ ...draft, priceSLE: Number(event.target.value) })}
                className={fieldClass}
              />
            </div>
            <div>
              <label className="mb-1 block font-bold">{t('Stock available *')}</label>
              <input
                required
                type="number"
                min="0"
                step="1"
                value={draft.stockCount}
                onChange={(event) => setDraft({ ...draft, stockCount: Number(event.target.value) })}
                className={fieldClass}
              />
            </div>
          </div>

          {paywallOpen && (
            <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-[11px] dark:border-amber-700 dark:bg-amber-950/40">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-[#0B3B60] dark:text-amber-100">
                    {aiPlan?.name ?? t('Abu Merchant Pro')} — SLE {aiPlan?.priceSLE ?? 149} / {t('{count} days', { count: aiPlan?.days ?? 30 })}
                  </p>
                  <p className="text-amber-800 dark:text-amber-200">
                    {t('Unlocks the AI description writer and product photo generator. Pay from your mobile money wallet.')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPaywallOpen(false)}
                  aria-label={t('Close subscription panel')}
                  className="text-amber-800 hover:text-amber-950 dark:text-amber-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="tel"
                  value={payPhone}
                  onChange={(event) => setPayPhone(event.target.value)}
                  placeholder="076 123 456"
                  aria-label={t('Mobile money number')}
                  className="h-9 w-40 rounded border border-amber-300 bg-white px-3 text-xs focus:border-[#0B3B60] dark:border-amber-700 dark:bg-[#0E1720] dark:text-slate-100"
                />
                <select
                  value={payProvider}
                  onChange={(event) => setPayProvider(event.target.value === 'afrimoney' ? 'afrimoney' : 'orange')}
                  aria-label={t('Mobile money provider')}
                  className="h-9 rounded border border-amber-300 bg-white px-2 text-xs focus:border-[#0B3B60] dark:border-amber-700 dark:bg-[#0E1720] dark:text-slate-100"
                >
                  <option value="orange">{t('Orange Money')}</option>
                  <option value="afrimoney">{t('Afrimoney')}</option>
                </select>
                <button
                  type="button"
                  onClick={() => void unlockPro()}
                  disabled={paying}
                  className="inline-flex h-9 items-center gap-1.5 rounded bg-[#0B3B60] px-3 font-bold text-white hover:bg-[#002541] disabled:opacity-50 dark:bg-[#00875A]"
                >
                  {paying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
                  {t('Pay & unlock')}
                </button>
              </div>
              {payError && <p className="font-bold text-rose-700 dark:text-rose-300">{payError}</p>}
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="block font-bold">{t('Description')}</label>
              <button
                type="button"
                onClick={() => void runAi('description')}
                disabled={aiBusy === 'description'}
                className="inline-flex items-center gap-1 rounded border border-[#0B3B60] px-2 py-0.5 text-[10px] font-bold text-[#0B3B60] hover:bg-[#eaf5ff] disabled:opacity-50 dark:border-slate-600 dark:text-[#8df7c1] dark:hover:bg-slate-800"
              >
                {aiBusy === 'description' ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : aiPro?.active ? (
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Lock className="h-3 w-3" aria-hidden="true" />
                )}
                {aiBusy === 'description' ? t('Writing…') : t('Write with AI')}
              </button>
            </div>
            <textarea
              rows={2}
              maxLength={2000}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              className="w-full rounded border border-[#DCE1E5] bg-white p-2 text-xs focus:border-[#0B3B60] dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100"
              placeholder={t('What the buyer should know: condition, warranty, delivery.')}
            />
            {aiError && <p className="mt-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300">{aiError}</p>}
          </div>

          <div className="space-y-1">
            <ImageField value={draft.image} onChange={(image) => setDraft({ ...draft, image })} />
            <button
              type="button"
              onClick={() => void runAi('image')}
              disabled={aiBusy === 'image'}
              className="inline-flex items-center gap-1 rounded border border-[#0B3B60] px-2 py-0.5 text-[10px] font-bold text-[#0B3B60] hover:bg-[#eaf5ff] disabled:opacity-50 dark:border-slate-600 dark:text-[#8df7c1] dark:hover:bg-slate-800"
            >
              {aiBusy === 'image' ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : aiPro?.active ? (
                <Sparkles className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Lock className="h-3 w-3" aria-hidden="true" />
              )}
              {aiBusy === 'image' ? t('Generating…') : t('Generate photo with AI')}
            </button>
          </div>

          <label className="flex items-center gap-2 font-bold">
            <input
              type="checkbox"
              checked={draft.isActive}
              onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })}
              className="h-4 w-4"
            />
            {t('Visible in the marketplace')}
          </label>

          <button
            type="submit"
            disabled={busy || !draft.title.trim() || draft.priceSLE <= 0}
            className="inline-flex h-9 items-center gap-1.5 rounded bg-[#0B3B60] px-4 font-bold text-white hover:bg-[#002541] disabled:opacity-50 dark:bg-[#00875A]"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {editing === 'new' ? t('Add product') : t('Save changes')}
          </button>
        </form>
      )}

      {products.length === 0 ? (
        <p className="rounded border border-dashed border-[#DCE1E5] p-6 text-center text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {t('No products yet. Add your first product and it goes live in the marketplace immediately.')}
        </p>
      ) : (
        <ul className="divide-y divide-[#DCE1E5] rounded border border-[#DCE1E5] dark:divide-[#1E2E3D] dark:border-[#1E2E3D]">
          {products.map((product) => (
            <li key={product.id} className="flex flex-wrap items-center gap-2 p-2.5">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                {product.image ? <img src={product.image} alt="" className="h-full w-full object-cover" /> : <Package className="m-2 h-6 w-6 text-slate-400" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-[#1A242D] dark:text-slate-100">{product.title}</p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {t(product.category)} · {money(product.priceSLE)} ·{' '}
                  <span
                    className={
                      product.stockCount <= 3
                        ? 'font-bold text-amber-700 dark:text-amber-300'
                        : undefined
                    }
                  >
                    {product.stockCount}{' '}{t('in stock')}
                  </span>
                  {!product.isActive && t(' · hidden')}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {product.isActive && (
                  <a
                    href={whatsappShareUrl(listingShareMessage(product, productShareLink(product.id)))}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={t('Share {title} on WhatsApp', { title: product.title })}
                    className="inline-flex h-8 items-center gap-1 rounded bg-[#1DA851] px-2 font-bold text-white hover:bg-[#168a42]"
                  >
                    <WhatsAppMark />
                    {t('Share')}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(product)}
                  className="inline-flex h-8 items-center gap-1 rounded border border-[#DCE1E5] px-2 font-bold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('Edit')}
                </button>
                {confirmDelete === product.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void remove(product)}
                      disabled={busy}
                      className="inline-flex h-8 items-center gap-1 rounded bg-rose-600 px-2 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {t('Confirm')}
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)} className="h-8 px-2 font-bold text-slate-500">
                      {t('Cancel')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(product.id)}
                    className="inline-flex h-8 items-center gap-1 rounded border border-rose-300 px-2 font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('Remove')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const StoreSettingsPanel: React.FC<{
  store: MerchantStoreProfile;
  onSaved: (message: string) => Promise<void>;
  onDeleted: () => void;
}> = ({ store, onSaved, onDeleted }) => {
  const [draft, setDraft] = useState<MerchantStoreProfile>(store);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  // Deleting takes two deliberate steps: open the panel, then type the store's name.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => setDraft(store), [store]);

  const dirty = JSON.stringify(profileSnapshot(draft)) !== JSON.stringify(profileSnapshot(store));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.updateMerchantStore({
        tagline: draft.tagline,
        description: draft.description,
        locationHub: draft.locationHub,
        province: draft.province,
        streetAddress: draft.streetAddress,
        phone: draft.phone,
        payoutProvider: draft.payoutProvider,
        payoutPhone: draft.payoutPhone,
        logo: draft.logo,
      });
      await onSaved(t('Store profile saved'));
    } catch (err) {
      setError(describeFailure(err, i18nKey('save your store')));
    } finally {
      setBusy(false);
    }
  };

  const removeStore = async () => {
    setDeleteError('');
    setDeleting(true);
    try {
      await api.deleteMerchantStore(confirmName);
      onDeleted();
    } catch (err) {
      setDeleteError(describeFailure(err, i18nKey('delete your store')));
    } finally {
      setDeleting(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/stores/${store.slug}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be blocked; the URL is still visible on screen.
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="rounded border border-[#DCE1E5] bg-[#f5faff] p-2.5 dark:border-[#1E2E3D] dark:bg-[#152738]">
        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('Public storefront')}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <code className="truncate text-[11px] text-[#0B3B60] dark:text-slate-200">/stores/{store.slug}</code>
          <button
            type="button"
            onClick={() => void copyLink()}
            className="inline-flex h-7 items-center gap-1 rounded border border-[#DCE1E5] bg-white px-2 text-[11px] font-bold hover:bg-slate-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-200"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? t('Copied') : t('Copy link')}
          </button>
        </div>
        <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
          {t('The store name and address stay fixed so existing links keep working.')}
        </p>
      </div>

      {error && (
        <p className="flex items-center gap-1.5 rounded border border-rose-300 bg-rose-50 p-2 font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="mb-1 block font-bold">{t('Tagline')}</label>
          <input maxLength={160} value={draft.tagline} onChange={(event) => setDraft({ ...draft, tagline: event.target.value })} className={fieldClass} />
        </div>
        <div>
          <label className="mb-1 block font-bold">{t('Contact phone')}</label>
          <input maxLength={40} value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} className={fieldClass} />
        </div>
        <div>
          <label className="mb-1 block font-bold">{t('Fulfilment hub')}</label>
          <input maxLength={120} value={draft.locationHub} onChange={(event) => setDraft({ ...draft, locationHub: event.target.value })} className={fieldClass} />
        </div>
        <div>
          <label className="mb-1 block font-bold">{t('Province')}</label>
          <input maxLength={80} value={draft.province} onChange={(event) => setDraft({ ...draft, province: event.target.value })} className={fieldClass} />
        </div>
        <div>
          <label className="mb-1 block font-bold">{t('Showroom address')}</label>
          <input maxLength={240} value={draft.streetAddress} onChange={(event) => setDraft({ ...draft, streetAddress: event.target.value })} className={fieldClass} />
        </div>
        <div>
          <label className="mb-1 block font-bold">{t('Payout provider')}</label>
          <select
            value={draft.payoutProvider}
            onChange={(event) => setDraft({ ...draft, payoutProvider: event.target.value })}
            className={fieldClass}
          >
            <option value="">{t('Not set')}</option>
            {PAYOUT_PROVIDERS.map((provider) => (
              <option key={provider.value} value={provider.value}>
                {provider.label}
              </option>
            ))}
            {draft.payoutProvider &&
              !PAYOUT_PROVIDERS.some((provider) => provider.value === draft.payoutProvider) && (
                <option value={draft.payoutProvider}>{draft.payoutProvider}</option>
              )}
          </select>
        </div>
        <div>
          <label className="mb-1 block font-bold">{t('Payout number')}</label>
          <input maxLength={40} value={draft.payoutPhone} onChange={(event) => setDraft({ ...draft, payoutPhone: event.target.value })} className={fieldClass} />
        </div>
      </div>

      <p className="text-[10px] text-slate-500 dark:text-slate-400">
        {t('We send your sales earnings to this mobile-money wallet.')}
      </p>

      <div>
        <label className="mb-1 block font-bold">{t('About your store')}</label>
        <textarea
          rows={3}
          maxLength={2000}
          value={draft.description}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          className="w-full rounded border border-[#DCE1E5] bg-white p-2 text-xs focus:border-[#0B3B60] dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100"
        />
      </div>

      <ImageField label={t('Store logo')} noun="logo" value={draft.logo} onChange={(logo) => setDraft({ ...draft, logo })} />

      {store.reviewNote && (
        <p className="rounded border border-[#DCE1E5] bg-slate-50 p-2 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
          <span className="font-bold">{t('Note from the review team:')}</span> {store.reviewNote}
        </p>
      )}

      <button
        type="submit"
        disabled={busy || !dirty}
        className="inline-flex h-9 items-center gap-1.5 rounded bg-[#0B3B60] px-4 font-bold text-white hover:bg-[#002541] disabled:opacity-50 dark:bg-[#00875A]"
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : dirty ? (
          <Save className="h-3.5 w-3.5" />
        ) : (
          <Check className="h-3.5 w-3.5" />
        )}
        {busy ? t('Saving…') : dirty ? t('Save store profile') : t('All changes saved')}
      </button>

      <div className="space-y-2 rounded border border-rose-300 bg-rose-50 p-3 dark:border-rose-800 dark:bg-rose-950/30">
        <p className="flex items-center gap-1.5 font-bold text-rose-800 dark:text-rose-200">
          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('Delete this store')}
        </p>
        <p className="text-[11px] text-rose-800 dark:text-rose-200">
          {t('This removes your storefront, every product and your payout details. Orders that are still packed or with a courier must be completed first. This cannot be undone.')}
        </p>
        {deleteError && (
          <p className="font-bold text-rose-800 dark:text-rose-200">{deleteError}</p>
        )}
        {!deleteOpen ? (
          <button
            type="button"
            onClick={() => {
              setDeleteError('');
              setConfirmName('');
              setDeleteOpen(true);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded border border-rose-400 bg-white px-3 font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-700 dark:bg-transparent dark:text-rose-200 dark:hover:bg-rose-900/40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('Delete store…')}
          </button>
        ) : (
          <div className="space-y-1.5">
            <label className="block font-bold text-rose-800 dark:text-rose-200">
              {t('Type')}{' '}<span className="underline">{store.name}</span>{' '}{t('to confirm')}
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                value={confirmName}
                onChange={(event) => setConfirmName(event.target.value)}
                aria-label={t('Type {name} to confirm deletion', { name: store.name })}
                placeholder={store.name}
                className="h-8 min-w-0 flex-1 rounded border border-rose-300 bg-white px-2 text-[11px] dark:border-rose-700 dark:bg-[#0E1720] dark:text-slate-100"
              />
              <button
                type="button"
                disabled={
                  deleting ||
                  !confirmName.trim() ||
                  confirmName.trim().toLowerCase() !== store.name.trim().toLowerCase()
                }
                onClick={() => void removeStore()}
                className="inline-flex h-8 items-center gap-1.5 rounded bg-rose-600 px-3 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                {deleting ? t('Deleting…') : t('Delete permanently')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteOpen(false);
                  setConfirmName('');
                }}
                className="h-8 rounded px-2 font-bold text-rose-700 hover:bg-rose-100 dark:text-rose-200 dark:hover:bg-rose-900/40"
              >
                {t('Cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    </form>
  );
};
