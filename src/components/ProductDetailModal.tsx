import React, { useState } from 'react';
import { 
  X, 
  Star, 
  CheckCircle2, 
  Truck, 
  ShieldCheck, 
  Heart, 
  ShoppingCart, 
  MapPin, 
  AlertTriangle,
  RotateCcw,
  Zap,
  PhoneCall,
  Share2,
  Check
} from 'lucide-react';
import { Product, LocationNode } from '../types';
import { LOW_STOCK, getProductOptions, isSoldOut } from '../lib/productOptions';
import { shareSheet } from '../lib/nativeApp';
import { ProductReviews } from './ProductReviews';
import { SHARE_ORIGIN } from '../lib/share';
import { useListingPrice, useMarket } from '../lib/market';
import { CURRENCIES, formatAmount, formatMoney } from '../lib/westAfrica';
import { countryLabel, currencyLabel, t } from '../lib/i18n';
import { ProductPhoto } from './ProductPhoto';

// A shared product link must point at the public site, not at whatever host the
// sharer happens to be browsing (a preview or proxy URL). In development the local
// origin is kept so copied links still open against the running dev server.
// The www address serves the page without a redirect, which link previews need.
const PRODUCTION_ORIGIN = import.meta.env.PROD ? SHARE_ORIGIN : null;

interface ProductDetailModalProps {
  product: Product;
  onClose: () => void;
  onAddToCart: (product: Product, quantity: number, variant?: string) => void;
  onFastBuy: (product: Product, quantity: number, variant?: string) => void;
  currentLocation: LocationNode;
  onOpenLocationPicker: () => void;
  isWishlisted: boolean;
  onToggleWishlist: (product: Product) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onAddToCart,
  onFastBuy,
  currentLocation,
  onOpenLocationPicker,
  isWishlisted,
  onToggleWishlist,
}) => {
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<'specs' | 'reviews'>('specs');
  const [shareSuccess, setShareSuccess] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState('');
  const options = getProductOptions(product);
  const needsVariant = Boolean(options && !selectedVariant);
  const soldOut = isSoldOut(product);
  const hasSpecs = Object.keys(product.specifications).length > 0;
  const market = useMarket();
  const price = useListingPrice(product);
  const mark = CURRENCIES[price.currency];
  // The item is delivered in its seller's country, which may not be the shopper's.
  const deliveredIn = countryLabel(price.country);
  const shopperIsThere = price.country === market.country;

  // Web Share API with WhatsApp and Clipboard Fallback
  const handleShareProduct = async () => {
    const priceFormatted = formatMoney(product.priceSLE, price.currency);
    const shareOrigin = PRODUCTION_ORIGIN
      || (typeof window !== 'undefined' ? window.location.origin : 'https://abumarketplace.shop');
    // /p/<id> gives WhatsApp and Facebook a preview with this product's photo and price.
    const shareUrl = `${shareOrigin}/p/${encodeURIComponent(product.id)}`;

    const shareTitle = `${product.title} - ABU Marketplace`;
    const shareMessage = `${t('Check out "{title}" on ABU Marketplace for {price}!', { title: product.title, price: priceFormatted })}\n${t('Pay when it is delivered in {country}:', { country: deliveredIn })}\n${shareUrl}`;

    // 1. The phone's own share sheet (in the ABU app too), with WhatsApp in its list
    const share = shareSheet();
    if (share) {
      try {
        await share({
          title: shareTitle,
          text: t('Check out "{title}" on ABU Marketplace for {price}!', { title: product.title, price: priceFormatted }),
          url: shareUrl,
        });
        setShareSuccess(true);
        setTimeout(() => setShareSuccess(false), 2500);
        return;
      } catch (err: any) {
        // If user actively dismissed/cancelled the native share sheet, do not force-open fallback
        if (err.name === 'AbortError') {
          return;
        }
        console.warn('[Share API] Native Web Share encountered error, falling back to WhatsApp link:', err);
      }
    }

    // 2. Direct WhatsApp Web / Mobile Deep-Link Fallback
    const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(shareMessage)}`;
    if (typeof window !== 'undefined') {
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    }

    // 3. Copy direct link to clipboard for convenience
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(shareUrl);
      } catch (clipErr) {
        // Non-critical clipboard exception
      }
    }

    setShareSuccess(true);
    setTimeout(() => setShareSuccess(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/70 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div 
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-4xl w-full max-h-[92svh] overflow-y-auto border border-[#DCE1E5] dark:border-[#1E2E3D]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header with Share & Close Controls */}
        <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#111D27]/95 backdrop-blur-xs px-4 py-3 border-b border-[#DCE1E5] dark:border-[#1E2E3D] flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-[#5B6874] dark:text-slate-400">
            <span className="hidden xs:inline">{t(product.category)}</span>
            <span aria-hidden="true" className="hidden xs:inline">/</span>
            <span className="font-semibold text-[#0B3B60] dark:text-[#38BDF8] truncate max-w-[160px] sm:max-w-md">
              {product.title}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Header Share Button */}
            <button
              onClick={handleShareProduct}
              className="h-8 px-2.5 sm:px-3 rounded-full bg-emerald-50 hover:bg-emerald-100 dark:bg-[#09291B] dark:hover:bg-[#0E3D29] text-[#00875A] dark:text-[#8df7c1] border border-emerald-300 dark:border-emerald-600/60 transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95"
              title={t('Share via WhatsApp or Web Share')}
              aria-label={t('Share product')}
            >
              {shareSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="text-[11px]">{t('Link Shared!')}</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('Share')}</span>
                </>
              )}
            </button>

            <button
              onClick={onClose}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-[#5B6874] dark:text-slate-400 hover:text-[#111c26] dark:hover:text-white transition-colors cursor-pointer flex items-center justify-center"
              aria-label={t('Close dialog')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Main Body */}
        <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Left Column: Image Showcase (md:col-span-6) */}
          <div className="md:col-span-6 flex flex-col gap-3">
            <div className="relative aspect-square w-full bg-[#F8F9FA] dark:bg-[#091118] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden flex items-center justify-center">
              <ProductPhoto product={product} width={720} sizes="(min-width: 768px) 480px, 92vw" />
              <div className="absolute top-3 right-3 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleShareProduct}
                  className="p-2 rounded-full bg-white/90 dark:bg-slate-900/90 shadow hover:bg-white dark:hover:bg-slate-800 transition-transform active:scale-95 text-slate-700 dark:text-slate-200 hover:text-[#00875A] dark:hover:text-[#8df7c1] cursor-pointer"
                  title={t('Share product link')}
                  aria-label={t('Share product')}
                >
                  {shareSuccess ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <Share2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleWishlist(product)}
                  className={`p-2 rounded-full bg-white/90 dark:bg-slate-900/90 shadow hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer ${
                    isWishlisted ? 'text-[#0B3B60] dark:text-[#38BDF8]' : 'text-gray-500 hover:text-[#0B3B60] dark:hover:text-[#38BDF8]'
                  }`}
                  aria-label={t('Save to Wishlist')}
                >
                  <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>

            {/* Merchant Trust Bar */}
            <div className="bg-[#eaf5ff] dark:bg-[#152738] p-3 rounded border border-[#c1c8cf] dark:border-[#1E3A52] flex items-center justify-between text-xs">
              <div>
                <div className="flex items-center gap-1 font-bold text-[#002541] dark:text-sky-300">
                  <ShieldCheck className="w-4 h-4 text-[#00875A] dark:text-emerald-400" />
                  <span>{product.sellerName}</span>
                </div>
                <div className="text-[11px] text-[#41474d] dark:text-slate-300">
                  {product.sellerLocation}
                  {product.sellerRating > 0 && <> · {product.sellerRating}{' '}{t('★ from buyers')}</>}
                </div>
                <div className="text-[10px] text-[#5B6874] dark:text-slate-400">
                  {t('ABU checked this seller before the listing went live.')}
                </div>
              </div>
                              <span
                title={t('ABU checked this seller\'s application before the listing went live.')}
                className="text-[11px] font-bold text-[#00875A] dark:text-emerald-300 bg-white dark:bg-[#0E1720] px-2 py-1 rounded border border-[#00875A]/20 dark:border-emerald-500/30"
              >
                {t('Reviewed seller')}
              </span>
            </div>
          </div>

          {/* Right Column: Contiguous Purchase Module (md:col-span-6) */}
          <div className="md:col-span-6 flex flex-col justify-between">
            <div>
              {/* Product Title */}
              <h1 className="text-lg sm:text-xl font-bold text-[#1A242D] dark:text-[#F1F5F9] leading-tight mb-2">
                {product.title}
              </h1>

              {/* Rating and sales, only once there are real ones */}
              <div className="flex items-center gap-2 text-xs text-[#5B6874] dark:text-slate-400 mb-3">
                {product.reviewCount > 0 ? (
                  <>
                    <div className="flex items-center text-[#d97706] font-bold">
                      <Star className="w-4 h-4 fill-[#d97706] mr-1" />
                      <span>{product.rating.toFixed(1)}</span>
                    </div>
                    <span>·</span>
                    <span className="tabular-nums font-medium text-[#1A242D] dark:text-slate-200">
                      {product.reviewCount} {product.reviewCount === 1 ? 'review' : 'reviews'}
                    </span>
                  </>
                ) : (
                  <span className="font-semibold text-[#1A242D] dark:text-slate-200">{t('New listing · No reviews yet')}</span>
                )}
                {product.soldCount > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-[#00875A] dark:text-[#8df7c1] font-semibold">{t('{count} sold', { count: product.soldCount })}</span>
                  </>
                )}
              </div>

              {/* Pricing Box */}
              <div className="bg-[#f8fafc] dark:bg-[#0D151D] p-3.5 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] mb-4">
                <div className="flex items-baseline gap-2">
                  <div className="font-extrabold text-[#0B3B60] dark:text-[#38BDF8] tracking-tight tabular-nums flex items-baseline">
                    {!mark.markAfter && (
                      <span className="text-xs font-bold text-[#5B6874] dark:text-slate-400 mr-1">{mark.mark}</span>
                    )}
                    <span className="text-2xl sm:text-3xl">
                      {formatAmount(product.priceSLE, market.language)}
                    </span>
                    {mark.markAfter && (
                      <span className="text-xs font-bold text-[#5B6874] dark:text-slate-400 ml-1">{mark.mark}</span>
                    )}
                  </div>
                </div>
                {price.estimate && (
                  <p className="text-xs text-[#5B6874] dark:text-slate-400 mt-0.5">
                    {t('{estimate} in {currency}, at today’s rate. You pay in {payCurrency}.', { estimate: price.estimate, currency: currencyLabel(market.currency), payCurrency: currencyLabel(price.currency) })}
                  </p>
                )}

                {soldOut ? (
                  <p className="mt-1.5 text-xs font-bold text-[#C62828] dark:text-red-300">{t('Sold out')}</p>
                ) : (
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#00875A] dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t('Available for immediate dispatch from')}{' '}{product.sellerLocation}</span>
                  </div>
                )}
              </div>

              {/* Delivery outside the shopper's market, or outside Sierra Leone */}
              {(!shopperIsThere || price.country !== 'SL') && (
                <div className="bg-white dark:bg-[#0E1720] p-3 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] mb-4 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-[#1A242D] dark:text-slate-100">
                    <Truck className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8]" />
                    <span>{t('Delivered in {country}', { country: deliveredIn })}</span>
                  </div>
                  <p className="text-[#5B6874] dark:text-slate-400">
                    {price.country === 'SL'
                      ? t('ABU riders deliver it inside Sierra Leone. Choose the Sierra Leone address at checkout, for example to send it to family.')
                      : t('The seller delivers inside {deliveredIn}. You pay on delivery, and the seller agrees the delivery cost with you.', { deliveredIn })}
                  </p>
                </div>
              )}

              {/* Delivery Estimation Box */}
              {shopperIsThere && price.country === 'SL' && (
              <div className="bg-white dark:bg-[#0E1720] p-3 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] mb-4 text-xs">
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-[#1A242D] dark:text-slate-100">
                    <Truck className="w-4 h-4 text-[#0B3B60] dark:text-[#38BDF8]" />
                    <span>{t('Fulfillment to')}{' '}{currentLocation.name}</span>
                  </div>
                  <button
                    onClick={onOpenLocationPicker}
                    className="text-[#0B3B60] dark:text-[#38BDF8] font-semibold underline text-[11px] cursor-pointer"
                  >
                    {t('Change City')}
                  </button>
                </div>
                <div className="text-[#5B6874] dark:text-slate-400 flex items-center justify-between">
                  <span>{t('Transit Time:')}{' '}<strong className="text-[#1A242D] dark:text-slate-200">{t(currentLocation.transitTime)}</strong></span>
                  <span className="font-semibold text-[#1A242D] dark:text-slate-200">{t('Fee:')}{' '}{formatMoney(currentLocation.deliveryFeeSLE, 'SLE')}</span>
                </div>
                <div className="text-[11px] text-[#00875A] dark:text-[#8df7c1] mt-1 font-medium">
                  {t('Dispatched via')}{' '}{currentLocation.hubName}
                </div>
              </div>
              )}

              {/* Required Size / Variant */}
              {options && (
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-[#1A242D] dark:text-slate-200">
                      {t(options.label)}: <span className="text-[#D84315]">*</span>
                    </span>
                    <span className="text-[11px] text-[#5B6874] dark:text-slate-400">
                      {selectedVariant ? t('Selected: {selectedVariant}', { selectedVariant }) : t('Required before adding to cart')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('Choose a {0}', { '0': t(options.label).toLowerCase() })}>
                    {options.values.map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={selectedVariant === value}
                        onClick={() => setSelectedVariant(value)}
                        className={`px-3 py-1.5 rounded border text-xs font-semibold transition-colors cursor-pointer ${
                          selectedVariant === value
                            ? 'border-[#0B3B60] bg-[#eaf5ff] text-[#0B3B60] dark:border-[#38BDF8] dark:bg-[#152738] dark:text-[#38BDF8]'
                            : 'border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-200 hover:border-[#0B3B60] dark:hover:border-[#38BDF8]'
                        }`}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Quantity Stepper, up to what the seller has */}
              {!soldOut && (
              <div className="flex items-center gap-3 mb-4">
                <span className="text-xs font-bold text-[#1A242D] dark:text-slate-200">{t('Quantity:')}</span>
                <div className="flex items-center border border-[#DCE1E5] dark:border-[#1E2E3D] rounded bg-white dark:bg-[#0E1720]">
                  <button
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    disabled={quantity <= 1}
                    className="px-2.5 py-1 text-sm font-bold text-[#0B3B60] dark:text-[#38BDF8] hover:bg-[#eaf5ff] dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    -
                  </button>
                  <span className="px-3 py-1 text-xs font-bold tabular-nums min-w-8 text-center text-[#1A242D] dark:text-slate-100">
                    {quantity}
                  </span>
                  <button
                    onClick={() => setQuantity(quantity + 1)}
                    disabled={quantity >= product.stockCount}
                    className="px-2.5 py-1 text-sm font-bold text-[#0B3B60] dark:text-[#38BDF8] hover:bg-[#eaf5ff] dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    +
                  </button>
                </div>
                {product.stockCount <= LOW_STOCK && (
                  <span className="text-xs font-semibold text-[#8a4b00] dark:text-amber-200">
                    {t('Only {count} left', { count: product.stockCount })}
                  </span>
                )}
              </div>
              )}
            </div>

            {/* Fast Action Purchase CTAs */}
            <div className="space-y-2 pt-2 border-t border-[#DCE1E5] dark:border-[#1E2E3D]">
              {!soldOut && (
              <>
              {/* Add to Cart */}
              <button
                disabled={needsVariant}
                title={needsVariant ? t('Choose a {0} first', { '0': t(options?.label ?? '').toLowerCase() }) : undefined}
                onClick={() => {
                  onAddToCart(product, quantity, selectedVariant || undefined);
                  onClose();
                }}
                className="w-full h-10 bg-[#0B3B60] hover:bg-[#002541] dark:bg-sky-600 dark:hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4" />
                <span>{t('Add to Cart (')}{formatMoney(product.priceSLE * quantity, price.currency, market.language)})</span>
              </button>

              {/* Pay on Delivery Instant Checkout */}
              <div>
                <button
                  disabled={needsVariant}
                  title={needsVariant ? t('Choose a {0} first', { '0': t(options?.label ?? '').toLowerCase() }) : undefined}
                  onClick={() => {
                    onFastBuy(product, quantity, selectedVariant || undefined);
                    onClose();
                  }}
                  className="w-full h-10 bg-[#00875A] hover:bg-[#00704a] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{t('Order Now (Pay on Delivery)')}</span>
                </button>
              </div>
              </>
              )}

              {/* Share via WhatsApp CTA */}
              <button
                type="button"
                onClick={handleShareProduct}
                className="w-full h-9.5 bg-[#25D366]/10 hover:bg-[#25D366]/20 dark:bg-[#25D366]/15 dark:hover:bg-[#25D366]/25 text-[#128C7E] dark:text-[#25D366] border border-[#25D366]/40 dark:border-[#25D366]/50 rounded font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-2xs active:scale-[0.99]"
                title={t('Share this product on WhatsApp')}
              >
                <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
                </svg>
                <span>{shareSuccess ? t('Link Shared via WhatsApp!') : t('Share via WhatsApp')}</span>
                {shareSuccess && (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 ml-1" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Tabbed Specifications & Highlights */}
        <div className="p-4 sm:p-6 border-t border-[#DCE1E5] dark:border-[#1E2E3D] bg-[#fafbfc] dark:bg-[#0C141C]">
          <div className="flex gap-4 border-b border-[#DCE1E5] dark:border-[#1E2E3D] mb-4">
            <button
              onClick={() => setActiveTab('specs')}
              className={`pb-2 text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'specs'
                  ? 'border-b-2 border-[#0B3B60] dark:border-[#38BDF8] text-[#0B3B60] dark:text-[#38BDF8]'
                  : 'text-[#5B6874] dark:text-slate-400 hover:text-[#1A242D] dark:hover:text-white'
              }`}
            >
              {t('Specifications & Features')}
            </button>
            <button
              onClick={() => setActiveTab('reviews')}
              className={`pb-2 text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'reviews'
                  ? 'border-b-2 border-[#0B3B60] dark:border-[#38BDF8] text-[#0B3B60] dark:text-[#38BDF8]'
                  : 'text-[#5B6874] dark:text-slate-400 hover:text-[#1A242D] dark:hover:text-white'
              }`}
            >
              {t('Customer Reviews')}
            </button>
          </div>

          {activeTab === 'specs' ? (
            <div className={`grid grid-cols-1 gap-6 text-xs ${hasSpecs ? 'md:grid-cols-2' : ''}`}>
              {/* Left: Description & Key Highlights */}
              <div>
                <h4 className="font-bold text-[#1A242D] dark:text-[#F1F5F9] mb-2 uppercase text-[11px] tracking-wider text-[#0B3B60] dark:text-[#38BDF8]">
                  {t('Overview')}
                </h4>
                <p className="text-[#41474d] dark:text-slate-300 leading-relaxed mb-4">
                  {product.description}
                </p>

                {product.features.length > 0 && (
                  <>
                    <h4 className="font-bold text-[#1A242D] dark:text-[#F1F5F9] mb-2 uppercase text-[11px] tracking-wider text-[#0B3B60] dark:text-[#38BDF8]">
                      {t('Key Features')}
                    </h4>
                    <ul className="space-y-1.5">
                      {product.features.map((feature, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-[#41474d] dark:text-slate-300">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#00875A] dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>

              {/* Right: Technical Specifications Table */}
              {hasSpecs && (
                <div>
                  <h4 className="font-bold text-[#1A242D] dark:text-[#F1F5F9] mb-2 uppercase text-[11px] tracking-wider text-[#0B3B60] dark:text-[#38BDF8]">
                    {t('Technical Specifications')}
                  </h4>
                  <div className="border border-[#DCE1E5] dark:border-[#1E2E3D] rounded overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <tbody>
                        {Object.entries(product.specifications).map(([key, val], idx) => (
                          <tr
                            key={key}
                            className={idx % 2 === 0 ? 'bg-white dark:bg-[#111D27]' : 'bg-[#f4f6f8] dark:bg-[#09121A]'}
                          >
                            <td className="py-2 px-3 font-semibold text-[#1A242D] dark:text-slate-200 w-2/5 border-b border-[#DCE1E5] dark:border-[#1E2E3D]">
                              {key}
                            </td>
                            <td className="py-2 px-3 text-[#5B6874] dark:text-slate-400 tabular-nums border-b border-[#DCE1E5] dark:border-[#1E2E3D]">
                              {val}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <ProductReviews product={product} />
          )}
        </div>
      </div>
    </div>
  );
};
