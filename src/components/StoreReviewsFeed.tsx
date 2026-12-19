import React, { useEffect, useState } from 'react';
import { MessageSquare, Star } from 'lucide-react';
import { api, type StoreReview } from '../services/api';
import type { VendorStore } from '../types';
import { t } from '../lib/i18n';

interface StoreReviewsFeedProps {
  store: VendorStore;
}

function relativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The store's public review feed.
 *
 * Every entry comes from a buyer whose delivery was confirmed, so the stars on the page and
 * the comments under them describe real orders. Buyer names are never published.
 */
export const StoreReviewsFeed: React.FC<StoreReviewsFeedProps> = ({ store }) => {
  const [reviews, setReviews] = useState<StoreReview[]>([]);
  const [summary, setSummary] = useState({ rating: store.rating, count: store.reviewsCount });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    void api
      .getStoreReviews(store.slug || store.id)
      .then((result) => {
        if (cancelled) return;
        if (result) {
          setReviews(result.reviews);
          setSummary({ rating: result.rating, count: result.count });
        } else {
          setReviews([]);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [store.id, store.slug]);

  return (
    <div className="mt-2.5 rounded-xl border border-[#E3E9EF] bg-white p-3.5 shadow-[var(--shadow-card)] dark:border-[#1C2C3A] dark:bg-[#0F1B26]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-[#1A242D] dark:text-[#F1F5F9]">
          <MessageSquare className="h-3.5 w-3.5 text-[#0B3B60] dark:text-[#38BDF8]" aria-hidden="true" />
          {t('Buyer reviews')}
        </h3>
        {summary.count > 0 ? (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-[#5B6874] dark:text-slate-400">
            <Star className="h-3.5 w-3.5 fill-[#d97706] text-[#d97706]" aria-hidden="true" />
            <span className="text-[#d97706]">{summary.rating.toFixed(2)}</span>
            <span>
              {summary.count === 1
                ? t('from {count} buyer rating', { count: summary.count })
                : t('from {count} buyer ratings', { count: summary.count })}
            </span>
          </span>
        ) : (
          <span className="text-[11px] text-[#5B6874] dark:text-slate-400">{t('No buyer ratings yet')}</span>
        )}
      </div>

      {isLoading ? (
        <p className="mt-2 text-[11px] text-[#5B6874] dark:text-slate-400">{t('Loading reviews…')}</p>
      ) : reviews.length === 0 ? (
        <p className="mt-2 text-[11px] leading-relaxed text-[#5B6874] dark:text-slate-400">
          {t('Nobody has rated this store yet. Buyers can rate it after their delivery is confirmed, and their stars appear here.')}
        </p>
      ) : (
        <ReviewList reviews={reviews} />
      )}
    </div>
  );
};

/** Buyer reviews as a list: stars, "Verified buyer", the date and the comment. */
export const ReviewList: React.FC<{ reviews: StoreReview[] }> = ({ reviews }) => (
    <ul className="mt-2 space-y-2">
      {reviews.map((review, index) => (
        <li
          key={`${review.createdAt}-${index}`}
          className="rounded-lg border border-[#E7ECF0] bg-[#F8FAFC] p-2.5 dark:border-[#1E2E3D] dark:bg-[#0A141D]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-0.5" aria-label={t('{rating} out of 5 stars', { rating: review.rating })}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`h-3 w-3 ${
                    star <= review.rating
                      ? 'fill-[#d97706] text-[#d97706]'
                      : 'text-[#c1c8cf] dark:text-slate-600'
                  }`}
                  aria-hidden="true"
                />
              ))}
              <span className="ml-1 text-[10px] font-semibold text-[#41474d] dark:text-slate-300">
                {t('Verified buyer')}
              </span>
            </span>
            <span className="text-[10px] text-[#5B6874] dark:text-slate-500">
              {relativeDate(review.createdAt)}
            </span>
          </div>
          {review.comment && (
            // The buyer's own words, quoted. The opening mark hangs in the margin so the
            // words line up with the stars above.
            <blockquote className="abu-hang-quote mt-1 text-[11px] leading-relaxed text-[#41474d] dark:text-slate-300">
              “{review.comment}”
            </blockquote>
          )}
        </li>
      ))}
    </ul>
);
