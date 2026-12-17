import { Product, ProductVariant, PublicStockStatus } from '../types';

export const MAX_PUBLIC_CART_QTY_PER_ITEM = 10;

export function normalizePublicStockStatus(raw: unknown): PublicStockStatus {
  const val = String(raw || '')
    .trim()
    .toLowerCase();
  if (val === 'sold_out' || val === 'out of stock' || val === 'out_of_stock') {
    return 'sold_out';
  }
  if (val === 'low_stock' || val === 'low stock') {
    return 'low_stock';
  }
  return 'in_stock';
}

export function isProductSoldOut(product?: Product | null): boolean {
  if (!product) return true;
  if (typeof product.inventory?.available_stock === 'number') {
    return product.inventory.available_stock <= 0;
  }
  if (product.inventory?.stock_status) {
    return normalizePublicStockStatus(product.inventory.stock_status) === 'sold_out';
  }
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return product.variants.every((v) => !v.is_available || v.stock_status === 'sold_out');
  }
  return false;
}

export function isProductInStock(product?: Product | null): boolean {
  return !isProductSoldOut(product);
}

export function getProductVariantForSize(
  product: Product | null | undefined,
  size: string
): ProductVariant | undefined {
  if (!product || !size) return undefined;
  const target = size.trim().toLowerCase();
  return (product.variants || []).find(
    (v) => String(v.size_label || '').trim().toLowerCase() === target
  );
}

export function getSizeStockStatus(
  product: Product | null | undefined,
  size: string
): PublicStockStatus {
  if (!product || !size) return 'sold_out';

  const sizeStatusMap = product.inventory?.size_status;
  if (sizeStatusMap && size in sizeStatusMap) {
    return normalizePublicStockStatus(sizeStatusMap[size]);
  }

  const variant = getProductVariantForSize(product, size);
  if (variant) {
    if (variant.stock_status) {
      return normalizePublicStockStatus(variant.stock_status);
    }
    if (typeof variant.stock === 'number') {
      if (variant.stock <= 0) return 'sold_out';
      return variant.stock <= 2 ? 'low_stock' : 'in_stock';
    }
    return variant.is_available ? 'in_stock' : 'sold_out';
  }

  const sizeStockMap = product.inventory?.size_stock;
  if (sizeStockMap && size in sizeStockMap) {
    const qty = Number(sizeStockMap[size] ?? 0);
    if (qty <= 0) return 'sold_out';
    return qty <= 2 ? 'low_stock' : 'in_stock';
  }

  return isProductSoldOut(product) ? 'sold_out' : 'in_stock';
}

export function isSizeInStock(product: Product | null | undefined, size: string): boolean {
  return getSizeStockStatus(product, size) !== 'sold_out';
}

export function getPublicSizeLabel(status: PublicStockStatus): string {
  if (status === 'sold_out') return 'Sold Out';
  if (status === 'low_stock') return 'Low Stock';
  return 'In Stock';
}

export function getClientMaxOrderQty(
  product: Product | null | undefined,
  size?: string
): number {
  if (!product) return 0;
  if (size) {
    if (!isSizeInStock(product, size)) return 0;
    const sizeStockMap = product.inventory?.size_stock;
    if (sizeStockMap && size in sizeStockMap) {
      return Math.max(0, Number(sizeStockMap[size] ?? 0));
    }
    return MAX_PUBLIC_CART_QTY_PER_ITEM;
  }
  if (isProductSoldOut(product)) return 0;
  if (typeof product.inventory?.available_stock === 'number') {
    return Math.max(0, product.inventory.available_stock);
  }
  return MAX_PUBLIC_CART_QTY_PER_ITEM;
}
