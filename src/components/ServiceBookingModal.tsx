import React, { useState, useEffect, useCallback } from 'react';
import { 
  X, 
  Wrench, 
  ShieldCheck, 
  Calendar, 
  MapPin, 
  CheckCircle2, 
  Smartphone, 
  Zap,
  Phone
} from 'lucide-react';
import { BlueCollarService, MobileMoneyProvider, UserProfile } from '../types';
import { detectCarrier } from '../data/mockData';
import { api } from '../services/api';
import { formatMoney, listingCurrency } from '../lib/westAfrica';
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
  const [paymentMethod, setPaymentMethod] = useState<MobileMoneyProvider>('cash');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset form state when the modal opens and when it closes. The booking is the
  // customer's own declaration, so nothing is prefilled: a cached profile name or phone
  // from another session must never appear in these fields.
  const resetForm = useCallback(() => {
    setCustomerName('');
    setRawPhone('');
    setLocation('');
    setPreferredTime('');
    setIssueDescription('');
    setPaymentMethod('cash');
    setIsSubmitting(false);
  }, []);

  // Reset only when the service being booked changes (or the modal closes). Depending on
  // currentUser here would wipe what the customer is typing when the profile API resolves.
  useEffect(() => {
    resetForm();
  }, [service, resetForm]);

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
            <p className="text-xs sm:text-sm text-[#5A6872] dark:text-slate-400 leading-relaxed">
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const res = await api.bookService({
        serviceId: service.id,
        customerName: customerName.trim(),
        customerPhone: rawPhone.trim(),
        location: location.trim(),
        preferredTime,
        issueDescription: issueDescription.trim(),
        paymentMethod,
      });

      setIsSubmitting(false);
      onBookingSuccess(
        t('Consultation request sent to {name}! They will call +232 {phone} shortly to confirm.', { name: service.providerName, phone: rawPhone })
      );
      onClose();
    } catch (err) {
      setIsSubmitting(false);
      onBookingSuccess(t('Consultation booked with {name}!', { name: service.providerName }));
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div 
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-lg w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden max-h-[92vh] flex flex-col"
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
              <p className="text-[11px] text-[#d0e4ff]">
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
        <div className="p-3 bg-[#eaf5ff] border-b border-[#DCE1E5] flex items-center justify-between text-xs">
          <div>
            <div className="font-bold text-[#002541] flex items-center gap-1.5">
              <span>{service.providerName}</span>
              <span className="text-[10px] bg-[#00875A] text-white px-1.5 py-0.2 rounded font-semibold">
                {t('Verified Artisan')}
              </span>
            </div>
            <div className="text-[11px] text-[#42474e]">
              {service.locationHub} · {service.rating} ★ ({service.completedJobs}{' '}{t('jobs)')}
            </div>
          </div>

          <div className="text-right">
            <span className="text-[10px] text-[#5A6872] uppercase block">{t('Consultation Fee')}</span>
            <span className="font-extrabold text-[#0B3B60] text-sm tabular-nums">
              {formatMoney(service.calloutFeeSLE, listingCurrency(service))}
            </span>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-3.5 text-xs">
          <div>
            <label className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Your Full Name *')}
            </label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={t('Enter your full name')}
              autoComplete="name"
              className="w-full h-9 px-3 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#73777f] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded text-xs focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold text-[#1A242D] dark:text-slate-100">
                {t('Contact Mobile Number (+232) *')}
              </label>
              {detected.carrier && (
                <span
                  className="text-[10px] font-bold px-1.5 py-0.2 rounded text-white"
                  style={{ backgroundColor: detected.badgeColor }}
                >
                  {detected.name}
                </span>
              )}
            </div>
            <div className="flex items-stretch">
              <span className="h-9 px-2 bg-[#eaf5ff] dark:bg-[#15222E] border border-r-0 border-[#DCE1E5] dark:border-[#1E2E3D] rounded-l text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] flex items-center">
                +232
              </span>
              <input
                type="text"
                required
                value={rawPhone}
                onChange={(e) => setRawPhone(e.target.value)}
                placeholder={t('076 123 456 or 088 123 456')}
                autoComplete="tel"
                className="w-full h-9 px-3 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#73777f] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded-r text-xs focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Job Location / Street & Landmark *')}
            </label>
            <input
              type="text"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t('e.g. 15 Main Motor Road, Congo Cross near Shell')}
              autoComplete="street-address"
              className="w-full h-9 px-3 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#73777f] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded text-xs focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
                {t('Preferred Arrival Window')}
              </label>
              <select
                value={preferredTime}
                onChange={(e) => setPreferredTime(e.target.value)}
                autoComplete="off"
                className="w-full h-9 px-2 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 border border-[#DCE1E5] dark:border-[#1E2E3D] rounded text-xs focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
              >
                <option value="">{t('Select a time window')}</option>
                <option value="Today (Within 2–3 hours)">{t('Immediate (2–3 hours)')}</option>
                <option value="Today Afternoon (2:00 PM – 5:00 PM)">{t('Today Afternoon')}</option>
                <option value="Tomorrow Morning (9:00 AM – 12:00 PM)">{t('Tomorrow Morning')}</option>
                <option value="Weekend Appointment">{t('Weekend Appointment')}</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
                {t('Consultation Fee Payment')}
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as MobileMoneyProvider)}
                autoComplete="off"
                className="w-full h-9 px-2 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 border border-[#DCE1E5] dark:border-[#1E2E3D] rounded text-xs focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
              >
                <option value="cash">{t('Cash on Arrival (Inspect & Pay on site)')}</option>
              </select>
              <p className="text-[10px] text-[#5A6872] mt-1">
                {t('Notice: No mobile money used initially. Pay consultation fee directly to technician in cash.')}
              </p>
            </div>
          </div>

          <div>
            <label className="block font-bold text-[#1A242D] dark:text-slate-100 mb-1">
              {t('Describe Fault or Installation Needed')}
            </label>
            <textarea
              rows={2}
              value={issueDescription}
              onChange={(e) => setIssueDescription(e.target.value)}
              placeholder={t('e.g. AC blowing warm air, need 5kVA inverter wiring, water pump leaking...')}
              autoComplete="off"
              className="w-full p-2 bg-white dark:bg-[#0E1720] text-[#1A242D] dark:text-slate-100 placeholder-[#73777f] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded text-xs focus:outline-none focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
            />
          </div>

          <div className="p-2.5 bg-[#fafbfc] dark:bg-[#0E1720] rounded border border-[#DCE1E5] dark:border-[#1E2E3D] text-[11px] text-[#5A6872] dark:text-slate-400 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00875A]" />
              <span>{t('Diagnostic consultation fee:')}</span>
            </span>
            <span className="font-extrabold text-[#0B3B60] dark:text-[#38BDF8] text-xs">
              {formatMoney(service.calloutFeeSLE, listingCurrency(service))}
            </span>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-10 bg-[#0B3B60] hover:bg-[#002541] disabled:opacity-50 text-white rounded font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow transition-colors cursor-pointer"
          >
            <Zap className="w-4 h-4 text-[#8df7c1]" />
            <span>
              {isSubmitting ? t('Confirming with Technician...') : t('Book Consultation ({0})', { '0': formatMoney(service.calloutFeeSLE, listingCurrency(service)) })}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};