import React from 'react';
import { AbuLogo } from './AbuLogo';
import { ThemeToggle } from './ThemeToggle';
import { SITE_CONTACT } from '../lib/contact';
import type { ThemeMode } from '../lib/theme';

interface FooterProps {
  onOpenLocationPicker: () => void;
  onOpenMerchantHub: (tab?: 'store' | 'single_product' | 'service') => void;
  onOpenOrderTracking: () => void;
  /** The courier's own queue of assigned deliveries. */
  onOpenRiderQueue?: () => void;
  onOpenLegal?: (docId?: string) => void;
  onOpenCMS?: () => void;
  onOpenStoreApprovals?: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const link = 'inline-flex min-h-10 items-center text-left text-[#b9d2ea] underline-offset-4 hover:text-white hover:underline cursor-pointer';

const Column: React.FC<{ title: string; items: Array<[string, (() => void) | undefined]> }> = ({ title, items }) => (
  <div>
    <h2 className="mb-1.5 text-sm font-semibold text-white">{title}</h2>
    <ul>
      {items.map(([label, onClick]) =>
        onClick ? (
          <li key={label}>
            <button type="button" onClick={onClick} className={link}>
              {label}
            </button>
          </li>
        ) : null,
      )}
    </ul>
  </div>
);

export const Footer: React.FC<FooterProps> = ({
  onOpenLocationPicker,
  onOpenMerchantHub,
  onOpenOrderTracking,
  onOpenRiderQueue,
  onOpenLegal,
  onOpenCMS,
  onOpenStoreApprovals,
  theme,
  onToggleTheme,
}) => (
  <footer className="mt-auto w-full bg-[#002541] text-sm text-white">
    <div className="mx-auto grid max-w-[1280px] grid-cols-2 gap-x-6 gap-y-9 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1.3fr] md:py-14">
      <div className="col-span-2 md:col-span-1">
        <div className="flex items-center gap-2.5">
          <AbuLogo size={36} />
          <span className="text-lg font-semibold tracking-tight">ABU Marketplace</span>
        </div>
        <p className="mt-3 max-w-[34ch] leading-relaxed text-[#b9d2ea]">
          Stores, traders and artisans from every province of Sierra Leone.
        </p>
      </div>

      <Column
        title="Buying"
        items={[
          ['Track an order', onOpenOrderTracking],
          ['Delivery location', onOpenLocationPicker],
          ['Buyer protection', () => onOpenLegal?.('privacy-policy')],
        ]}
      />
      <Column
        title="Working with ABU"
        items={[
          ['Sell on ABU', () => onOpenMerchantHub('store')],
          ['Rider dashboard', onOpenRiderQueue],
          ['Seller agreement', () => onOpenLegal?.('merchant-terms')],
          ['Store & catalog CMS', onOpenCMS],
          ['Store approvals', onOpenStoreApprovals],
        ]}
      />

      <address className="col-span-2 not-italic md:col-span-1">
        <h2 className="mb-1.5 text-sm font-semibold text-white">Help</h2>
        <a href={`tel:${SITE_CONTACT.phoneE164}`} className={`${link} text-base font-semibold !text-white`}>
          {SITE_CONTACT.phoneDisplay}
        </a>
        <p className="text-[#b9d2ea]">{SITE_CONTACT.hours}</p>
        <a href={`https://wa.me/${SITE_CONTACT.whatsappNumber}`} target="_blank" rel="noopener noreferrer" className={link}>
          Chat on WhatsApp
        </a>
        <br />
        <a href={SITE_CONTACT.directionsUrl} target="_blank" rel="noopener noreferrer" className={link}>
          {SITE_CONTACT.street}, {SITE_CONTACT.area}, {SITE_CONTACT.city}
        </a>
      </address>
    </div>

    <div className="border-t border-white/15">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-5 px-4 py-4 text-[#b9d2ea] sm:px-6">
        <p className="w-full py-2 md:mr-auto md:w-auto">© 2026 ABU Marketplace SL Ltd.</p>
        <button type="button" onClick={() => onOpenLegal?.('terms-of-service')} className={link}>Terms</button>
        <button type="button" onClick={() => onOpenLegal?.('privacy-policy')} className={link}>Privacy</button>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} showLabel />
      </div>
    </div>
  </footer>
);
