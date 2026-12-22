import React, { useState } from 'react';
import { X, MapPin, Clock, Check, Truck } from 'lucide-react';
import { LocationNode, Province } from '../types';
import { SIERRA_LEONE_LOCATIONS } from '../data/mockData';
import {
  COUNTRIES,
  CURRENCIES,
  destinationCountry,
  formatMoney,
  isLaunched,
  sellerDeliveryDestination,
  type CountryCode,
} from '../lib/westAfrica';
import { countryLabel, currencyLabel, t } from '../lib/i18n';
import { useMarket } from '../lib/market';

interface LocationPickerModalProps {
  currentLocation: LocationNode;
  onSelectLocation: (loc: LocationNode) => void;
  onClose: () => void;
}

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  currentLocation,
  onSelectLocation,
  onClose,
}) => {
  // The country comes first: Sierra Leone has ABU's delivery areas; in the other
  // launched countries sellers deliver themselves, so there is one choice per country.
  // Countries ABU has not launched in are listed as "Coming soon" and cannot be chosen.
  const { launched } = useMarket();
  const [country, setCountry] = useState<CountryCode>(
    currentLocation.country ?? destinationCountry(currentLocation.id),
  );
  const countries = [
    ...COUNTRIES.filter((option) => isLaunched(option.code, launched)),
    ...COUNTRIES.filter((option) => !isLaunched(option.code, launched)),
  ];
  const provinces: Province[] = [
    'Western Area',
    'Southern Province',
    'Northern Province',
    'Eastern Province',
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/70 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div 
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-lg w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden max-h-[90svh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <MapPin className="w-5 h-5 text-[#8df7c1]" />
            <div>
              <h2 className="font-bold text-sm sm:text-base">
                {t('Where are you shopping?')}
              </h2>
              <p className="text-[11px] text-[#cce6fe]">
                {t('Each country is its own market. More West African countries are coming soon.')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label={t('Close location selector')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Province Groupings */}
        <div className="p-3 sm:p-4 overflow-y-auto space-y-4 flex-1">
          <div className="space-y-1.5">
            <label htmlFor="market-country" className="text-[11px] font-bold uppercase tracking-wider text-[#5B6874] dark:text-slate-400 px-1">
              {t('Country')}
            </label>
            <select
              id="market-country"
              value={country}
              onChange={(event) => setCountry(event.target.value as CountryCode)}
              className="w-full h-11 rounded-lg border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] px-3 text-sm font-semibold text-[#1A242D] dark:text-slate-100 focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
            >
              {countries.map((option) =>
                isLaunched(option.code, launched) ? (
                  <option key={option.code} value={option.code}>
                    {option.flag} {countryLabel(option.code)} · {CURRENCIES[option.currency].mark}
                  </option>
                ) : (
                  <option key={option.code} value={option.code} disabled>
                    {option.flag} {countryLabel(option.code)} · {t('Coming soon')}
                  </option>
                ),
              )}
            </select>
          </div>

          {country !== 'SL' && (() => {
            const destination = sellerDeliveryDestination(country);
            const info = COUNTRIES.find((option) => option.code === country)!;
            const isSelected = currentLocation.id === destination.id;
            return (
              <div className="rounded-lg border border-[#DCE1E5] dark:border-[#1E2E3D] p-3 space-y-2">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 rounded-full p-1 shrink-0 bg-[#F4F6F8] dark:bg-[#1A2530] text-[#00875A]">
                    <Truck className="w-3.5 h-3.5" />
                  </div>
                  <div className="text-xs text-[#33414D] dark:text-slate-300 space-y-1">
                    <p className="font-bold text-sm text-[#1A242D] dark:text-slate-100">
                      {info.flag} {t('{country}: sellers deliver', { country: countryLabel(info.code) })}
                    </p>
                    <p>
                      {t('Prices are in {currency} ({mark}). You pay on delivery, and the seller arranges delivery and its cost with you.', { currency: currencyLabel(info.currency), mark: CURRENCIES[info.currency].mark })}
                    </p>
                    <p className="text-[#5B6874] dark:text-slate-400">
                      {t('ABU riders and mobile money are in Sierra Leone for now.')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectLocation(destination);
                    onClose();
                  }}
                  className={`w-full min-h-[44px] rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-[#eaf5ff] dark:bg-[#152738] text-[#002541] dark:text-sky-300 border border-[#0B3B60] dark:border-[#38BDF8]'
                      : 'bg-[#00875A] hover:bg-[#00704A] text-white'
                  }`}
                >
                  {isSelected && <Check className="w-4 h-4" />}
                  {isSelected ? t('Shopping in {country}', { country: countryLabel(info.code) }) : t('Shop in {country}', { country: countryLabel(info.code) })}
                </button>
              </div>
            );
          })()}

          {country === 'SL' && provinces.map((prov) => {
            const locsInProv = SIERRA_LEONE_LOCATIONS.filter(
              (l) => l.province === prov
            );

            return (
              <div key={prov} className="space-y-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#5B6874] dark:text-slate-400 px-1">
                  {prov}
                </h3>
                <div className="space-y-1.5">
                  {locsInProv.map((loc) => {
                    const isSelected = currentLocation.id === loc.id;
                    return (
                      <button
                        key={loc.id}
                        onClick={() => {
                          onSelectLocation(loc);
                          onClose();
                        }}
                        className={`w-full p-2.5 sm:p-3 rounded-lg text-left flex items-center justify-between transition-colors border cursor-pointer min-h-[48px] ${
                          isSelected
                            ? 'bg-[#eaf5ff] dark:bg-[#152738] border-[#0B3B60] dark:border-[#38BDF8] text-[#002541] dark:text-sky-300'
                            : 'bg-white dark:bg-[#0E1720] border-[#DCE1E5] dark:border-[#1E2E3D] hover:border-[#0B3B60] dark:hover:border-[#38BDF8] text-[#1A242D] dark:text-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <div className={`mt-0.5 rounded-full p-1 shrink-0 ${
                            isSelected ? 'bg-[#0B3B60] dark:bg-[#00875A] text-white' : 'bg-[#F4F6F8] dark:bg-[#1A2530] text-[#5B6874] dark:text-slate-400'
                          }`}>
                            <MapPin className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <div className="font-bold text-xs sm:text-sm">
                              {loc.name}
                            </div>
                            <div className="text-[11px] text-[#5B6874] dark:text-slate-400 flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <Clock className="w-3 h-3 text-[#4ab584] shrink-0" />
                              <span>{t(loc.transitTime)}</span>
                              <span>·</span>
                              <span className="font-semibold text-[#0B3B60] dark:text-[#38BDF8]">
                                {t('{fee} standard fee', { fee: formatMoney(loc.deliveryFeeSLE, 'SLE') })}
                              </span>
                            </div>
                          </div>
                        </div>

                        {isSelected && (
                          <div className="bg-[#00875A] text-white p-1 rounded-full shrink-0">
                            <Check className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer info note */}
        <div className="p-3 bg-[#F4F6F8] border-t border-[#DCE1E5] text-[11px] text-[#5B6874] flex items-center justify-between dark:border-[#1E2E3D] dark:bg-[#0E1720] dark:text-slate-400">
          <span>{country === 'SL' ? t('All packages insured during provincial transit') : t('Pay on delivery, after you have seen the item')}</span>
          <button
            onClick={onClose}
            className="font-bold text-[#0B3B60] hover:underline dark:text-[#38BDF8]"
          >
            {t('Confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};
