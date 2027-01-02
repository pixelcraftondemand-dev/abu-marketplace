import React, { useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  Building2,
  Camera,
  Car,
  CheckCircle2,
  FileCheck2,
  Home,
  LandPlot,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import type { ListingImage, ListingKind, PropertyListing } from '../types';
import { PROPERTY_LISTINGS, PRICE_UNIT_LABELS } from '../data/propertyListings';
import { StarSummary } from './ServiceReviews';
import { ListingMedia } from './ListingArtwork';
import { fieldsMatchQuery } from '../lib/search';
import { getListingImages, resolveListingImageUrl } from '../data/listingImages';
import { i18nKey, t } from '../lib/i18n';

interface PropertyVehiclesViewProps {
  listings?: PropertyListing[];
  /** Opens the photography credits page that carries the full photo attribution. */
  onOpenCredits?: () => void;
  /** Opens the form for selling one item in the shop, which is where vehicles are sold. */
  onSellVehicle?: () => void;
}

type KindFilter = 'all' | ListingKind;
type SortBy = 'featured' | 'price-asc' | 'price-desc' | 'rating';

const KIND_TABS: { id: KindFilter; label: string; Icon: typeof Home }[] = [
  { id: 'all', label: i18nKey('Everything'), Icon: SlidersHorizontal },
  { id: 'airbnb', label: i18nKey('Airbnb stays'), Icon: BedDouble },
  { id: 'estate', label: i18nKey('Estates & homes'), Icon: Home },
  { id: 'land', label: i18nKey('Land & plots'), Icon: LandPlot },
  { id: 'vehicle', label: i18nKey('Vehicles'), Icon: Car },
];

const formatPrice = (value: number) => `SLE ${new Intl.NumberFormat('en-US').format(value)}`;

const verifiedDocCount = (listing: PropertyListing) =>
  listing.documents.filter((doc) => doc.status === 'verified').length;

const allDocsVerified = (listing: PropertyListing) =>
  listing.documents.length > 0 && listing.documents.every((doc) => doc.status === 'verified');

const whatsappHref = (listing: PropertyListing) => {
  const digits = (listing.whatsapp ?? listing.phone).replace(/[^0-9]/g, '');
  const message = encodeURIComponent(
    `Hello ${listing.ownerName}, I saw "${listing.title}" (${listing.id}) on ABU Marketplace and would like to arrange a viewing.`,
  );
  return `https://wa.me/${digits}?text=${message}`;
};

const telHref = (listing: PropertyListing) => `tel:${listing.phone.replace(/\s+/g, '')}`;

const ListingCard: React.FC<{ listing: PropertyListing; onOpen: () => void }> = ({ listing, onOpen }) => {
  const docCount = verifiedDocCount(listing);
  return (
    <article
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      role="button"
      tabIndex={0}
      className="bg-white dark:bg-[#111D27] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded overflow-hidden flex flex-col cursor-pointer hover:border-[#0B3B60] dark:hover:border-[#8df7c1] transition-colors shadow-2xs"
    >
      <ListingMedia listing={listing} className="h-36 w-full shrink-0" />

      <div className="p-3 flex flex-col gap-1.5 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-bold text-[#1A242D] dark:text-white leading-snug line-clamp-2">
            {listing.title}
          </h3>
          {listing.isVerified && (
            <span title={t('Owner identity verified')} className="shrink-0">
              <CheckCircle2 className="w-4 h-4 text-[#00875A]" />
            </span>
          )}
        </div>

        <p className="text-[11px] text-[#5B6773] dark:text-slate-400 leading-snug line-clamp-2">
          {listing.subtitle}
        </p>

        <div className="flex items-center gap-1 text-[11px] text-[#5B6773] dark:text-slate-400">
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="truncate">
            {listing.district}, {listing.province}
          </span>
        </div>

        <div className="flex flex-wrap gap-1 mt-0.5">
          {Object.entries(listing.highlights)
            .slice(0, 3)
            .map(([label, value]) => (
              <span
                key={label}
                className="bg-[#F4F6F8] dark:bg-[#1E2E3D] text-[#1A242D] dark:text-slate-200 text-[10px] font-semibold px-1.5 py-0.5 rounded"
              >
                {value} {label.toLowerCase()}
              </span>
            ))}
        </div>

        <div className="flex items-center gap-1 text-[11px] mt-0.5">
          <FileCheck2 className={`w-3.5 h-3.5 shrink-0 ${allDocsVerified(listing) ? 'text-[#00875A]' : 'text-[#8a5a00]'}`} />
          <span className={allDocsVerified(listing) ? 'text-[#00875A] font-semibold' : 'text-[#8a5a00] font-semibold'}>
            {docCount}/{listing.documents.length}{' '}{t('documents verified')}
          </span>
        </div>

        <div className="mt-auto pt-2 border-t border-[#DCE1E5] dark:border-[#1E2E3D] flex items-end justify-between gap-2">
          <div>
            <div className="text-sm font-extrabold text-[#0B3B60] dark:text-[#8df7c1] leading-tight">
              {formatPrice(listing.priceSLE)}
            </div>
            <div className="text-[10px] text-[#5B6773] dark:text-slate-400">
              {PRICE_UNIT_LABELS[listing.priceUnit]}
              {listing.negotiable ? t(' · negotiable') : ''}
            </div>
          </div>
          <div className="flex items-center gap-1 text-[11px] text-[#1A242D] dark:text-slate-200 font-semibold">
            <Star
              className={`w-3 h-3 ${listing.reviews > 0 ? 'text-[#D84315] fill-[#D84315]' : 'text-[#c1c8cf] dark:text-slate-600'}`}
            />
            {(listing.reviews > 0 ? listing.rating : 0).toFixed(1)}
            <span className="text-[#5B6773] dark:text-slate-400 font-normal">({listing.reviews})</span>
          </div>
        </div>
      </div>
    </article>
  );
};

const DetailRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-[#F4F6F8] dark:bg-[#1E2E3D] rounded px-2.5 py-2">
    <div className="text-[10px] uppercase tracking-wider font-bold text-[#5B6773] dark:text-slate-400">{label}</div>
    <div className="text-xs font-semibold text-[#1A242D] dark:text-white mt-0.5">{value}</div>
  </div>
);

/** These photos are licensed stock, so credit the photographer and say it is not the exact property. */
const ListingPhotoCredit: React.FC<{ image: ListingImage; onOpenCredits?: () => void }> = ({ image, onOpenCredits }) => {
  const cover = image;

  return (
    <div className="px-4 py-1.5 bg-[#F4F6F8] dark:bg-[#0E1821] border-b border-[#DCE1E5] dark:border-[#1E2E3D] flex flex-wrap items-center gap-1 text-[10px] text-[#5B6773] dark:text-slate-400">
      <span>{t('Representative photo.')}</span>
      {cover.sourceUrl ? (
        <a
          href={cover.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-[#0B3B60] dark:hover:text-[#8df7c1]"
        >
          {cover.credit}
        </a>
      ) : (
        <span>{cover.credit}</span>
      )}
      {cover.license && <span>· {cover.license}</span>}
      <span>{t('· Wikimedia Commons')}</span>
      {onOpenCredits && (
        <button
          type="button"
          onClick={onOpenCredits}
          className="ml-auto font-bold text-[#0B3B60] dark:text-[#8df7c1] hover:underline cursor-pointer shrink-0"
        >
          {t('All credits')}
        </button>
      )}
    </div>
  );
};

const ListingDetailModal: React.FC<{
  listing: PropertyListing;
  onClose: () => void;
  onOpenCredits?: () => void;
}> = ({ listing, onClose, onOpenCredits }) => {
  const photos = getListingImages(listing);
  const [photoIndex, setPhotoIndex] = useState(0);

  useEffect(() => {
    setPhotoIndex(0);
  }, [listing.id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={listing.title}
      onClick={onClose}
    >
      <div
        className="max-w-3xl mx-auto my-4 sm:my-8 bg-white dark:bg-[#111D27] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded-lg overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative">
          <ListingMedia listing={listing} imageIndex={photoIndex} className="h-40 sm:h-56 w-full" showBadge={false} priority />
          {photos.length > 1 && (
            <span className="absolute bottom-2 right-2 bg-black/55 text-white text-[10px] font-bold px-2 py-0.5 rounded">
              {Math.min(photoIndex + 1, photos.length)} / {photos.length}
            </span>
          )}
          <button
            onClick={onClose}
            aria-label={t('Close listing')}
            className="absolute top-2 right-2 bg-black/40 hover:bg-black/60 text-white rounded-full p-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {photos.length > 1 && (
          <div className="flex gap-2 px-4 py-2 overflow-x-auto bg-white dark:bg-[#111D27] border-b border-[#DCE1E5] dark:border-[#1E2E3D]">
            {photos.map((image, index) => (
              <button
                key={`${image.url}-${index}`}
                type="button"
                onClick={() => setPhotoIndex(index)}
                aria-label={t('Photo {0} of {length}', { '0': index + 1, length: photos.length })}
                aria-current={index === photoIndex}
                className={`h-12 w-16 shrink-0 rounded overflow-hidden border-2 cursor-pointer transition-opacity ${
                  index === photoIndex
                    ? 'border-[#0B3B60] dark:border-[#8df7c1]'
                    : 'border-transparent opacity-70 hover:opacity-100'
                }`}
              >
                <img
                  src={resolveListingImageUrl(image.url)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
        {photos.length > 0 && <ListingPhotoCredit image={photos[photoIndex] ?? photos[0]} onOpenCredits={onOpenCredits} />}

        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-xl font-extrabold text-[#1A242D] dark:text-white leading-tight">{listing.title}</h2>
              <p className="text-xs text-[#5B6773] dark:text-slate-400 mt-1">{listing.subtitle}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-[#5B6773] dark:text-slate-400">
                <span className="flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {listing.area}, {listing.district}, {listing.province}
                </span>
                <StarSummary rating={listing.rating} count={listing.reviews} />
                <span className="flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5" />
                  {listing.ownerName} · {listing.ownerType === 'agency' ? t('Agency') : listing.ownerType === 'dealer' ? t('Dealer') : t('Owner')}
                </span>
              </div>
            </div>

            <div className="text-right">
              <div className="text-lg sm:text-2xl font-extrabold text-[#0B3B60] dark:text-[#8df7c1] leading-none">
                {formatPrice(listing.priceSLE)}
              </div>
              <div className="text-[11px] text-[#5B6773] dark:text-slate-400 mt-1">
                {PRICE_UNIT_LABELS[listing.priceUnit]}
                {listing.negotiable ? t(' · negotiable') : ''}
              </div>
              <span
                className={`inline-flex items-center gap-1 mt-2 text-[10px] font-bold px-2 py-0.5 rounded ${
                  listing.availableNow
                    ? 'bg-[#E7F5ED] text-[#00875A] dark:bg-[#123A28] dark:text-[#8df7c1]'
                    : 'bg-[#F4F6F8] text-[#5B6773] dark:bg-[#1E2E3D] dark:text-slate-300'
                }`}
              >
                {listing.availableNow ? t('Available now') : t('Not available')}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
            <DetailRow label={t('Size')} value={listing.sizeLabel} />
            <DetailRow label={t('Capacity')} value={listing.capacityLabel} />
            {Object.entries(listing.highlights)
              .slice(0, 2)
              .map(([label, value]) => (
                <DetailRow key={label} label={label} value={value} />
              ))}
          </div>

          <p className="text-xs text-[#1A242D] dark:text-slate-200 leading-relaxed mt-4">{listing.description}</p>

          {/* Supporting documents */}
          <div className="mt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B6773] dark:text-slate-400 flex items-center gap-1.5">
              <FileCheck2 className="w-3.5 h-3.5" />
              {t('Supporting documents')}
            </h3>
            <ul className="mt-2 divide-y divide-[#DCE1E5] dark:divide-[#1E2E3D] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded">
              {listing.documents.map((doc) => (
                <li key={doc.name} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div>
                    <div className="text-xs font-semibold text-[#1A242D] dark:text-white">{doc.name}</div>
                    <div className="text-[10px] text-[#5B6773] dark:text-slate-400">{doc.issuer}</div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                      doc.status === 'verified'
                        ? 'bg-[#E7F5ED] text-[#00875A] dark:bg-[#123A28] dark:text-[#8df7c1]'
                        : doc.status === 'pending'
                          ? 'bg-[#FFF2E1] text-[#8a5a00] dark:bg-[#3C2A10] dark:text-[#ffd08a]'
                          : 'bg-[#FDECEA] text-[#B71C1C] dark:bg-[#3A1411] dark:text-[#ff9c94]'
                    }`}
                  >
                    {doc.status === 'verified' ? t('Verified') : doc.status === 'pending' ? t('Pending') : t('Missing')}
                  </span>
                </li>
              ))}
              {listing.documents.length === 0 && (
                <li className="px-3 py-2 text-[11px] text-[#8a5a00]">{t('No documents submitted yet — ask the seller before paying.')}</li>
              )}
            </ul>
          </div>

          {/* Features */}
          <div className="mt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B6773] dark:text-slate-400">{t('Features')}</h3>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {listing.features.map((feature) => (
                <span
                  key={feature}
                  className="bg-[#F4F6F8] dark:bg-[#1E2E3D] text-[#1A242D] dark:text-slate-200 text-[11px] font-semibold px-2 py-1 rounded"
                >
                  {feature}
                </span>
              ))}
            </div>
          </div>

          {/* Contact */}
          <div className="mt-5 pt-4 border-t border-[#DCE1E5] dark:border-[#1E2E3D]">
            <div className="flex flex-col sm:flex-row gap-2">
              <a
                href={whatsappHref(listing)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 bg-[#00875A] hover:bg-[#006e49] text-white px-4 py-2.5 rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                {t('Message on WhatsApp')}
              </a>
              <a
                href={telHref(listing)}
                className="flex-1 bg-[#0B3B60] hover:bg-[#092c48] text-white px-4 py-2.5 rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Phone className="w-4 h-4" />
                {t('Call')}{' '}{listing.phone}
              </a>
            </div>

            <div className="flex items-start gap-2 mt-3 bg-[#FFF2E1] dark:bg-[#3C2A10] border border-[#F4D7AF] dark:border-[#5C4421] rounded p-2.5">
              <ShieldAlert className="w-4 h-4 text-[#8a5a00] dark:text-[#ffd08a] shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed text-[#5C4421] dark:text-[#ffd08a]">
                {t('Inspect the site or vehicle in person and check every original document at the relevant office before paying any deposit. ABU Marketplace does not hold funds for property, land or vehicle sales.')}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/** What the page says until an owner asks ABU to list something. */
const NothingListed: React.FC<{ onSellVehicle?: () => void }> = ({ onSellVehicle }) => (
  <section className="mx-auto w-full max-w-xl px-3 py-8 sm:py-14">
    <div className="rounded-lg border border-[#DCE1E5] bg-white p-6 text-center shadow-2xs dark:border-[#1E2E3D] dark:bg-[#111D27] sm:p-10">
      <LandPlot className="mx-auto h-10 w-10 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-extrabold leading-tight text-[#1A242D] dark:text-white sm:text-2xl">
        {t('Property, land and vehicles')}
      </h2>
      <p className="mt-2 text-balance text-sm leading-relaxed text-[#5B6773] dark:text-slate-300 sm:text-base">
        {t('Nothing is listed here yet. Homes, land and places to stay are coming soon.')}
      </p>
      {onSellVehicle && (
        <div className="mt-6 border-t border-[#DCE1E5] pt-6 dark:border-[#1E2E3D]">
          <p className="text-balance text-sm leading-relaxed text-[#1A242D] dark:text-slate-200 sm:text-base">
            {t('Selling a car, motorbike or kekeh? List it in the shop, under {category}.', { category: t('Vehicles & E-Bikes') })}
          </p>
          <button
            type="button"
            onClick={onSellVehicle}
            className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded bg-[#00875A] px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-[#00704a] cursor-pointer"
          >
            <Car className="h-4 w-4" aria-hidden="true" />
            {t('Sell a vehicle')}
          </button>
        </div>
      )}
    </div>
  </section>
);

export const PropertyVehiclesView: React.FC<PropertyVehiclesViewProps> = ({ listings = PROPERTY_LISTINGS, onOpenCredits, onSellVehicle }) => {
  const [kind, setKind] = useState<KindFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [district, setDistrict] = useState('All');
  const [verifiedDocsOnly, setVerifiedDocsOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortBy>('featured');
  const [selected, setSelected] = useState<PropertyListing | null>(null);

  const districts = useMemo(
    () => Array.from(new Set(listings.map((listing) => listing.district.split(',')[0].trim()))).sort(),
    [listings],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim();
    const results = listings.filter((listing) => {
      if (kind !== 'all' && listing.kind !== kind) return false;
      if (district !== 'All' && !listing.district.toLowerCase().includes(district.toLowerCase())) return false;
      if (verifiedDocsOnly && !allDocsVerified(listing)) return false;
      // Same search rules as the product catalog: whole words, accents, plurals, typos.
      if (
        q &&
        !fieldsMatchQuery(
          [
            { text: `${listing.title} ${listing.subtitle}`, weight: 4 },
            { text: `${listing.district} ${listing.area} ${listing.province}`, weight: 3 },
            {
              text: [listing.ownerName, listing.capacityLabel, ...listing.features, ...Object.values(listing.highlights)].join(' '),
              weight: 1,
            },
          ],
          q,
        )
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'price-asc') return [...results].sort((a, b) => a.priceSLE - b.priceSLE);
    if (sortBy === 'price-desc') return [...results].sort((a, b) => b.priceSLE - a.priceSLE);
    if (sortBy === 'rating') return [...results].sort((a, b) => b.rating - a.rating);
    return results;
  }, [listings, kind, district, verifiedDocsOnly, searchQuery, sortBy]);

  const countFor = (tab: KindFilter) =>
    tab === 'all' ? listings.length : listings.filter((listing) => listing.kind === tab).length;
  const verifiedListingCount = listings.filter(allDocsVerified).length;

  if (listings.length === 0) return <NothingListed onSellVehicle={onSellVehicle} />;

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 w-full max-w-full overflow-hidden">
      {/* Hero strip */}
      <div className="bg-gradient-to-r from-[#002541] to-[#0B3B60] text-white p-4 sm:p-6 rounded-lg mb-5 border border-[#144b77] shadow-sm w-full">
        <h2 className="text-lg sm:text-2xl font-extrabold text-white leading-tight">{t('Property, land and vehicles')}</h2>
        <p className="text-xs sm:text-sm text-[#8df7c1] font-semibold mt-1">
          {verifiedListingCount}{' '}{t('listings with complete papers')}
        </p>
        <div className="flex flex-wrap gap-2 mt-3 text-[11px] font-semibold">
          {onOpenCredits && (
            <button
              type="button"
              onClick={onOpenCredits}
              className="flex items-center gap-1 bg-[#082d49] border border-[#144b77] px-2 py-1 rounded hover:border-[#8df7c1] hover:text-white transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-[#8df7c1]" />{' '}{t('Photo credits')}
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-[#111D27] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] p-3 mb-5 shadow-2xs w-full overflow-hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 w-full">
          {KIND_TABS.map(({ id, label, Icon }) => {
            const isSelected = kind === id;
            return (
              <button
                key={id}
                onClick={() => setKind(id)}
                className={`h-7 px-3 rounded text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#0B3B60] dark:bg-[#00875A] text-white'
                    : 'bg-[#F4F6F8] dark:bg-[#1E2E3D] text-[#1A242D] dark:text-slate-200 hover:bg-gray-200 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t(label)}
                <span className={isSelected ? 'text-[#8df7c1]' : 'text-[#5B6773] dark:text-slate-400'}>({countFor(id)})</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 pt-3 border-t border-[#DCE1E5] dark:border-[#1E2E3D] flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 text-xs w-full">
          <div className="relative w-full lg:max-w-md">
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('Search area, district, features or capacity…')}
              className="w-full h-9 pl-8 pr-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0B1620] text-[#1A242D] dark:text-white placeholder:text-[#8A98A5] focus:border-[#0B3B60] dark:focus:border-[#8df7c1]"
            />
            <Search className="w-4 h-4 text-[#8A98A5] absolute left-2.5 top-2.5" />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                aria-label={t('Clear search')}
                className="absolute right-2 top-2.5 text-[#8A98A5] hover:text-[#1A242D] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <select
              value={district}
              onChange={(event) => setDistrict(event.target.value)}
              aria-label={t('Filter by district')}
              className="h-9 px-2 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0B1620] text-[#1A242D] dark:text-white font-semibold cursor-pointer"
            >
              <option value="All">{t('All districts')}</option>
              {districts.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as SortBy)}
              aria-label={t('Sort listings')}
              className="h-9 px-2 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0B1620] text-[#1A242D] dark:text-white font-semibold cursor-pointer"
            >
              <option value="featured">{t('Sort: Featured')}</option>
              <option value="price-asc">{t('Price: low to high')}</option>
              <option value="price-desc">{t('Price: high to low')}</option>
              {listings.some((listing) => listing.reviews > 0) && <option value="rating">{t('Highest rated')}</option>}
            </select>

            <button
              onClick={() => setVerifiedDocsOnly((value) => !value)}
              aria-pressed={verifiedDocsOnly}
              className={`h-9 px-3 rounded border font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                verifiedDocsOnly
                  ? 'bg-[#00875A] border-[#00875A] text-white'
                  : 'bg-white dark:bg-[#0B1620] border-[#DCE1E5] dark:border-[#1E2E3D] text-[#1A242D] dark:text-white hover:border-[#00875A]'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              {t('Documents complete')}
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-[#5B6773] dark:text-slate-400 font-semibold">
          {filtered.length} {filtered.length === 1 ? 'listing' : 'listings'}
          {kind !== 'all' ? t(' in {0}', { '0': t(KIND_TABS.find((tab) => tab.id === kind)?.label ?? '') }) : ''}
        </p>
        {(kind !== 'all' || district !== 'All' || verifiedDocsOnly || searchQuery) && (
          <button
            onClick={() => {
              setKind('all');
              setDistrict('All');
              setVerifiedDocsOnly(false);
              setSearchQuery('');
            }}
            className="text-xs font-semibold text-[#0B3B60] dark:text-[#8df7c1] hover:underline cursor-pointer"
          >
            {t('Reset filters')}
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#111D27] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded p-8 text-center">
          <Search className="w-8 h-8 text-[#8A98A5] mx-auto mb-2" />
          <h3 className="text-sm font-bold text-[#1A242D] dark:text-white">{t('No listings match those filters')}</h3>
          <p className="text-xs text-[#5B6773] dark:text-slate-400 mt-1">
            {t('Try a different district, or turn off the documents filter to see listings with papers still being verified.')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {filtered.map((listing) => (
            <ListingCard key={listing.id} listing={listing} onOpen={() => setSelected(listing)} />
          ))}
        </div>
      )}

      {selected && (
        <ListingDetailModal listing={selected} onClose={() => setSelected(null)} onOpenCredits={onOpenCredits} />
      )}
    </div>
  );
};
