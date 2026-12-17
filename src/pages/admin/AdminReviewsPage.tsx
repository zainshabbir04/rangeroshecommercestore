import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Star,
  Check,
  X,
  Trash2,
  Search,
  RefreshCw,
  AlertTriangle,
  Clock,
  CheckCircle2,
  XCircle,
  MapPin,
  Image as ImageIcon,
  MessageSquare,
} from 'lucide-react';
import { ProductReview, ReviewStatus } from '../../types';
import { api } from '../../services/api';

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

export const AdminReviewsPage: React.FC = () => {
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [counts, setCounts] = useState({ all: 0, pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewStatus>('pending');
  const [searchTerm, setSearchTerm] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewToDelete, setReviewToDelete] = useState<ProductReview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadReviews = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.getAdminReviews({
          status: statusFilter,
          search: searchTerm.trim() || undefined,
        });
        setReviews(res.reviews || []);
        if (res.counts) setCounts(res.counts);
      } catch (err: any) {
        showToast(err?.message || 'Failed to load customer reviews.', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [statusFilter, searchTerm, showToast]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadReviews(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadReviews]);

  const handleStatusChange = async (rev: ProductReview, nextStatus: ReviewStatus) => {
    if (busyId) return;
    setBusyId(rev.id);
    try {
      await api.updateAdminReviewStatus(rev.id, nextStatus);
      await loadReviews(true);
      window.dispatchEvent(new CustomEvent('rer-admin-reviews-updated'));
      const label =
        nextStatus === 'approved'
          ? 'Approved and published to the storefront'
          : nextStatus === 'rejected'
            ? 'Rejected and hidden from the storefront'
            : 'Moved back to pending';
      showToast(`Review by ${rev.name} (${rev.productSlug.toUpperCase()}): ${label}.`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update review status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!reviewToDelete || deleting) return;
    setDeleting(true);
    try {
      const target = reviewToDelete;
      await api.deleteAdminReview(target.id);
      setReviewToDelete(null);
      await loadReviews(true);
      window.dispatchEvent(new CustomEvent('rer-admin-reviews-updated'));
      showToast(`Deleted review by ${target.name} permanently.`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete review.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const statusTabs: Array<{ key: 'all' | ReviewStatus; label: string; count: number }> = [
    { key: 'pending', label: 'Pending Approval', count: counts.pending },
    { key: 'approved', label: 'Approved', count: counts.approved },
    { key: 'rejected', label: 'Rejected', count: counts.rejected },
    { key: 'all', label: 'All Reviews', count: counts.all },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-[#E5D9C5] p-5 rounded-xs">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#8C2D56]">
            Customer Feedback Moderation
          </span>
          <h2 className="font-serif-editorial text-3xl font-bold text-[#161F33]">
            Customer Reviews ({counts.all})
          </h2>
          <p className="text-xs text-[#161F33]/65 mt-0.5">
            New reviews arrive as <strong>Pending</strong> and only appear on product pages after
            you approve them.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadReviews(false)}
          className="px-4 py-2.5 bg-[#FAF6F0] hover:bg-[#F3ECE0] border border-[#E5D9C5] text-[#161F33] text-xs font-semibold uppercase tracking-wider rounded-xs inline-flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#3A1042] ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`p-3.5 rounded-xs text-xs font-semibold flex items-center justify-between gap-2 ${
            toast.type === 'success'
              ? 'bg-[#2E6F73]/15 text-[#2E6F73] border border-[#2E6F73]/30'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Status Filter Tabs & Search */}
      <div className="bg-white border border-[#E5D9C5] p-4 rounded-xs space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {statusTabs.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3.5 py-2 rounded-xs text-xs font-bold uppercase tracking-wider transition-all cursor-pointer inline-flex items-center gap-2 border ${
                  active
                    ? 'bg-[#3A1042] text-white border-[#3A1042]'
                    : 'bg-[#FAF6F0] text-[#161F33] border-[#E5D9C5] hover:border-[#3A1042]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    active
                      ? 'bg-[#D8B572] text-[#161F33]'
                      : tab.key === 'pending' && tab.count > 0
                        ? 'bg-[#C92A2A] text-white'
                        : 'bg-white text-[#3A1042]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search reviews by customer name, city, product slug, or review text..."
            className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
          />
        </div>
      </div>

      {/* Reviews List */}
      <div className="bg-white border border-[#E5D9C5] rounded-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-xs text-[#161F33]/60">Loading reviews...</div>
        ) : reviews.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <MessageSquare className="w-8 h-8 text-[#B8862D]/60 mx-auto" />
            <p className="text-sm font-semibold text-[#161F33]">
              No {statusFilter === 'all' ? '' : statusFilter} reviews found.
            </p>
            <p className="text-xs text-[#161F33]/60">
              Customer reviews submitted on product pages will appear here for moderation.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5D9C5]">
            {reviews.map((rev) => {
              const isBusy = busyId === rev.id;
              return (
                <div
                  key={rev.id}
                  className="p-4 sm:p-5 hover:bg-[#FAF6F0]/50 transition-colors flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                >
                  <div className="space-y-2.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-xs bg-[#3A1042] text-[#F7E3B5] text-[10px] font-bold uppercase tracking-wider">
                        {rev.productSlug}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xs text-[10px] font-bold uppercase tracking-wider ${
                          rev.status === 'approved'
                            ? 'bg-[#2E6F73]/15 text-[#2E6F73]'
                            : rev.status === 'rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-[#B8862D]/20 text-[#8B6217]'
                        }`}
                      >
                        {rev.status === 'approved' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : rev.status === 'rejected' ? (
                          <XCircle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        <span>{rev.status}</span>
                      </span>

                      <div className="flex items-center gap-0.5 ml-1">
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
                        <span className="text-[11px] font-bold text-[#161F33] ml-1">
                          {rev.rating}/5
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#161F33]/75">
                      <strong className="text-sm text-[#161F33]">{rev.name}</strong>
                      {rev.city && (
                        <>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#B8862D]" />
                            {rev.city}
                          </span>
                        </>
                      )}
                      <span>•</span>
                      <span>{formatReviewDate(rev.createdAt)}</span>
                    </div>

                    <p className="text-xs sm:text-sm text-[#161F33]/90 leading-relaxed whitespace-pre-line bg-[#FAF6F0] border border-[#E5D9C5]/80 rounded-xs p-3">
                      {rev.text}
                    </p>

                    {rev.photoUrl && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setPreviewPhoto(rev.photoUrl)}
                          className="group inline-flex items-center gap-2 p-1.5 bg-white border border-[#E5D9C5] hover:border-[#3A1042] rounded-xs cursor-pointer"
                        >
                          <img
                            src={rev.photoUrl}
                            alt={`Review photo by ${rev.name}`}
                            className="w-14 h-14 object-cover rounded-xs"
                          />
                          <span className="text-[11px] font-semibold text-[#3A1042] pr-2 inline-flex items-center gap-1">
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>View Photo</span>
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap lg:flex-col items-center lg:items-stretch gap-2 shrink-0 lg:w-36">
                    {rev.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(rev, 'approved')}
                        className="px-3 py-2 bg-[#2E6F73] hover:bg-[#23585B] disabled:opacity-45 text-white text-xs font-bold uppercase tracking-wider rounded-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Saving...' : 'Approve'}</span>
                      </button>
                    )}

                    {rev.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(rev, 'rejected')}
                        className="px-3 py-2 bg-[#B8862D]/15 hover:bg-[#B8862D] hover:text-white disabled:opacity-45 text-[#8B6217] border border-[#B8862D]/40 text-xs font-bold uppercase tracking-wider rounded-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setReviewToDelete(rev)}
                      className="px-3 py-2 bg-red-50 hover:bg-red-600 hover:text-white disabled:opacity-45 text-red-700 border border-red-200 text-xs font-bold uppercase tracking-wider rounded-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Photo Lightbox */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 bg-[#161F33]/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="relative max-w-2xl max-h-[88vh]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-[#161F33] flex items-center justify-center shadow-md cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewPhoto}
              alt="Customer review photo"
              className="max-w-full max-h-[85vh] rounded-md border-2 border-[#D8B572] shadow-2xl object-contain bg-white"
            />
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {reviewToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            onClick={() => !deleting && setReviewToDelete(null)}
            className="fixed inset-0 bg-[#161F33]/65 backdrop-blur-xs"
          />
          <div className="relative z-10 w-full max-w-md bg-white border-2 border-red-300 rounded-xs shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-full bg-red-100 text-red-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33]">
                  Delete Review Permanently?
                </h3>
                <p className="text-xs text-[#161F33]/75 mt-1">
                  This will permanently remove the review by{' '}
                  <strong>{reviewToDelete.name}</strong> for{' '}
                  <strong className="uppercase">{reviewToDelete.productSlug}</strong>. This action
                  cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setReviewToDelete(null)}
                className="px-4 py-2 border border-[#E5D9C5] bg-white text-xs font-semibold uppercase tracking-wider rounded-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete Review'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
