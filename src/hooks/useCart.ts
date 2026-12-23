import { useCallback, useMemo } from 'react';
import { isSavedProduct, useSavedList } from './useSavedList';
import { cartItemKey, withAddedCartLine } from '../lib/productOptions';
import { withoutOrdered } from '../lib/unpaidCheckout';
import type { CartItem, Product } from '../types';

export interface UseCartResult {
  /** Every line in the cart, one per product and chosen option. */
  cartItems: CartItem[];
  /** Adds units to the cart, merging them into the matching line. */
  addLine: (product: Product, quantity?: number, variant?: string) => void;
  /** Changes a line's quantity; zero or below removes the line. */
  updateQuantity: (lineKey: string, quantity: number) => void;
  removeLine: (lineKey: string) => void;
  clear: () => void;
  /** Takes out what an order has just paid for, and leaves anything added since. */
  removeOrdered: (lines: Array<{ key: string; quantity: number }>) => void;
  totalCount: number;
  totalAmount: number;
}

/**
 * Owns the shopper's cart. Callers decide what happens around an add (asking for a size,
 * toasting the result); this hook only keeps the lines truthful.
 */
export function useCart(products: Product[]): UseCartResult {
  const [lines, setCartItems] = useSavedList<CartItem>(
    'abu_cart',
    (line) => isSavedProduct(line?.product) && Number.isInteger(line.quantity) && line.quantity > 0,
  );

  // A saved line can be days old, so show today's price and details once the catalog is in.
  const cartItems = useMemo(() => {
    const live = new Map(products.map((product) => [product.id, product]));
    return lines.map((line) => {
      const product = live.get(line.product.id);
      return product && product !== line.product ? { ...line, product } : line;
    });
  }, [lines, products]);

  const addLine = useCallback(
    (product: Product, quantity = 1, variant?: string) => {
      setCartItems((prev) => withAddedCartLine(prev, product, quantity, variant));
    },
    [],
  );

  const removeLine = useCallback((lineKey: string) => {
    setCartItems((prev) => prev.filter((item) => cartItemKey(item) !== lineKey));
  }, []);

  const updateQuantity = useCallback(
    (lineKey: string, quantity: number) => {
      if (quantity <= 0) {
        removeLine(lineKey);
        return;
      }
      setCartItems((prev) =>
        prev.map((item) => (cartItemKey(item) === lineKey ? { ...item, quantity } : item)),
      );
    },
    [removeLine],
  );

  const clear = useCallback(() => setCartItems([]), []);
  const removeOrdered = useCallback(
    (ordered: Array<{ key: string; quantity: number }>) => setCartItems((prev) => withoutOrdered(prev, ordered)),
    [],
  );

  const totalCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems],
  );
  const totalAmount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.product.priceSLE * item.quantity, 0),
    [cartItems],
  );

  return { cartItems, addLine, updateQuantity, removeLine, clear, removeOrdered, totalCount, totalAmount };
}
