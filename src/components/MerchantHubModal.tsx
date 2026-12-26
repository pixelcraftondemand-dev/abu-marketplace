import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Store,
  Check,
  Building2,
  Wrench,
  Tag,
  Loader2,
  RefreshCw,
  Sliders,
  BarChart3,
  Upload,
  AlertCircle,
  ClipboardList,
  Inbox,
} from 'lucide-react';
import type { VendorStore, BlueCollarService, TradeCategory, UserProfile } from '../types';
import { detectCarrier } from '../data/mockData';
import { MIN_CALLOUT_FEE, TRADE_CATEGORIES, hasErrors, validateArtisan, type ArtisanErrors } from '../lib/serviceForms';
import { api, ApiError, StoreSubmission } from '../services/api';
import { AbuLogo } from './AbuLogo';
import { FormField } from './FormField';
import { MerchantDashboard } from './MerchantDashboard';
import { AnbarrAccountNote, AnbarrAccountRequired } from './AnbarrAccountRequired';
import { MyListings, type ListingChange } from './MyListings';
import { SingleItemForm } from './SingleItemForm';
import { describeFailure } from '../lib/describeFailure';
import { prefillFor } from '../lib/savedDetails';
import { recordStoreLogoOutcome } from '../lib/uploadDiagnostics';
import {
  STORE_LOGO_MAX_BYTES,
  describeImageProblem,
  prepareStoreLogo,
} from '../lib/logoImage';
import { useMarket } from '../lib/market';
import { COUNTRIES, countryInfo, type CountryCode } from '../lib/westAfrica';
import { countryLabel, i18nKey, t } from '../lib/i18n';

/**
 * The store form is only reachable while signed in, so a refused upload is a problem with
 * the file or the transfer — it never asks the merchant to sign in again.
 */
export const describeLogoUploadFailure = (error: unknown): string => {
  const status = error instanceof ApiError ? error.status : null;
  if (status === null) {
    return t('Could not reach the marketplace to upload the logo. Check your connection, then choose the image again.');
  }
  if (status === 401 || status === 403) {
    return t('The marketplace could not confirm this request, so the logo was not uploaded. Refresh the page and try again.');
  }
  if (status === 413) return t('That image is too large. Choose a JPEG, PNG, or WebP under 4 MB.');
  if (status === 415) return t('That file is not a readable image. Choose a JPEG, PNG, or WebP instead.');
  if (status >= 500) return t('The image service could not store the logo just now. Choose the image again in a moment.');
  return t('The logo could not be uploaded. Choose the image again.');
};

/** A field of the artisan form. Its id is what a failed check jumps to. */
const ArtisanField: typeof FormField = ({ id, ...field }) => <FormField id={`artisan-${id}`} {...field} />;

interface MerchantHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCMS?: () => void;
  currentUser?: UserProfile | null;
  stores?: VendorStore[];
  initialTab?: 'store' | 'single_product' | 'service' | 'applications' | 'dashboard';
  /** Called after the application queue is read, so a fresh approval can update the account. */
  onApplicationsUpdated?: (applications: StoreSubmission[]) => void;
  /** Opens the merchant's public storefront from the dashboard. */
  onViewStorefront?: (store: VendorStore) => void;
  /** A live listing was changed or taken down, so the shop behind shows it at once. */
  onListingChanged: ListingChange;
  /** Open the dashboard on a new product form. */
  startAddingProduct?: boolean;
  /** How many products the owner's store has on sale, read fresh by the dashboard. */
  onStoreProductCount?: (count: number) => void;
  /** The store inbox: application decisions and sale messages. It lives here, with the store. */
  onOpenInbox?: () => void;
  inboxUnreadCount?: number;
}

export const MerchantHubModal: React.FC<MerchantHubModalProps> = ({
  isOpen,
  onClose,
  onOpenCMS,
  currentUser,
  stores = [],
  initialTab,
  onApplicationsUpdated,
  onViewStorefront,
  onListingChanged,
  startAddingProduct = false,
  onStoreProductCount,
  onOpenInbox,
  inboxUnreadCount = 0,
}) => {
  const [activeTab, setActiveTab] = useState<
    'store' | 'single_product' | 'service' | 'applications' | 'dashboard' | undefined
  >(initialTab || 'store');
  const [successMessage, setSuccessMessage] = useState('');
  const [storeError, setStoreError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync initialTab when modal opens or initialTab prop changes
  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, isOpen]);

  // Merchant's own applications: which of their submissions are awaiting a decision.
  const [applications, setApplications] = useState<StoreSubmission[]>([]);
  const [applicationsState, setApplicationsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [applicationsError, setApplicationsError] = useState('');

  const loadApplications = useCallback(async () => {
    if (!currentUser) {
      setApplications([]);
      setApplicationsState('idle');
      return;
    }
    setApplicationsState('loading');
    setApplicationsError('');
    try {
      const next = await api.getMyStoreApplications();
      setApplications(next);
      setApplicationsState('ready');
      // A refresh can surface a decision made while the hub stayed open, so the parent
      // gets the same read and can update the merchant's live-store state from it.
      onApplicationsUpdated?.(next);
    } catch (err) {
      setApplicationsError(describeFailure(err, i18nKey('load your applications')));
      setApplicationsState('error');
    }
  }, [currentUser?.id, onApplicationsUpdated]);

  // Loaded as soon as the hub opens, not only when the applications tab is chosen, so the
  // pending badge on the tab is accurate from the first paint. Submitting a listing or a
  // store also re-reads the queue, which keeps that badge current.
  useEffect(() => {
    if (!isOpen) return;
    void loadApplications();
  }, [isOpen, loadApplications]);

  /** Applications still waiting on an admin decision, shown on the tab itself. */
  const pendingApplicationsCount = useMemo(
    () => applications.filter((application) => application.status === 'pending').length,
    [applications],
  );

  const hasStore = applications.some((entry) => entry.kind === 'store' && entry.status === 'approved');
  // Anyone who sells goods, or asked to, is asked to link an Anbarr Pay account.
  const sellsGoods = applications.some(
    (entry) => (entry.kind === 'store' || entry.kind === 'product') && (entry.status === 'pending' || entry.status === 'approved'),
  );
  const storeWaiting = applications.some((entry) => entry.kind === 'store' && entry.status === 'pending');
  /**
   * A person has one store. Asking for it opens the form until they have sent one, their list
   * while ABU checks it (or when that could not be read), and the dashboard once it is live.
   */
  const tab =
    activeTab !== 'store' && activeTab !== 'dashboard'
      ? activeTab
      : hasStore
        ? 'dashboard'
        : storeWaiting || applicationsState === 'error'
          ? 'applications'
          : 'store';
  const isLoadingStore = tab === 'store' && applicationsState !== 'ready';

  // The seller's own name and number, from their account or what they typed last time.
  const [known] = useState(() => prefillFor(currentUser));

  // 1. Store Form State
  const [storeName, setStoreName] = useState('');
  const [storeTagline, setStoreTagline] = useState('');
  const [storeDesc, setStoreDesc] = useState('');
  // Each country is its own market: a store trades, prices and delivers in one country.
  const market = useMarket();
  const [storeCountry, setStoreCountry] = useState<CountryCode>(market.country);
  const [storeHub, setStoreHub] = useState('Freetown Central');
  const [storeCity, setStoreCity] = useState('');
  const [storeStreet, setStoreStreet] = useState('');
  const [storePhone, setStorePhone] = useState(known.phone);
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [storeLogoError, setStoreLogoError] = useState('');
  const [isUploadingStoreLogo, setIsUploadingStoreLogo] = useState(false);
  /** Object URL of the chosen file, shown while the upload runs and dropped once it lands. */
  const [storeLogoPreview, setStoreLogoPreview] = useState('');
  /** The file from a failed attempt, kept so retrying needs one click, not the file picker. */
  const [failedLogoFile, setFailedLogoFile] = useState<File | null>(null);
  const storeLogoInputRef = useRef<HTMLInputElement | null>(null);
  const storeLogoPreviewUrlRef = useRef<string | null>(null);

  /** Swaps the local preview for a new file, releasing the previous object URL's memory. */
  const showStoreLogoPreview = (file: File | null) => {
    if (storeLogoPreviewUrlRef.current) URL.revokeObjectURL(storeLogoPreviewUrlRef.current);
    const url = file ? URL.createObjectURL(file) : '';
    storeLogoPreviewUrlRef.current = url || null;
    setStoreLogoPreview(url);
  };

  // Unmounting with an upload in flight must not leak the preview's object URL.
  useEffect(() => () => {
    if (storeLogoPreviewUrlRef.current) URL.revokeObjectURL(storeLogoPreviewUrlRef.current);
    storeLogoPreviewUrlRef.current = null;
  }, []);

  /**
   * Uploads one logo file. A failure leaves every other store field alone and keeps the file
   * and its preview, so the merchant can retry the same image instead of filling in the form
   * or reaching for the file picker again.
   */
  const uploadStoreLogo = async (file: File) => {
    setStoreLogoError('');
    setFailedLogoFile(null);
    // Show the picked image immediately so the merchant sees what is uploading, not an empty box.
    if (!storeLogoPreviewUrlRef.current) showStoreLogoPreview(file);
    setIsUploadingStoreLogo(true);
    let sentBytes: number | null = null;
    const base = {
      fileName: file.name,
      fileType: file.type,
      sourceBytes: file.size,
      at: new Date().toISOString(),
    };
    try {
      // Phone photos are often far bigger than the API accepts, so shrink them here first.
      const prepared = await prepareStoreLogo(file);
      if (prepared.size > STORE_LOGO_MAX_BYTES) {
        const message = 'That image is still over 4 MB after resizing. Choose a smaller image.';
        setStoreLogoError(message);
        recordStoreLogoOutcome({ ...base, outcome: 'failed', kind: 'file', message, status: null, sentBytes: null });
        return;
      }
      sentBytes = prepared.size;
      const hostedUrl = await api.uploadStoreLogo(prepared);
      setStoreLogoUrl(hostedUrl);
      showStoreLogoPreview(null);
      recordStoreLogoOutcome({
        ...base,
        outcome: 'uploaded',
        kind: 'upload',
        message: `Uploaded ${prepared.name} to image storage.`,
        status: 200,
        sentBytes,
      });
    } catch (error) {
      const message = describeLogoUploadFailure(error);
      setStoreLogoUrl('');
      setStoreLogoError(message);
      setFailedLogoFile(file);
      recordStoreLogoOutcome({
        ...base,
        outcome: 'failed',
        kind: 'upload',
        message,
        status: error instanceof ApiError ? error.status : null,
        ...(error instanceof ApiError && error.code ? { authCode: error.code } : {}),
        sentBytes,
      });
    } finally {
      setIsUploadingStoreLogo(false);
    }
  };

  /** Chooses and checks one logo file, then hands it to the uploader. */
  const handleStoreLogoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || isUploadingStoreLogo) return;

    const fileProblem = describeImageProblem(file);
    if (fileProblem) {
      setFailedLogoFile(null);
      setStoreLogoError(fileProblem);
      recordStoreLogoOutcome({
        outcome: 'failed',
        kind: 'file',
        message: fileProblem,
        status: null,
        fileName: file.name,
        fileType: file.type,
        sourceBytes: file.size,
        sentBytes: null,
        at: new Date().toISOString(),
      });
      return;
    }

    await uploadStoreLogo(file);
  };

  const handleStoreLogoRetry = () => {
    if (!failedLogoFile || isUploadingStoreLogo) return;
    void uploadStoreLogo(failedLogoFile);
  };

  // 3. Service Form State
  const [serviceTitle, setServiceTitle] = useState('');
  const [tradeCategory, setTradeCategory] = useState<TradeCategory>('Solar & Inverter Technician');
  const [providerName, setProviderName] = useState(known.name);
  const [servicePhone, setServicePhone] = useState(known.phone);
  const [experienceYears, setExperienceYears] = useState('');
  const [calloutFeeSLE, setCalloutFeeSLE] = useState('');
  const [serviceHub, setServiceHub] = useState('Lumley & Aberdeen');
  const [skillsText, setSkillsText] = useState('');
  const [certification, setCertification] = useState('');
  const [serviceDescription, setServiceDescription] = useState('');
  const [serviceErrors, setServiceErrors] = useState<ArtisanErrors>({});

  // The result of a form shows at the top of the panel, so the panel scrolls up to it:
  // otherwise a merchant who pressed the button at the bottom never sees it.
  const formBodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (storeError || successMessage) formBodyRef.current?.scrollTo({ top: 0 });
  }, [storeError, successMessage]);

  if (!isOpen) return null;

  const tabs = [
    ...(storeWaiting
      ? []
      : [
          hasStore
            ? { id: 'dashboard' as const, label: t('My Store'), icon: BarChart3, count: 0 }
            : { id: 'store' as const, label: t('Create Store'), icon: Building2, count: 0 },
        ]),
    { id: 'single_product' as const, label: t('List Product'), icon: Tag, count: 0 },
    { id: 'service' as const, label: t('Offer Service'), icon: Wrench, count: 0 },
    { id: 'applications' as const, label: t('My listings'), icon: ClipboardList, count: pendingApplicationsCount },
  ];

  /**
   * Whatever was sent, its owner sees it waiting in their list at once. The list is read in the
   * background, so a slow read cannot leave the button on "Submitting…".
   */
  const showSent = (submission: StoreSubmission) => {
    setSuccessMessage(t('"{name}" was submitted for review. It goes live once an admin approves it.', { name: submission.name }));
    setActiveTab('applications');
    void loadApplications();
  };

  // Handlers
  const handleStoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStoreError('');
    setSuccessMessage('');
    if (!storeName.trim() || !storePhone.trim()) {
      setStoreError(t('Enter your store name and contact phone number to continue.'));
      return;
    }
    setIsSubmitting(true);
    try {
      // Only what the owner typed: a blank line stays blank until they fill it in.
      const { submission } = await api.submitStoreApplication({
        country: storeCountry,
        name: storeName.trim(),
        tagline: storeTagline.trim(),
        description: storeDesc.trim(),
        locationHub: storeCountry === 'SL' ? storeHub : storeCity.trim() || countryInfo(storeCountry).mainCity,
        streetAddress: storeStreet.trim(),
        phone: storePhone.trim(),
        logo: storeLogoUrl,
      });

      setStoreName('');
      setStoreTagline('');
      setStoreDesc('');
      setStoreStreet('');
      setStorePhone('');
      setStoreLogoUrl('');
      // A submitted application starts clean, so no leftover preview or retry offer.
      setFailedLogoFile(null);
      setStoreLogoError('');
      showStoreLogoPreview(null);
      showSent(submission);
    } catch (err) {
      setSuccessMessage('');
      setStoreError(describeFailure(err, i18nKey('submit your store application')));
    } finally {
      setIsSubmitting(false);
    }
  };

  // A field's message clears as soon as the artisan fixes it, not on the next submit.
  const editService = (field: keyof ArtisanErrors, setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (serviceErrors[field]) {
      const next = { ...serviceErrors };
      delete next[field];
      setServiceErrors(next);
    }
  };

  const handleServiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setStoreError('');
    setSuccessMessage('');
    const found = validateArtisan({
      title: serviceTitle,
      providerName,
      phone: servicePhone,
      calloutFee: calloutFeeSLE,
      experienceYears,
      description: serviceDescription,
    });
    setServiceErrors(found);
    if (hasErrors(found)) {
      // The first field to fix gets the focus, so the artisan sees what to change.
      const order: Array<keyof ArtisanErrors> = ['title', 'providerName', 'phone', 'calloutFee', 'experienceYears', 'description'];
      const first = order.find((field) => found[field]);
      if (first) document.getElementById(`artisan-${first}`)?.focus();
      return;
    }

    setIsSubmitting(true);
    const detection = detectCarrier(servicePhone);
    const skills = skillsText.split(',').map((s) => s.trim()).filter(Boolean);

    // Only what the artisan typed: no stock photo, made-up certificate or default skills.
    const servicePayload: Partial<BlueCollarService> = {
      title: serviceTitle.trim(),
      tradeCategory,
      providerName: providerName.trim(),
      phone: servicePhone.trim(),
      whatsapp: servicePhone.trim(),
      payoutProvider: detection.carrier || 'orange',
      experienceYears: experienceYears.trim() ? Number(experienceYears) : 0,
      locationHub: serviceHub,
      calloutFeeSLE: Number(calloutFeeSLE),
      description: serviceDescription.trim(),
      skills,
      ...(certification.trim() ? { certification: certification.trim() } : {}),
    };

    try {
      const { submission } = await api.submitListing('service', servicePayload);
      setServiceTitle('');
      setExperienceYears('');
      setCalloutFeeSLE('');
      setSkillsText('');
      setCertification('');
      setServiceDescription('');
      setServiceErrors({});
      showSent(submission);
    } catch (err) {
      setStoreError(describeFailure(err, i18nKey('register this service')));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div 
        className="relative w-full max-w-2xl overflow-hidden rounded-t-2xl border border-[#DCE1E5] bg-white text-[#1A242D] shadow-2xl transition-all duration-200 dark:border-[#1E2E3D] dark:bg-[#111D27] dark:text-[#F1F5F9] sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with Abu Logo */}
        <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <AbuLogo size={32} />
            <h2 className="font-bold text-sm sm:text-base">{t('ABU Merchant & Trade Hub')}</h2>
          </div>
          <div className="flex items-center gap-2">
            {onOpenCMS && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCMS();
                }}
                className="bg-[#082d49] hover:bg-[#144b77] text-amber-300 border border-amber-400/40 text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 transition-colors cursor-pointer"
                title={t('Manage Live Store Catalog & Inventory in CMS')}
              >
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">{t('Store CMS')}</span>
              </button>
            )}
            {onOpenInbox && currentUser && (
              <button
                type="button"
                onClick={onOpenInbox}
                className="relative flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-2.5 text-[11px] font-bold text-white/90 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label={
                  inboxUnreadCount > 0
                    ? t('Store inbox, {inboxUnreadCount} unread', { inboxUnreadCount })
                    : t('Store inbox')
                }
              >
                <Inbox className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">{t('Store inbox')}</span>
                {inboxUnreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D84315] px-1 text-[9px] font-extrabold leading-none text-white ring-2 ring-[#0B3B60]">
                    {inboxUnreadCount > 9 ? '9+' : inboxUnreadCount}
                  </span>
                )}
              </button>
            )}
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              aria-label={t('Close merchant hub')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* The seller's four jobs. The dashboard is its own workspace, so it does not show them. */}
        {tab !== 'dashboard' && !isLoadingStore && (
          <div className="grid shrink-0 auto-cols-fr grid-flow-col gap-1.5 border-b border-[#DCE1E5] bg-[#eaf5ff] p-1.5 dark:border-[#1E2E3D] dark:bg-[#152738]">
            {tabs.map(({ id, label, icon: Icon, count }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setSuccessMessage('');
                  setStoreError('');
                }}
                aria-current={tab === id ? 'page' : undefined}
                className={`relative flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded px-1 py-1.5 text-center text-[11px] font-bold leading-tight transition-colors sm:text-xs ${
                  tab === id
                    ? 'bg-[#0B3B60] text-white dark:bg-[#00875A]'
                    : 'bg-white text-[#1A242D] hover:bg-slate-50 dark:bg-[#0E1720] dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {label}
                {count > 0 && (
                  <span className="absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D84315] px-1 text-[10px] font-black leading-none text-white">
                    {count > 9 ? '9+' : count}
                    <span className="sr-only">{t('Pending review')}</span>
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Form Body */}
        <div ref={formBodyRef} className="p-4 sm:p-6 max-h-[75svh] overflow-y-auto space-y-4">
          {successMessage && (
            <div role="status" className="bg-[#eaf5ff] dark:bg-[#0E2A1F] border border-[#00875A] p-3 rounded flex items-center gap-2 text-xs text-[#00875A] dark:text-[#8df7c1] font-bold">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
              <button
                type="button"
                onClick={() => setSuccessMessage('')}
                className="ml-2 text-[9px] underline underline-offset-1 hover:text-[#00875A] transition-colors"
                aria-label={t('Dismiss success message')}
              >{t('Close')}</button>
            </div>
          )}

          {storeError && (
            <div role="alert" className="bg-rose-50 dark:bg-[#3B1414] border border-rose-300 dark:border-[#7F1D1D] p-3 rounded flex items-center gap-2 text-xs text-rose-700 dark:text-[#FCA5A5] font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{storeError}</span>
            </div>
          )}

          {sellsGoods && (tab === 'dashboard' || tab === 'applications') && (
            <AnbarrAccountRequired suggestedAccount={known.phone} />
          )}

          {/* MERCHANT DASHBOARD: live sales, catalog and store profile (approved stores) */}
          {isLoadingStore && (
            <p className="flex items-center justify-center gap-2 py-16 text-xs text-[#5B6773] dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {t('Loading your store…')}
            </p>
          )}
          {tab === 'dashboard' && (
            <MerchantDashboard
              currentUserEmail={currentUser?.email}
              startAdding={startAddingProduct}
              onProductCount={onStoreProductCount}
              onOpenListings={() => setActiveTab('applications')}
              onOpenStorefront={(slug) => {
                const live = stores.find((store) => store.slug.toLowerCase() === slug.toLowerCase());
                if (live && onViewStorefront) {
                  onClose();
                  onViewStorefront(live);
                }
              }}
            />
          )}

          {/* TRACK 1: CREATE A STORE */}
          {tab === 'store' && !isLoadingStore && (
            <form onSubmit={handleStoreSubmit} className="merchant-hub-form space-y-3.5 text-xs">
              <p className="text-[#2f4254] dark:text-slate-300">
                {t('Open your own store page with all your products. ABU checks it, then it goes live.')}
              </p>
              <AnbarrAccountNote />
              <div className="flex items-center gap-3 rounded border border-[#DCE1E5] bg-white p-3 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
                <div className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                  {storeLogoPreview || storeLogoUrl ? (
                    <img src={storeLogoPreview || storeLogoUrl} alt={t('Store logo preview')} className="h-full w-full object-cover" />
                  ) : (
                    <Store className="h-6 w-6 text-slate-400" aria-hidden="true" />
                  )}
                  {isUploadingStoreLogo && storeLogoPreview && (
                    <div className="absolute inset-0 grid place-items-center bg-[#002541]/45">
                      <Loader2 className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                      <span className="sr-only">{t('Uploading logo…')}</span>
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <label htmlFor="store-logo-upload" className="mb-1 block font-bold text-[#1A242D]">{t('Store Logo')}</label>
                  <input
                    ref={storeLogoInputRef}
                    id="store-logo-upload"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleStoreLogoUpload}
                    className="sr-only"
                    aria-describedby="store-logo-help store-logo-error"
                  />
                  <button
                    type="button"
                    onClick={() => storeLogoInputRef.current?.click()}
                    disabled={isUploadingStoreLogo}
                    className="inline-flex h-9 items-center gap-2 rounded bg-[#0B3B60] px-3 text-xs font-bold text-white hover:bg-[#002541] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {isUploadingStoreLogo ? t('Uploading…') : storeLogoUrl ? t('Change logo') : t('Upload logo')}
                  </button>
                  <p id="store-logo-help" className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">{t('JPEG, PNG, or WebP. Large photos are resized automatically.')}</p>
                  <div id="store-logo-error" role="alert" className="mt-1 space-y-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    {storeLogoError && <p>{storeLogoError}</p>}
                    {failedLogoFile && (
                      <button
                        type="button"
                        onClick={handleStoreLogoRetry}
                        disabled={isUploadingStoreLogo}
                        className="inline-flex h-8 items-center gap-1.5 rounded border border-rose-300 bg-white px-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('Try upload again')}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="store-country" className="block font-bold text-[#1A242D] mb-1">
                  {t('Country you sell in *')}
                </label>
                <select
                  id="store-country"
                  value={storeCountry}
                  onChange={(e) => setStoreCountry(e.target.value as CountryCode)}
                  className="w-full h-10 px-2 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                >
                  {COUNTRIES.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.flag} {t('{country} · prices in {currency}', { country: countryLabel(option.code), currency: option.currency })}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-[#5B6773] dark:text-slate-400">
                  {t('Your store\'s prices are in this country\'s currency, and you deliver to buyers there. ABU riders and mobile-money payouts are in Sierra Leone for now; elsewhere buyers pay you on delivery.')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="store-name" className="block font-bold text-[#1A242D] mb-1">
                    {t('Store / Business Name *')}
                  </label>
                  <input
                    id="store-name"
                    type="text"
                    required
                    maxLength={120}
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder={t('e.g. Lumley Solar Hub SL')}
                    className="w-full h-10 px-3 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                  />
                </div>

                <div>
                  <label htmlFor="store-tagline" className="block font-bold text-[#1A242D] mb-1">
                    {t('Store Catchphrase / Tagline')}
                  </label>
                  <input
                    id="store-tagline"
                    type="text"
                    maxLength={160}
                    value={storeTagline}
                    onChange={(e) => setStoreTagline(e.target.value)}
                    placeholder={t('e.g. Genuine Solar & Power Backup Systems')}
                    className="w-full h-10 px-3 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {storeCountry !== 'SL' ? (
                <div>
                  <label htmlFor="store-city" className="block font-bold text-[#1A242D] mb-1">
                    {t('City / Town *')}
                  </label>
                  <input
                    id="store-city"
                    type="text"
                    maxLength={120}
                    value={storeCity}
                    onChange={(e) => setStoreCity(e.target.value)}
                    placeholder={`e.g. ${countryInfo(storeCountry).mainCity}`}
                    className="w-full h-10 px-3 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                  />
                </div>
                ) : (
                <div>
                  <label htmlFor="store-hub" className="block font-bold text-[#1A242D] mb-1">
                    {t('Fulfillment Hub / City *')}
                  </label>
                  <select
                    id="store-hub"
                    value={storeHub}
                    onChange={(e) => setStoreHub(e.target.value)}
                    className="w-full h-10 px-2 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                  >
                    <option value="Freetown Central">{t('Freetown Central')}</option>
                    <option value="Lumley & Aberdeen">{t('Lumley & Aberdeen')}</option>
                    <option value="Kissy & Wellington">{t('Kissy & Wellington')}</option>
                    <option value="Bo City">{t('Bo City')}</option>
                    <option value="Makeni Hub">{t('Makeni')}</option>
                    <option value="Kenema Hub">{t('Kenema')}</option>
                  </select>
                </div>
                )}

                <div>
                  <label htmlFor="store-phone" className="block font-bold text-[#1A242D] mb-1">
                    {t('Merchant Contact Phone (+')}{countryInfo(storeCountry).dialCode}) *
                  </label>
                  <input
                    id="store-phone"
                    type="tel"
                    required
                    autoComplete="tel"
                    maxLength={24}
                    value={storePhone}
                    onChange={(e) => setStorePhone(e.target.value)}
                    placeholder={countryInfo(storeCountry).phoneExample}
                    className="w-full h-10 px-3 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="store-address" className="block font-bold text-[#1A242D] mb-1">
                  {t('Physical Showroom Address')}
                </label>
                <input
                  id="store-address"
                  type="text"
                  value={storeStreet}
                  onChange={(e) => setStoreStreet(e.target.value)}
                  placeholder={t('e.g. 18 Lumley Beach Road, Freetown')}
                  className="w-full h-10 px-3 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                />
              </div>

              <div>
                <label htmlFor="store-description" className="block font-bold text-[#1A242D] mb-1">
                  {t('Store Description')}
                </label>
                <textarea
                  id="store-description"
                  rows={2}
                  value={storeDesc}
                  onChange={(e) => setStoreDesc(e.target.value)}
                  placeholder={t('Tell buyers about your products, warranties, and store history...')}
                  className="w-full p-2 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting || isUploadingStoreLogo || !storeName.trim() || !storePhone.trim()}
                className="w-full h-10 bg-[#0B3B60] hover:bg-[#002541] disabled:opacity-50 text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
              >
                <Building2 className="w-4 h-4 text-[#8df7c1]" />
                <span>
                  {isSubmitting ? t('Submitting application...') : t('Submit Store for Review')}
                </span>
              </button>
            </form>
          )}

          {/* TRACK 2: ONE ITEM, WITHOUT A STORE */}
          {tab === 'single_product' && <AnbarrAccountNote />}
          {tab === 'single_product' && (
            <SingleItemForm
              currentUser={currentUser}
              country={market.country}
              onSent={showSent}
            />
          )}

          {/* TRACK 3: OFFER A BLUE-COLLAR SERVICE */}
          {tab === 'service' && (
            <form onSubmit={handleServiceSubmit} noValidate className="merchant-hub-form space-y-3.5 text-xs">
              <p className="text-[#2f4254] dark:text-slate-300">
                {t('Offer your skill. Customers book you here. ABU checks your listing, then it goes live.')}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="artisan-trade" className="block font-bold text-[#1A242D] mb-1">
                    {t('Trade Profession *')}
                  </label>
                  <select
                    id="artisan-trade"
                    value={tradeCategory}
                    onChange={(e) => setTradeCategory(e.target.value as TradeCategory)}
                    className="w-full h-10 px-2 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs font-semibold focus:border-[#0B3B60]"
                  >
                    {TRADE_CATEGORIES.map((trade) => (
                      <option key={trade} value={trade}>{t(trade)}</option>
                    ))}
                  </select>
                </div>

                <ArtisanField id="title" label={i18nKey('Service Listing Title *')} error={serviceErrors.title}>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={serviceTitle}
                    onChange={(e) => editService('title', setServiceTitle)(e.target.value)}
                    placeholder={t('e.g. Master Inverter & Solar Wiring Technician')}
                  />
                </ArtisanField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ArtisanField id="providerName" label={i18nKey('Technician / Business Name *')} error={serviceErrors.providerName}>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    autoComplete="organization"
                    value={providerName}
                    onChange={(e) => editService('providerName', setProviderName)(e.target.value)}
                    placeholder={t('Technician or business name')}
                  />
                </ArtisanField>

                <ArtisanField id="phone" label={i18nKey('Mobile / WhatsApp (+232) *')} error={serviceErrors.phone}>
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    maxLength={20}
                    autoComplete="tel-national"
                    value={servicePhone}
                    onChange={(e) => editService('phone', setServicePhone)(e.target.value)}
                    placeholder="76 123 456"
                  />
                </ArtisanField>

                <ArtisanField id="calloutFee" label={i18nKey('Consultation & Diagnostic Fee (SLE) *')} error={serviceErrors.calloutFee}>
                  <input
                    type="number"
                    inputMode="numeric"
                    required
                    min={MIN_CALLOUT_FEE}
                    step="1"
                    value={calloutFeeSLE}
                    onChange={(e) => editService('calloutFee', setCalloutFeeSLE)(e.target.value)}
                    placeholder="100"
                  />
                </ArtisanField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="artisan-hub" className="block font-bold text-[#1A242D] mb-1">
                    {t('Primary Hub & Service Area')}
                  </label>
                  <select
                    id="artisan-hub"
                    value={serviceHub}
                    onChange={(e) => setServiceHub(e.target.value)}
                    className="w-full h-10 px-2 bg-white border border-[#DCE1E5] rounded text-base sm:text-xs focus:border-[#0B3B60]"
                  >
                    <option value="Lumley & Aberdeen">{t('Lumley & Aberdeen')}</option>
                    <option value="Freetown CBD">{t('Freetown Central')}</option>
                    <option value="Kissy & Wellington">{t('Kissy & Wellington')}</option>
                    <option value="Bo City">{t('Bo City')}</option>
                    <option value="Makeni Hub">{t('Makeni')}</option>
                    <option value="Kenema Hub">{t('Kenema')}</option>
                  </select>
                </div>

                <ArtisanField id="experienceYears" label={i18nKey('Years of Trade Experience')} error={serviceErrors.experienceYears}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="60"
                    step="1"
                    value={experienceYears}
                    onChange={(e) => editService('experienceYears', setExperienceYears)(e.target.value)}
                    placeholder="5"
                  />
                </ArtisanField>
              </div>

              <ArtisanField
                id="description"
                label={i18nKey('What you do *')}
                error={serviceErrors.description}
                hint={i18nKey('Customers read this before they book you.')}
              >
                <textarea
                  rows={3}
                  required
                  maxLength={2000}
                  value={serviceDescription}
                  onChange={(e) => editService('description', setServiceDescription)(e.target.value)}
                  placeholder={t('e.g. I install and repair solar panels, inverters and batteries in homes and shops around Freetown.')}
                />
              </ArtisanField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ArtisanField id="skills" label={i18nKey('Key Skills & Tools Supplied (comma separated)')}>
                  <input
                    type="text"
                    maxLength={400}
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder={t('e.g. AC chemical cleaning, OBD2 car diagnostics, water pump repair')}
                  />
                </ArtisanField>

                <ArtisanField
                  id="certification"
                  label={i18nKey('Licence or training (optional)')}
                  hint={i18nKey('Only list one you hold. Customers may ask to see it.')}
                >
                  <input
                    type="text"
                    maxLength={120}
                    value={certification}
                    onChange={(e) => setCertification(e.target.value)}
                    placeholder={t('e.g. Electrical installation certificate')}
                  />
                </ArtisanField>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
                className="w-full h-11 bg-[#0B3B60] hover:bg-[#002541] disabled:opacity-60 disabled:cursor-wait text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
              >
                <Wrench className="w-4 h-4 text-[#8df7c1]" aria-hidden="true" />
                <span>
                  {isSubmitting ? t('Sending for review…') : t('Send for review')}
                </span>
              </button>
            </form>
          )}

          {/* TRACK 4: WHAT THIS PERSON HAS ON ABU, OR SENT IN */}
          {tab === 'applications' && (
            <MyListings
              listings={applications}
              state={applicationsState}
              error={applicationsError}
              onReload={loadApplications}
              onOpenStore={() => setActiveTab('dashboard')}
              onChanged={onListingChanged}
            />
          )}
        </div>

      </div>
    </div>
  );
};
