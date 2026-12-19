import { useEffect } from 'react';
import type { Product, VendorStore, ViewMode } from '../types';
import { PAGE_META, isPrivatePath, pageUrl, type PublicPage } from '../lib/pageMeta';

const INDEXABLE = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

function setMeta(selector: string, attribute: 'content' | 'href', value: string) {
  const element = document.head.querySelector(selector);
  if (element && element.getAttribute(attribute) !== value) element.setAttribute(attribute, value);
}

function describe(text: string, limit = 158): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

interface PageMetaInput {
  view: ViewMode;
  store: VendorStore | null;
  product: Product | null;
  /** Changes whenever the address can have changed without a view change (dialogs with their own URL). */
  routeKey: string;
}

/**
 * Keeps the tab title, description, canonical address and robots tag in step with the page a
 * visitor is on, so a shared or bookmarked address and a search result all describe that page.
 */
export function usePageMeta({ view, store, product, routeKey }: PageMetaInput): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const path = window.location.pathname;
    const page = PAGE_META[(view in PAGE_META ? view : 'marketplace') as PublicPage];

    let title = page.title;
    let description = page.description;
    let canonicalPath = page.path;

    const storePath = store ? `/stores/${encodeURIComponent(store.slug)}` : null;
    if (store && storePath) {
      title = `${store.name} | Stores on ABU Marketplace`;
      description = describe(store.tagline || store.description || `${store.name} on ABU Marketplace.`);
      canonicalPath = storePath;
    }
    const productPath = product ? `/p/${encodeURIComponent(product.id)}` : null;
    if (product && productPath && path === productPath) {
      title = `${product.title} | ABU Marketplace`;
      description = describe(product.description || `${product.title} on ABU Marketplace.`);
      canonicalPath = productPath;
    }

    document.title = title;
    setMeta('meta[name="description"]', 'content', description);
    setMeta('meta[property="og:title"]', 'content', title);
    setMeta('meta[property="og:description"]', 'content', description);
    setMeta('meta[name="twitter:title"]', 'content', title);
    setMeta('meta[name="twitter:description"]', 'content', description);
    setMeta('meta[property="og:url"]', 'content', pageUrl(canonicalPath));
    setMeta('link[rel="canonical"]', 'href', pageUrl(canonicalPath));
    setMeta('meta[name="robots"]', 'content', isPrivatePath(path) ? 'noindex, nofollow' : INDEXABLE);
  }, [view, store?.slug, store?.name, product?.id, routeKey]);
}
