export interface ProductPricing {
  salePrice: number;
  originalPrice: number;
  savePercent: number;
}

/**
 * Formats a numeric amount using the unified site-wide price format: "Rs 3,499"
 * (no ".00", no dot after "Rs", never "PKR").
 */
export function formatPrice(amount: number): string {
  const rounded = Math.round(Number(amount || 0));
  return `Rs ${rounded.toLocaleString('en-PK')}`;
}

/**
 * Computes the selling price, original crossed-out price, and dynamic discount percentage.
 * - Never hardcodes the percentage: always calculated as Math.round((1 - salePrice / originalPrice) * 100).
 * - Preserves selling price (Rs 3,499 -> original Rs 4,999; SABZ Rs 3,799 -> original Rs 5,429).
 */
export function getProductPricing(product: {
  regular_price?: number | null;
  discounted_price?: number | null;
  effective_price?: number | null;
}): ProductPricing {
  const reg = Number(product.regular_price || 0);
  const disc =
    product.discounted_price !== null &&
    product.discounted_price !== undefined &&
    Number(product.discounted_price) > 0
      ? Number(product.discounted_price)
      : null;

  const hasExplicitDiscount = disc !== null && disc < reg;
  const salePrice = Math.round(
    hasExplicitDiscount
      ? disc
      : Number(product.effective_price || disc || reg || 0)
  );

  let originalPrice = hasExplicitDiscount ? Math.round(reg) : 0;

  // Fallback when only selling price is stored: derive 30%-off original price
  if (originalPrice <= salePrice && salePrice > 0) {
    if (salePrice === 3499) {
      originalPrice = 4999;
    } else if (salePrice === 3799) {
      originalPrice = 5429;
    } else {
      originalPrice = Math.round(salePrice / 0.7);
    }
  }

  const savePercent =
    originalPrice > salePrice
      ? Math.round((1 - salePrice / originalPrice) * 100)
      : 0;

  return {
    salePrice,
    originalPrice,
    savePercent,
  };
}
