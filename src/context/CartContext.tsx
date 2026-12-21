import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { CartItem, Product } from '../types';
import { useStore } from './StoreContext';
import { trackEvent } from '../lib/metaPixel';
import { ttqTrack } from '../lib/tiktokPixel';
import { getCanonicalProductName, getSizeShirtLength } from '../constants/store';
import { getProductPricing } from '../utils/pricing';
import {
  getClientMaxOrderQty,
  getProductVariantForSize,
  isProductSoldOut,
  isSizeInStock,
} from '../utils/inventory';

interface CartContextValue {
  items: CartItem[];
  totalItemsCount: number;
  subtotal: number;
  shippingCharges: number;
  grandTotal: number;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  addToCart: (
    product: Product,
    quantity?: number,
    selectedSize?: string,
    selectedColor?: string,
    openDrawer?: boolean
  ) => { success: boolean; message: string };
  removeFromCart: (key: string) => void;
  updateQuantity: (key: string, newQuantity: number) => { success: boolean; message?: string };
  clearCart: () => void;
  getProductQuantityInCart: (productId: number) => number;
}

const CART_STORAGE_KEY = 'rer_shopping_cart_v1';

const CartContext = createContext<CartContextValue | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { settings, products } = useStore();
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
    return [];
  });

  // Persist cart to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore storage quota errors
    }
  }, [items]);

  // Sync live stock limits & prices whenever products refresh from the backend
  useEffect(() => {
    if (products.length === 0) return;
    setItems((prevItems) =>
      prevItems
        .map((item) => {
          const liveProd = products.find((p) => p.id === item.product_id);
          if (!liveProd) return item;
          const sizeAvail = getClientMaxOrderQty(liveProd, item.selected_size);
          const variant = getProductVariantForSize(liveProd, item.selected_size);
          const { salePrice, originalPrice } = getProductPricing(liveProd);
          return {
            ...item,
            variant_id: variant?.id ?? item.variant_id,
            variant_sku: variant?.variant_sku ?? item.variant_sku,
            name: getCanonicalProductName(liveProd),
            shirt_length: getSizeShirtLength(item.selected_size, liveProd.size_shirt_lengths),
            unit_price: salePrice,
            regular_price: originalPrice,
            max_available: sizeAvail,
            quantity: sizeAvail > 0 ? Math.min(item.quantity, sizeAvail) : item.quantity,
          };
        })
        .filter((item) => item.max_available > 0)
    );
  }, [products]);

  const getProductQuantityInCart = (productId: number): number => {
    return items
      .filter((i) => i.product_id === productId)
      .reduce((sum, i) => sum + i.quantity, 0);
  };

  const addToCart = (
    product: Product,
    quantity = 1,
    selectedSize?: string,
    selectedColor?: string,
    openDrawer = true
  ): { success: boolean; message: string } => {
    const canonicalName = getCanonicalProductName(product);
    const { salePrice, originalPrice } = getProductPricing(product);
    if (isProductSoldOut(product)) {
      return { success: false, message: `"${canonicalName}" is currently Out of Stock.` };
    }

    const sizeVal = String(selectedSize || '').trim();
    if (!sizeVal) {
      return { success: false, message: 'Please select a size before adding to bag.' };
    }
    const colorVal = (selectedColor || product.colors[0] || product.color_name || '').trim();
    const itemKey = `${product.id}__${sizeVal}__${colorVal}`;
    const variant = getProductVariantForSize(product, sizeVal);
    const maxForSize = getClientMaxOrderQty(product, sizeVal);
    const maxForProduct = getClientMaxOrderQty(product);

    if (!isSizeInStock(product, sizeVal) || maxForSize <= 0) {
      return {
        success: false,
        message: `"${canonicalName}" in size "${sizeVal}" is currently Out of Stock.`,
      };
    }

    const currentQtyForSize = items
      .filter((i) => i.product_id === product.id && i.selected_size === sizeVal)
      .reduce((sum, i) => sum + i.quantity, 0);

    if (currentQtyForSize + quantity > maxForSize) {
      return {
        success: false,
        message: `Maximum available stock for "${canonicalName}" (${sizeVal}) reached.`,
      };
    }

    const currentTotalForProduct = getProductQuantityInCart(product.id);
    if (currentTotalForProduct + quantity > maxForProduct) {
      return {
        success: false,
        message: `Maximum available stock for "${canonicalName}" reached.`,
      };
    }

    setItems((prev) => {
      const existingIndex = prev.findIndex((i) => i.key === itemKey);
      if (existingIndex > -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          variant_id: variant?.id ?? updated[existingIndex].variant_id,
          variant_sku: variant?.variant_sku ?? updated[existingIndex].variant_sku,
          name: canonicalName,
          shirt_length: getSizeShirtLength(sizeVal, product.size_shirt_lengths),
          quantity: updated[existingIndex].quantity + quantity,
          max_available: maxForSize,
          unit_price: salePrice,
          regular_price: originalPrice,
        };
        return updated;
      }

      return [
        ...prev,
        {
          key: itemKey,
          product_id: product.id,
          variant_id: variant?.id,
          variant_sku: variant?.variant_sku,
          slug: product.slug,
          sku: product.sku,
          name: canonicalName,
          collection_name: product.collection_name,
          image: product.primary_image,
          unit_price: salePrice,
          regular_price: originalPrice,
          selected_size: sizeVal,
          selected_color: colorVal,
          shirt_length: getSizeShirtLength(sizeVal, product.size_shirt_lengths),
          quantity,
          max_available: maxForSize,
        },
      ];
    });

    if (openDrawer) {
      setIsCartOpen(true);
    }

    // Fire Meta Pixel AddToCart only after validation succeeds and item is added to cart
    const productContentId = String(product.slug || product.sku || product.id);
    trackEvent('AddToCart', {
      content_ids: [productContentId],
      content_name: `${canonicalName} (${sizeVal})`,
      content_type: 'product',
      contents: [
        {
          id: productContentId,
          quantity: Number(quantity),
          item_price: Number(salePrice),
          size: sizeVal,
        },
      ],
      value: Number(salePrice) * Number(quantity),
      currency: 'PKR',
      num_items: Number(quantity),
    });

    // Fire TikTok Pixel AddToCart event
    ttqTrack('AddToCart', {
      content_id: String(product.sku || product.id),
      content_type: 'product',
      content_name: canonicalName,
      content_category: product.category || '2-Piece Stitched Suit',
      quantity,
      price: salePrice,
      value: salePrice * quantity,
      currency: settings?.currency || 'PKR',
      contents: [
        {
          content_id: String(product.sku || product.id),
          content_type: 'product',
          content_name: canonicalName,
          quantity,
          price: salePrice,
        },
      ],
    });

    return {
      success: true,
      message: `Added "${canonicalName}" (${sizeVal}) to your shopping bag.`,
    };
  };

  const removeFromCart = (key: string) => {
    setItems((prev) => prev.filter((i) => i.key !== key));
  };

  const updateQuantity = (
    key: string,
    newQuantity: number
  ): { success: boolean; message?: string } => {
    if (newQuantity <= 0) {
      removeFromCart(key);
      return { success: true };
    }

    const target = items.find((i) => i.key === key);
    if (!target) return { success: false };

    const sameSizeOtherRowsQty = items
      .filter(
        (i) =>
          i.product_id === target.product_id &&
          i.selected_size === target.selected_size &&
          i.key !== key
      )
      .reduce((sum, i) => sum + i.quantity, 0);

    if (sameSizeOtherRowsQty + newQuantity > target.max_available) {
      return {
        success: false,
        message: `Maximum available stock for "${target.name}" (${target.selected_size}) reached.`,
      };
    }

    setItems((prev) =>
      prev.map((i) => (i.key === key ? { ...i, quantity: newQuantity } : i))
    );
    return { success: true };
  };

  const clearCart = () => {
    setItems([]);
  };

  const totalItemsCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
    [items]
  );

  const shippingCharges = useMemo(() => {
    if (items.length === 0) return 0;
    const freeThreshold = settings?.free_shipping_threshold ?? 10000;
    const baseShipping = settings?.shipping_charges ?? 250;
    if (freeThreshold > 0 && subtotal >= freeThreshold) {
      return 0;
    }
    return baseShipping;
  }, [items.length, subtotal, settings]);

  const grandTotal = subtotal + shippingCharges;

  return (
    <CartContext.Provider
      value={{
        items,
        totalItemsCount,
        subtotal,
        shippingCharges,
        grandTotal,
        isCartOpen,
        setIsCartOpen,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        getProductQuantityInCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
};
