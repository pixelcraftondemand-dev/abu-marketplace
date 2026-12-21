import React, { useState } from 'react';
import { prefillFor, rememberDetails } from '../lib/savedDetails';
import { 
  X, 
  ShieldCheck, 
  CheckCircle2, 
  Truck, 
  MapPin, 
  Smartphone, 
  CreditCard, 
  ArrowLeft,
  Check,
  Zap,
  Info
} from 'lucide-react';
import { CartItem, LocationNode, MobileMoneyProvider, Order, OrderPaymentView, UserProfile } from '../types';
import { OnlinePayment } from './OnlinePayment';
import { PaymentMark } from './PaymentMark';
import { ONLINE_METHODS, ONLINE_PAYMENTS, mobileMoneyNetwork, paymentMethodLabel } from '../lib/paymentMethods';
import { SIERRA_LEONE_LOCATIONS, detectCarrier } from '../data/mockData';
import { destinationForBasket, useMarket } from '../lib/market';
import {
  countryInfo,
  destinationCountry,
  formatMoney,
  hasAbuDelivery,
  listingCurrency,
} from '../lib/westAfrica';
import { ApiError, api } from '../services/api';
import {
  DeliveryErrors,
  hasDeliveryErrors,
  validateDeliveryDetails,
} from '../lib/checkoutValidation';
import { MessageSquare } from 'lucide-react';
import { countryLabel, t } from '../lib/i18n';

/** A value the API can hash into a stable order id, where crypto.randomUUID may be absent. */
function newOrderKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  cartItems: CartItem[];
  currentLocation: LocationNode;
  initialPaymentMethod?: MobileMoneyProvider;
  onOrderSuccess: (order: Order) => void;
  /** The order is saved but its online payment is not finished: the basket is now an order. */
  onOrderPlaced?: (order: Order) => void;
  currentUser?: UserProfile | null;
  /** Opens the sign-in dialog when a signed-out visitor reaches the checkout. */
  onOpenAuth?: () => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  cartItems,
  currentLocation,
  initialPaymentMethod = 'cash',
  onOrderSuccess,
  onOrderPlaced,
  currentUser,
  onOpenAuth,
}) => {
  const [step, setStep] = useState<'details' | 'payment' | 'awaiting_payment'>('details');
  // Signed-in buyers start with the details they used last time (or their account's), and can
  // change any of them.
  const [prefill] = useState(() => prefillFor(currentUser));
  const [recipientName, setRecipientName] = useState(prefill.name);
  const [rawPhone, setRawPhone] = useState(prefill.phone);
  const [selectedLocation, setSelectedLocation] = useState<LocationNode>(() =>
    destinationForBasket(cartItems, currentLocation),
  );
  const market = useMarket();
  const [streetAddress, setStreetAddress] = useState(prefill.address);
  const [landmark, setLandmark] = useState(prefill.landmark);
  // Optional: guests have no account email, and a missing address must never block a sale.
  const [email, setEmail] = useState(prefill.email);
  // The account often loads a moment after the window opens: fill only boxes still empty,
  // never over what the buyer has typed.
  const filledFor = React.useRef(currentUser?.id ?? '');
  React.useEffect(() => {
    if (!currentUser?.id || filledFor.current === currentUser.id) return;
    filledFor.current = currentUser.id;
    const later = prefillFor(currentUser);
    setRecipientName((v) => v || later.name);
    setRawPhone((v) => v || later.phone);
    setStreetAddress((v) => v || later.address);
    setLandmark((v) => v || later.landmark);
    setEmail((v) => v || later.email);
  }, [currentUser]);
  const [emailError, setEmailError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [orderError, setOrderError] = useState('');
  // One key per checkout: a double click, a reconnect or a manual retry replays the
  // same order instead of creating a second one. A fresh key is minted only after an
  // order is confirmed, so retries can never turn into duplicates.
  const [idempotencyKey, setIdempotencyKey] = useState(newOrderKey);
  const inFlightRef = React.useRef(false);
  const [fieldErrors, setFieldErrors] = useState<DeliveryErrors>({});
  // Online payment is offered only where Anbarr Pay is configured on the server.
  const [methods, setMethods] = useState<MobileMoneyProvider[]>(['cash']);
  const [payerPhone, setPayerPhone] = useState('');
  // Anbarr Pay is paid either straight from a mobile-money phone (no Anbarr Pay account) or from a wallet.
  const [anbarrWay, setAnbarrWay] = useState<'phone' | 'wallet'>('phone');
  const [payWithAnbarr, setPayWithAnbarr] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<Order | null>(null);
  const [pendingPayment, setPendingPayment] = useState<OrderPaymentView | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    let live = true;
    api.getPaymentOptions().then((options) => {
      if (live) setMethods(options.methods);
    });
    return () => {
      live = false;
    };
  }, [isOpen]);

  React.useEffect(() => {
    if (currentUser) {
      if (currentUser.name) setRecipientName(currentUser.name);
      if (currentUser.whatsappNumber) setRawPhone(currentUser.whatsappNumber);
      if (currentUser.email) setEmail(currentUser.email);
    }
  }, [currentUser]);

  // Reopening the checkout starts a clean error state, but keeps the in-flight key so
  // the shopper's retry is still the same submission.
  React.useEffect(() => {
    if (!isOpen) return;
    setOrderError('');
    // A payment left half-way stays with its order in the tracker; this is a new basket.
    if (step === 'awaiting_payment') {
      setStep('details');
      setPendingOrder(null);
      setPendingPayment(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // The order goes to the basket's country: the shopper's chosen area when they shop
  // there, otherwise that country's delivery (picked again whenever the checkout opens).
  React.useEffect(() => {
    if (isOpen) setSelectedLocation(destinationForBasket(cartItems, currentLocation));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // The sign-in sheet holds nothing typed, so Escape simply closes it.
  React.useEffect(() => {
    if (!isOpen || currentUser) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, currentUser, onClose]);

  if (!isOpen) return null;

  // Delivery starts with an account. An order that cannot be tied to a signed-in buyer
  // cannot be tracked, confirmed as delivered or refunded afterwards, so the checkout
  // asks for sign-in instead of collecting details it would have to throw away.
  if (!currentUser) {
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/70 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
        <div className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-md w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="checkout-signin-title">
          <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#8df7c1]" />
              <h2 id="checkout-signin-title" className="font-bold text-sm sm:text-base">{t('Sign in to check out')}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close checkout')}
              className="text-white/80 hover:text-white p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 sm:p-6 text-center space-y-3">
            <p className="text-xs sm:text-sm text-[#5B6874] dark:text-slate-400 leading-relaxed">
              {t('ABU ties every order to an account so you can track it, confirm delivery and open a dispute if something goes wrong. Sign in to finish your order — your cart is kept.')}
            </p>
            {onOpenAuth && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="w-full h-10 rounded bg-[#00875A] hover:bg-[#00704A] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                {t('Sign in or create an account')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-full h-9 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-xs font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer hover:bg-[#F4F6F8] dark:hover:bg-[#1E2E3D] transition-colors"
            >
              {t('Keep browsing')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Each country is its own market: the order's country sets the currency, the phone
  // format and whether ABU riders and online payment are available.
  const orderCountry = destinationCountry(selectedLocation.id);
  const orderInfo = countryInfo(orderCountry);
  const abuDelivers = hasAbuDelivery(orderCountry);
  const currency = cartItems.length ? listingCurrency(cartItems[0].product) : market.currency;
  const money = (amount: number) => formatMoney(amount, currency, market.language);
  const offered = abuDelivers ? ONLINE_METHODS.filter((method) => methods.includes(method)) : [];
  const canPayByPhone = offered.includes('orange') || offered.includes('afrimoney');
  const canPayByWallet = offered.includes('anbarr');
  const payingNetwork = mobileMoneyNetwork(payerPhone || rawPhone);
  // A network Anbarr Pay is switched off for counts as unknown.
  const phoneMethod = payingNetwork && offered.includes(payingNetwork) ? payingNetwork : null;
  const way = !canPayByWallet ? 'phone' : !canPayByPhone ? 'wallet' : anbarrWay;
  // What the order is sent with. Null while Anbarr Pay is chosen but the paying number is not usable yet.
  const chosenMethod: MobileMoneyProvider | null = !payWithAnbarr
    ? 'cash'
    : way === 'wallet' ? 'anbarr' : phoneMethod;
  const detected = abuDelivers ? detectCarrier(rawPhone) : { carrier: null } as ReturnType<typeof detectCarrier>;

  const subtotal = cartItems.reduce(
    (sum, item) => sum + item.product.priceSLE * item.quantity,
    0
  );
  const deliveryFee = selectedLocation.deliveryFeeSLE;
  const totalAmount = subtotal + deliveryFee;

  const handlePhoneChange = (val: string) => {
    setRawPhone(val);
    if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
  };

  /** Clears a field's error as soon as the shopper starts fixing it. */
  const clearFieldError = (field: keyof DeliveryErrors) => {
    if (fieldErrors[field]) setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  /** Delivery details are mandatory: a blank form must not reach the payment step. */
  const handleContinueToPayment = () => {
    const errors = validateDeliveryDetails(
      {
        recipientName,
        phone: rawPhone,
        streetAddress,
        landmark,
      },
      orderCountry,
    );
    setFieldErrors(errors);
    if (hasDeliveryErrors(errors)) return;

    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setEmailError(t('Enter a valid email address, or leave it blank for no receipt.'));
      return;
    }
    setEmailError('');
    setStep('payment');
  };

  const handleInitiatePayment = async () => {
    await completeOrder();
  };

  /** Choosing Anbarr Pay pre-fills the paying number with the delivery phone. */
  const chooseAnbarr = (online: boolean) => {
    setPayWithAnbarr(online);
    if (online && !payerPhone) setPayerPhone(rawPhone);
  };

  const completeOrder = async () => {
    // The rendered disabled state can lag a second click by one frame; the ref cannot.
    if (inFlightRef.current) return;
    if (!chosenMethod) {
      setOrderError(t('Enter an Orange Money or Afrimoney number to pay with mobile money.'));
      return;
    }
    inFlightRef.current = true;
    setIsProcessing(true);
    setOrderError('');

    try {
      const backendOrder = await api.createOrder({
        items: cartItems,
        recipientName: recipientName.trim() || 'ABU Customer',
        phone: rawPhone,
        destinationId: selectedLocation.id,
        streetAddress: streetAddress.trim() || orderInfo.mainCity,
        landmark: landmark.trim(),
        email: email.trim() || undefined,
        paymentMethod: abuDelivers ? chosenMethod : 'cash',
        idempotencyKey: idempotencyKey || undefined,
        paymentPhone: chosenMethod === 'cash' || chosenMethod === 'anbarr' ? undefined : (payerPhone || rawPhone),
      });
      setIdempotencyKey(newOrderKey());
      rememberDetails(currentUser?.id, { name: recipientName, phone: rawPhone, address: streetAddress, landmark });
      const { payment, ...placed } = backendOrder;
      if (chosenMethod !== 'cash' && payment && payment.status !== 'paid') {
        // The order is saved; the buyer now approves the payment on their phone, or on
        // Anbarr Pay's page, which brings them back to this order.
        setPendingOrder(placed as Order);
        setPendingPayment(payment);
        setStep('awaiting_payment');
        onOrderPlaced?.(placed as Order);
        if (payment.checkoutUrl) window.location.assign(payment.checkoutUrl);
        return;
      }
      onOrderSuccess(placed as Order);
    } catch (err) {
      // The server already writes shopper-safe messages; only fall back for unknowns.
      setOrderError(
        err instanceof ApiError
          ? err.message
          : t('We could not confirm your order. It was not placed. Please try again.'),
      );
    } finally {
      inFlightRef.current = false;
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/70 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div 
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-2xl w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden max-h-[92svh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#8df7c1]" />
            <div>
              <h2 className="font-bold text-sm sm:text-base">
                {t('ABU Marketplace Secure Checkout')}
              </h2>
              <p className="text-[11px] text-[#cce6fe]">
                {countryLabel(orderCountry)} · {currency} · {[...(offered.length ? ['Anbarr Pay'] : []), paymentMethodLabel('cash')].join(' · ')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label={t('Close checkout')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Responsive Step Indicator */}
        <div className="bg-[#eaf5ff] dark:bg-[#152738] px-3 sm:px-4 py-2 border-b border-[#DCE1E5] dark:border-[#1E2E3D] flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                step === 'details'
                  ? 'bg-[#0B3B60] text-white'
                  : 'bg-[#00875A] text-white'
              }`}
            >
              1
            </span>
            <span className={`text-[11px] sm:text-xs ${step === 'details' ? 'font-bold text-[#0B3B60] dark:text-[#38BDF8]' : 'text-[#5B6874] dark:text-slate-400'}`}>
              <span className="hidden xs:inline">{t('Delivery')}{' '}</span>{t('Details')}
            </span>
          </div>

          <span className="text-[#c1c8cf] dark:text-slate-600">———</span>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                step === 'payment'
                  ? 'bg-[#0B3B60] text-white'
                  : step === 'awaiting_payment'
                  ? 'bg-[#00875A] text-white'
                  : 'bg-white dark:bg-slate-800 text-[#71787f] border border-[#c1c8cf] dark:border-slate-600'
              }`}
            >
              2
            </span>
            <span className={`text-[11px] sm:text-xs ${step === 'payment' ? 'font-bold text-[#0B3B60] dark:text-[#38BDF8]' : 'text-[#5B6874] dark:text-slate-400'}`}>
              {t('Payment')}
            </span>
          </div>

          <span className="text-[#c1c8cf] dark:text-slate-600">———</span>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                step === 'awaiting_payment'
                  ? 'bg-[#0B3B60] text-white'
                  : 'bg-white dark:bg-slate-800 text-[#71787f] border border-[#c1c8cf] dark:border-slate-600'
              }`}
            >
              3
            </span>
            <span className={`text-[11px] sm:text-xs ${step === 'awaiting_payment' ? 'font-bold text-[#0B3B60] dark:text-[#38BDF8]' : 'text-[#5B6874] dark:text-slate-400'}`}>
              {t('Confirm')}
            </span>
          </div>
        </div>

        {/* Modal Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          {orderError && (
            <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {orderError}
            </p>
          )}
          {step === 'details' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-bold text-sm text-[#1A242D] mb-1">
                  {t('Recipient & Contact')}
                </h3>
                <p className="text-xs text-[#5B6874]">
                  {t('We will call this number to confirm arrival. Delivery details are required before payment.')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Full Name */}
                <div>
                  <label className="block text-xs font-bold text-[#1A242D] dark:text-slate-200 mb-1">
                    {t('Recipient Full Name')}
                  </label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={(e) => {
                      setRecipientName(e.target.value);
                      clearFieldError('recipientName');
                    }}
                    placeholder={t('Enter recipient full name')}
                    aria-invalid={Boolean(fieldErrors.recipientName)}
                    aria-describedby={fieldErrors.recipientName ? 'checkout-error-recipientName' : undefined}
                    className={`w-full h-10 px-3 bg-white dark:bg-[#0E1720] border rounded text-sm sm:text-xs text-[#1A242D] dark:text-[#F1F5F9] focus:border-[#0B3B60] dark:focus:border-[#38BDF8] ${fieldErrors.recipientName ? 'border-red-400 dark:border-red-700' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'}`}
                  />
                  {fieldErrors.recipientName && (
                    <p id="checkout-error-recipientName" className="mt-1 text-[11px] font-medium text-red-700 dark:text-red-300">
                      {fieldErrors.recipientName}
                    </p>
                  )}
                </div>

                {/* Phone Input with +232 prefix and live network detection */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#1A242D] dark:text-slate-200">
                      {t('Mobile Phone Number')}
                    </label>
                    {detected.carrier && (
                      <span
                        className="text-[10px] font-bold px-1.5 py-0.2 rounded text-white"
                        style={{ backgroundColor: detected.badgeColor }}
                      >
                        {detected.name} ({detected.ussdCode})
                      </span>
                    )}
                  </div>
                  <div className="flex items-stretch">
                    <span className="h-10 px-2.5 bg-[#eaf5ff] dark:bg-[#152738] border border-r-0 border-[#DCE1E5] dark:border-[#1E2E3D] rounded-l text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] flex items-center shrink-0">
                      +{orderInfo.dialCode}
                    </span>
                    <input
                      type="text"
                      value={rawPhone}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      placeholder={abuDelivers ? t('Enter mobile number') : `e.g. ${orderInfo.phoneExample}`}
                      inputMode="tel"
                      aria-invalid={Boolean(fieldErrors.phone)}
                      aria-describedby={fieldErrors.phone ? 'checkout-error-phone' : undefined}
                      className={`w-full h-10 px-3 bg-white dark:bg-[#0E1720] border rounded-r text-sm sm:text-xs text-[#1A242D] dark:text-[#F1F5F9] focus:border-[#0B3B60] dark:focus:border-[#38BDF8] ${fieldErrors.phone ? 'border-red-400 dark:border-red-700' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'}`}
                    />
                  </div>
                  {fieldErrors.phone && (
                    <p id="checkout-error-phone" className="mt-1 text-[11px] font-medium text-red-700 dark:text-red-300">
                      {fieldErrors.phone}
                    </p>
                  )}
                </div>
              </div>

              {/* Optional receipt email: blank is fine, a typo gets corrected here */}
              <div>
                <label className="block text-xs font-bold text-[#1A242D] dark:text-slate-200 mb-1">
                  {t('Email for receipt')}{' '}<span className="font-medium text-[#5B6874] dark:text-slate-400">{t('(optional)')}</span>
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError('');
                  }}
                  placeholder="you@example.com"
                  autoComplete="email"
                  inputMode="email"
                  aria-invalid={Boolean(emailError)}
                  aria-describedby={emailError ? 'checkout-error-email' : undefined}
                  className={`w-full h-10 px-3 bg-white dark:bg-[#0E1720] border rounded text-sm sm:text-xs text-[#1A242D] dark:text-[#F1F5F9] focus:border-[#0B3B60] dark:focus:border-[#38BDF8] ${
                    emailError ? 'border-red-400 dark:border-red-700' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'
                  }`}
                />
                {emailError ? (
                  <p id="checkout-error-email" className="mt-1 text-[11px] font-medium text-red-700 dark:text-red-300">
                    {emailError}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-[#5B6874] dark:text-slate-400">
                    {t('We will email your tracking number. No email? Your receipt is still on screen.')}
                  </p>
                )}
              </div>

              {/* Outside Sierra Leone the seller delivers inside their own country */}
              {!abuDelivers && (
                <div className="rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-[#f5faff] dark:bg-[#0E1720] p-3 text-xs text-[#33414D] dark:text-slate-300">
                  <p className="font-bold text-[#1A242D] dark:text-slate-100 mb-0.5">
                    {orderInfo.flag}{' '}{t('Delivered by the seller in {country}', { country: countryLabel(orderCountry) })}
                  </p>
                  <p>
                    {t('You pay on delivery, after you have seen the item. The seller contacts you to agree the delivery time and cost.')}
                  </p>
                </div>
              )}

              {/* Delivery Destination Hub */}
              {abuDelivers && (
              <div>
                <label className="block text-xs font-bold text-[#1A242D] dark:text-slate-200 mb-1">
                  {t('Destination Province & City')}
                </label>
                <select
                  value={selectedLocation.id}
                  onChange={(e) => {
                    const found = SIERRA_LEONE_LOCATIONS.find(
                      (l) => l.id === e.target.value
                    );
                    if (found) setSelectedLocation(found);
                  }}
                  className="w-full h-10 px-3 bg-white dark:bg-[#0E1720] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded text-sm sm:text-xs font-medium text-[#1A242D] dark:text-[#F1F5F9] focus:border-[#0B3B60] dark:focus:border-[#38BDF8] cursor-pointer"
                >
                  {SIERRA_LEONE_LOCATIONS.map((loc) => (
                    <option key={loc.id} value={loc.id} className="bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-slate-100">
                      {loc.name} ({loc.province}) — {t(loc.transitTime)} — {formatMoney(loc.deliveryFeeSLE, 'SLE')}
                    </option>
                  ))}
                </select>
              </div>
              )}

              {/* Street Address & Landmark */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1A242D] dark:text-slate-200 mb-1">
                    {t('Street / Quarter / Address')}
                  </label>
                  <input
                    type="text"
                    value={streetAddress}
                    onChange={(e) => {
                      setStreetAddress(e.target.value);
                      clearFieldError('streetAddress');
                    }}
                    placeholder={t('e.g. 24 Campbell Street, Brookfields')}
                    aria-invalid={Boolean(fieldErrors.streetAddress)}
                    aria-describedby={fieldErrors.streetAddress ? 'checkout-error-streetAddress' : undefined}
                    className={`w-full h-10 px-3 bg-white dark:bg-[#0E1720] border rounded text-sm sm:text-xs text-[#1A242D] dark:text-[#F1F5F9] focus:border-[#0B3B60] dark:focus:border-[#38BDF8] ${fieldErrors.streetAddress ? 'border-red-400 dark:border-red-700' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'}`}
                  />
                  {fieldErrors.streetAddress && (
                    <p id="checkout-error-streetAddress" className="mt-1 text-[11px] font-medium text-red-700 dark:text-red-300">
                      {fieldErrors.streetAddress}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A242D] dark:text-slate-200 mb-1">
                    {t('Prominent Landmark (for driver)')}
                  </label>
                  <input
                    type="text"
                    value={landmark}
                    onChange={(e) => {
                      setLandmark(e.target.value);
                      clearFieldError('landmark');
                    }}
                    placeholder={t('Near Youyi Building / Total Station')}
                    aria-invalid={Boolean(fieldErrors.landmark)}
                    aria-describedby={fieldErrors.landmark ? 'checkout-error-landmark' : undefined}
                    className={`w-full h-10 px-3 bg-white dark:bg-[#0E1720] border rounded text-sm sm:text-xs text-[#1A242D] dark:text-[#F1F5F9] focus:border-[#0B3B60] dark:focus:border-[#38BDF8] ${fieldErrors.landmark ? 'border-red-400 dark:border-red-700' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'}`}
                  />
                  {fieldErrors.landmark && (
                    <p id="checkout-error-landmark" className="mt-1 text-[11px] font-medium text-red-700 dark:text-red-300">
                      {fieldErrors.landmark}
                    </p>
                  )}
                </div>
              </div>

              {/* Order Items Preview */}
              <div className="bg-[#fafbfc] dark:bg-[#0E1720] p-3 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-xs">
                <div className="font-bold text-[#1A242D] dark:text-slate-200 mb-2 flex items-center justify-between">
                  <span>{t('Cart Items (')}{cartItems.length}):</span>
                  <span className="text-[#0B3B60] dark:text-[#38BDF8]">
                    {t('Subtotal:')}{' '}{money(subtotal)}
                  </span>
                </div>
                <div className="space-y-1 text-[#5B6874] dark:text-slate-400 max-h-24 overflow-y-auto">
                  {cartItems.map(({ product, quantity, variant }) => (
                    <div key={`${product.id}-${variant ?? ''}`} className="flex justify-between items-center text-[11px]">
                      <span className="truncate max-w-[240px] sm:max-w-[280px]">
                        {quantity}x {product.title}{variant ? ` (${variant})` : ''}
                      </span>
                      <span className="tabular-nums font-semibold text-[#1A242D] dark:text-slate-200">
                        {money(product.priceSLE * quantity)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Continue Button */}
              <button
                onClick={handleContinueToPayment}
                className="w-full h-11 bg-[#0B3B60] hover:bg-[#002541] dark:bg-sky-600 dark:hover:bg-sky-700 text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
              >
                <span>{t('Continue to Payment Method')}</span>
                <span>{t('(Total:')}{' '}{money(totalAmount)})</span>
              </button>
            </div>
          )}

          {step === 'payment' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-sm text-[#1A242D] mb-0.5">
                    {t('Select Payment Method')}
                  </h3>
                  <p className="text-xs text-[#5B6874]">
                    {!abuDelivers
                      ? t('Pay the seller when your order arrives. Mobile money works in Sierra Leone only for now.')
                      : offered.length
                      ? t('Pay now, or pay the rider in cash when your order arrives.')
                      : t('Pay the rider in cash when your order arrives.')}
                  </p>
                </div>
                <button
                  onClick={() => setStep('details')}
                  className="text-xs text-[#0B3B60] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {t('Edit Address')}
                </button>
              </div>

              {/* Payment Methods */}
              <div className="space-y-2.5">
                {/* 1. Cash on Delivery (Active) */}
                <label
                  onClick={() => chooseAnbarr(false)}
                  className={`p-3 rounded border flex items-center justify-between cursor-pointer transition-colors ${
                    !payWithAnbarr
                      ? 'border-[#00875A] bg-[#f2f9f5] dark:bg-emerald-950/30 shadow-xs'
                      : 'border-[#DCE1E5] dark:border-[#1E2E3D] hover:border-gray-400 bg-white dark:bg-[#0E1720]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded bg-[#00875A] text-white flex items-center justify-center font-extrabold text-xs shrink-0 shadow-xs">
                      COD
                    </div>
                    <div>
                      <div className="font-bold text-xs sm:text-sm text-[#1A242D] dark:text-slate-100 flex items-center gap-2">
                        <span>{t('Pay on Delivery / Pickup')}</span>
                        <span className="text-[10px] bg-[#00875A] text-white font-bold px-1.5 py-0.2 rounded">
                          {t('Active')}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#5B6874] dark:text-slate-400">
                        {t('Inspect goods in person upon arrival before paying physical cash')}
                      </div>
                    </div>
                  </div>
                  <div className={`ml-3 shrink-0 w-5 h-5 rounded-full border flex items-center justify-center ${
                    !payWithAnbarr
                      ? 'border-[#00875A] bg-[#00875A] text-white'
                      : 'border-[#c1c8cf] dark:border-slate-600'
                  }`}>
                    {!payWithAnbarr && <Check className="w-3.5 h-3.5" />}
                  </div>
                </label>

                {/* 2. Online payment through Anbarr Pay: Sierra Leone only */}
                {offered.length > 0 && (() => {
                  const brand = ONLINE_PAYMENTS.anbarr;
                  return (
                    <button
                      type="button"
                      onClick={() => chooseAnbarr(true)}
                      aria-pressed={payWithAnbarr}
                      className={`w-full text-left p-3 rounded border flex items-center justify-between transition-colors cursor-pointer bg-white dark:bg-[#0E1720] ${
                        payWithAnbarr ? 'shadow-xs' : 'border-[#DCE1E5] dark:border-[#1E2E3D] hover:border-gray-400'
                      }`}
                      style={payWithAnbarr ? { borderColor: brand.color } : undefined}
                    >
                      <div className="flex items-center gap-3">
                        <PaymentMark method="anbarr" />
                        <div>
                          <div className="font-bold text-xs sm:text-sm text-[#1A242D] dark:text-slate-100">{brand.name}</div>
                          <div className="text-[11px] text-[#5B6874] dark:text-slate-400">
                            {canPayByPhone
                              ? t('Pay now with Orange Money or Afrimoney. No Anbarr Pay account needed.')
                              : t('Pay from your Anbarr Pay wallet with your PIN')}
                          </div>
                        </div>
                      </div>
                      <div
                        className={`ml-3 shrink-0 w-5 h-5 rounded-full border flex items-center justify-center ${payWithAnbarr ? 'text-white' : 'border-[#c1c8cf] dark:border-slate-600'}`}
                        style={payWithAnbarr ? { backgroundColor: brand.color, borderColor: brand.color } : undefined}
                      >
                        {payWithAnbarr && <Check className="w-3.5 h-3.5" />}
                      </div>
                    </button>
                  );
                })()}

                {payWithAnbarr && canPayByPhone && canPayByWallet && (
                  <div role="radiogroup" aria-label={t('How to pay with Anbarr Pay')} className="grid grid-cols-2 gap-2">
                    {([
                      ['phone', t('Mobile money'), t('Orange Money or Afrimoney')],
                      ['wallet', t('Anbarr Pay wallet'), t('Approve in your Anbarr Pay app with your PIN')],
                    ] as const).map(([value, title, hint]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={way === value}
                        onClick={() => setAnbarrWay(value)}
                        className={`p-2.5 rounded border text-left cursor-pointer transition-colors ${
                          way === value
                            ? 'border-[#0E6E6B] bg-[#eef7f6] dark:bg-[#0E6E6B]/15'
                            : 'border-[#DCE1E5] dark:border-[#1E2E3D] hover:border-gray-400 bg-white dark:bg-[#0E1720]'
                        }`}
                      >
                        <div className="text-xs font-bold text-[#1A242D] dark:text-slate-100">{title}</div>
                        <div className="text-[11px] text-[#5B6874] dark:text-slate-400">{hint}</div>
                      </button>
                    ))}
                  </div>
                )}

                {payWithAnbarr && way === 'wallet' && (
                  <p className="text-[11px] text-[#5B6874] dark:text-slate-400">
                    {t('Anbarr Pay opens next. Type your phone number and approve the total in your Anbarr Pay app, or sign in there. DealGuard holds the money: the seller is paid only after you receive your order.')}
                  </p>
                )}

                {payWithAnbarr && way === 'phone' && (
                  <div className="space-y-1">
                    <label htmlFor="payer-phone" className="block text-xs font-bold text-[#1A242D] dark:text-slate-200">
                      {t('Mobile-money number that will pay')}
                    </label>
                    <input
                      id="payer-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={payerPhone}
                      onChange={(e) => setPayerPhone(e.target.value)}
                      placeholder="076 123 456"
                      aria-describedby="payer-network"
                      className="w-full h-10 px-3 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] text-sm"
                    />
                    <p id="payer-network" className="text-[11px] text-[#5B6874] dark:text-slate-400">
                      {phoneMethod
                        ? t('{0} number. You will approve the payment on this phone. The seller starts preparing your order once it is paid.', { '0': ONLINE_PAYMENTS[phoneMethod].name })
                        : t('Enter an Orange Money or Afrimoney number to pay with mobile money.')}
                    </p>
                  </div>
                )}
              </div>

              {/* Order Financial Breakdown */}
              <div className="bg-[#f5faff] dark:bg-[#0E1720] p-3 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] space-y-1.5 text-xs">
                <div className="flex justify-between text-[#5B6874] dark:text-slate-400">
                  <span>{t('Items Subtotal:')}</span>
                  <span className="font-bold text-[#1A242D] dark:text-slate-100 tabular-nums">
                    {money(subtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-[#5B6874] dark:text-slate-400">
                  <span>{abuDelivers ? t('Fulfillment to {name}:', { name: selectedLocation.name }) : t('Delivery in {0}:', { '0': countryLabel(orderCountry) })}</span>
                  <span className="font-bold text-[#1A242D] dark:text-slate-100 tabular-nums">
                    {abuDelivers ? money(deliveryFee) : t('Agreed with the seller')}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-extrabold text-[#0B3B60] dark:text-[#38BDF8] pt-1.5 border-t border-[#DCE1E5] dark:border-[#1E2E3D]">
                  <span>{t('Total Due (')}{currency}):</span>
                  <span className="text-base tabular-nums">
                    {money(totalAmount)}
                  </span>
                </div>
              </div>

              {/* Authorize Trigger Button */}
              <button
                disabled={isProcessing || !chosenMethod}
                onClick={handleInitiatePayment}
                className="w-full h-11 bg-[#D84315] hover:bg-[#b12d00] disabled:opacity-60 text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer disabled:cursor-wait"
              >
                <Zap className="w-4 h-4" />
                <span>
                  {isProcessing
                    ? t('Placing Order...')
                    : !payWithAnbarr
                    ? t('Confirm Order with Pay on Delivery')
                    : t('Pay {0} with {1}', { '0': money(totalAmount), '1': chosenMethod ? paymentMethodLabel(chosenMethod) : 'Anbarr Pay' })}
                </span>
              </button>
            </div>
          )}

          {step === 'awaiting_payment' && pendingOrder && (
            <OnlinePayment
              order={pendingOrder}
              initialPayment={pendingPayment}
              payerPhone={payerPhone || rawPhone}
              onDone={(settled) => {
                setPendingOrder(null);
                setPendingPayment(null);
                onOrderSuccess(settled);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
