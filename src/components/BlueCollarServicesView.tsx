import React, { useState } from 'react';
import { CalendarCheck, CheckCircle2, MapPin, Phone, Search, Wrench, Zap } from 'lucide-react';
import { BlueCollarService, TradeCategory } from '../types';
import { rankServices } from '../lib/search';
import { formatMoney, listingCountry, listingCurrency } from '../lib/westAfrica';
import { internationalPhone } from '../lib/serviceForms';
import { t } from '../lib/i18n';
import { ServiceReviews } from './ServiceReviews';

interface BlueCollarServicesViewProps {
  services: BlueCollarService[];
  onBookService: (service: BlueCollarService) => void;
  onOpenRegisterModal: () => void;
  /** Opens what this person booked, and the jobs they were booked for. */
  onOpenBookings: () => void;
  /** Registering as an artisan is a selling tool, shown only in the Selling experience. */
  showRegisterCta?: boolean;
  /** A search carried over from the header bar, so the list opens already filtered. */
  initialQuery?: string;
}

export const BlueCollarServicesView: React.FC<BlueCollarServicesViewProps> = ({
  services,
  onBookService,
  onOpenRegisterModal,
  onOpenBookings,
  showRegisterCta = true,
  initialQuery = '',
}) => {
  const [selectedTrade, setSelectedTrade] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [availableOnly, setAvailableOnly] = useState(false);

  const trades: (TradeCategory | 'All')[] = [
    'All',
    'Solar & Inverter Technician',
    'Electrician & Generator',
    'AC & Refrigeration',
    'Plumbing & Water Tanks',
    'Auto Mechanic & Diagnostics',
    'Phone & Laptop Repair',
  ];

  // Same search rules as the product catalog, closest match first. Anyone who has paused their
  // work goes to the end.
  const filtered = rankServices(services, searchQuery)
    .filter((srv) => {
      if (selectedTrade !== 'All' && srv.tradeCategory !== selectedTrade) {
        return false;
      }
      if (availableOnly && !srv.isAvailableNow) {
        return false;
      }
      return true;
    })
    .sort((a, b) => Number(b.isAvailableNow) - Number(a.isAvailableNow));
  const available = filtered.filter((srv) => srv.isAvailableNow).length;

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 w-full max-w-full overflow-hidden">
      {/* Hero Strip for Blue Collar Services */}
      <div className="bg-gradient-to-r from-[#002541] to-[#0B3B60] text-white p-4 sm:p-6 rounded-lg mb-6 border border-[#144b77] shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 w-full">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="bg-[#00875A] text-white text-[10px] uppercase font-extrabold px-2 py-0.5 rounded tracking-wider">
              {t('Verified Sierra Leone Trades')}
            </span>
            <span className="text-xs text-[#8df7c1] font-semibold">
              {t('· Rapid Dispatch in Freetown, Bo & Makeni')}
            </span>
          </div>
          <h2 className="text-lg sm:text-2xl font-extrabold text-white leading-tight">
            {t('Hire Certified Blue-Collar Technicians & Artisans')}
          </h2>
          <p className="text-xs sm:text-sm text-[#cce6fe] mt-1 max-w-2xl leading-relaxed">
            {t('Connect directly with tested solar installers, residential electricians, AC mechanics, master plumbers, and auto diagnostic technicians on ABU Marketplace. Transparent consultation rates in local currency.')}
          </p>
        </div>

        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row md:flex-col">
          <button
            type="button"
            onClick={onOpenBookings}
            className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded bg-white/10 px-4 text-xs font-bold text-white transition-colors hover:bg-white/20 sm:text-sm"
          >
            <CalendarCheck className="h-4 w-4 text-[#8df7c1]" aria-hidden="true" />
            {t('Bookings')}
          </button>
          {showRegisterCta && (
            <button
              type="button"
              onClick={onOpenRegisterModal}
              className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded bg-[#D84315] px-4 text-xs font-bold text-white shadow-md transition-all hover:bg-[#b12d00] sm:text-sm"
            >
              <Wrench className="h-4 w-4" aria-hidden="true" />
              {t('Register as a Service Provider')}
            </button>
          )}
        </div>
      </div>

      {/* Trade Category Filter Strip */}
      <div className="bg-white dark:bg-[#111D27] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] p-3 mb-5 shadow-2xs w-full overflow-hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 w-full">
          <span className="text-[11px] font-bold text-[#5B6773] dark:text-slate-400 uppercase tracking-wider mr-1 shrink-0">
            {t('Trades:')}
          </span>
          {trades.map((trade) => {
            const isSelected = selectedTrade === trade;
            return (
              <button
                key={trade}
                onClick={() => setSelectedTrade(trade)}
                className={`h-7 px-3 rounded text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  isSelected
                    ? 'bg-[#0B3B60] dark:bg-[#00875A] text-white'
                    : 'bg-[#F4F6F8] dark:bg-[#1E2E3D] text-[#1A242D] dark:text-slate-200 hover:bg-gray-200 dark:hover:bg-slate-700'
                }`}
              >
                {t(trade)}
              </button>
            );
          })}
        </div>

        {/* Search & Availability Bar */}
        <div className="mt-3 pt-3 border-t border-[#DCE1E5] dark:border-[#1E2E3D] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 text-xs w-full">
          <div className="relative w-full sm:max-w-md">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('Search technician, skill (e.g., inverter, AC gas, plumbing)...')}
              className="w-full h-8.5 pl-8.5 pr-3 bg-[#F4F6F8] dark:bg-[#0E1720] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-xs text-[#1A242D] dark:text-slate-100 placeholder-[#71787e] dark:placeholder-slate-500 focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
            />
            <Search className="w-3.5 h-3.5 text-gray-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 flex-wrap">
            <button
              onClick={() => setAvailableOnly(!availableOnly)}
              className={`px-3 py-1 rounded text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                availableOnly
                  ? 'bg-[#eaf5ff] dark:bg-emerald-950/40 text-[#00875A] dark:text-[#8df7c1] border-[#00875A]'
                  : 'bg-white dark:bg-[#0E1720] text-[#5B6773] dark:text-slate-300 border-[#DCE1E5] dark:border-[#1E2E3D]'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-[#00875A] animate-pulse" />
              <span>{t('Available Now Only')}</span>
            </button>

            <span className="text-[#5B6773] dark:text-slate-400 font-semibold">
              <strong className="text-[#0B3B60] dark:text-[#38BDF8]">{available}</strong>{' '}
              {available === 1 ? t('artisan available') : t('artisans available')}
            </span>
          </div>
        </div>
      </div>

      {/* Services Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 w-full">
        {filtered.length === 0 && (
          <p className="col-span-full rounded border border-dashed border-[#c1c8cf] p-8 text-center text-sm text-[#5B6773] dark:border-[#1E2E3D] dark:text-slate-400">
            {t('No artisan matches yet. Try another trade or another word.')}
          </p>
        )}
        {filtered.map((service) => (
          <div
            key={service.id}
            className="bg-white dark:bg-[#111D27] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] p-4 flex flex-col justify-between hover:border-[#0B3B60] dark:hover:border-[#38BDF8] hover:shadow-md transition-all w-full"
          >
            <div>
              {/* Top Row: Category & Availability */}
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-[#0B3B60] dark:text-[#38BDF8] uppercase tracking-wide bg-[#eaf5ff] dark:bg-[#152738] px-2 py-0.5 rounded">
                  {t(service.tradeCategory)}
                </span>

                {service.isAvailableNow ? (
                  <span className="flex items-center gap-1 text-[11px] font-bold text-[#00875A] dark:text-[#8df7c1] bg-[#effdf5] dark:bg-emerald-950/40 px-1.5 py-0.5 rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00875A] animate-ping" />
                    <span>{t('On Call Now')}</span>
                  </span>
                ) : (
                  <span className="text-[11px] text-[#71787e] dark:text-slate-400">
                    {t('Not taking jobs')}
                  </span>
                )}
              </div>

              {/* Service Title */}
              <h3 className="font-bold text-sm text-[#1A242D] dark:text-[#F1F5F9] leading-snug mb-1">
                {service.title}
              </h3>

              {/* Provider Info */}
              <div className="flex items-center gap-2 mb-2 text-xs flex-wrap">
                <span className="font-semibold text-[#0B3B60] dark:text-[#38BDF8]">
                  {service.providerName}
                </span>
                {service.experienceYears > 0 && (
                  <span className="text-[#5B6773] dark:text-slate-400">
                    · {service.experienceYears} {t('yrs experience')}
                  </span>
                )}
              </div>

              {/* Rating & Completed Jobs */}
              <div className="flex items-center gap-x-2 gap-y-1 text-xs mb-3 flex-wrap">
                <ServiceReviews serviceId={service.id} rating={service.rating} count={service.reviewCount ?? 0} />
                <span className="text-[#00875A] dark:text-emerald-400 font-semibold text-[11px]">
                  {service.completedJobs > 1
                    ? t('{count} jobs done', { count: service.completedJobs })
                    : service.completedJobs === 1
                      ? t('1 job done')
                      : t('New on ABU')}
                </span>
                <span className="text-[11px] text-[#5B6773] dark:text-slate-400 flex items-center gap-0.5">
                  <MapPin className="w-3 h-3 text-[#5B6773] dark:text-slate-400" />
                  <span>{service.locationHub}</span>
                </span>
              </div>

              {/* Description */}
              <p className="text-xs text-[#41474d] dark:text-slate-300 leading-relaxed mb-3 line-clamp-2">
                {service.description}
              </p>

              {/* Skills Tags */}
              <div className="space-y-1 mb-3">
                {service.skills.slice(0, 3).map((skill, i) => (
                  <div key={i} className="flex items-center gap-1.5 text-[11px] text-[#5B6773] dark:text-slate-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00875A] dark:text-emerald-400 shrink-0" />
                    <span className="truncate">{skill}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom Row: Callout Fee & Action Triggers */}
            <div className="pt-3 border-t border-[#DCE1E5] dark:border-[#1E2E3D]">
              <div className="flex items-baseline justify-between mb-3">
                <span className="text-xs text-[#5B6773] dark:text-slate-400">{t('Consultation / Inspection:')}</span>
                <div className="font-extrabold text-[#1A242D] dark:text-[#F1F5F9] text-base tabular-nums flex items-baseline">
                  <span>{formatMoney(service.calloutFeeSLE, listingCurrency(service))}</span>
                </div>
              </div>

              {service.isAvailableNow && (
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`tel:${internationalPhone(service.phone, listingCountry(service)) || service.phone}`}
                  className="h-9 bg-[#f4f6f8] dark:bg-[#1E2E3D] hover:bg-slate-200 dark:hover:bg-[#2A3E50] text-[#1A242D] dark:text-slate-200 rounded text-xs font-bold flex items-center justify-center gap-1.5 border border-[#DCE1E5] dark:border-[#2A3E50] transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 text-[#0B3B60] dark:text-[#38BDF8]" />
                  <span>{t('Call Direct')}</span>
                </a>

                <button
                  onClick={() => onBookService(service)}
                  className="h-9 bg-[#0B3B60] hover:bg-[#002541] dark:bg-[#00875A] dark:hover:bg-[#00704A] text-white rounded text-xs font-bold flex items-center justify-center gap-1.5 shadow transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-[#8df7c1]" />
                  <span>{t('Book Consultation')}</span>
                </button>
              </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
