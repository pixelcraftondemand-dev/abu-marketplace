import type { ListingImage, PropertyListing } from '../types';

/**
 * Photos for listings that bring none of their own, by listing id: the cover first, then the rest
 * of the gallery. Each needs its photographer and licence, which the listing and the Photography
 * credits page show. Empty, because nothing is listed yet.
 *
 * Photos can sit in your own storage bucket: set VITE_LISTING_IMAGE_CDN_BASE and use relative keys
 * (e.g. "listings/ab-001.jpg"), or write whole addresses into a listing's own images array, which
 * always wins over this map.
 */
export const LISTING_IMAGES: Record<string, ListingImage[]> = {};

/**
 * Optional CDN / storage bucket prefix. Relative image keys are joined onto it, so the
 * repo can host photos on Supabase Storage (or any CDN) without touching the data.
 */
const imageCdnBase = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
  ?.VITE_LISTING_IMAGE_CDN_BASE ?? '')
  .trim()
  .replace(/\/+$/, '');

export const resolveListingImageUrl = (url: string): string => {
  if (/^https?:\/\//i.test(url) || !imageCdnBase) return url;
  return `${imageCdnBase}/${url.replace(/^\/+/, '')}`;
};

export const getListingImages = (listing: PropertyListing): ListingImage[] =>
  listing.images?.length ? listing.images : (LISTING_IMAGES[listing.id] ?? []);
