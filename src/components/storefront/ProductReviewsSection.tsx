import React, { useState, useEffect, useMemo } from 'react';
import {
  Star,
  CheckCircle2,
  MessageSquarePlus,
  User,
  MapPin,
  Send,
  X,
  Camera,
  Trash2,
  ChevronDown,
} from 'lucide-react';
import { Product, ProductReview, ReviewSummary } from '../../types';
import { api } from '../../services/api';
import { useAccessibleDialog } from '../../hooks/useAccessibleDialog';
import { getCanonicalProductName } from '../../constants/store';

const REVIEWS_PER_PAGE = 5;

async function compressReviewPhotoToJpeg(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) {
        reject(new Error('Could not read the selected photo.'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 800;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Unable to process photo in this browser.'));
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          let out = canvas.toDataURL('image/jpeg', 0.78);
          if (out.length > 450_000) {
            out = canvas.toDataURL('image/jpeg', 0.58);
          }
          if (out.length > 600_000) {
            out = canvas.toDataURL('image/jpeg', 0.42);
          }
          resolve(out);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () =>
        reject(new Error('Unsupported image format. Please choose a JPG, PNG, or WebP photo.'));
      img.src = rawDataUrl;
    };
    reader.onerror = () => reject(new Error('Failed to read the selected photo.'));
    reader.readAsDataURL(file);
  });
}

function formatReviewDate(isoOrRaw: string): string {
  if (!isoOrRaw) return '';
  const d = new Date(isoOrRaw);
  if (isNaN(d.getTime())) return isoOrRaw;
  return d.toLocaleDateString('en-PK', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

interface ProductReviewsSectionProps {
  product: Product;
  onSummaryChange?: (summary: ReviewSummary) => void;
}

export const ProductReviewsSection: React.FC<ProductReviewsSectionProps> = ({
  product,
  onSummaryChange,
}) => {
  const slug = product.slug.toLowerCase();

  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [visibleCount, setVisibleCount] = useState(REVIEWS_PER_PAGE);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const lightboxRef = useAccessibleDialog<HTMLDivElement>(Boolean(previewPhoto), () =>
    setPreviewPhoto(null)
  );

  const [showForm, setShowForm] = useState(false);
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [text, setText] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingReviews(true);
    setVisibleCount(REVIEWS_PER_PAGE);
    setSubmittedMessage(null);
    setFormError(null);

    api
      .getProductReviews(slug)
      .then((data) => {
        if (!active) return;
        const approvedList = Array.isArray(data?.reviews) ? data.reviews : [];
        setReviews(approvedList);
      })
      .catch(() => {
        if (!active) return;
        setReviews([]);
      })
      .finally(() => {
        if (active) setLoadingReviews(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const stats = useMemo<ReviewSummary>(() => {
    const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    const total = reviews.length;
    if (total === 0) {
      return {
        average_rating: 0,
        review_count: 0,
        rating_counts: counts,
      };
    }
    let sum = 0;
    reviews.forEach((r) => {
      const star = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 1)));
      counts[star] = (counts[star] || 0) + 1;
      sum += star;
    });
    return {
      average_rating: Number((sum / total).toFixed(1)),
      review_count: total,
      rating_counts: counts,
    };
  }, [reviews]);

  useEffect(() => {
    if (!loadingReviews && onSummaryChange) {
      onSummaryChange(stats);
    }
  }, [loadingReviews, stats, onSummaryChange]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);

    if (!file.type.startsWith('image/')) {
      setFormError('Please select a valid image file (JPG, PNG, or WebP).');
      e.target.value = '';
      return;
    }

    setUploadingPhoto(true);
    try {
      const compressed = await compressReviewPhotoToJpeg(file);
      if (compressed.length > 650_000) {
        setFormError('This photo is still too large after compression. Please pick a smaller photo.');
      } else {
        setPhotoUrl(compressed);
      }
    } catch (err: any) {
      setFormError(
        err?.message || 'Unable to process the selected photo. Please try a JPG or PNG image.'
      );
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedCity = city.trim();
    const trimmedText = text.trim();

    if (rating < 1 || rating > 5) {
      setFormError('Please select a star rating between 1 and 5.');
      return;
    }
    if (trimmedName.length < 2) {
      setFormError('Please enter your name.');
      return;
    }
    if (trimmedText.length < 10 || trimmedText.length > 1000) {
      setFormError('Your review must be between 10 and 1000 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createProductReview(slug, {
        name: trimmedName,
        city: trimmedCity,
        rating,
        text: trimmedText,
        photoUrl,
      });

      setName('');
      setCity('');
      setText('');
      setRating(0);
      setHoverRating(0);
      setPhotoUrl(null);
      setShowForm(false);
      setSubmittedMessage(
        res?.message ||
          `Thank you for reviewing ${product.name}! Your review has been submitted and will appear once approved.`
      );
    } catch (err: any) {
      setFormError(err?.message || 'Unable to submit your review right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const visibleReviews = reviews.slice(0, visibleCount);
  const remainingCount = Math.max(0, reviews.length - visibleCount);

  return (
    <section id="customer-reviews" className="pt-8 border-t border-[#E5D9C5]">
      <div className="relative bg-gradient-to-b from-white via-[#FAF6F0]/90 to-white border-2 border-[#D8B572]/65 rounded-3xl p-4 sm:p-8 lg:p-10 shadow-[0_14px_40px_-14px_rgba(58,16,66,0.14)] overflow-hidden space-y-7">
        {/* Top Shimmer Gold Accent Bar */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#3A1042] via-[#B8862D] to-[#2E6F73]" />

        {/* Section Header + Write a Review Button */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E5D9C5] pb-5">
          <div className="space-y-1.5 text-center sm:text-left">
            <h2 className="collection-title-shimmer font-serif-editorial text-3xl sm:text-5xl font-bold leading-tight">
              Customer Reviews for {product.name}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowForm((prev) => !prev);
              setFormError(null);
            }}
            className="btn-royal-shimmer self-center sm:self-auto px-5 py-3 rounded-full bg-gradient-to-r from-[#3A1042] via-[#541860] to-[#3A1042] hover:from-[#8C2D56] hover:to-[#3A1042] text-[#FAF6F0] border border-[#D8B572]/60 text-xs font-extrabold uppercase tracking-[0.14em] flex items-center gap-2 shadow-md cursor-pointer"
          >
            {showForm ? (
              <>
                <X className="w-4 h-4 text-[#F7E3B5]" />
                <span>Close Review Form</span>
              </>
            ) : (
              <>
                <MessageSquarePlus className="w-4 h-4 text-[#F7E3B5]" />
                <span>Write a Review</span>
              </>
            )}
          </button>
        </div>

        {/* Pending Approval Confirmation Banner */}
        {submittedMessage && (
          <div className="p-4 rounded-2xl bg-[#2E6F73]/15 border border-[#2E6F73]/40 text-[#1D4E52] text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 animate-fadeIn">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#2E6F73] shrink-0" />
              <span>{submittedMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSubmittedMessage(null)}
              className="text-xs underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Expandable Write a Review Form */}
        {showForm && (
          <form
            noValidate
            onSubmit={handleSubmitReview}
            className="p-5 sm:p-7 rounded-2xl bg-gradient-to-br from-[#FAF6F0] via-white to-[#F9F3FB] border-2 border-[#D8B572] shadow-lg space-y-5 animate-fadeIn"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5D9C5] pb-3">
              <h3 className="font-serif-editorial text-2xl font-bold text-[#3A1042]">
                Share Your Experience with {getCanonicalProductName(product)}
              </h3>
              <span className="text-[11px] font-semibold text-[#161F33]/65">
                Reviews appear once approved
              </span>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            {/* Star Rating Selector (1-5 Required) */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#161F33]">
                Star Rating (1–5) *
              </label>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = (hoverRating || rating) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => setRating(star)}
                      className="p-1 transition-transform hover:scale-115 cursor-pointer"
                      aria-label={`Rate ${star} out of 5 stars`}
                    >
                      <Star
                        className={`w-7 h-7 transition-colors ${
                          active ? 'fill-[#F59E0B] text-[#F59E0B]' : 'text-gray-300'
                        }`}
                      />
                    </button>
                  );
                })}
                <span className="ml-2 text-xs font-bold text-[#3A1042]">
                  {rating > 0 ? `${rating} / 5 Stars` : 'Select a rating'}
                </span>
              </div>
            </div>

            {/* Name (Required) & City (Optional) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#161F33] mb-1">
                  Your Name *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#B8862D] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Ayesha Khan"
                    className="w-full pl-9 pr-3 py-2.5 bg-white border border-[#E5D9C5] rounded-xl text-xs sm:text-sm focus:outline-none focus:border-[#3A1042]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#161F33] mb-1">
                  City <span className="text-[#161F33]/50 font-normal normal-case">(Optional)</span>
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-[#B8862D] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    maxLength={80}
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g., Lahore, Karachi, Islamabad"
                    className="w-full pl-9 pr-3 py-2.5 bg-white border border-[#E5D9C5] rounded-xl text-xs sm:text-sm focus:outline-none focus:border-[#3A1042]"
                  />
                </div>
              </div>
            </div>

            {/* Review Text (Required, 10-1000 chars) */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold uppercase tracking-wider text-[#161F33]">
                  Your Review * (10–1000 characters)
                </label>
                <span
                  className={`text-[11px] font-mono ${
                    text.trim().length > 1000
                      ? 'text-red-600 font-bold'
                      : 'text-[#161F33]/60'
                  }`}
                >
                  {text.trim().length} / 1000
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={1000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Share your thoughts on fabric quality, embroidery detail, and stitched sizing..."
                className="w-full p-3.5 bg-white border border-[#E5D9C5] rounded-xl text-xs sm:text-sm focus:outline-none focus:border-[#3A1042]"
              />
            </div>

            {/* Optional Photo Upload */}
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#161F33]">
                Add a Photo{' '}
                <span className="text-[#161F33]/50 font-normal normal-case">(Optional)</span>
              </label>

              {photoUrl ? (
                <div className="inline-flex items-center gap-3 p-2.5 bg-white border border-[#D8B572] rounded-xl">
                  <img
                    src={photoUrl}
                    alt="Selected review preview"
                    className="w-16 h-16 object-cover rounded-lg border border-[#E5D9C5]"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoUrl(null)}
                    className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove Photo</span>
                  </button>
                </div>
              ) : (
                <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-[#FAF6F0] border border-dashed border-[#B8862D] rounded-xl text-xs font-semibold text-[#3A1042] cursor-pointer transition-colors">
                  <Camera className="w-4 h-4 text-[#B8862D]" />
                  <span>{uploadingPhoto ? 'Processing photo...' : 'Upload Suit Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto}
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-5 py-2.5 rounded-full border border-[#E5D9C5] bg-white text-xs font-bold uppercase tracking-wider text-[#161F33] hover:bg-[#FAF6F0] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || uploadingPhoto}
                className="btn-royal-shimmer px-6 py-2.5 rounded-full bg-gradient-to-r from-[#B8862D] via-[#D8B572] to-[#B8862D] disabled:opacity-50 text-[#1A051E] text-xs font-extrabold uppercase tracking-wider flex items-center gap-2 shadow-md cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Submitting...' : 'Submit Review'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Loading State */}
        {loadingReviews ? (
          <div className="py-10 text-center text-xs text-[#161F33]/60">Loading reviews...</div>
        ) : stats.review_count === 0 ? (
          /* Empty State: 0 Approved Reviews */
          <div className="py-10 px-4 text-center rounded-2xl bg-[#FAF6F0] border border-[#E5D9C5] space-y-4">
            <p className="font-serif-editorial text-2xl sm:text-3xl font-bold text-[#161F33]">
              No reviews yet — be the first to review this suit
            </p>
            {!showForm && (
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#3A1042] hover:bg-[#8C2D56] text-[#FAF6F0] border border-[#D8B572]/60 text-xs font-extrabold uppercase tracking-[0.14em] transition-colors cursor-pointer shadow-sm"
              >
                <MessageSquarePlus className="w-4 h-4 text-[#F7E3B5]" />
                <span>Write a Review</span>
              </button>
            )}
          </div>
        ) : (
          /* Rating Summary Card + Approved Review Cards */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left (4 Cols): Real Average Rating & Star Breakdown */}
            <div className="lg:col-span-4 p-5 sm:p-6 rounded-2xl bg-gradient-to-b from-[#200626] via-[#3A1042] to-[#1A051E] text-white border border-[#D8B572]/70 shadow-lg space-y-5">
              <div className="text-center space-y-2 border-b border-white/15 pb-4">
                <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#F7E3B5]">
                  Overall Customer Rating
                </span>
                <div className="font-serif-editorial text-5xl sm:text-6xl font-bold text-[#F7E3B5]">
                  {stats.average_rating.toFixed(1)}
                  <span className="text-xl text-white/60 font-normal"> / 5.0</span>
                </div>
                <div className="flex items-center justify-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`w-4 h-4 ${
                        s <= Math.round(stats.average_rating)
                          ? 'fill-[#F59E0B] text-[#F59E0B]'
                          : 'text-white/30'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-xs text-[#FAF6F0]/90 font-semibold">
                  ★ {stats.average_rating.toFixed(1)} ({stats.review_count}{' '}
                  {stats.review_count === 1 ? 'review' : 'reviews'})
                </p>
                <p className="text-xs text-[#FAF6F0]/80">
                  Based on <strong>{stats.review_count}</strong>{' '}
                  {stats.review_count === 1 ? 'review' : 'reviews'}
                </p>
              </div>

              {/* 5-Star to 1-Star Real Breakdown Bars */}
              <div className="space-y-2.5 text-xs">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = stats.rating_counts[star] || 0;
                  const pct =
                    stats.review_count > 0 ? Math.round((count / stats.review_count) * 100) : 0;
                  return (
                    <div key={star} className="flex items-center gap-2.5">
                      <span className="w-12 font-bold text-[#F7E3B5] flex items-center gap-1 shrink-0">
                        <span>{star}</span>
                        <Star className="w-3 h-3 fill-[#F59E0B] text-[#F59E0B]" />
                      </span>
                      <div className="flex-1 h-2 rounded-full bg-white/15 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#B8862D] to-[#F7E3B5] transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-8 text-right text-[11px] text-white/75 font-mono">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right (8 Cols): Approved Reviews (Newest First, 5 at a time) */}
            <div className="lg:col-span-8 space-y-4">
              {visibleReviews.map((rev, idx) => (
                <div
                  key={rev.id}
                  style={{ animationDelay: `${(idx % 5) * 0.15}s` }}
                  className="product-card-animated p-4 sm:p-5 rounded-2xl bg-white border border-[#D8B572]/55 shadow-xs space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#3A1042] to-[#8C2D56] text-[#F7E3B5] font-serif-editorial text-lg font-bold flex items-center justify-center border border-[#D8B572] shrink-0">
                        {rev.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <span className="text-sm font-bold text-[#161F33] block">{rev.name}</span>
                        <div className="text-[11px] text-[#161F33]/60 flex flex-wrap items-center gap-2 mt-0.5">
                          {rev.city && (
                            <>
                              <span>{rev.city}</span>
                              <span>•</span>
                            </>
                          )}
                          <span>{formatReviewDate(rev.createdAt)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Star Rating */}
                    <div className="flex items-center gap-0.5 text-[#F59E0B]">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-3.5 h-3.5 ${
                            s <= rev.rating
                              ? 'fill-[#F59E0B] text-[#F59E0B]'
                              : 'text-gray-300'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-[#161F33]/85 leading-relaxed whitespace-pre-line">
                    {rev.text}
                  </p>

                  {rev.photoUrl && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setPreviewPhoto(rev.photoUrl)}
                        className="rounded-xl overflow-hidden border border-[#D8B572]/70 hover:border-[#3A1042] transition-colors cursor-pointer"
                        title="Click to enlarge photo"
                      >
                        <img
                          src={rev.photoUrl}
                          alt={`Review photo by ${rev.name}`}
                          className="w-24 h-24 sm:w-28 sm:h-28 object-cover"
                        />
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {remainingCount > 0 && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + REVIEWS_PER_PAGE)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#FAF6F0] hover:bg-[#3A1042] text-[#3A1042] hover:text-white border border-[#D8B572] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    <span>Load more ({remainingCount} remaining)</span>
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Photo Lightbox Modal */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 bg-[#161F33]/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            ref={lightboxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-photo-lightbox-title"
            tabIndex={-1}
            className="relative max-w-2xl max-h-[88vh] focus:outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="review-photo-lightbox-title" className="sr-only">
              Customer Review Photo Preview
            </h3>
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-[#161F33] flex items-center justify-center shadow-md cursor-pointer"
              aria-label="Close photo preview"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewPhoto}
              alt="Customer review photo"
              className="max-w-full max-h-[85vh] rounded-2xl border-2 border-[#D8B572] shadow-2xl object-contain bg-white"
            />
          </div>
        </div>
      )}
    </section>
  );
};
