import React, { useState } from 'react';
import { ChevronDown, Star } from 'lucide-react';
import { api, type StoreReview } from '../services/api';
import { t } from '../lib/i18n';
import { ReviewList } from './StoreReviewsFeed';

/** Five stars and the number of reviews behind them: 0.0 and empty stars until someone reviews. */
export const StarSummary: React.FC<{ rating: number; count: number }> = ({ rating, count }) => (
  <span className="inline-flex items-center gap-1 text-[11px]">
    <span className="inline-flex items-center gap-px" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`h-3.5 w-3.5 ${
            count > 0 && star <= Math.round(rating) ? 'fill-[#d97706] text-[#d97706]' : 'text-[#c1c8cf] dark:text-slate-600'
          }`}
        />
      ))}
    </span>
    <span className="font-bold tabular-nums">{(count > 0 ? rating : 0).toFixed(1)}</span>
    <span className="text-[#5B6773] dark:text-slate-400">
      ({count === 1 ? t('{count} review', { count }) : t('{count} reviews', { count })})
    </span>
  </span>
);

/** An artisan's stars, and what their customers wrote when someone taps to read it. */
export const ServiceReviews: React.FC<{ serviceId: string; rating: number; count: number }> = ({ serviceId, rating, count }) => {
  const [open, setOpen] = useState(false);
  const [reviews, setReviews] = useState<StoreReview[] | null>(null);
  const [failed, setFailed] = useState(false);

  if (count === 0) return <StarSummary rating={0} count={0} />;

  const toggle = async () => {
    setOpen(!open);
    if (open || reviews) return;
    setFailed(false);
    const found = await api.getServiceReviews(serviceId);
    if (found) setReviews(found.reviews);
    else setFailed(true);
  };

  return (
    <div className={open ? 'basis-full' : undefined}>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-expanded={open}
        className="inline-flex cursor-pointer items-center gap-1 rounded py-1 hover:underline"
      >
        <StarSummary rating={rating} count={count} />
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="max-h-64 overflow-y-auto">
          {reviews ? (
            <ReviewList reviews={reviews} />
          ) : (
            <p className="py-1 text-[11px] text-[#5B6773] dark:text-slate-400">
              {failed ? t('Could not load reviews just now. Please try again.') : t('Loading reviews…')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
