import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Eye, Check, AlertCircle, Star, X } from 'lucide-react';
import { Product, STANDARD_SIZES } from '../../types';
import { useCart } from '../../context/CartContext';
import { useStore } from '../../context/StoreContext';
import { formatPrice, getProductPricing } from '../../utils/pricing';
import { isProductSoldOut, isSizeInStock } from '../../utils/inventory';
import {
  getCanonicalProductName,
  getDescriptiveGalleryAlt,
  getProductCardTitle,
  getSizeShirtLength,
} from '../../constants/store';

interface ProductCardProps {
  product: Product;
  index?: number;
}

const SIZE_SHORT_LABELS: Record<string, string> = {
  Small: 'S',
  Medium: 'M',
  Large: 'L',
  'Extra Large': 'XL',
};

export const ProductCard: React.FC<ProductCardProps> = ({ product, index = 0 }) => {
  const { addToCart } = useCart();
  const { setQuickViewProduct } = useStore();
  const [sizePickerOpen, setSizePickerOpen] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!sizePickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSizePickerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sizePickerOpen]);

  const isOutOfStock = isProductSoldOut(product);
  const canonicalName = getCanonicalProductName(product);
  const displayTitle = getProductCardTitle(product);

  const { salePrice, originalPrice, savePercent } = getProductPricing(product);
  const reviewCount = Number(product.review_count || 0);
  const averageRating = Number(product.average_rating || 0);

  const handleOpenSizePicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock) return;
    setErrorMsg(null);
    setSizePickerOpen((prev) => !prev);
  };

  const handleSelectSizeAndAdd = (e: React.MouseEvent, size: string) => {
    e.preventDefault();
    e.stopPropagation();
    const res = addToCart(
      product,
      1,
      size,
      product.colors[0] || product.color_name,
      true
    );
    if (res.success) {
      setSizePickerOpen(false);
      setAddedFeedback(true);
      setErrorMsg(null);
      setTimeout(() => setAddedFeedback(false), 1800);
    } else {
      setErrorMsg(res.message);
      setTimeout(() => setErrorMsg(null), 3000);
    }
  };

  return (
    <div
      className="product-card-animated group relative flex flex-col bg-white rounded-xl p-1.5 sm:p-2.5 border border-[#D8B572]/55 shadow-[0_8px_24px_-8px_rgba(58,16,66,0.12)] hover:shadow-[0_20px_42px_-10px_rgba(58,16,66,0.24)] hover:border-[#B8862D] overflow-hidden"
    >
      {/* Top Animated Gold Shimmer Line */}
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#3A1042] via-[#D8B572] to-[#8C2D56]" />

      {/* Full-View Unobstructed Media Wrapper */}
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#FAF6F0]">
        <Link
          to={`/product/${product.slug}`}
          className="relative block h-full w-full"
          aria-label={displayTitle}
        >
          {/* Subtle Light Sweep Shimmer Over Image */}
          <div className="logo-3d-sheen opacity-20 group-hover:opacity-60" />

          {/* Primary Image — full view without cropping */}
          <img
            src={product.primary_image}
            alt={getDescriptiveGalleryAlt(product, 0)}
            width={800}
            height={1200}
            loading="lazy"
            decoding="async"
            className={`h-full w-full object-contain object-center transition-all duration-700 ease-out ${
              product.secondary_image && product.secondary_image !== product.primary_image
                ? 'group-hover:opacity-0 group-hover:scale-[1.03]'
                : 'group-hover:scale-[1.03]'
            }`}
          />

          {/* Secondary Image on Hover — full view without cropping */}
          {product.secondary_image && product.secondary_image !== product.primary_image && (
            <img
              src={product.secondary_image}
              alt={getDescriptiveGalleryAlt(product, 1)}
              width={800}
              height={1200}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-contain object-center opacity-0 scale-100 transition-all duration-700 ease-out group-hover:opacity-100 group-hover:scale-[1.03]"
            />
          )}

          {/* Top-Left Animated Save / Stock Badge */}
          <div className="absolute top-2 left-2 sm:top-3 sm:left-3 flex flex-col gap-1 sm:gap-1.5 z-10 pointer-events-none">
            {savePercent > 0 && (
              <span className="save-badge-animated px-2 py-0.5 sm:px-2.5 sm:py-1 text-[8.5px] sm:text-[10px] font-bold tracking-wider uppercase bg-[#C92A2A] text-white rounded-xs w-fit">
                SAVE {savePercent}%
              </span>
            )}
            {isOutOfStock ? (
              <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 text-[8.5px] sm:text-[10px] font-bold tracking-wider uppercase bg-[#161F33] text-white rounded-xs shadow-sm w-fit">
                Sold Out
              </span>
            ) : (
              <span className="px-1.5 py-0.5 sm:px-2 text-[8px] sm:text-[9px] font-semibold tracking-wider uppercase bg-[#2E6F73]/95 text-white rounded-xs shadow-xs w-fit">
                In Stock
              </span>
            )}
          </div>
        </Link>
      </div>

      {/* Error Toast if Stock Exceeded */}
      {errorMsg && (
        <div className="mt-1.5 px-2.5 py-1 bg-[#8C2D56] text-white text-[10px] sm:text-[11px] rounded-md flex items-center gap-1.5 animate-fadeIn">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{errorMsg}</span>
        </div>
      )}

      {/* Centered Product Details & Bottom Action Area */}
      <div className="pt-2.5 sm:pt-3.5 pb-1 sm:pb-1.5 px-1 sm:px-2 text-center flex flex-col items-center justify-between flex-1 gap-2.5">
        <div className="flex flex-col items-center">
          {/* Canonical 2Pc Stitched Title */}
          <Link
            to={`/product/${product.slug}`}
            className="text-[12px] sm:text-[15px] font-medium text-[#161F33] hover:text-[#8C2D56] transition-colors leading-snug line-clamp-2 max-w-[260px]"
          >
            {displayTitle}
          </Link>

          {/* Price + Strikethrough Original Price + Real Approved Review Rating */}
          <div className="mt-1.5 sm:mt-2 space-y-1">
            <div className="flex items-center justify-center gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-[12.5px] sm:text-[15px] font-semibold text-[#D62828]">
                {formatPrice(salePrice)}
              </span>
              {originalPrice > salePrice && (
                <span className="text-[10.5px] sm:text-[14px] text-[#161F33]/55 line-through">
                  {formatPrice(originalPrice)}
                </span>
              )}
            </div>

            {/* Only show stars and rating when there is at least 1 approved review */}
            {reviewCount > 0 && (
              <div className="flex items-center justify-center gap-1">
                <div className="flex items-center gap-0.5 text-[#F59E0B]">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${
                        star <= Math.round(averageRating)
                          ? 'fill-[#F59E0B] text-[#F59E0B]'
                          : 'text-gray-300'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-[10px] sm:text-xs text-[#161F33]/75 font-medium ml-0.5">
                  {averageRating.toFixed(1)} ({reviewCount}{' '}
                  {reviewCount === 1 ? 'review' : 'reviews'})
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Card Action Area: Inline Size Picker OR Add to Bag + Quick View */}
        <div className="w-full pt-1 mt-auto">
          {sizePickerOpen && !isOutOfStock ? (
            <div
              role="dialog"
              aria-label={`Select size for ${canonicalName}`}
              className="p-2 sm:p-2.5 rounded-lg bg-[#FAF6F0] border border-[#D8B572] shadow-sm space-y-2 animate-fadeIn text-left"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#3A1042]">
                  Select Size <span className="font-semibold text-[#8C2D56]">• Shirt Length</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSizePickerOpen(false)}
                  aria-label="Close size picker"
                  className="p-0.5 rounded-full text-[#161F33]/70 hover:bg-white hover:text-[#3A1042] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {STANDARD_SIZES.map((sz) => {
                  const soldOut = isOutOfStock || !isSizeInStock(product, sz);
                  const shortLabel = SIZE_SHORT_LABELS[sz] || sz;
                  const shirtLen = getSizeShirtLength(sz, product.size_shirt_lengths);
                  return (
                    <button
                      key={sz}
                      type="button"
                      disabled={soldOut}
                      aria-label={
                        soldOut
                          ? `${sz} — Shirt Length ${shirtLen} (Sold out)`
                          : `Add size ${sz} (Shirt Length ${shirtLen}) to bag`
                      }
                      title={
                        soldOut
                          ? `${sz} (${shirtLen}) — Sold Out`
                          : `${sz} — Shirt Length ${shirtLen}`
                      }
                      onClick={(e) => handleSelectSizeAndAdd(e, sz)}
                      className={`py-1.5 px-1 rounded-md border flex flex-col items-center justify-center leading-tight transition-colors ${
                        soldOut
                          ? 'border-gray-200 bg-gray-100 text-gray-400 line-through cursor-not-allowed'
                          : 'border-[#D8B572] bg-white text-[#3A1042] hover:bg-[#3A1042] hover:text-white cursor-pointer'
                      }`}
                    >
                      <span className="text-[11px] font-extrabold">{shortLabel}</span>
                      {shirtLen && (
                        <span className="text-[9px] font-semibold opacity-80">{shirtLen}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handleOpenSizePicker}
                disabled={isOutOfStock}
                className={`btn-royal-shimmer flex-1 py-2 sm:py-2.5 px-2 sm:px-3 text-[9.5px] sm:text-[11px] font-bold tracking-[0.06em] sm:tracking-[0.12em] uppercase flex items-center justify-center gap-1 sm:gap-1.5 transition-all rounded-lg cursor-pointer shadow-sm ${
                  isOutOfStock
                    ? 'bg-gray-400/80 text-white cursor-not-allowed'
                    : addedFeedback
                      ? 'bg-[#2E6F73] text-white'
                      : 'bg-[#3A1042] text-[#FAF6F0] hover:bg-[#8C2D56] border border-[#D8B572]/50'
                }`}
              >
                {isOutOfStock ? (
                  'Out of Stock'
                ) : addedFeedback ? (
                  <>
                    <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Added
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#D8B572] shrink-0" />
                    <span className="truncate">Add to Bag</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setQuickViewProduct(product)}
                title={`Quick View ${canonicalName}`}
                aria-label={`Quick View ${canonicalName}`}
                className="p-2 sm:p-2.5 bg-[#FAF6F0] text-[#3A1042] border border-[#D8B572]/60 hover:bg-[#B8862D] hover:text-white transition-colors rounded-lg cursor-pointer shadow-xs shrink-0 active:scale-95"
              >
                <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
