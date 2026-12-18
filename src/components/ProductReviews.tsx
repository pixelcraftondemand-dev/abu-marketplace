import React, { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { api, type StoreReview } from '../services/api';
import type { Product } from '../types';
import { t } from '../lib/i18n';
import { ReviewList } from './StoreReviewsFeed';

/**
 * A product's buyer reviews. Each one comes from a buyer whose order with this item was
 * delivered and who rated it from their order; buyer names are never published.
 */
export const ProductReviews: React.FC<{ product: Product }> = ({ product }) => {
  const [reviews, setReviews] = useState<StoreReview[]>([]);
  const [summary, setSummary] = useState({ rating: product.rating, count: product.reviewCount });
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    void api.getProductReviews(product.id).then((result) => {
      if (cancelled) return;
      if (!result) return setState('failed');
      setReviews(result.reviews);
      setSummary({ rating: result.rating, count: result.count });
      setState('ready');
    });
    return () => {
      cancelled = true;
    };
  }, [product.id]);

  return (
    <div className="max-w-[60ch] space-y-3">
      {summary.count > 0 ? (
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-0.5" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                className={`h-4 w-4 ${star <= Math.round(summary.rating) ? 'fill-[#d97706] text-[#d97706]' : 'text-[#c2c7cf] dark:text-slate-600'}`}
              />
            ))}
          </span>
          <span className="text-sm font-bold text-[#1A242D] dark:text-slate-100">
            {t('{rating} out of 5', { rating: summary.rating.toFixed(1) })}
          </span>
          <span className="text-xs text-[#5A6872] dark:text-slate-400">
            {summary.count === 1
              ? t('from {count} buyer rating', { count: summary.count })
              : t('from {count} buyer ratings', { count: summary.count })}
          </span>
        </div>
      ) : null}

      {state === 'loading' ? (
        <p className="text-xs text-[#5A6872] dark:text-slate-400">{t('Loading reviews…')}</p>
      ) : state === 'failed' ? (
        <p className="text-xs text-[#5A6872] dark:text-slate-400">{t('Could not load reviews just now. Please try again.')}</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm leading-relaxed text-[#42474e] dark:text-slate-300">
          {t('No reviews yet. Buyers can rate this item from their orders once it has been delivered.')}
        </p>
      ) : (
        <ReviewList reviews={reviews} />
      )}

      <p className="text-[11px] text-[#5A6872] dark:text-slate-400">
        {t('Only buyers whose order arrived can leave a review. Bought this? Open your orders to rate it.')}
      </p>
    </div>
  );
};
