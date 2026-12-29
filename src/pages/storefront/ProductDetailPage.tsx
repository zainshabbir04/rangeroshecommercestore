import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ShoppingBag,
  Plus,
  Minus,
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  Image as ImageIcon,
  ShieldCheck,
  Truck,
  MessageCircle,
  AlertCircle,
  Sparkles,
  Ruler,
  Star,
  Scissors,
  Layers,
  Droplets,
  Palette,
  ChevronDown,
} from 'lucide-react';
import { Product, ReviewSummary, STANDARD_SIZES } from '../../types';
import { api } from '../../services/api';
import { formatPrice, getProductPricing } from '../../utils/pricing';
import {
  buildStoreWhatsAppUrl,
  getCanonicalProductName,
  getDescriptiveGalleryAlt,
  getProductCardTitle,
  getSizeShirtLength,
  RETURN_POLICY,
  STANDARD_FIT,
} from '../../constants/store';
import { useCart } from '../../context/CartContext';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../../components/storefront/ProductCard';
import { UniversalVideoPlayer } from '../../components/common/UniversalVideoPlayer';
import { ProductReviewsSection } from '../../components/storefront/ProductReviewsSection';
import { NotFoundPage } from './NotFoundPage';
import { trackViewContentOncePerView } from '../../lib/metaPixel';
import { ttqTrack } from '../../lib/tiktokPixel';
import {
  getClientMaxOrderQty,
  getPublicSizeLabel,
  getSizeStockStatus,
  isProductSoldOut,
  isSizeInStock,
} from '../../utils/inventory';

const SIZE_BUTTON_LABELS: Record<string, string> = {
  Small: 'Small',
  Medium: 'Medium',
  Large: 'Large',
  'Extra Large': 'XL',
};

export const ProductDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { settings, setIsSizeChartOpen, products: storeProducts } = useStore();

  const initialMatchedProduct = slug
    ? storeProducts.find((p) => p.slug.toLowerCase() === slug.toLowerCase()) || null
    : null;
  const [product, setProduct] = useState<Product | null>(initialMatchedProduct);
  const [relatedProducts, setRelatedProducts] = useState<Product[]>(
    initialMatchedProduct
      ? storeProducts.filter((p) => p.id !== initialMatchedProduct.id)
      : []
  );
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary>({
    average_rating: Number(initialMatchedProduct?.average_rating || 0),
    review_count: Number(initialMatchedProduct?.review_count || 0),
    rating_counts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  });
  const [loading, setLoading] = useState(!initialMatchedProduct);
  const [error, setError] = useState<string | null>(null);

  const [activeMediaIndex, setActiveMediaIndex] = useState(0);
  const [showVideo, setShowVideo] = useState(false);
  const [openAccordion, setOpenAccordion] = useState<string>('');

  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColor, setSelectedColor] = useState(
    initialMatchedProduct?.colors[0] || initialMatchedProduct?.color_name || ''
  );
  const [quantity, setQuantity] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const storeProductsRef = useRef(storeProducts);
  storeProductsRef.current = storeProducts;

  // Fire Meta Pixel ViewContent strictly once per /product/:slug view (StrictMode-safe, fires again on product navigation)
  useEffect(() => {
    if (!slug || !product) return;
    if (product.slug.toLowerCase() !== slug.toLowerCase()) return;
    const canonicalTitle = getCanonicalProductName(product);
    const productSlug = String(product.slug || slug).trim();
    trackViewContentOncePerView(productSlug, {
      content_ids: [productSlug],
      content_name: canonicalTitle,
      content_type: 'product',
      value: Number(product.effective_price) || 0,
      currency: 'PKR',
    });
  }, [slug, product?.slug, product?.id, product?.effective_price, product?.name]);

  // Keep inventory/reviews in sync silently if storeProducts refreshes in background
  useEffect(() => {
    if (!slug || storeProducts.length === 0) return;
    const synced = storeProducts.find((p) => p.slug.toLowerCase() === slug.toLowerCase());
    if (synced) {
      setProduct(synced);
      setRelatedProducts(storeProducts.filter((p) => p.id !== synced.id));
    }
  }, [slug, storeProducts]);

  useEffect(() => {
    if (!slug) return;
    const currentProducts = storeProductsRef.current;
    const preloaded =
      currentProducts.find((p) => p.slug.toLowerCase() === slug.toLowerCase()) || null;
    if (preloaded) {
      setProduct(preloaded);
      setRelatedProducts(currentProducts.filter((p) => p.id !== preloaded.id));
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    setActiveMediaIndex(0);
    setShowVideo(false);
    // Never preselect Small — customer must explicitly choose a size
    setSelectedSize('');
    setQuantity(1);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    let cancelled = false;
    api
      .getProductDetail(slug)
      .then((res) => {
        if (cancelled) return;
        const syncedProd = res.product;
        setProduct(syncedProd);
        setRelatedProducts(res.relatedProducts);
        setReviewSummary({
          average_rating: Number(res.product.average_rating ?? 0),
          review_count: Number(res.product.review_count ?? 0),
          rating_counts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
        });
        setSelectedColor(syncedProd.colors[0] || syncedProd.color_name || '');
        const canonicalTitle = getCanonicalProductName(syncedProd);
        document.title = `${canonicalTitle} | Rang e Rosh`;

        // Fire TikTok Pixel ViewContent event
        const viewEventId = `viewcontent_${syncedProd.sku || syncedProd.id}_${Date.now()}`;
        ttqTrack(
          'ViewContent',
          {
            content_id: String(syncedProd.sku || syncedProd.id),
            content_type: 'product',
            content_name: syncedProd.name,
            content_category: syncedProd.category || '2-Piece Stitched Suit',
            quantity: 1,
            price: syncedProd.effective_price,
            value: syncedProd.effective_price,
            currency: settings?.currency || 'PKR',
            contents: [
              {
                content_id: String(syncedProd.sku || syncedProd.id),
                content_type: 'product',
                content_name: syncedProd.name,
                quantity: 1,
                price: syncedProd.effective_price,
              },
            ],
          },
          { event_id: viewEventId }
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || 'Product not found');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, settings?.currency]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
        <div className="h-28 bg-[#F3ECE0] animate-pulse rounded-3xl border border-[#E5D9C5]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-7 aspect-[3/4] bg-[#F3ECE0] animate-pulse rounded-3xl" />
          <div className="lg:col-span-5 space-y-4">
            <div className="h-12 bg-[#F3ECE0] animate-pulse w-3/4 rounded-2xl" />
            <div className="h-36 bg-[#F3ECE0] animate-pulse w-full rounded-2xl" />
            <div className="h-48 bg-[#F3ECE0] animate-pulse w-full rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <NotFoundPage
        title="Ensemble Not Found"
        message={
          error ||
          'The requested stitched suit could not be found in our Pret Collection.'
        }
      />
    );
  }

  const sizeOptions = STANDARD_SIZES;
  const isProductFullySoldOut = isProductSoldOut(product);
  const selectedSizeAvailable = selectedSize
    ? isSizeInStock(product, selectedSize)
    : !isProductFullySoldOut;
  const isOutOfStock = isProductFullySoldOut || (Boolean(selectedSize) && !selectedSizeAvailable);
  const maxStock = getClientMaxOrderQty(product, selectedSize || undefined);

  const canonicalName = getCanonicalProductName(product);
  const fullDescriptiveTitle = getProductCardTitle(product);

  const { salePrice, originalPrice, savePercent } = getProductPricing(product);

  const images =
    product.images.length > 0
      ? product.images
      : [
          {
            id: 0,
            image_url: product.primary_image,
            alt_text: product.name,
            sort_order: 0,
            is_primary: 1,
          },
        ];

  const currentImage = images[activeMediaIndex] || images[0];

  const handleAddToCart = (buyNow = false) => {
    if (isProductFullySoldOut) {
      setFeedback({ type: 'error', text: `${canonicalName} is currently sold out.` });
      return;
    }
    if (!selectedSize) {
      setFeedback({ type: 'error', text: 'Please select a size before adding to bag.' });
      return;
    }
    const res = addToCart(product, quantity, selectedSize, selectedColor, !buyNow);
    if (!res.success) {
      setFeedback({ type: 'error', text: res.message });
      return;
    }
    setFeedback({ type: 'success', text: res.message });
    if (buyNow) {
      navigate('/checkout');
    } else {
      setTimeout(() => setFeedback(null), 3500);
    }
  };

  const whatsappInquiryText = `Assalam-o-Alaikum Rang e Rosh! I would like to inquire about *${canonicalName}* (SKU: ${product.sku}, Size: ${selectedSize || 'not selected'}, Price: ${formatPrice(salePrice)}).`;
  const whatsappInquiryUrl = buildStoreWhatsAppUrl(whatsappInquiryText);

  const accordionSections = [
    {
      id: 'embroidered',
      title: 'Embroidered Details',
      content: product.embroidered_details,
      Icon: Sparkles,
      badgeColor: 'bg-[#3A1042] text-[#F7E3B5]',
    },
    {
      id: 'stitching',
      title: 'Suit Stitching & Construction',
      content: product.suit_stitching,
      Icon: Scissors,
      badgeColor: 'bg-[#B8862D] text-white',
    },
    {
      id: 'architecture',
      title: 'Outfit Architecture',
      content: product.outfit_architecture,
      Icon: Layers,
      badgeColor: 'bg-[#2E6F73] text-white',
    },
    {
      id: 'wash',
      title: 'Wash & Care Instructions',
      content: product.wash_care,
      Icon: Droplets,
      badgeColor: 'bg-[#8C2D56] text-white',
    },
    {
      id: 'disclaimer',
      title: 'Colour Disclaimer',
      content: product.color_disclaimer,
      Icon: Palette,
      badgeColor: 'bg-[#161F33] text-[#F7E3B5]',
    },
  ].filter((sec) => Boolean(sec.content));

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-10 space-y-8 sm:space-y-10 animate-page-enter">
      {/* 1. TOP LUXURY PRODUCT HEADING BANNER (Shown Directly Above the Images) */}
      <div className="relative rounded-3xl overflow-hidden bg-gradient-to-r from-[#200626] via-[#3A1042] to-[#1A051E] text-white border-2 border-[#D8B572] p-4 sm:p-7 shadow-[0_16px_40px_-12px_rgba(58,16,66,0.38)]">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#B8862D] via-[#F7E3B5] to-[#8C2D56]" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            {/* Breadcrumb + Collection Pill */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#FAF6F0]/75">
              <Link to="/" className="hover:text-[#F7E3B5] transition-colors">
                Home
              </Link>
              <span>/</span>
              <Link to="/shop" className="hover:text-[#F7E3B5] transition-colors">
                Pret Collection
              </Link>
              <span>/</span>
              <span className="text-[#F7E3B5] font-bold">{canonicalName}</span>
              <span className="ml-2 px-2.5 py-0.5 rounded-full bg-white/10 border border-[#D8B572]/40 text-[10px] font-mono text-[#F7E3B5]">
                SKU: {product.sku}
              </span>
            </div>

            {/* Main Product Heading Above Images */}
            <h1 className="wordmark-3d font-serif-editorial text-2xl sm:text-4xl lg:text-5xl font-bold text-white leading-tight">
              {fullDescriptiveTitle}
            </h1>

            <p className="text-xs sm:text-sm text-[#F7E3B5]/90 font-medium">
              {product.product_type_detail} • {product.fabric || 'Premium Cambric Fabric'} • {product.color_name}
            </p>
          </div>

          {/* Right Side of Top Banner: Price, Save Badge & Real Rating (only if approved reviews exist) */}
          <div className="flex flex-wrap lg:flex-col lg:items-end justify-between gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-white/15 shrink-0">
            <div className="flex items-center gap-2.5">
              {savePercent > 0 && (
                <span className="save-badge-animated px-3 py-1 rounded-full bg-[#C92A2A] text-white text-xs font-extrabold uppercase tracking-wider">
                  SAVE {savePercent}%
                </span>
              )}
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider border ${
                  isOutOfStock
                    ? 'bg-red-950/80 text-red-200 border-red-400/40'
                    : 'bg-[#2E6F73] text-white border-[#8CE0E5]/50'
                }`}
              >
                {isOutOfStock ? 'Sold Out' : 'In Stock'}
              </span>
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="font-serif-editorial text-2xl sm:text-3xl font-bold text-[#F7E3B5]">
                {formatPrice(salePrice)}
              </span>
              {originalPrice > salePrice && (
                <span className="text-sm text-white/55 line-through">
                  {formatPrice(originalPrice)}
                </span>
              )}
            </div>

            {reviewSummary.review_count > 0 && (
              <a
                href="#customer-reviews"
                className="flex items-center gap-1 hover:opacity-90 transition-opacity"
              >
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`w-3.5 h-3.5 ${
                      s <= Math.round(reviewSummary.average_rating)
                        ? 'fill-[#F59E0B] text-[#F59E0B]'
                        : 'text-white/30'
                    }`}
                  />
                ))}
                <span className="text-xs text-[#FAF6F0]/90 font-semibold ml-1">
                  {reviewSummary.average_rating.toFixed(1)} ({reviewSummary.review_count}{' '}
                  {reviewSummary.review_count === 1 ? 'review' : 'reviews'})
                </span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* 2. MAIN PRODUCT SHOWCASE GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Column (7 cols): Interactive Gallery + 4 Multi-Color Spec Cards */}
        <div className="lg:col-span-7 space-y-6">
          {/* Gallery Box */}
          <div className="bg-white border-2 border-[#D8B572]/60 rounded-3xl p-4 sm:p-5 shadow-[0_14px_38px_-12px_rgba(58,16,66,0.14)] space-y-4">
            {/* Top Bar Inside Gallery: Product Mini Title + Photo/Video Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5D9C5]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#B8862D]" />
                <span className="font-couture-unique text-xs font-bold uppercase tracking-wider text-[#3A1042]">
                  {canonicalName} — Studio Lookbook ({activeMediaIndex + 1}/{images.length})
                </span>
              </div>

              {product.video_url && (
                <div className="inline-flex rounded-full p-1 bg-[#FAF6F0] border border-[#D8B572]/50">
                  <button
                    type="button"
                    onClick={() => setShowVideo(false)}
                    className={`px-3.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
                      !showVideo
                        ? 'bg-[#3A1042] text-white shadow-xs'
                        : 'text-[#161F33]/75 hover:text-[#3A1042]'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Photos ({images.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVideo(true)}
                    className={`px-3.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
                      showVideo
                        ? 'bg-[#3A1042] text-white shadow-xs'
                        : 'text-[#161F33]/75 hover:text-[#3A1042]'
                    }`}
                  >
                    <Play className="w-3 h-3 fill-current text-[#D8B572]" />
                    <span>Video Reel</span>
                  </button>
                </div>
              )}
            </div>

            {/* Side-by-Side Thumbnails + Main Image Viewer */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-start">
              {/* Vertical Thumbnail Strip on Desktop (2 cols) */}
              <div className="order-2 sm:order-1 sm:col-span-2 flex sm:flex-col gap-2 overflow-x-auto sm:overflow-y-auto sm:max-h-[540px] pb-1 sm:pb-0 sm:pr-1">
                {images.map((img, idx) => (
                  <button
                    key={img.id || idx}
                    type="button"
                    onClick={() => {
                      setShowVideo(false);
                      setActiveMediaIndex(idx);
                    }}
                    className={`w-16 sm:w-full aspect-[3/4] shrink-0 rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                      !showVideo && activeMediaIndex === idx
                        ? 'border-[#3A1042] ring-2 ring-[#B8862D] scale-[1.03]'
                        : 'border-[#E5D9C5] opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={img.image_url}
                      alt={getDescriptiveGalleryAlt(product, idx)}
                      width={120}
                      height={160}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover object-top"
                    />
                  </button>
                ))}

                {product.video_url && (
                  <button
                    type="button"
                    onClick={() => setShowVideo(true)}
                    className={`w-16 sm:w-full aspect-[3/4] shrink-0 rounded-xl overflow-hidden border-2 bg-[#3A1042] text-[#FAF6F0] flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                      showVideo ? 'border-[#B8862D] ring-2 ring-[#B8862D]' : 'border-[#3A1042]/60'
                    }`}
                  >
                    <Play className="w-5 h-5 fill-current text-[#D8B572]" />
                    <span className="text-[9px] uppercase tracking-wider font-bold">Video</span>
                  </button>
                )}
              </div>

              {/* Main Portrait Image Frame (10 cols) */}
              <div className="order-1 sm:order-2 sm:col-span-10 relative aspect-[3/4] w-full bg-[#F4EDE2] rounded-2xl overflow-hidden border border-[#D8B572]/50 shadow-md">
                {showVideo && product.video_url ? (
                  <UniversalVideoPlayer
                    src={product.video_url}
                    controls
                    autoPlay
                    loop
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <>
                    <img
                      src={currentImage.image_url}
                      alt={getDescriptiveGalleryAlt(product, activeMediaIndex)}
                      width={900}
                      height={1200}
                      loading="eager"
                      decoding="async"
                      fetchPriority="high"
                      className="w-full h-full object-cover object-top transition-all duration-500"
                    />

                    {/* Top Overlay Title Pill on Image */}
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                      <span className="px-3 py-1 rounded-full bg-[#200626]/85 border border-[#D8B572]/60 backdrop-blur-xs text-[#F7E3B5] text-[11px] font-bold tracking-wider uppercase truncate">
                        {canonicalName} • {formatPrice(salePrice)}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-[#161F33]/80 text-white text-[11px] font-semibold">
                        {activeMediaIndex + 1} / {images.length}
                      </span>
                    </div>

                    {images.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveMediaIndex((idx) => (idx - 1 + images.length) % images.length)
                          }
                          className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 text-[#161F33] hover:bg-[#3A1042] hover:text-white flex items-center justify-center shadow-lg transition-colors cursor-pointer"
                          aria-label="Previous image"
                        >
                          <ChevronLeft className="w-5 h-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveMediaIndex((idx) => (idx + 1) % images.length)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 text-[#161F33] hover:bg-[#3A1042] hover:text-white flex items-center justify-center shadow-lg transition-colors cursor-pointer"
                          aria-label="Next image"
                        >
                          <ChevronRight className="w-5 h-5" />
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Craftsmanship, Embroidered Details, Stitching & Care Bar (Directly Below Product Images) */}
          {accordionSections.length > 0 && (
            <section
              aria-label="Garment Craftsmanship and Care Details"
              className="bg-white border-2 border-[#D8B572]/60 rounded-3xl p-4 sm:p-5 shadow-[0_12px_32px_-12px_rgba(58,16,66,0.12)] space-y-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                {accordionSections.map((sec) => {
                  const IconComp = sec.Icon;
                  const isActive = openAccordion === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      aria-expanded={isActive}
                      onClick={() => setOpenAccordion(isActive ? '' : sec.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[11px] sm:text-xs font-bold transition-all cursor-pointer border ${
                        isActive
                          ? 'bg-gradient-to-r from-[#3A1042] via-[#541860] to-[#3A1042] text-[#F7E3B5] border-[#D8B572] shadow-md scale-[1.02]'
                          : 'bg-[#FAF6F0] text-[#161F33] border-[#E5D9C5] hover:border-[#B8862D] hover:bg-white'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                          isActive ? 'bg-[#D8B572] text-[#200626]' : sec.badgeColor
                        }`}
                      >
                        <IconComp className="w-3 h-3" />
                      </span>
                      <span>{sec.title}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-300 ${
                          isActive ? 'rotate-180 text-[#F7E3B5]' : 'text-[#B8862D]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              {accordionSections.map((sec) => {
                if (openAccordion !== sec.id) return null;
                const IconComp = sec.Icon;
                return (
                  <div
                    key={sec.id}
                    className="rounded-2xl bg-gradient-to-br from-[#FAF6F0] via-white to-[#F9F3FB] border-2 border-[#D8B572] p-4 sm:p-5 shadow-md space-y-2 animate-fadeIn"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E5D9C5]">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${sec.badgeColor}`}
                        >
                          <IconComp className="w-3.5 h-3.5" />
                        </span>
                        <h3 className="font-serif-editorial text-base sm:text-lg font-bold text-[#3A1042]">
                          {sec.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenAccordion('')}
                        aria-label={`Close ${sec.title}`}
                        className="px-2.5 py-0.5 rounded-full bg-[#3A1042]/10 hover:bg-[#3A1042] text-[#3A1042] hover:text-white text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        Close ✕
                      </button>
                    </div>
                    <div className="text-xs sm:text-[13px] text-[#161F33]/85 whitespace-pre-line leading-relaxed">
                      {sec.content}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>

        {/* Right Column (5 cols): Purchase Console & 4 Multi-Color Product Specification Cards */}
        <div className="lg:col-span-5 space-y-5">
          {/* Boutique Purchase Console Card */}
          <div className="bg-white border-2 border-[#D8B572]/60 rounded-3xl p-5 sm:p-6 shadow-[0_14px_38px_-12px_rgba(58,16,66,0.14)] space-y-5">
            {/* Overview */}
            <div className="p-4 rounded-2xl bg-[#FAF6F0] border border-[#E5D9C5] space-y-1.5">
              <span className="font-couture-unique text-[10px] font-bold uppercase tracking-wider text-[#8C2D56] block">
                Atelier Overview
              </span>
              <p className="text-xs sm:text-sm text-[#161F33]/85 leading-relaxed">
                {product.overview}
              </p>
            </div>

            {/* Color Selector */}
            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="font-bold uppercase tracking-wider text-[#161F33]/70">
                  Color Selection
                </span>
                <span className="font-semibold text-[#3A1042]">
                  {selectedColor || product.color_name}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {(product.colors.length > 0 ? product.colors : [product.color_name]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSelectedColor(c)}
                    className={`px-4 py-2 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      selectedColor === c
                        ? 'border-[#D8B572] bg-gradient-to-r from-[#3A1042] to-[#561961] text-white shadow-sm'
                        : 'border-[#E5D9C5] bg-[#FAF6F0] text-[#161F33] hover:border-[#3A1042]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {/* Size Selector (Small, Medium, Large, XL — never preselected) */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2.5">
                <div className="flex items-center gap-2">
                  <span className="font-bold uppercase tracking-wider text-[#161F33]/75">
                    {isProductFullySoldOut ? 'Availability:' : 'Select Size:'}
                  </span>
                  {isProductFullySoldOut ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[11px] font-bold">
                      Sold Out
                    </span>
                  ) : selectedSize ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#3A1042] text-[#F7E3B5] text-[11px] font-bold">
                      {selectedSize}
                      {getSizeShirtLength(selectedSize, product.size_shirt_lengths)
                        ? ` • Shirt Length ${getSizeShirtLength(selectedSize, product.size_shirt_lengths)}`
                        : ''}
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#B8862D]/15 text-[#785312] text-[11px] font-bold">
                      Select a size
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsSizeChartOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#3A1042]/10 text-[#3A1042] hover:bg-[#3A1042] hover:text-white text-[11px] font-bold transition-colors cursor-pointer"
                >
                  <Ruler className="w-3.5 h-3.5 text-[#B8862D]" />
                  <span>Size Chart</span>
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {sizeOptions.map((size) => {
                  const sizeStatus = getSizeStockStatus(product, size);
                  const isSizeSoldOut = isProductFullySoldOut || sizeStatus === 'sold_out';
                  const maxForThisSize = getClientMaxOrderQty(product, size);
                  const isSelected = !isProductFullySoldOut && selectedSize === size;
                  const displayLabel = SIZE_BUTTON_LABELS[size] || size;
                  const shirtLen = getSizeShirtLength(size, product.size_shirt_lengths);
                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={isSizeSoldOut}
                      aria-label={
                        isSizeSoldOut
                          ? `${size} — Shirt Length ${shirtLen} (Sold out)`
                          : `${size} — Shirt Length ${shirtLen}`
                      }
                      title={`${size} — Shirt Length ${shirtLen}`}
                      onClick={() => {
                        setSelectedSize(size);
                        setQuantity((q) => Math.min(q, Math.max(1, maxForThisSize)));
                        setFeedback(null);
                      }}
                      className={`py-2.5 px-1 sm:px-1.5 rounded-xl border-2 transition-all flex flex-col items-center justify-center gap-0.5 whitespace-nowrap ${
                        isSizeSoldOut
                          ? 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed opacity-60 line-through'
                          : isSelected
                            ? 'border-[#D8B572] bg-gradient-to-r from-[#3A1042] to-[#561961] text-[#FAF6F0] shadow-md scale-[1.02] cursor-pointer'
                            : 'border-[#E5D9C5] bg-[#FAF6F0] text-[#161F33] hover:border-[#3A1042] cursor-pointer'
                      }`}
                    >
                      <span className="text-xs font-extrabold tracking-wide whitespace-nowrap">
                        {displayLabel}
                      </span>
                      {shirtLen && (
                        <span
                          className={`text-[10px] font-semibold whitespace-nowrap ${
                            isSizeSoldOut
                              ? 'text-gray-400'
                              : isSelected
                                ? 'text-white/90'
                                : 'text-[#161F33]/75'
                          }`}
                        >
                          Len: {shirtLen}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-semibold whitespace-nowrap ${
                          isSizeSoldOut
                            ? 'text-red-500'
                            : isSelected
                              ? 'text-[#F7E3B5]'
                              : sizeStatus === 'low_stock'
                                ? 'text-[#B8862D]'
                                : 'text-[#2E6F73]'
                        }`}
                      >
                        {isSizeSoldOut ? 'Sold Out' : getPublicSizeLabel(sizeStatus)}
                      </span>
                    </button>
                  );
                })}
              </div>
              {!isProductFullySoldOut && !selectedSize && (
                <p className="text-[11px] text-[#8C2D56] font-medium mt-2">
                  Please choose your size above to enable Add to Bag and Buy It Now.
                </p>
              )}
            </div>

            {/* Feedback Banner */}
            {feedback && (
              <div
                className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
                  feedback.type === 'error'
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-[#2E6F73]/15 text-[#1D4E52] border border-[#2E6F73]/40'
                }`}
              >
                {feedback.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <Check className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {/* Quantity + Add to Bag */}
            <div className="flex items-center gap-3 pt-1">
              <div className="inline-flex items-center border-2 border-[#D8B572]/60 bg-[#FAF6F0] rounded-full p-1">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  disabled={isOutOfStock}
                  className="w-9 h-9 rounded-full text-[#161F33] hover:bg-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  aria-label="Decrease quantity"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-4 text-sm font-bold text-[#161F33]">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(maxStock || 1, q + 1))}
                  disabled={isOutOfStock || quantity >= maxStock}
                  className="w-9 h-9 rounded-full text-[#161F33] hover:bg-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  aria-label="Increase quantity"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleAddToCart(false)}
                disabled={isOutOfStock || !selectedSize}
                className="flex-1 py-3.5 px-5 bg-gradient-to-r from-[#3A1042] via-[#541860] to-[#3A1042] hover:from-[#8C2D56] hover:to-[#681B3C] disabled:opacity-45 disabled:cursor-not-allowed text-[#FAF6F0] text-xs font-extrabold tracking-[0.14em] uppercase rounded-full border border-[#D8B572]/60 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg"
              >
                <ShoppingBag className="w-4 h-4 text-[#F7E3B5]" />
                <span>
                  {isOutOfStock ? 'Out of Stock' : !selectedSize ? 'Select a Size' : 'Add to Bag'}
                </span>
              </button>
            </div>

            {/* Express Buy Now & WhatsApp Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleAddToCart(true)}
                disabled={isOutOfStock || !selectedSize}
                className="py-3 px-4 bg-gradient-to-r from-[#8B6217] via-[#B8862D] to-[#8B6217] hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-extrabold tracking-[0.14em] uppercase rounded-full transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Buy It Now</span>
              </button>

              <a
                href={whatsappInquiryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="py-3 px-4 bg-gradient-to-r from-[#1A4B4E] to-[#2E6F73] hover:opacity-95 text-white text-[11px] font-extrabold tracking-[0.14em] uppercase rounded-full transition-all flex items-center justify-center gap-1.5 shadow-md"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Inquiry</span>
              </a>
            </div>

            {/* Trust Badges */}
            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E5D9C5] text-[11px] font-semibold">
              <div className="p-2.5 bg-[#FAF6F0] rounded-xl flex items-center gap-2 text-[#3A1042]">
                <Truck className="w-4 h-4 text-[#B8862D] shrink-0" />
                <span>3–4 Days Delivery</span>
              </div>
              <div className="p-2.5 bg-[#FAF6F0] rounded-xl flex items-center gap-2 text-[#1D4E52]">
                <ShieldCheck className="w-4 h-4 text-[#2E6F73] shrink-0" />
                <span>{RETURN_POLICY.shortBadge}</span>
              </div>
            </div>
          </div>

          {/* 4 Multi-Color Product Specification Cards on the Right Side */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {[
              {
                label: 'Product Type',
                value: product.product_type_detail || '2-Piece Stitched Suit',
                style: 'bg-[#F9F3FB] border-[#3A1042]/25 text-[#3A1042]',
                delay: '0s',
              },
              {
                label: 'Color Palette',
                value: product.color_name,
                style: 'bg-[#FDF9F0] border-[#B8862D]/35 text-[#785312]',
                delay: '0.25s',
              },
              {
                label: 'Fabric',
                value: product.fabric || 'Premium Cambric Fabric',
                style: 'bg-[#F0F9F9] border-[#2E6F73]/30 text-[#1D4E52]',
                delay: '0.5s',
              },
              {
                label: 'Silhouette Fit',
                value: STANDARD_FIT,
                style: 'bg-[#FCF2F6] border-[#8C2D56]/30 text-[#6E1E40]',
                delay: '0.75s',
              },
            ].map((spec) => (
              <div
                key={spec.label}
                style={{ animationDelay: spec.delay }}
                className={`product-card-animated p-3 sm:p-4 rounded-2xl border shadow-2xs ${spec.style}`}
              >
                <span className="block text-[9px] font-extrabold uppercase tracking-[0.16em] opacity-75">
                  {spec.label}
                </span>
                <p className="font-serif-editorial text-xs sm:text-base font-bold leading-snug mt-1">
                  {spec.value}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. CUSTOMER REVIEWS & RATINGS SECTION */}
      <ProductReviewsSection product={product} onSummaryChange={setReviewSummary} />

      {/* 4. RELATED PRODUCTS SECTION */}
      {relatedProducts.length > 0 && (
        <section className="pt-8 border-t border-[#E5D9C5]">
          <div className="bg-white/90 border border-[#D8B572]/60 rounded-3xl p-3 sm:p-8 shadow-xs space-y-6 sm:space-y-7">
            <div className="text-center space-y-1.5 pt-2 sm:pt-0">
              <span className="text-xs font-bold tracking-[0.22em] uppercase text-[#8C2D56]">
                Complete Your Wardrobe
              </span>
              <h2 className="collection-title-shimmer font-serif-editorial text-2xl sm:text-5xl font-bold">
                You May Also Admire
              </h2>
              <div className="collection-gold-line mx-auto rounded-full" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {relatedProducts.map((rel, idx) => (
                <ProductCard key={rel.id} product={rel} index={idx} />
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
