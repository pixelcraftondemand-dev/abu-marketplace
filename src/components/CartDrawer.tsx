import React from 'react';
import { X, Trash2, ShoppingBag, ArrowRight, ShieldCheck, MapPin } from 'lucide-react';
import { CartItem, LocationNode } from '../types';
import { cartItemKey } from '../lib/productOptions';
import { destinationForBasket, useMarket } from '../lib/market';
import { destinationCountry, formatMoney, listingCurrency } from '../lib/westAfrica';
import { countryLabel, t } from '../lib/i18n';
import { sizedImage } from '../lib/imageUrl';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  /** Keyed by cart line (product + chosen size), so two sizes stay separate lines. */
  onUpdateQuantity: (lineKey: string, quantity: number) => void;
  onRemoveItem: (lineKey: string) => void;
  onProceedToCheckout: () => void;
  currentLocation: LocationNode;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  items,
  onUpdateQuantity,
  onRemoveItem,
  onProceedToCheckout,
  currentLocation,
}) => {
  const market = useMarket();
  if (!isOpen) return null;

  // The basket is delivered in its items' country and priced in its currency.
  const destination = destinationForBasket(items, currentLocation);
  const destinationIn = destinationCountry(destination.id);
  const sellerDelivers = destinationIn !== 'SL';
  const currency = items.length ? listingCurrency(items[0].product) : market.currency;
  const money = (amount: number) => formatMoney(amount, currency, market.language);
  const subtotal = items.reduce(
    (sum, item) => sum + item.product.priceSLE * item.quantity,
    0
  );
  const totalWithDelivery = subtotal > 0 ? subtotal + destination.deliveryFeeSLE : 0;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#002541]/60 dark:bg-black/75 backdrop-blur-xs flex justify-end animate-in fade-in duration-200">
      <div 
        className="w-full max-w-md bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] h-full shadow-2xl flex flex-col justify-between border-l border-[#DCE1E5] dark:border-[#1E2E3D]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-[#0B3B60] dark:bg-[#002541] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#8df7c1]" />
            <h2 className="font-bold text-base">{t('Your Cart (')}{items.length}{' '}{t('items)')}</h2>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label={t('Close cart drawer')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Items List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {items.length === 0 ? (
            <div className="text-center py-16 px-4">
              <ShoppingBag className="w-12 h-12 text-[#73777f] dark:text-slate-600 mx-auto mb-3 opacity-40" />
              <p className="font-bold text-[#1A242D] dark:text-[#F1F5F9] text-base mb-1">
                {t('Your cart is empty')}
              </p>
              <p className="text-xs text-[#5A6872] dark:text-slate-400 mb-6">
                {t('Explore solar power, tech flagships, home goods and verified deals in Sierra Leone.')}
              </p>
              <button
                onClick={onClose}
                className="bg-[#0B3B60] hover:bg-[#002541] dark:bg-[#00875A] dark:hover:bg-[#00704A] text-white px-5 py-2 rounded text-xs font-bold transition-colors cursor-pointer"
              >
                {t('Start Shopping')}
              </button>
            </div>
          ) : (
            items.map(({ product, quantity, variant }) => (
              <div
                key={cartItemKey({ product, variant })}
                className="p-3 bg-white dark:bg-[#0E1720] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] flex gap-3 items-center justify-between"
              >
                {/* Thumbnail */}
                <div className="w-16 h-16 rounded bg-[#F8F9FA] dark:bg-[#15222E] overflow-hidden shrink-0 border border-[#DCE1E5] dark:border-[#1E2E3D] flex items-center justify-center">
                  {product.image ? (
                    <img
                      src={sizedImage(product.image, 160)}
                      width={64}
                      height={64}
                      alt={product.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect fill="%23f1f5f9" width="100" height="100"/><text fill="%230b3b60" font-family="sans-serif" font-size="16" font-weight="bold" x="50%" y="55%" text-anchor="middle">ABU</text></svg>';
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[10px] font-bold text-[#5A6872]">{t('No photo')}</span>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0 pr-2">
                  <h4 className="text-xs font-semibold text-[#1A242D] dark:text-[#F1F5F9] line-clamp-1">
                    {product.title}
                  </h4>
                  <div className="text-[11px] text-[#5A6872] dark:text-slate-400">
                    {variant ? t('Size: {variant} · ', { variant }) : ''}{product.sellerLocation}
                  </div>
                  <div className="text-xs font-extrabold text-[#0B3B60] dark:text-[#38BDF8] tabular-nums mt-0.5">
                    {money(product.priceSLE)}
                  </div>
                </div>

                {/* Quantity Controls & Remove */}
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <button
                    onClick={() => onRemoveItem(cartItemKey({ product, variant }))}
                    className="text-red-500 hover:text-red-700 p-1 text-xs cursor-pointer"
                    title={t('Remove item')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex items-center border border-[#DCE1E5] dark:border-[#1E2E3D] rounded bg-white dark:bg-[#111D27]">
                    <button
                      onClick={() => onUpdateQuantity(cartItemKey({ product, variant }), quantity - 1)}
                      className="px-2 py-0.5 text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] hover:bg-[#eaf5ff] dark:hover:bg-slate-800 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="px-2 text-xs font-bold tabular-nums min-w-6 text-center text-[#1A242D] dark:text-slate-200">
                      {quantity}
                    </span>
                    <button
                      onClick={() => onUpdateQuantity(cartItemKey({ product, variant }), quantity + 1)}
                      className="px-2 py-0.5 text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] hover:bg-[#eaf5ff] dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Summary Footer */}
        {items.length > 0 && (
          <div className="p-4 bg-[#F4F6F8] dark:bg-[#0B121A] border-t border-[#DCE1E5] dark:border-[#1E2E3D] space-y-3">
            {/* Delivery destination note */}
            <div className="flex items-center justify-between text-xs text-[#5A6872] dark:text-slate-400 bg-white dark:bg-[#0E1720] p-2.5 rounded border border-[#DCE1E5] dark:border-[#1E2E3D]">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#00875A] dark:text-[#8df7c1]" />
                <span className="truncate max-w-[180px]">
                  {sellerDelivers ? t('Delivered by the seller in ') : t('Delivery to: ')}
                  <strong className="text-[#1A242D] dark:text-slate-200">
                    {sellerDelivers ? countryLabel(destinationIn) : destination.name}
                  </strong>
                </span>
              </div>
              <span className="font-semibold text-[#1A242D] dark:text-slate-200">
                {sellerDelivers ? t('Agreed with seller') : money(destination.deliveryFeeSLE)}
              </span>
            </div>

            {/* Calculations */}
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-[#5A6872] dark:text-slate-400">
                <span>{t('Items Subtotal:')}</span>
                <span className="font-semibold text-[#1A242D] dark:text-slate-200 tabular-nums">
                  {money(subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-[#5A6872] dark:text-slate-400">
                <span>{t('Logistics & Handling:')}</span>
                <span className="font-semibold text-[#1A242D] dark:text-slate-200 tabular-nums">
                  {sellerDelivers ? t('Agreed with seller') : money(destination.deliveryFeeSLE)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-[#0B3B60] dark:text-[#38BDF8] pt-1 border-t border-[#DCE1E5] dark:border-[#1E2E3D]">
                <span>{t('Total Amount:')}</span>
                <span className="text-base tabular-nums">
                  {money(totalWithDelivery)}
                </span>
              </div>
            </div>

            {/* Checkout Action */}
            <button
              onClick={() => {
                onProceedToCheckout();
                onClose();
              }}
              className="w-full h-11 bg-[#0B3B60] hover:bg-[#002541] dark:bg-[#00875A] dark:hover:bg-[#00704A] text-white rounded font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer"
            >
              <span>{t('Proceed to Checkout')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#5A6872] dark:text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00875A] dark:text-[#8df7c1]" />
              <span>{t('Cash on Delivery · Inspect before paying')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
