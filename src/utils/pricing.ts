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
 * Derives salePrice, originalPrice, and savePercent strictly from the product data object.
 * No hard-coded prices or discount percentages.
 */
export function getProductPricing(product: {
  regular_price?: number | null;
  discounted_price?: number | null;
  effective_price?: number | null;
}): ProductPricing {
  const reg = Math.round(Number(product.regular_price || 0));
  const disc =
    product.discounted_price !== null &&
    product.discounted_price !== undefined &&
    Number(product.discounted_price) > 0
      ? Math.round(Number(product.discounted_price))
      : null;

  const hasDiscount = disc !== null && disc < reg;
  const salePrice = hasDiscount
    ? disc
    : Math.round(Number(product.effective_price || disc || reg || 0));
  const originalPrice = hasDiscount ? reg : salePrice;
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
