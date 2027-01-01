import React, { useState } from 'react';
import {
  ChevronDown,
  ShieldCheck,
  Truck,
  Phone,
  MapPin,
  Store,
  Wallet,
  Sliders,
  Clock,
  MessageCircle,
  ArrowUpRight,
} from 'lucide-react';
import { InstallApp } from './InstallApp';
import { AbuLogo } from './AbuLogo';
import { SITE_CONTACT } from '../lib/contact';
import { useMarket } from '../lib/market';
import { countryLabel, currencyLabel, t } from '../lib/i18n';

interface FooterProps {
  onOpenLocationPicker: () => void;
  onOpenMerchantHub: (tab?: 'store' | 'single_product' | 'service') => void;
  isAuthenticated?: boolean;
  /** Selling tools are only offered in the Selling experience. */
  canSellIntent?: boolean;
  onOpenOrderTracking: () => void;
  /** The courier's own queue of assigned deliveries. */
  onOpenRiderQueue?: () => void;
  onOpenLegal?: (docId?: string) => void;
  /** The public page that explains how to delete an account. */
  onOpenDeleteAccount?: () => void;
  onOpenCMS?: () => void;
  onOpenStoreApprovals?: () => void;
}

/** A footer link that opens its page inside the shop, and still works as a plain address. */
function openPage(event: React.MouseEvent<HTMLAnchorElement>, open: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  open();
}

export const Footer: React.FC<FooterProps> = ({
  onOpenLocationPicker,
  onOpenMerchantHub,
  isAuthenticated = false,
  canSellIntent = false,
  onOpenOrderTracking,
  onOpenRiderQueue,
  onOpenLegal,
  onOpenDeleteAccount,
  onOpenCMS,
  onOpenStoreApprovals,
}) => {
  const market = useMarket();
  // On phones the link lists start folded, so the page ends sooner.
  const [linksOpen, setLinksOpen] = useState(false);
  const [deskOpen, setDeskOpen] = useState(false);
  return (
    <footer className="abu-surface-navy relative bg-[#002541] text-white pt-8 pb-8 mt-12 w-full max-w-full overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-0 h-64 w-64 rounded-full bg-[#8df7c1]/10 blur-3xl"
      />
      {/* 4 Trust Pillars */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-2">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 text-xs">
          <div className="flex items-start gap-3 p-3.5 bg-gradient-to-b from-[#082d49] to-[#06263e] rounded-xl border border-[#144b77] hover:border-[#8df7c1]/35 transition-colors">
            <Truck className="w-4 h-4 text-[#8df7c1] shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-white text-xs">{t('Provincial Delivery')}</h4>
              <p className="text-[11px] text-[#7ba7cf] mt-0.5 leading-tight">
                {t('Daily dispatch across Sierra Leone provinces.')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 bg-gradient-to-b from-[#082d49] to-[#06263e] rounded-xl border border-[#144b77] hover:border-[#8df7c1]/35 transition-colors">
            <ShieldCheck className="w-4 h-4 text-[#8df7c1] shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-white text-xs">{t('Reviewed Sellers')}</h4>
              <p className="text-[11px] text-[#7ba7cf] mt-0.5 leading-tight">
                {t('Every seller is checked by ABU before they go live.')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 bg-gradient-to-b from-[#082d49] to-[#06263e] rounded-xl border border-[#144b77] hover:border-[#8df7c1]/35 transition-colors">
            <div className="font-extrabold text-[10px] bg-[#144b77] text-[#8df7c1] px-1.5 py-0.5 rounded shrink-0 border border-[#8df7c1]/30">
              SLE
            </div>
            <div>
              <h4 className="font-bold text-white text-xs">{t('Pay on Delivery')}</h4>
              <p className="text-[11px] text-[#7ba7cf] mt-0.5 leading-tight">
                {t('Look over your order when it arrives, then pay.')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3.5 bg-gradient-to-b from-[#082d49] to-[#06263e] rounded-xl border border-[#144b77] hover:border-[#8df7c1]/35 transition-colors">
            <Wallet className="w-4 h-4 text-[#8df7c1] shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-white text-xs">Anbarr Pay</h4>
              <p className="text-[11px] text-[#7ba7cf] mt-0.5 leading-tight">
                {t('DealGuard holds your money until you have your order.')}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Footer Links & Information - Clean Balanced 3-Column Layout */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 text-xs text-[#cce6fe]">
          {/* Column 1: Brand & Mission (5 cols) */}
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <AbuLogo size={36} />
              <div>
                <span className="font-extrabold text-lg text-white tracking-tight block leading-tight">
                  {t('ABU Marketplace')}
                </span>
                <span className="text-[10px] font-semibold text-[#8df7c1] uppercase tracking-wider">
                  {t('Sierra Leone')}
                </span>
              </div>
            </div>
            <p className="text-xs text-[#7ba7cf] leading-relaxed max-w-md">
              {t('Digital commerce and artisan trade, starting in Sierra Leone and coming soon to the rest of West Africa. Connecting verified traders, technology distributors, and skilled blue-collar technicians with buyers.')}
            </p>
            <div className="inline-flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] text-[#7ba7cf]">{t('Your currency:')}</span>
              <button
                type="button"
                onClick={onOpenLocationPicker}
                className="bg-[#082d49] px-2 py-0.5 rounded text-white font-bold border border-[#144b77] text-[11px] hover:border-[#8df7c1] cursor-pointer"
              >
                {market.currency} · {currencyLabel(market.currency)} ({countryLabel(market.country)})
              </button>
            </div>
            <p className="text-[10px] text-[#7ba7cf] leading-relaxed max-w-md">
              {t('Sellers set prices in their own currency. Estimates in yours use daily')}{' '}
              <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-white">
                {t('rates by ExchangeRate-API')}
              </a>
              {market.ratesSource === 'reference' ? t(' (reference rates while the feed is unavailable)') : ''}{t('; you pay the seller\'s price.')}
            </p>
          </div>

          {/* Column 2: Merchant & Buyer Services (3 cols) */}
          <div className="md:col-span-3 space-y-3">
            <FoldingHeading title={t('Services & Portals')} open={linksOpen} onToggle={() => setLinksOpen((v) => !v)} />
            <ul className={`space-y-2.5 pt-0.5 md:block ${linksOpen ? '' : 'hidden'}`}>
              {isAuthenticated && canSellIntent && (
                <li>
                  <button
                    onClick={() => onOpenMerchantHub('store')}
                    className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
                  >
                    <Store className="w-3.5 h-3.5 text-[#8df7c1] shrink-0" />
                    <span>{t('Sell & Provide Services')}</span>
                  </button>
                </li>
              )}
              <li>
                <button
                  onClick={onOpenOrderTracking}
                  className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
                >
                  <Truck className="w-3.5 h-3.5 text-[#8df7c1] shrink-0" />
                  <span>{t('Track Order Shipment')}</span>
                </button>
              </li>
              {onOpenRiderQueue && (
                <li>
                  <button
                    onClick={onOpenRiderQueue}
                    className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
                  >
                    <Truck className="w-3.5 h-3.5 text-[#7ba7cf] shrink-0" />
                    <span>{t('Rider Dashboard')}</span>
                  </button>
                </li>
              )}
              <li>
                <button
                  onClick={onOpenLocationPicker}
                  className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#7ba7cf] shrink-0" />
                  <span>{t('Change Delivery Destination')}</span>
                </button>
              </li>
              <li>
                <button
                  onClick={() => onOpenLegal && onOpenLegal('terms-of-service')}
                  className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#7ba7cf] shrink-0" />
                  <span>{t('Terms of Service & Agreement')}</span>
                </button>
              </li>
              <li>
                <a
                  href="/privacy"
                  onClick={(event) => openPage(event, () => onOpenLegal?.('privacy-policy'))}
                  className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8df7c1] shrink-0" />
                  <span>{t('Privacy & Buyer Protection')}</span>
                </a>
              </li>
              {onOpenCMS && (
                <li>
                  <button
                    onClick={onOpenCMS}
                    className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors text-amber-300/90 hover:text-amber-200"
                    title={t('Open Store & Catalog Management System')}
                  >
                    <Sliders className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>{t('Store & Catalog CMS Portal')}</span>
                  </button>
                </li>
              )}
              <InstallApp />
            </ul>
          </div>

          {/* Column 3: Freetown studio & support desk (4 cols) */}
          <div className="md:col-span-4">
            <div className="relative overflow-hidden rounded-2xl border border-[#144b77] bg-gradient-to-br from-[#082d49] via-[#06263e] to-[#002541] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
              <FoldingHeading
                title={t('Freetown Studio & Support Desk')}
                open={deskOpen}
                onToggle={() => setDeskOpen((v) => !v)}
                className="md:mb-3"
              />

              <div className={`space-y-3 text-[#7ba7cf] md:block ${deskOpen ? 'mt-2' : 'hidden'}`}>
                <a
                  href={`tel:${SITE_CONTACT.phoneE164}`}
                  className="group flex items-start gap-3 rounded-lg transition-colors hover:text-white"
                >
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#8df7c1]/25 bg-[#8df7c1]/10 text-[#8df7c1] transition-colors group-hover:bg-[#8df7c1]/20">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#7ba7cf]">
                      {t('Call or order by phone')}
                    </span>
                    <span className="block text-sm font-extrabold tracking-tight text-white group-hover:text-[#8df7c1]">
                      {SITE_CONTACT.phoneDisplay}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-[10.5px]">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {SITE_CONTACT.hours}
                    </span>
                  </span>
                </a>

                <a
                  href={SITE_CONTACT.directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start gap-3 rounded-lg transition-colors hover:text-white"
                >
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#8df7c1]/25 bg-[#8df7c1]/10 text-[#8df7c1] transition-colors group-hover:bg-[#8df7c1]/20">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#7ba7cf]">
                      {t('Visit the studio')}
                    </span>
                    <span className="block leading-snug text-white/95">
                      {SITE_CONTACT.street}, {SITE_CONTACT.area}
                      <br />
                      {SITE_CONTACT.city}, {SITE_CONTACT.country}
                    </span>
                  </span>
                  <ArrowUpRight
                    className="ml-auto mt-1 h-3.5 w-3.5 shrink-0 text-[#7ba7cf] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#8df7c1]"
                    aria-hidden="true"
                  />
                </a>

                <a
                  href={`https://wa.me/${SITE_CONTACT.whatsappNumber}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-full border border-[#8df7c1]/35 bg-[#8df7c1]/10 text-[11px] font-bold text-[#d8f5e5] transition-colors hover:border-[#8df7c1]/60 hover:bg-[#8df7c1]/20 hover:text-white"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('Chat on WhatsApp')}
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Copyright & Legal Bar */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5 border-t border-[#144b77] flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-[#7ba7cf]">
        <div className="flex items-center gap-4 flex-wrap">
          <span>{t('© {year} ABU Marketplace SL Ltd. All rights reserved.', { year: new Date().getFullYear() })}</span>
          <span className="hidden sm:inline">•</span>
          <button 
            onClick={() => onOpenLegal && onOpenLegal('terms-of-service')}
            className="hover:text-white hover:underline cursor-pointer"
          >
            {t('Terms of Service')}
          </button>
          <span>•</span>
          <a
            href="/privacy"
            onClick={(event) => openPage(event, () => onOpenLegal?.('privacy-policy'))}
            className="hover:text-white hover:underline cursor-pointer"
          >
            {t('Privacy Policy')}
          </a>
          <span>•</span>
          <a
            href="/delete-account"
            onClick={(event) => openPage(event, () => onOpenDeleteAccount?.())}
            className="hover:text-white hover:underline cursor-pointer"
          >
            {t('Delete account')}
          </a>
          <span>•</span>
          <button 
            onClick={() => onOpenLegal && onOpenLegal('merchant-terms')}
            className="hover:text-white hover:underline cursor-pointer"
          >
            {t('Merchant Seller Agreement')}
          </button>
          {onOpenCMS && (
            <>
              <span>•</span>
              <button 
                onClick={onOpenCMS}
                className="hover:text-amber-300 text-slate-400 hover:underline cursor-pointer flex items-center gap-1"
                title={t('Admin Content Management System')}
              >
                <span>{t('Admin CMS')}</span>
              </button>
            </>
          )}
          {onOpenStoreApprovals && (
            <>
              <span>•</span>
              <button
                onClick={onOpenStoreApprovals}
                className="hover:text-amber-300 text-slate-400 hover:underline cursor-pointer flex items-center gap-1"
                title={t('Review and approve merchant store applications')}
              >
                <span>{t('Store approvals')}</span>
              </button>
            </>
          )}
        </div>
        <div className="text-[11px] text-right">
          {t('Registered under the Laws of Sierra Leone.')}
        </div>
      </div>
    </footer>
  );
};

/**
 * A footer heading that folds its links away on phones, so the end of the page stays short;
 * on wider screens the links always show.
 */
function FoldingHeading({
  title,
  open,
  onToggle,
  className = '',
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`flex min-h-[44px] w-full items-center justify-between text-left text-[11px] font-bold uppercase tracking-wider text-white md:hidden cursor-pointer ${className}`}
      >
        {title}
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <h4 className={`hidden text-[11px] font-bold uppercase tracking-wider text-white md:block ${className}`}>{title}</h4>
    </>
  );
}
