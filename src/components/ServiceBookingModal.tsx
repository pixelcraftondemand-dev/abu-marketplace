import React, { useState, useEffect, useCallback, useId, useRef } from 'react';
import { prefillFor, rememberDetails } from '../lib/savedDetails';
import { X, Wrench, Zap, Phone, AlertCircle, CheckCircle2, MessageCircle } from 'lucide-react';
import { BlueCollarService, UserProfile } from '../types';
import { detectCarrier } from '../data/mockData';
import { api, ApiError } from '../services/api';
import { HOME_COUNTRY, countryInfo, formatMoney, listingCountry, listingCurrency, nationalPhoneDigits } from '../lib/westAfrica';
import { hasErrors, internationalPhone, validateBooking, type BookingErrors } from '../lib/serviceForms';
import { ONLINE_PAYMENTS } from '../lib/paymentMethods';
import { t } from '../lib/i18n';
import { StarSummary } from './ServiceReviews';

interface ServiceBookingModalProps {
  service: BlueCollarService | null;
  onClose: () => void;
  onBookingSuccess: (msg: string) => void;
  currentUser?: UserProfile | null;
  /** Opens the sign-in dialog when a signed-out visitor tries to book. */
  onOpenAuth?: () => void;
  /** Opens this person's bookings, at the one they just made. */
  onOpenBookings?: (bookingId: string) => void;
}

type SendFailure = { message: string; callArtisan: boolean; signInAgain: boolean };

const FIELD =
  'w-full h-10 px-3 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#71787e] border rounded text-sm sm:text-xs focus:border-[#0B3B60] dark:focus:border-[#38BDF8]';
const fieldBorder = (bad?: string) =>
  bad ? 'border-[#C62828] dark:border-[#F87171]' : 'border-[#DCE1E5] dark:border-[#1E2E3D]';

/** Why a booking did not go through, in words the customer can act on. */
function failureFrom(err: unknown): SendFailure {
  const status = err instanceof ApiError ? err.status : 0;
  if (status === 401) {
    return { message: t('Your sign-in has run out. Sign in again, then send your request.'), callArtisan: false, signInAgain: true };
  }
  if (status === 404) {
    return { message: t('This artisan is no longer listed. Choose another artisan.'), callArtisan: false, signInAgain: false };
  }
  if (status === 503) {
    return { message: t('We could not pass your request to this artisan just now. Call them directly, or try again later.'), callArtisan: true, signInAgain: false };
  }
  if (status === 429) {
    return { message: t('You have sent several requests in a short time. Wait a few minutes, then try again.'), callArtisan: true, signInAgain: false };
  }
  if (err instanceof ApiError && (status === 400 || status === 409)) {
    return { message: err.message, callArtisan: false, signInAgain: false };
  }
  return { message: t('We could not send your request. Check your connection and try again.'), callArtisan: true, signInAgain: false };
}

/** A phone number written the way people say it: +232 76 123 456. */
function spokenPhone(raw: string, dialCode: string, country = HOME_COUNTRY): string {
  const digits = nationalPhoneDigits(raw, country);
  const grouped = digits.length === 8 ? `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}` : digits;
  return `+${dialCode} ${grouped}`;
}

export const ServiceBookingModal: React.FC<ServiceBookingModalProps> = ({
  service,
  onClose,
  onBookingSuccess,
  currentUser,
  onOpenAuth,
  onOpenBookings,
}) => {
  // Start completely empty: everything here is the customer's own declaration for this job.
  const [customerName, setCustomerName] = useState('');
  const [rawPhone, setRawPhone] = useState('');
  const [location, setLocation] = useState('');
  const [preferredTime, setPreferredTime] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [errors, setErrors] = useState<BookingErrors>({});
  const [failure, setFailure] = useState<SendFailure | null>(null);
  const [payOnline, setPayOnline] = useState(false);
  const [onlineOffered, setOnlineOffered] = useState(false);
  /** The booking's own number once the artisan has it ('' when the shop runs without a database). */
  const [sent, setSent] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const ids = useId();
  const id = (name: string) => `${ids}-${name}`;

  // Each artisan opens a fresh form. A signed-in customer starts with their own name, phone
  // and address from last time (or their account), stored per account so nobody else's
  // details appear on a shared phone; every box can still be changed.
  const userId = currentUser?.id;
  const userRef = useRef(currentUser);
  userRef.current = currentUser;
  const resetForm = useCallback(() => {
    const start = prefillFor(userRef.current);
    setCustomerName(start.name);
    setRawPhone(start.phone);
    setLocation(start.address);
    setPreferredTime('');
    setIssueDescription('');
    setErrors({});
    setFailure(null);
    setPayOnline(false);
    setSent(null);
    setIsSubmitting(false);
  }, []);

  const inLeones = service ? listingCurrency(service) === 'SLE' : false;
  useEffect(() => {
    if (!inLeones) return setOnlineOffered(false);
    let live = true;
    void api.getPaymentOptions().then(({ methods }) => {
      if (live) setOnlineOffered(methods.includes('anbarr'));
    });
    return () => {
      live = false;
    };
  }, [inLeones]);

  // Reset only when the service being booked changes (or the modal closes). Depending on
  // currentUser here would wipe what the customer is typing when the profile API resolves.
  useEffect(() => {
    resetForm();
  }, [service, resetForm]);

  // The account can arrive after the window opens: fill only boxes that are still empty.
  useEffect(() => {
    if (!userId) return;
    const later = prefillFor(userRef.current);
    setCustomerName((v) => v || later.name);
    setRawPhone((v) => v || later.phone);
    setLocation((v) => v || later.address);
  }, [userId]);

  // While a request is on its way the window stays put, so the answer is never lost.
  const close = useCallback(() => {
    if (!isSubmitting) onClose();
  }, [isSubmitting, onClose]);

  const closeRef = useRef(close);
  closeRef.current = close;

  // Runs once per opened artisan, so sending a request never moves the focus.
  useEffect(() => {
    if (!service) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    // Screen readers start at the window, not at the page behind it.
    dialogRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      // Back to the button that opened it, so keyboard users keep their place.
      if (opener?.isConnected) opener.focus();
    };
  }, [service]);

  if (!service) return null;

  const backdrop =
    'fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200';

  // Hiring an artisan means sharing a phone number, a home address and a callout fee, so
  // it needs an account on both sides of the booking.
  if (!currentUser) {
    return (
      <div className={backdrop} onClick={close}>
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={id('signin-title')}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-md w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden"
        >
          <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wrench className="w-5 h-5 text-[#8df7c1]" aria-hidden="true" />
              <h2 id={id('signin-title')} className="font-bold text-sm sm:text-base">{t('Sign in to book')}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close booking')}
              className="w-9 h-9 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 sm:p-6 text-center space-y-3">
            <p className="text-xs sm:text-sm text-[#5B6773] dark:text-slate-400 leading-relaxed">
              {t('Your booking goes to the artisan with your name and number, so sign in first. It takes a minute.')}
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
              className="w-full h-10 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-xs font-semibold text-[#1A242D] dark:text-slate-200 cursor-pointer hover:bg-[#F4F6F8] dark:hover:bg-[#1E2E3D] transition-colors"
            >
              {t('Keep browsing')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const country = listingCountry(service);
  const dialCode = countryInfo(country).dialCode;
  const fee = formatMoney(service.calloutFeeSLE, listingCurrency(service));
  // The carrier badge only knows Sierra Leone's networks.
  const detected = country === HOME_COUNTRY ? detectCarrier(rawPhone) : { carrier: null, name: '', badgeColor: '' };
  const artisanTel = internationalPhone(service.phone, country) || service.phone;
  const artisanWhatsApp = internationalPhone(service.whatsapp || service.phone, country).replace('+', '');
  const whatsappText = encodeURIComponent(
    t('Hello {name}, I just booked you on ABU Marketplace for: {job}. My location: {place}.', {
      name: service.providerName,
      job: issueDescription.trim() || t(service.tradeCategory),
      place: location.trim(),
    }),
  );
  const finish = () => {
    onBookingSuccess(t('Request sent to {name}', { name: service.providerName }));
    onClose();
  };

  // A field's message clears as soon as the customer fixes it, not on the next submit.
  const edit = (field: keyof BookingErrors, setter: (v: string) => void) => (value: string) => {
    setter(value);
    setFailure(null);
    if (errors[field]) {
      const next = { ...errors };
      delete next[field];
      setErrors(next);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const details = { customerName, customerPhone: rawPhone, location };
    const found = validateBooking(details, country);
    setErrors(found);
    setFailure(null);
    if (hasErrors(found)) {
      const first = (['customerName', 'customerPhone', 'location'] as const).find((f) => found[f]);
      if (first) document.getElementById(id(first))?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const booked = await api.bookService({
        serviceId: service.id,
        customerName: customerName.trim(),
        customerPhone: nationalPhoneDigits(rawPhone, country),
        location: location.trim(),
        preferredTime,
        issueDescription: issueDescription.trim(),
        paymentMethod: payOnline && onlineOffered ? 'anbarr' : 'cash',
      });
      setIsSubmitting(false);
      rememberDetails(currentUser?.id, { name: customerName, phone: rawPhone, address: location });
      // The sent screen confirms it in place, with ways to reach the artisan straight away;
      // the shop's notice follows once it is closed, so it never covers those buttons.
      setSent(booked.bookingId ?? '');
    } catch (err) {
      // The form stays open with everything the customer typed, and says what went wrong.
      setIsSubmitting(false);
      setFailure(failureFrom(err));
    }
  };

  const errorText = (field: keyof BookingErrors) =>
    errors[field] ? (
      <p id={id(`${field}-error`)} className="mt-1 flex items-start gap-1 text-[11px] font-semibold text-[#C62828] dark:text-[#F87171]">
        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
        <span>{errors[field]}</span>
      </p>
    ) : null;
  const invalid = (field: keyof BookingErrors) =>
    errors[field] ? { 'aria-invalid': true as const, 'aria-describedby': id(`${field}-error`) } : {};

  return (
    <div className={backdrop} onClick={close}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id('title')}
        tabIndex={-1}
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-lg w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden max-h-[92svh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Wrench className="w-5 h-5 text-[#8df7c1] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id={id('title')} className="font-bold text-sm sm:text-base">
                {t('Book Trade Technician Consultation')}
              </h2>
              <p className="text-[11px] text-[#cce6fe] truncate">{t(service.tradeCategory)}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={isSubmitting}
            className="w-9 h-9 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            aria-label={t('Close booking modal')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Technician Summary Card */}
        <div className="p-3 bg-[#eaf5ff] dark:bg-[#152738] border-b border-[#DCE1E5] dark:border-[#1E2E3D] flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="min-w-0">
            <div className="font-bold text-[#002541] dark:text-[#F1F5F9] truncate">{service.providerName}</div>
            <div className="text-[11px] text-[#41474d] dark:text-slate-400 flex items-center gap-1 flex-wrap">
              <span>{service.locationHub}</span>
              <span aria-hidden="true">·</span>
              <StarSummary rating={service.rating} count={service.reviewCount ?? 0} />
            </div>
            {service.certification && (
              <div className="text-[11px] text-[#41474d] dark:text-slate-400 truncate">{service.certification}</div>
            )}
          </div>

          <div className="text-right shrink-0">
            <span className="text-[10px] text-[#5B6773] dark:text-slate-400 uppercase block">{t('Consultation Fee')}</span>
            <span className="font-extrabold text-[#0B3B60] dark:text-[#38BDF8] text-sm tabular-nums">{fee}</span>
          </div>
        </div>

        {sent !== null ? (
          <div role="status" className="p-5 sm:p-6 space-y-4 text-center overflow-y-auto">
            <CheckCircle2 className="w-12 h-12 mx-auto text-[#00875A]" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-[#0B3B60] dark:text-slate-100">
                {t('Request sent to {name}', { name: service.providerName })}
              </h3>
              <p className="text-xs leading-relaxed text-[#5B6773] dark:text-slate-400">
                {t('They may call you on {phone}. We will tell you when they accept, with the price of the job.', {
                  phone: spokenPhone(rawPhone, dialCode, country),
                })}
              </p>
            </div>
            {artisanTel && (
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`tel:${artisanTel}`}
                  className="h-11 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-[#0B3B60] dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-[#F4F6F8] dark:hover:bg-[#1E2E3D]"
                >
                  <Phone className="w-4 h-4" aria-hidden="true" />
                  {t('Call now')}
                </a>
                {artisanWhatsApp && (
                  <a
                    href={`https://wa.me/${artisanWhatsApp}?text=${whatsappText}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-11 rounded bg-[#1F8F4E] hover:bg-[#187540] text-white font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" aria-hidden="true" />
                    {t('WhatsApp')}
                  </a>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={finish}
              className="w-full h-11 rounded bg-[#0B3B60] hover:bg-[#002541] text-white text-xs font-bold cursor-pointer"
            >
              {t('Done')}
            </button>
            {sent && onOpenBookings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBookings(sent);
                }}
                className="w-full h-9 text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] hover:underline cursor-pointer"
              >
                {t('See my bookings')}
              </button>
            )}
          </div>
        ) : (
        /* Form Body: scrolls on short screens so the button is never cut off. */
        <form onSubmit={handleSubmit} noValidate className="p-4 sm:p-5 space-y-3.5 text-xs overflow-y-auto overscroll-contain min-h-0 flex-1">
          <div>
            <label htmlFor={id('customerName')} className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Your Full Name *')}
            </label>
            <input
              id={id('customerName')}
              type="text"
              required
              value={customerName}
              onChange={(e) => edit('customerName', setCustomerName)(e.target.value)}
              placeholder={t('Enter your full name')}
              autoComplete="name"
              maxLength={120}
              {...invalid('customerName')}
              className={`${FIELD} ${fieldBorder(errors.customerName)}`}
            />
            {errorText('customerName')}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor={id('customerPhone')} className="font-bold text-[#1A242D] dark:text-slate-100">
                {t('Your mobile number *')}
              </label>
              {detected.carrier && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded text-white" style={{ backgroundColor: detected.badgeColor }}>
                  {detected.name}
                </span>
              )}
            </div>
            <div className="flex items-stretch">
              <span className={`h-10 px-2 bg-[#eaf5ff] dark:bg-[#15222E] border border-r-0 ${fieldBorder(errors.customerPhone)} rounded-l text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] flex items-center tabular-nums`}>
                +{dialCode}
              </span>
              <input
                id={id('customerPhone')}
                type="tel"
                inputMode="tel"
                required
                value={rawPhone}
                onChange={(e) => edit('customerPhone', setRawPhone)(e.target.value)}
                placeholder={countryInfo(country).phoneExample}
                autoComplete="tel-national"
                maxLength={20}
                {...invalid('customerPhone')}
                className={`${FIELD} ${fieldBorder(errors.customerPhone)} rounded-l-none`}
              />
            </div>
            {errorText('customerPhone') ?? (
              <p className="mt-1 text-[10px] text-[#5B6773] dark:text-slate-400">{t('The artisan calls this number to agree a time.')}</p>
            )}
          </div>

          <div>
            <label htmlFor={id('location')} className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Job Location / Street & Landmark *')}
            </label>
            <input
              id={id('location')}
              type="text"
              required
              value={location}
              onChange={(e) => edit('location', setLocation)(e.target.value)}
              placeholder={t('e.g. 15 Main Motor Road, Congo Cross near Shell')}
              autoComplete="street-address"
              maxLength={160}
              {...invalid('location')}
              className={`${FIELD} ${fieldBorder(errors.location)}`}
            />
            {errorText('location')}
          </div>

          <div>
            <label htmlFor={id('preferredTime')} className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Preferred Arrival Window')}
            </label>
            <select
              id={id('preferredTime')}
              value={preferredTime}
              onChange={(e) => setPreferredTime(e.target.value)}
              autoComplete="off"
              className={`${FIELD} ${fieldBorder()} px-2`}
            >
              <option value="">{t('Select a time window')}</option>
              <option value="Today (Within 2–3 hours)">{t('Immediate (2–3 hours)')}</option>
              <option value="Today Afternoon (2:00 PM – 5:00 PM)">{t('Today Afternoon')}</option>
              <option value="Tomorrow Morning (9:00 AM – 12:00 PM)">{t('Tomorrow Morning')}</option>
              <option value="Weekend Appointment">{t('Weekend Appointment')}</option>
            </select>
          </div>

          <div>
            <label htmlFor={id('issue')} className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Describe Fault or Installation Needed')}
            </label>
            <textarea
              id={id('issue')}
              rows={3}
              value={issueDescription}
              onChange={(e) => setIssueDescription(e.target.value)}
              placeholder={t('e.g. AC blowing warm air, need 5kVA inverter wiring, water pump leaking...')}
              autoComplete="off"
              maxLength={1000}
              className={`${FIELD} ${fieldBorder()} h-auto py-2`}
            />
          </div>

          <fieldset className="space-y-1.5">
            <legend className="mb-1 font-bold text-[#1A242D] dark:text-slate-100">{t('How will you pay?')}</legend>
            {onlineOffered && (
              <div className="grid grid-cols-2 gap-2">
                {[false, true].map((online) => (
                  <label
                    key={String(online)}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded border px-3 font-bold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#0B3B60] ${
                      payOnline === online
                        ? 'border-[#00875A] bg-[#effdf5] text-[#1A242D] dark:bg-emerald-950/40 dark:text-slate-100'
                        : 'border-[#DCE1E5] text-[#5B6773] dark:border-[#1E2E3D] dark:text-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name={id('payment')}
                      checked={payOnline === online}
                      onChange={() => setPayOnline(online)}
                      className="h-4 w-4 accent-[#00875A]"
                    />
                    {online ? ONLINE_PAYMENTS.anbarr.name : t('Cash')}
                  </label>
                ))}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-[#5B6773] dark:text-slate-400">
              {payOnline && onlineOffered
                ? t('Nothing to pay now. You pay when they accept, and DealGuard holds the money until the job is done.')
                : t('Nothing to pay now. You pay the artisan in cash when the job is done.')}
            </p>
          </fieldset>

          {failure && (
            <div role="alert" className="p-3 rounded border border-[#F5C2C0] dark:border-[#7F1D1D] bg-[#FDECEA] dark:bg-[#3B1414] text-[11px] text-[#8A1C1C] dark:text-[#FCA5A5] space-y-2">
              <p className="flex items-start gap-1.5 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{failure.message}</span>
              </p>
              {failure.callArtisan && artisanTel && (
                <a
                  href={`tel:${artisanTel}`}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded bg-white dark:bg-[#111D27] border border-[#F5C2C0] dark:border-[#7F1D1D] font-bold text-[#0B3B60] dark:text-[#38BDF8]"
                >
                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('Call {name}', { name: service.providerName })}
                </a>
              )}
              {failure.signInAgain && onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center h-9 px-3 rounded bg-[#00875A] hover:bg-[#00704A] text-white font-bold cursor-pointer"
                >
                  {t('Sign in again')}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="w-full h-11 bg-[#0B3B60] hover:bg-[#002541] disabled:opacity-60 disabled:cursor-wait text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
          >
            <Zap className="w-4 h-4 text-[#8df7c1]" aria-hidden="true" />
            <span>{isSubmitting ? t('Sending your request…') : t('Send booking request')}</span>
          </button>
        </form>
        )}
      </div>
    </div>
  );
};
