import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Wrench,
  ShieldCheck,
  CheckCircle2,
  Zap,
  Phone,
  MessageCircle,
  AlertCircle,
} from 'lucide-react';
import { BlueCollarService, UserProfile } from '../types';
import { detectCarrier } from '../data/mockData';
import { api } from '../services/api';
import { formatMoney, isValidMobileNumber, listingCurrency } from '../lib/westAfrica';
import { normalizeSierraLeonePhone } from '../lib/checkoutValidation';
import { t } from '../lib/i18n';

interface ServiceBookingModalProps {
  service: BlueCollarService | null;
  onClose: () => void;
  onBookingSuccess: (msg: string) => void;
  currentUser?: UserProfile | null;
  /** Opens the sign-in dialog when a signed-out visitor tries to book. */
  onOpenAuth?: () => void;
}

export const ServiceBookingModal: React.FC<ServiceBookingModalProps> = ({
  service,
  onClose,
  onBookingSuccess,
  currentUser,
  onOpenAuth,
}) => {
  // Start completely empty: everything here is the customer's own declaration for this job.
  const [customerName, setCustomerName] = useState('');
  const [rawPhone, setRawPhone] = useState('');
  const [location, setLocation] = useState('');
  const [preferredTime, setPreferredTime] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; phone?: string; location?: string }>({});
  const [submitError, setSubmitError] = useState('');
  // Once the artisan has the request, the modal shows how to reach them instead of closing.
  const [sent, setSent] = useState(false);

  // Reset form state when the modal opens and when it closes. The booking is the
  // customer's own declaration, so nothing is prefilled: a cached profile name or phone
  // from another session must never appear in these fields.
  const resetForm = useCallback(() => {
    setCustomerName('');
    setRawPhone('');
    setLocation('');
    setPreferredTime('');
    setIssueDescription('');
    setIsSubmitting(false);
    setErrors({});
    setSubmitError('');
    setSent(false);
  }, []);

  // Reset only when the service being booked changes (or the modal closes). Depending on
  // currentUser here would wipe what the customer is typing when the profile API resolves.
  useEffect(() => {
    resetForm();
  }, [service, resetForm]);

  // Escape closes the booking, like every other dialog in the shop.
  useEffect(() => {
    if (!service) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [service, onClose]);

  if (!service) return null;

  // Hiring an artisan means sharing a phone number, a home address and a callout fee, so
  // it needs an account on both sides of the booking.
  if (!currentUser) {
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
        <div className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-md w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden">
          <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wrench className="w-5 h-5 text-[#8df7c1]" />
              <h2 className="font-bold text-sm sm:text-base">{t('Sign in to book')}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close booking')}
              className="text-white/80 hover:text-white p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 sm:p-6 text-center space-y-3">
            <p className="text-xs sm:text-sm text-[#5B6773] dark:text-slate-400 leading-relaxed">
              {t('Bookings are tied to your account so you and the artisan can see the agreed callout, reschedule, and confirm the job was completed.')}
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

  const detected = detectCarrier(rawPhone);

  const localPhone = normalizeSierraLeonePhone(rawPhone);
  const artisanPhone = normalizeSierraLeonePhone(service.whatsapp || service.phone || '');
  const fee = formatMoney(service.calloutFeeSLE, listingCurrency(service));

  const validate = () => {
    const next: typeof errors = {};
    if (!customerName.trim()) next.name = t('Enter your full name.');
    if (!localPhone) next.phone = t('Enter your mobile number so the artisan can call you.');
    else if (!isValidMobileNumber(rawPhone, 'SL')) next.phone = t('Enter an 8-digit Sierra Leone mobile number (for example 76 123 456).');
    if (!location.trim()) next.location = t('Enter where the job is, with a landmark.');
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitError('');
    if (!validate()) return;
    setIsSubmitting(true);

    try {
      await api.bookService({
        serviceId: service.id,
        customerName: customerName.trim(),
        customerPhone: localPhone,
        location: location.trim(),
        preferredTime,
        issueDescription: issueDescription.trim(),
        paymentMethod: 'cash',
      });
      // The sent screen confirms it in place; the shop's notice follows once it is closed,
      // so it never covers the call and WhatsApp buttons.
      setSent(true);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : '';
      setSubmitError(
        message && !/^Failed to book service$/.test(message)
          ? t(message)
          : t('Your request did not go through. Check your connection and try again.'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const whatsappText = encodeURIComponent(
    t('Hello {name}, I just booked you on ABU Marketplace for: {job}. My location: {place}.', {
      name: service.providerName,
      job: issueDescription.trim() || service.tradeCategory,
      place: location.trim(),
    }),
  );
  const fieldClass = (bad?: string) =>
    `w-full h-11 sm:h-9 px-3 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#71787e] border rounded text-sm sm:text-xs focus:border-[#0B3B60] dark:focus:border-[#38BDF8] ${
      bad ? 'border-[#B42318] dark:border-[#F97066]' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'
    }`;
  const errorText = (id: string, msg?: string) =>
    msg ? (
      <p id={id} className="mt-1 text-[11px] font-semibold text-[#B42318] dark:text-[#F97066]">
        {msg}
      </p>
    ) : null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div 
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-lg w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden max-h-[92svh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-[#8df7c1]" />
            <div>
              <h2 className="font-bold text-sm sm:text-base">
                {t('Book Trade Technician Consultation')}
              </h2>
              <p className="text-[11px] text-[#cce6fe]">
                {service.tradeCategory}{' '}{t('· Sierra Leone')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label={t('Close booking modal')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Technician Summary Card */}
        <div className="p-3 bg-[#eaf5ff] dark:bg-[#15222E] border-b border-[#DCE1E5] dark:border-[#1E2E3D] flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="min-w-0">
            <div className="font-bold text-[#002541] dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
              <span className="truncate">{service.providerName}</span>
              <span className="text-[10px] bg-[#00875A] text-white px-1.5 py-0.5 rounded font-semibold">
                {t('Verified Artisan')}
              </span>
            </div>
            <div className="text-[11px] text-[#41474d] dark:text-slate-400">
              {service.locationHub} · {service.rating} ★ ({service.completedJobs}{' '}{t('jobs)')}
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="text-[10px] text-[#5B6773] dark:text-slate-400 uppercase block">{t('Consultation Fee')}</span>
            <span className="font-extrabold text-[#0B3B60] dark:text-[#38BDF8] text-sm tabular-nums">{fee}</span>
          </div>
        </div>

        {sent ? (
          <div className="p-5 sm:p-6 space-y-4 text-center overflow-y-auto" role="status">
            <CheckCircle2 className="w-12 h-12 mx-auto text-[#00875A]" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-[#0B3B60] dark:text-slate-100">
                {t('Request sent to {name}', { name: service.providerName })}
              </h3>
              <p className="text-xs leading-relaxed text-[#5B6773] dark:text-slate-400">
                {t('They will call you on +232 {phone} to agree a time. Pay the {fee} callout fee in cash when they arrive.', { phone: localPhone, fee })}
              </p>
            </div>
            {artisanPhone && (
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`tel:+232${artisanPhone}`}
                  className="h-11 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-[#0B3B60] dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-[#F4F6F8] dark:hover:bg-[#1E2E3D]"
                >
                  <Phone className="w-4 h-4" aria-hidden="true" />
                  {t('Call now')}
                </a>
                <a
                  href={`https://wa.me/232${artisanPhone}?text=${whatsappText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 rounded bg-[#1F8F4E] hover:bg-[#187540] text-white font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  {t('WhatsApp')}
                </a>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                onBookingSuccess(t('Consultation request sent to {name}! They will call +232 {phone} shortly to confirm.', { name: service.providerName, phone: localPhone }));
                onClose();
              }}
              className="w-full h-10 rounded bg-[#0B3B60] hover:bg-[#002541] text-white text-xs font-bold cursor-pointer"
            >
              {t('Done')}
            </button>
          </div>
        ) : (
        <form onSubmit={handleSubmit} noValidate className="p-4 sm:p-5 space-y-3.5 text-xs overflow-y-auto">
          <div>
            <label htmlFor="booking-name" className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Your Full Name *')}
            </label>
            <input
              id="booking-name"
              type="text"
              value={customerName}
              onChange={(e) => { setCustomerName(e.target.value); if (errors.name) setErrors({ ...errors, name: undefined }); }}
              placeholder={t('Enter your full name')}
              autoComplete="name"
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? 'booking-name-error' : undefined}
              className={fieldClass(errors.name)}
            />
            {errorText('booking-name-error', errors.name)}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="booking-phone" className="font-bold text-[#1A242D] dark:text-slate-100">
                {t('Contact Mobile Number (+232) *')}
              </label>
              {detected.carrier && (
                <span
                  className="text-[10px] font-bold px-1.5 py-0.5 rounded text-white"
                  style={{ backgroundColor: detected.badgeColor }}
                >
                  {detected.name}
                </span>
              )}
            </div>
            <div className="flex items-stretch">
              <span className="h-11 sm:h-9 px-2 bg-[#eaf5ff] dark:bg-[#15222E] border border-r-0 border-[#DCE1E5] dark:border-[#1E2E3D] rounded-l text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] flex items-center">
                +232
              </span>
              <input
                id="booking-phone"
                type="tel"
                inputMode="tel"
                value={rawPhone}
                onChange={(e) => { setRawPhone(e.target.value); if (errors.phone) setErrors({ ...errors, phone: undefined }); }}
                placeholder={t('076 123 456 or 088 123 456')}
                autoComplete="tel-national"
                aria-invalid={!!errors.phone}
                aria-describedby={errors.phone ? 'booking-phone-error' : undefined}
                className={`${fieldClass(errors.phone)} rounded-l-none`}
              />
            </div>
            {errorText('booking-phone-error', errors.phone)}
          </div>

          <div>
            <label htmlFor="booking-location" className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Job Location / Street & Landmark *')}
            </label>
            <input
              id="booking-location"
              type="text"
              value={location}
              onChange={(e) => { setLocation(e.target.value); if (errors.location) setErrors({ ...errors, location: undefined }); }}
              placeholder={t('e.g. 15 Main Motor Road, Congo Cross near Shell')}
              autoComplete="street-address"
              aria-invalid={!!errors.location}
              aria-describedby={errors.location ? 'booking-location-error' : undefined}
              className={fieldClass(errors.location)}
            />
            {errorText('booking-location-error', errors.location)}
          </div>

          <div>
            <label htmlFor="booking-time" className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Preferred Arrival Window')}
            </label>
            <select
              id="booking-time"
              value={preferredTime}
              onChange={(e) => setPreferredTime(e.target.value)}
              autoComplete="off"
              className={`${fieldClass()} px-2`}
            >
              <option value="">{t('Select a time window')}</option>
              <option value="Today (Within 2–3 hours)">{t('Immediate (2–3 hours)')}</option>
              <option value="Today Afternoon (2:00 PM – 5:00 PM)">{t('Today Afternoon')}</option>
              <option value="Tomorrow Morning (9:00 AM – 12:00 PM)">{t('Tomorrow Morning')}</option>
              <option value="Weekend Appointment">{t('Weekend Appointment')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="booking-issue" className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Describe Fault or Installation Needed')}
            </label>
            <textarea
              id="booking-issue"
              rows={3}
              maxLength={1000}
              value={issueDescription}
              onChange={(e) => setIssueDescription(e.target.value)}
              placeholder={t('e.g. AC blowing warm air, need 5kVA inverter wiring, water pump leaking...')}
              autoComplete="off"
              className="w-full p-2 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#71787e] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded text-sm sm:text-xs focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
            />
          </div>

          <div className="p-2.5 bg-[#fafbfc] dark:bg-[#0E1720] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-[11px] text-[#5B6773] dark:text-slate-400 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00875A] shrink-0" aria-hidden="true" />
              <span>{t('Pay the callout fee in cash when the artisan arrives:')}</span>
            </span>
            <span className="font-extrabold text-[#0B3B60] dark:text-[#38BDF8] text-xs tabular-nums shrink-0">{fee}</span>
          </div>

          {submitError && (
            <div role="alert" className="flex items-start gap-2 rounded border border-[#FDA29B] bg-[#FEF3F2] dark:bg-[#3B1513] dark:border-[#7A271A] p-2.5 text-[11px] font-semibold text-[#B42318] dark:text-[#FDA29B]">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="w-full h-11 bg-[#0B3B60] hover:bg-[#002541] disabled:opacity-50 text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
          >
            <Zap className="w-4 h-4 text-[#8df7c1]" aria-hidden="true" />
            <span>
              {isSubmitting ? t('Sending your request…') : t('Send booking request')}
            </span>
          </button>
        </form>
        )}
      </div>
    </div>
  );
};
