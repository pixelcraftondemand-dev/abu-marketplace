import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { Product } from '../types';

/** A list kept on this device, so closing the tab or the app does not empty it. */
export function useSavedList<T>(
  key: string,
  isValid: (item: any) => boolean,
): [T[], Dispatch<SetStateAction<T[]>>] {
  const [items, setItems] = useState<T[]>(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
      return Array.isArray(saved) ? (saved.filter(isValid) as T[]) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      if (items.length) window.localStorage.setItem(key, JSON.stringify(items));
      else window.localStorage.removeItem(key);
    } catch {
      // Storage can be full or blocked; the list still works for this visit.
    }
  }, [key, items]);
  return [items, setItems];
}

export const isSavedProduct = (item: any): item is Product =>
  Boolean(item && typeof item.id === 'string' && typeof item.title === 'string' && Number.isFinite(item.priceSLE));
