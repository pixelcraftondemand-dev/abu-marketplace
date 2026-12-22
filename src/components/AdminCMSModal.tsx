import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Download,
  Image as ImageIcon,
  LayoutDashboard,
  Package,
  Plus,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Truck,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type { BlueCollarService, Category, Product, VendorStore } from '../types';
import { api } from '../services/api';
import { PRODUCT_CATEGORIES } from '../lib/categories';
import { sizedImage } from '../lib/imageUrl';
import { LOW_STOCK } from '../lib/productOptions';
import { storeShareLink } from '../lib/share';
import { currencyOf, formatMoney } from '../lib/westAfrica';
import { AdminOrdersBoard } from './AdminOrdersBoard';
import { AdminWithdrawals } from './AdminWithdrawals';
import { BOX, Problem, ReasonForm, actionButton, useSend } from './FeedbackForms';
import { ImageField } from './ImageField';
import { OperationsCenter } from './OperationsCenter';
import { UploadDiagnosticsPanel } from './UploadDiagnosticsPanel';

export type ListingPatch = Record<string, unknown>;

interface AdminCMSModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  stores: VendorStore[];
  services: BlueCollarService[];
  /** A listing was changed, or taken down when there is no patch, so the page shows it at once. */
  onListingChanged: (id: string, patch: ListingPatch | null) => void;
  /** Opens the form that puts a single item up for sale. */
  onAddProduct: () => void;
  onShowToast: (msg: string) => void;
  onOpenStoreApprovals?: () => void;
  onOpenDisputes?: () => void;
}

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'operations', label: 'Operations', icon: Radar },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'stores', label: 'Stores', icon: Store },
  { id: 'services', label: 'Services', icon: Wrench },
  { id: 'orders', label: 'Orders & Dispatch', icon: Truck },
  { id: 'payouts', label: 'Seller Payouts', icon: Wallet },
  { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
] as const;
type Tab = (typeof TABS)[number]['id'];

const PRODUCT_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'low', label: 'Low stock' },
  { id: 'out', label: 'Sold out' },
  { id: 'same_photo', label: 'Sharing a photo' },
] as const;
type ProductFilter = (typeof PRODUCT_FILTERS)[number]['id'];

const CARD = 'rounded-lg border border-[#E7ECF0] bg-[#F8FAFC] p-3.5 dark:border-[#1E2E3D] dark:bg-[#111D27]';
const MUTED = 'text-xs text-[#5B6773] dark:text-slate-400';
const SMALL_BUTTON =
  'h-10 cursor-pointer rounded border px-3 text-xs font-bold transition-colors disabled:opacity-50';
const EDIT = `${SMALL_BUTTON} border-[#DCE1E5] text-[#0B3B60] hover:border-[#0B3B60] dark:border-[#2A3E50] dark:text-[#38BDF8]`;
const TAKE_DOWN = `${SMALL_BUTTON} border-[#ba1a1a]/40 text-[#ba1a1a] hover:bg-[#ffdad6] dark:border-red-400/40 dark:text-red-300 dark:hover:bg-red-950/40`;

const matches = (query: string, ...fields: Array<string | undefined>) =>
  !query.trim() || fields.some((field) => field?.toLowerCase().includes(query.trim().toLowerCase()));

/** Saves the products as they stand to a file, for ABU's own records. */
function downloadCatalogue(products: Product[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(products, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `abu-catalogue-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** ABU's own desk: what is for sale, what needs a decision, orders on the road and money to send. */
export const AdminCMSModal: React.FC<AdminCMSModalProps> = ({
  isOpen,
  onClose,
  products,
  stores,
  services,
  onListingChanged,
  onAddProduct,
  onShowToast,
  onOpenStoreApprovals,
  onOpenDisputes,
}) => {
  const [tab, setTab] = useState<Tab>('overview');
  const [productFilter, setProductFilter] = useState<ProductFilter>('all');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, onClose]);

  /** Products whose photo another product also uses. */
  const samePhoto = useMemo(() => {
    const uses = new Map<string, number>();
    for (const product of products) uses.set(product.image, (uses.get(product.image) || 0) + 1);
    return new Set(products.filter((product) => product.image && uses.get(product.image)! > 1).map((product) => product.id));
  }, [products]);

  if (!isOpen) return null;

  const showProducts = (filter: ProductFilter) => {
    setProductFilter(filter);
    setTab('products');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs animate-in fade-in duration-200 sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ABU admin content management system"
        className="relative flex max-h-[94svh] w-full max-w-6xl flex-col overflow-hidden rounded-t-2xl border border-[#DCE1E5] bg-white text-[#1A242D] shadow-2xl dark:border-[#1E2E3D] dark:bg-[#0A1520] dark:text-slate-100 sm:rounded-xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 bg-[#002541] px-4 py-3 text-white sm:px-6">
          <h2 className="text-base font-extrabold sm:text-lg">ABU admin</h2>
          <div className="flex items-center gap-1">
            {onOpenStoreApprovals && (
              <button
                type="button"
                onClick={onOpenStoreApprovals}
                className="flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-[#8df7c1] hover:bg-white/10"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Approvals</span>
              </button>
            )}
            {onOpenDisputes && (
              <button
                type="button"
                onClick={onOpenDisputes}
                className="flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-amber-300 hover:bg-white/10"
              >
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <span>Disputes</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white"
              aria-label="Close admin"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="scrollbar-none flex shrink-0 gap-1 overflow-x-auto border-b border-[#E7ECF0] bg-[#F8FAFC] px-3 pt-2 dark:border-[#1E2E3D] dark:bg-[#091118] sm:px-6">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-t-md px-3 py-2.5 text-xs font-bold transition-colors ${
                tab === id
                  ? 'border-x border-t-2 border-[#E7ECF0] border-t-[#FF6600] bg-white text-[#0B3B60] dark:border-[#1E2E3D] dark:border-t-[#FF6600] dark:bg-[#0A1520] dark:text-[#38BDF8]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {tab === 'overview' && (
            <Overview
              products={products}
              stores={stores.length}
              services={services.length}
              samePhoto={samePhoto.size}
              onShowProducts={showProducts}
              onOpenTab={setTab}
              onOpenStoreApprovals={onOpenStoreApprovals}
              onOpenDisputes={onOpenDisputes}
            />
          )}
          {tab === 'operations' && <OperationsCenter onShowToast={onShowToast} />}
          {tab === 'products' && (
            <Products
              products={products}
              samePhoto={samePhoto}
              filter={productFilter}
              onFilter={setProductFilter}
              onAddProduct={onAddProduct}
              onListingChanged={onListingChanged}
              onShowToast={onShowToast}
            />
          )}
          {tab === 'stores' && <Stores stores={stores} products={products} />}
          {tab === 'services' && (
            <Services services={services} onListingChanged={onListingChanged} onShowToast={onShowToast} />
          )}
          {tab === 'orders' && <AdminOrdersBoard onShowToast={onShowToast} />}
          {tab === 'payouts' && <AdminWithdrawals onShowToast={onShowToast} />}
          {tab === 'diagnostics' && <UploadDiagnosticsPanel />}
        </div>
      </div>
    </div>
  );
};

/** How many items wait in each queue; null while unknown, so a failed read never says zero. */
interface Waiting {
  applications: number | null;
  problems: number | null;
  payouts: number | null;
}

const Overview: React.FC<{
  products: Product[];
  stores: number;
  services: number;
  samePhoto: number;
  onShowProducts: (filter: ProductFilter) => void;
  onOpenTab: (tab: Tab) => void;
  onOpenStoreApprovals?: () => void;
  onOpenDisputes?: () => void;
}> = ({ products, stores, services, samePhoto, onShowProducts, onOpenTab, onOpenStoreApprovals, onOpenDisputes }) => {
  const [waiting, setWaiting] = useState<Waiting>({ applications: null, problems: null, payouts: null });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const count = (read: Promise<unknown[]>) => read.then((rows) => rows.length).catch(() => null);
    const [applications, problems, payouts] = await Promise.all([
      count(api.getStoreSubmissions('pending')),
      count(api.getAdminDisputes('open')),
      count(api.getAdminWithdrawals('pending')),
    ]);
    setWaiting({ applications, problems, payouts });
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const low = products.filter((product) => product.stockCount > 0 && product.stockCount <= LOW_STOCK).length;
  const out = products.filter((product) => product.stockCount <= 0).length;
  const failed = !loading && Object.values(waiting).some((count) => count === null);

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold">Needs your attention</h3>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="flex h-9 cursor-pointer items-center gap-1.5 px-2 text-xs font-bold text-[#0B3B60] hover:underline disabled:opacity-50 dark:text-[#38BDF8]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
        {failed && <Problem>Some of these could not be counted just now. Press Refresh to try again.</Problem>}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
          <Attention icon={ShieldCheck} label="Applications to review" count={waiting.applications} onOpen={onOpenStoreApprovals} />
          <Attention icon={AlertTriangle} label="Problems buyers reported" count={waiting.problems} onOpen={onOpenDisputes} />
          <Attention icon={Wallet} label="Payouts to send" count={waiting.payouts} onOpen={() => onOpenTab('payouts')} />
          <Attention icon={Package} label="Sold out" count={out} onOpen={() => onShowProducts('out')} />
          <Attention icon={Package} label={`Low stock, ${LOW_STOCK} or fewer`} count={low} onOpen={() => onShowProducts('low')} />
          <Attention icon={ImageIcon} label="Items sharing a photo" count={samePhoto} onOpen={() => onShowProducts('same_photo')} />
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-extrabold">On ABU now</h3>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { label: 'Products', value: products.length, tab: 'products' as const },
            { label: 'Stores', value: stores, tab: 'stores' as const },
            { label: 'Services', value: services, tab: 'services' as const },
          ].map((entry) => (
            <button key={entry.label} type="button" onClick={() => onOpenTab(entry.tab)} className={`${CARD} cursor-pointer text-left hover:border-[#0B3B60]`}>
              <span className="block text-2xl font-black tabular-nums">{entry.value}</span>
              <span className={MUTED}>{entry.label}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};

const Attention: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  count: number | null;
  onOpen?: () => void;
}> = ({ icon: Icon, label, count, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    disabled={!onOpen}
    className={`${CARD} flex cursor-pointer flex-col gap-1 text-left hover:border-[#0B3B60] disabled:cursor-default ${count ? 'border-[#D84315]/50 dark:border-orange-400/50' : ''}`}
  >
    <span className="flex w-full items-center justify-between">
      <Icon className={`h-4 w-4 ${count ? 'text-[#D84315] dark:text-orange-300' : 'text-[#5B6773] dark:text-slate-400'}`} />
      <span className="text-xl font-black tabular-nums">{count ?? '…'}</span>
    </span>
    <span className="text-xs font-bold">{label}</span>
  </button>
);

const SearchBox: React.FC<{ value: string; onChange: (value: string) => void; label: string }> = ({ value, onChange, label }) => (
  <div className="relative min-w-0 flex-1">
    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" aria-hidden="true" />
    <input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={label}
      aria-label={label}
      className={`${BOX} h-10 pl-9`}
    />
  </div>
);

const Products: React.FC<{
  products: Product[];
  samePhoto: Set<string>;
  filter: ProductFilter;
  onFilter: (filter: ProductFilter) => void;
  onAddProduct: () => void;
  onListingChanged: AdminCMSModalProps['onListingChanged'];
  onShowToast: (msg: string) => void;
}> = ({ products, samePhoto, filter, onFilter, onAddProduct, onListingChanged, onShowToast }) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<Category | 'All'>('All');

  const shown = products.filter(
    (product) =>
      (category === 'All' || product.category === category) &&
      (filter === 'all' ||
        (filter === 'low' && product.stockCount > 0 && product.stockCount <= LOW_STOCK) ||
        (filter === 'out' && product.stockCount <= 0) ||
        (filter === 'same_photo' && samePhoto.has(product.id))) &&
      matches(search, product.title, product.sellerName, product.id),
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <SearchBox value={search} onChange={setSearch} label="Search by title, seller or ID" />
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value as Category | 'All')}
          aria-label="Category"
          className={`${BOX} h-10 sm:w-56`}
        >
          <option value="All">All categories</option>
          {PRODUCT_CATEGORIES.map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {PRODUCT_FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => onFilter(entry.id)}
              aria-pressed={filter === entry.id}
              className={`cursor-pointer rounded-full px-3 py-2 text-xs font-bold ${
                filter === entry.id
                  ? 'bg-[#0B3B60] text-white'
                  : 'bg-[#F4F6F8] text-[#41474d] hover:bg-[#E3E9EF] dark:bg-[#111D27] dark:text-slate-300'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => downloadCatalogue(products)} className={`${EDIT} flex items-center gap-1.5`}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Download list
          </button>
          <button
            type="button"
            onClick={onAddProduct}
            className={`${SMALL_BUTTON} flex items-center gap-1.5 border-transparent bg-[#00875A] text-white hover:bg-[#00704A]`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add an item
          </button>
        </div>
      </div>

      {shown.length === 0 && <p className={`${CARD} py-8 text-center`}>No products here.</p>}
      <ul className="space-y-2">
        {shown.map((product) => (
          <ProductRow
            key={product.id}
            product={product}
            sharesPhoto={samePhoto.has(product.id)}
            onListingChanged={onListingChanged}
            onShowToast={onShowToast}
          />
        ))}
      </ul>
    </div>
  );
};

/** Says why a listing goes, which its seller reads word for word. */
const TakeDownForm: React.FC<{ id: string; title: string; onDone: () => void; onCancel: () => void }> = ({
  id,
  title,
  onDone,
  onCancel,
}) => (
  <ReasonForm
    label={`Why are you taking “${title}” down?`}
    placeholder="The seller reads this, for example: the photo is not of this item."
    submitLabel="Take it down"
    minimum={{ length: 5, message: 'Say why in a few words. The seller reads it.' }}
    fallback="Could not take it down. Please try again."
    onSubmit={async (reason) => {
      await api.takeDownListing(id, reason);
      onDone();
    }}
    onCancel={onCancel}
  />
);

const ProductRow: React.FC<{
  product: Product;
  sharesPhoto: boolean;
  onListingChanged: AdminCMSModalProps['onListingChanged'];
  onShowToast: (msg: string) => void;
}> = ({ product, sharesPhoto, onListingChanged, onShowToast }) => {
  const [open, setOpen] = useState<'edit' | 'take_down' | null>(null);
  const currency = product.currency || currencyOf(product.country || 'SL');

  return (
    <li className="space-y-3 rounded-lg border border-[#E7ECF0] p-3 text-sm dark:border-[#1E2E3D]">
      <div className="flex flex-wrap items-center gap-3">
        <img
          src={sizedImage(product.image, 128)}
          alt=""
          width={48}
          height={48}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-12 w-12 shrink-0 rounded border border-[#E7ECF0] bg-[#F8FAFC] object-cover dark:border-[#1E2E3D] dark:bg-[#111D27]"
        />
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate font-bold">{product.title}</p>
          <p className={`${MUTED} truncate`}>
            {product.sellerName}, {product.category}
          </p>
          <p className="mt-0.5 text-xs">
            <strong className="text-[#0B3B60] dark:text-[#38BDF8]">{formatMoney(product.priceSLE, currency)}</strong>{' '}
            <span className={product.stockCount <= LOW_STOCK ? 'font-bold text-[#B8380F] dark:text-orange-300' : ''}>
              {product.stockCount > 0 ? `${product.stockCount} in stock` : 'Sold out'}
            </span>
            {sharesPhoto && <span className="ml-2 text-[#B8380F] dark:text-orange-300">Same photo as another item</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(open === 'edit' ? null : 'edit')} aria-expanded={open === 'edit'} className={EDIT}>
            Edit
          </button>
          <button
            type="button"
            onClick={() => setOpen(open === 'take_down' ? null : 'take_down')}
            aria-expanded={open === 'take_down'}
            className={TAKE_DOWN}
          >
            Take down
          </button>
        </div>
      </div>
      {open === 'edit' && (
        <ProductForm
          product={product}
          currency={currency}
          onSaved={(patch) => {
            onListingChanged(product.id, patch);
            setOpen(null);
            onShowToast('Saved. Shoppers see it within a few minutes.');
          }}
          onCancel={() => setOpen(null)}
        />
      )}
      {open === 'take_down' && (
        <TakeDownForm
          id={product.id}
          title={product.title}
          onDone={() => {
            onListingChanged(product.id, null);
            onShowToast(`“${product.title}” is off ABU, and the seller was told why`);
          }}
          onCancel={() => setOpen(null)}
        />
      )}
    </li>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-xs">
    <span className="mb-1 block font-bold">{label}</span>
    {children}
  </label>
);

const FormButtons: React.FC<{ sending: boolean; onCancel: () => void }> = ({ sending, onCancel }) => (
  <div className="flex gap-2">
    <button type="submit" disabled={sending} aria-busy={sending} className={actionButton('green')}>
      {sending ? 'Saving…' : 'Save'}
    </button>
    <button type="button" onClick={onCancel} disabled={sending} className={`${actionButton('quiet')} max-w-28`}>
      Cancel
    </button>
  </div>
);

const ProductForm: React.FC<{
  product: Product;
  currency: string;
  onSaved: (patch: ListingPatch) => void;
  onCancel: () => void;
}> = ({ product, currency, onSaved, onCancel }) => {
  const [draft, setDraft] = useState({
    title: product.title,
    category: product.category,
    priceSLE: String(product.priceSLE),
    stockCount: String(product.stockCount),
    image: product.image,
    description: product.description,
  });
  const { sending, problem, send } = useSend('Could not save. Please try again.');
  const set = (change: Partial<typeof draft>) => setDraft({ ...draft, ...change });

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void send(async () => {
          // Only what changed is sent, so a sale made meanwhile keeps its place in the stock.
          const changes: ListingPatch = {};
          if (draft.title.trim() !== product.title) changes.title = draft.title.trim();
          if (draft.category !== product.category) changes.category = draft.category;
          if (Number(draft.priceSLE) !== product.priceSLE) changes.priceSLE = Number(draft.priceSLE);
          if (Number(draft.stockCount) !== product.stockCount) changes.stockCount = Number(draft.stockCount);
          if (draft.image !== product.image) changes.image = draft.image;
          if (draft.description.trim() !== product.description.trim()) changes.description = draft.description.trim();
          if (!Object.keys(changes).length) return onCancel();
          onSaved(await api.editListing(product.id, changes));
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title">
          <input required maxLength={200} value={draft.title} onChange={(event) => set({ title: event.target.value })} className={BOX} />
        </Field>
        <Field label="Category">
          <select value={draft.category} onChange={(event) => set({ category: event.target.value as Category })} className={BOX}>
            {PRODUCT_CATEGORIES.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Price (${currency})`}>
          <input
            required
            type="number"
            inputMode="decimal"
            min="0.01"
            step="any"
            value={draft.priceSLE}
            onChange={(event) => set({ priceSLE: event.target.value })}
            className={BOX}
          />
        </Field>
        <Field label="How many in stock">
          <input
            required
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={draft.stockCount}
            onChange={(event) => set({ stockCount: event.target.value })}
            className={BOX}
          />
        </Field>
      </div>
      <div className="text-xs">
        <ImageField value={draft.image} onChange={(image) => set({ image })} />
      </div>
      <Field label="Description">
        <textarea
          rows={4}
          maxLength={2000}
          value={draft.description}
          onChange={(event) => set({ description: event.target.value })}
          className={BOX}
        />
      </Field>
      {problem && <Problem>{problem}</Problem>}
      <FormButtons sending={sending} onCancel={onCancel} />
    </form>
  );
};

const Stores: React.FC<{ stores: VendorStore[]; products: Product[] }> = ({ stores, products }) => {
  const [search, setSearch] = useState('');
  const shown = stores.filter((store) => matches(search, store.name, store.locationHub, store.phone));

  return (
    <div className="space-y-3">
      <SearchBox value={search} onChange={setSearch} label="Search by name, place or phone" />
      {shown.length === 0 && <p className={`${CARD} py-8 text-center`}>No stores here.</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {shown.map((store) => {
          const items = products.filter((product) => product.storeId === store.id).length;
          return (
            <li key={store.id} className={`${CARD} space-y-1 text-xs`}>
              <p className="text-sm font-bold">{store.name}</p>
              <p className={MUTED}>
                {[store.streetAddress, store.locationHub].filter(Boolean).join(', ')}
                {store.createdAt ? `, on ABU since ${new Date(store.createdAt).toLocaleDateString([], { dateStyle: 'medium' })}` : ''}
              </p>
              <p>
                {items === 1 ? '1 product on sale' : `${items} products on sale`}, {store.totalSales} sold
              </p>
              <p className="flex flex-wrap gap-4 pt-1 font-bold text-[#0B3B60] dark:text-[#38BDF8]">
                <a href={`tel:${store.phone.replace(/[^\d+]/g, '')}`} className="underline">
                  {store.phone}
                </a>
                <a href={storeShareLink(store.slug)} target="_blank" rel="noopener noreferrer" className="underline">
                  Open the store
                </a>
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

const Services: React.FC<{
  services: BlueCollarService[];
  onListingChanged: AdminCMSModalProps['onListingChanged'];
  onShowToast: (msg: string) => void;
}> = ({ services, onListingChanged, onShowToast }) => {
  const [search, setSearch] = useState('');
  const shown = services.filter((service) =>
    matches(search, service.title, service.providerName, service.tradeCategory, service.locationHub, service.phone),
  );

  return (
    <div className="space-y-3">
      <SearchBox value={search} onChange={setSearch} label="Search by name, trade, place or phone" />
      {shown.length === 0 && <p className={`${CARD} py-8 text-center`}>No services here.</p>}
      <ul className="space-y-2">
        {shown.map((service) => (
          <ServiceRow key={service.id} service={service} onListingChanged={onListingChanged} onShowToast={onShowToast} />
        ))}
      </ul>
    </div>
  );
};

const ServiceRow: React.FC<{
  service: BlueCollarService;
  onListingChanged: AdminCMSModalProps['onListingChanged'];
  onShowToast: (msg: string) => void;
}> = ({ service, onListingChanged, onShowToast }) => {
  const [open, setOpen] = useState<'edit' | 'take_down' | null>(null);
  const currency = currencyOf(service.country || 'SL');

  return (
    <li className="space-y-3 rounded-lg border border-[#E7ECF0] p-3 text-sm dark:border-[#1E2E3D]">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate font-bold">{service.title}</p>
          <p className={`${MUTED} truncate`}>
            {service.providerName}, {service.tradeCategory}, {service.locationHub}
          </p>
          <p className="mt-0.5 text-xs">
            <strong className="text-[#0B3B60] dark:text-[#38BDF8]">{formatMoney(service.calloutFeeSLE, currency)}</strong> visit fee,{' '}
            {service.isAvailableNow ? 'taking jobs' : 'not taking jobs'},{' '}
            <a href={`tel:${service.phone.replace(/[^\d+]/g, '')}`} className="font-bold underline">
              {service.phone}
            </a>
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(open === 'edit' ? null : 'edit')} aria-expanded={open === 'edit'} className={EDIT}>
            Edit
          </button>
          <button
            type="button"
            onClick={() => setOpen(open === 'take_down' ? null : 'take_down')}
            aria-expanded={open === 'take_down'}
            className={TAKE_DOWN}
          >
            Take down
          </button>
        </div>
      </div>
      {open === 'edit' && (
        <ServiceForm
          service={service}
          currency={currency}
          onSaved={(patch) => {
            onListingChanged(service.id, patch);
            setOpen(null);
            onShowToast('Saved. Shoppers see it within a few minutes.');
          }}
          onCancel={() => setOpen(null)}
        />
      )}
      {open === 'take_down' && (
        <TakeDownForm
          id={service.id}
          title={service.title}
          onDone={() => {
            onListingChanged(service.id, null);
            onShowToast(`“${service.title}” is off ABU, and the artisan was told why`);
          }}
          onCancel={() => setOpen(null)}
        />
      )}
    </li>
  );
};

const ServiceForm: React.FC<{
  service: BlueCollarService;
  currency: string;
  onSaved: (patch: ListingPatch) => void;
  onCancel: () => void;
}> = ({ service, currency, onSaved, onCancel }) => {
  const [title, setTitle] = useState(service.title);
  const [fee, setFee] = useState(String(service.calloutFeeSLE));
  const [description, setDescription] = useState(service.description);
  const { sending, problem, send } = useSend('Could not save. Please try again.');

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void send(async () => {
          const changes: ListingPatch = {};
          if (title.trim() !== service.title) changes.title = title.trim();
          if (Number(fee) !== service.calloutFeeSLE) changes.calloutFeeSLE = Number(fee);
          if (description.trim() !== service.description.trim()) changes.description = description.trim();
          if (!Object.keys(changes).length) return onCancel();
          onSaved(await api.editListing(service.id, changes));
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title">
          <input required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} className={BOX} />
        </Field>
        <Field label={`Visit fee (${currency})`}>
          <input
            required
            type="number"
            inputMode="decimal"
            min="1"
            step="any"
            value={fee}
            onChange={(event) => setFee(event.target.value)}
            className={BOX}
          />
        </Field>
      </div>
      <Field label="Description">
        <textarea
          rows={4}
          maxLength={2000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className={BOX}
        />
      </Field>
      {problem && <Problem>{problem}</Problem>}
      <FormButtons sending={sending} onCancel={onCancel} />
    </form>
  );
};
