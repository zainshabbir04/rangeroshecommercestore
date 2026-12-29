import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plus,
  Minus,
  Edit3,
  Trash2,
  Upload,
  X,
  Check,
  Star,
  Eye,
  EyeOff,
  AlertTriangle,
  Image as ImageIcon,
  Video,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  GripVertical,
} from 'lucide-react';
import { Product, STANDARD_SIZES } from '../../types';
import { api, formatPrice } from '../../services/api';
import { SIZE_SHIRT_LENGTHS, normalizeSizeShirtLengths } from '../../constants/store';
import { UniversalVideoPlayer } from '../../components/common/UniversalVideoPlayer';

interface ProductFormState {
  id?: number;
  name: string;
  sku: string;
  collection_name: string;
  category: string;
  regular_price: string;
  discounted_price: string;
  overview: string;
  product_type_detail: string;
  color_name: string;
  fabric: string;
  fit: string;
  embroidered_details: string;
  suit_stitching: string;
  outfit_architecture: string;
  wash_care: string;
  color_disclaimer: string;
  video_url: string;
  is_featured: boolean;
  is_new_arrival: boolean;
  is_published: boolean;
  sort_order: string;
  available_stock: string;
  low_stock_threshold: string;
  size_stock: Record<string, number>;
  size_shirt_lengths: Record<string, string>;
  images: string[];
  sizes_input: string;
  colors_input: string;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  sku: '',
  collection_name: 'Rang e Rosh Pret Collection',
  category: '2-Piece Stitched Suit',
  regular_price: '',
  discounted_price: '',
  overview: '',
  product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
  color_name: '',
  fabric: 'Premium Cambric Fabric',
  fit: 'Relaxed / Straight Fit',
  embroidered_details: '',
  suit_stitching: '',
  outfit_architecture: '',
  wash_care: '',
  color_disclaimer:
    'Actual product colors may vary slightly from the images shown due to photographic lighting or device screen settings.',
  video_url: '',
  is_featured: true,
  is_new_arrival: true,
  is_published: true,
  sort_order: '',
  available_stock: '12',
  low_stock_threshold: '5',
  size_stock: {
    Small: 3,
    Medium: 3,
    Large: 3,
    'Extra Large': 3,
  },
  size_shirt_lengths: {
    ...SIZE_SHIRT_LENGTHS,
  },
  images: [],
  sizes_input: 'Small, Medium, Large, Extra Large',
  colors_input: '',
};

const SHORT_SIZE_LABEL: Record<string, string> = {
  Small: 'S',
  Medium: 'M',
  Large: 'L',
  'Extra Large': 'XL',
};

export const AdminProductsPage: React.FC = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyStockKey, setBusyStockKey] = useState<string | null>(null);
  const [busyToggleKey, setBusyToggleKey] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [draggedProductId, setDraggedProductId] = useState<number | null>(null);
  const [dragOverProductId, setDragOverProductId] = useState<number | null>(null);
  const [draggedImageIdx, setDraggedImageIdx] = useState<number | null>(null);
  const [dragOverImageIdx, setDragOverImageIdx] = useState<number | null>(null);

  // Confirmation Dialog state for Delete Product
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setSaveFeedback({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setSaveFeedback(null), 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadProducts = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getAdminProducts();
      setProducts(res.products || []);
    } catch (err: any) {
      if (!silent) {
        showToast(err?.message || 'Failed to load products catalog.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadProducts(false);
  }, [loadProducts]);

  useEffect(() => {
    const handleStorage = () => {
      loadProducts(true);
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, [loadProducts]);

  const categories = React.useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))),
    [products]
  );

  const filteredProducts = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.color_name.toLowerCase().includes(q)
      );
    });
  }, [products, searchTerm, categoryFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedProducts = React.useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, safePage]);

  const openCreateModal = () => {
    const existingSkus = new Set(products.map((p) => String(p.sku || '').toUpperCase()));
    let nextNum = products.length + 1;
    let candidateSku = `RER-PRET-${String(nextNum).padStart(2, '0')}`;
    while (existingSkus.has(candidateSku)) {
      nextNum += 1;
      candidateSku = `RER-PRET-${String(nextNum).padStart(2, '0')}`;
    }
    setForm({
      ...EMPTY_FORM,
      sku: candidateSku,
      sort_order: String(products.length + 1),
    });
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (prod: Product) => {
    const rawMap = prod.inventory.size_stock || {};
    const fallbackPerSize = Math.max(0, Math.floor((prod.inventory.available_stock ?? 0) / 4));
    const resolvedSizeStock: Record<string, number> = {
      Small: Number(rawMap.Small ?? fallbackPerSize),
      Medium: Number(rawMap.Medium ?? fallbackPerSize),
      Large: Number(rawMap.Large ?? fallbackPerSize),
      'Extra Large': Number(rawMap['Extra Large'] ?? fallbackPerSize),
    };
    const totalFromSizes = Object.values(resolvedSizeStock).reduce((s, n) => s + n, 0);

    const currentIdx = products.findIndex((p) => p.id === prod.id);
    const resolvedPos =
      typeof prod.sort_order === 'number' && prod.sort_order > 0
        ? prod.sort_order
        : currentIdx >= 0
          ? currentIdx + 1
          : 1;

    setForm({
      id: prod.id,
      name: prod.name,
      sku: prod.sku,
      collection_name: prod.collection_name,
      category: prod.category,
      regular_price: String(prod.regular_price),
      discounted_price: prod.discounted_price !== null ? String(prod.discounted_price) : '',
      overview: prod.overview,
      product_type_detail: prod.product_type_detail,
      color_name: prod.color_name,
      fabric: prod.fabric,
      fit: prod.fit,
      embroidered_details: prod.embroidered_details,
      suit_stitching: prod.suit_stitching,
      outfit_architecture: prod.outfit_architecture,
      wash_care: prod.wash_care,
      color_disclaimer: prod.color_disclaimer,
      video_url: prod.video_url || '',
      is_featured: prod.is_featured,
      is_new_arrival: prod.is_new_arrival,
      is_published: prod.is_published,
      sort_order: String(resolvedPos),
      available_stock: String(totalFromSizes),
      low_stock_threshold: String(prod.inventory.low_stock_threshold),
      size_stock: resolvedSizeStock,
      size_shirt_lengths: normalizeSizeShirtLengths(prod.size_shirt_lengths),
      images: prod.images.map((i) => i.image_url),
      sizes_input: STANDARD_SIZES.join(', '),
      colors_input: prod.colors.join('\n'),
    });
    setFormError(null);
    setEditorOpen(true);
  };

  const updateFormSizeStock = (size: string, nextVal: number) => {
    const clamped = Math.max(0, Math.floor(nextVal));
    setForm((prev) => {
      const updatedMap = {
        ...prev.size_stock,
        [size]: clamped,
      };
      const total = Object.values(updatedMap).reduce((s, n) => s + n, 0);
      return {
        ...prev,
        size_stock: updatedMap,
        available_stock: String(total),
      };
    });
  };

  const updateFormSizeShirtLength = (size: string, nextVal: string) => {
    setForm((prev) => ({
      ...prev,
      size_shirt_lengths: {
        ...prev.size_shirt_lengths,
        [size]: nextVal,
      },
    }));
  };

  const handleQuickTableSizeDelta = async (
    prod: Product,
    size: string,
    mode: 'increase' | 'decrease'
  ) => {
    const currentVal = Number(prod.inventory.size_stock?.[size] ?? 0);
    if (mode === 'decrease' && currentVal <= 0) return;
    const key = `${prod.id}::${size}`;
    if (busyStockKey === key) return;
    setBusyStockKey(key);
    try {
      const res = await api.adjustInventory(prod.id, {
        mode,
        quantity: 1,
        size,
        note: `Quick ${mode} (1 unit) for ${size} from Products table`,
      });
      setProducts((prev) => prev.map((p) => (p.id === prod.id ? res.product : p)));
      const nextVal = Number(res.product.inventory.size_stock?.[size] ?? 0);
      showToast(`Updated ${size} stock for "${prod.name}" to ${nextVal} units.`);
    } catch (err: any) {
      showToast(err?.message || `Failed to update ${size} stock for "${prod.name}".`, 'error');
    } finally {
      setBusyStockKey(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingImages(true);
    setFormError(null);
    try {
      const res = await api.uploadFiles(files);
      setForm((prev) => ({
        ...prev,
        images: [...prev.images, ...res.urls],
      }));
    } catch (err: any) {
      setFormError(err.message || 'Image upload failed');
    } finally {
      setUploadingImages(false);
      e.target.value = '';
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingVideo(true);
    setFormError(null);
    try {
      const res = await api.uploadFiles(files);
      if (res.urls && res.urls.length > 0) {
        setForm((prev) => ({
          ...prev,
          video_url: res.urls[0],
        }));
      }
    } catch (err: any) {
      setFormError(err.message || 'Video upload failed');
    } finally {
      setUploadingVideo(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    if (!newImageUrl.trim()) return;
    setForm((prev) => ({
      ...prev,
      images: [...prev.images, newImageUrl.trim()],
    }));
    setNewImageUrl('');
  };

  const handleRemoveImage = (index: number) => {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  };

  const handleMakePrimary = (index: number) => {
    handleMoveImage(index, 0);
  };

  const handleMoveImage = (fromIndex: number, toIndex: number) => {
    setForm((prev) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.images.length ||
        toIndex >= prev.images.length
      ) {
        return prev;
      }
      const copy = [...prev.images];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      return { ...prev, images: copy };
    });
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);

    try {
      const sizes = form.sizes_input
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const colors = form.colors_input
        .split(/\r?\n/)
        .map((c) => c.trim())
        .filter(Boolean);

      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim(),
        collection_name: form.collection_name.trim(),
        category: form.category.trim(),
        regular_price: Number(form.regular_price),
        discounted_price: form.discounted_price.trim() ? Number(form.discounted_price) : null,
        overview: form.overview.trim(),
        product_type_detail: form.product_type_detail.trim(),
        color_name: form.color_name.trim() || colors[0] || '',
        fabric: form.fabric.trim(),
        fit: form.fit.trim() || sizes[0] || 'Relaxed / Straight Fit',
        embroidered_details: form.embroidered_details.trim(),
        suit_stitching: form.suit_stitching.trim(),
        outfit_architecture: form.outfit_architecture.trim(),
        wash_care: form.wash_care.trim(),
        color_disclaimer: form.color_disclaimer.trim(),
        video_url: form.video_url.trim() || null,
        is_featured: form.is_featured,
        is_new_arrival: form.is_new_arrival,
        is_published: form.is_published,
        sort_order: form.sort_order.trim() ? Math.max(1, Math.floor(Number(form.sort_order))) : undefined,
        available_stock: Object.values(form.size_stock).reduce((s, n) => s + n, 0),
        low_stock_threshold: Number(form.low_stock_threshold),
        size_stock: form.size_stock,
        size_shirt_lengths: normalizeSizeShirtLengths(form.size_shirt_lengths),
        images: form.images,
        sizes: sizes.length > 0 ? sizes : [...STANDARD_SIZES],
        colors: colors.length > 0 ? colors : [form.color_name.trim()].filter(Boolean),
      };

      const regPriceNum = Number(form.regular_price);
      if (isNaN(regPriceNum) || regPriceNum <= 0) {
        setFormError('Regular price must be greater than 0.');
        setSaving(false);
        return;
      }
      const discPriceNum = form.discounted_price.trim() ? Number(form.discounted_price) : null;
      if (discPriceNum !== null && (isNaN(discPriceNum) || discPriceNum <= 0 || discPriceNum >= regPriceNum)) {
        setFormError('Discounted price must be greater than 0 and less than the regular price.');
        setSaving(false);
        return;
      }

      if (form.id) {
        const res = await api.updateProduct(form.id, payload);
        setProducts((prev) => prev.map((p) => (p.id === form.id ? res.product : p)));
        await loadProducts(true);
        showToast(`Saved changes to "${payload.name}" (${payload.available_stock} units in stock).`);
      } else {
        const res = await api.createProduct(payload);
        setProducts((prev) => [...prev, res.product]);
        await loadProducts(true);
        showToast(`Added new product "${payload.name}" to the Pret Collection.`);
      }

      setEditorOpen(false);
    } catch (err: any) {
      setFormError(err.message || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggle = async (
    prod: Product,
    field: 'is_published' | 'is_featured'
  ) => {
    const key = `${prod.id}::${field}`;
    if (busyToggleKey === key) return;
    setBusyToggleKey(key);
    try {
      const res = await api.updateProduct(prod.id, {
        [field]: !prod[field],
      });
      setProducts((prev) => prev.map((p) => (p.id === prod.id ? res.product : p)));
      showToast(
        `Updated "${prod.name}" (${field === 'is_published' ? (!prod.is_published ? 'Published' : 'Unpublished') : !prod.is_featured ? 'Featured' : 'Unfeatured'}).`
      );
    } catch (err: any) {
      showToast(err?.message || `Failed to update "${prod.name}".`, 'error');
    } finally {
      setBusyToggleKey(null);
    }
  };

  const confirmDeleteProduct = async () => {
    if (!productToDelete || deleting) return;
    setDeleting(true);
    try {
      const deletedName = productToDelete.name;
      await api.deleteProduct(productToDelete.id);
      setProducts((prev) =>
        prev
          .filter((p) => p.id !== productToDelete.id)
          .map((p, idx) => ({ ...p, sort_order: idx + 1 }))
      );
      setProductToDelete(null);
      showToast(`Deleted "${deletedName}" from the catalog.`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete product.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const applyNewProductOrder = async (nextList: Product[], successMessage: string) => {
    if (reordering) return;
    const previous = products;
    const normalizedOptimistic = nextList.map((p, idx) => ({
      ...p,
      sort_order: idx + 1,
    }));
    setProducts(normalizedOptimistic);
    setReordering(true);
    try {
      const res = await api.reorderProducts(normalizedOptimistic.map((p) => p.id));
      if (Array.isArray(res?.products) && res.products.length > 0) {
        setProducts(res.products);
      }
      showToast(successMessage);
    } catch (err: any) {
      setProducts(previous);
      showToast(err?.message || 'Failed to save new product position.', 'error');
    } finally {
      setReordering(false);
    }
  };

  const handleMovePosition = async (prod: Product, direction: 'up' | 'down') => {
    if (reordering) return;
    const currentIdx = products.findIndex((p) => p.id === prod.id);
    if (currentIdx === -1) return;
    const targetIdx = direction === 'up' ? currentIdx - 1 : currentIdx + 1;
    if (targetIdx < 0 || targetIdx >= products.length) return;
    const nextList = [...products];
    const [moved] = nextList.splice(currentIdx, 1);
    nextList.splice(targetIdx, 0, moved);
    await applyNewProductOrder(
      nextList,
      `Moved "${prod.name}" to position #${targetIdx + 1}. Storefront order updated!`
    );
  };

  const handleJumpToPosition = async (prod: Product, targetPosition: number) => {
    if (reordering) return;
    const currentIdx = products.findIndex((p) => p.id === prod.id);
    if (currentIdx === -1) return;
    const targetIdx = Math.max(0, Math.min(products.length - 1, targetPosition - 1));
    if (targetIdx === currentIdx) return;
    const nextList = [...products];
    const [moved] = nextList.splice(currentIdx, 1);
    nextList.splice(targetIdx, 0, moved);
    await applyNewProductOrder(
      nextList,
      `Moved "${prod.name}" to position #${targetIdx + 1}. Storefront order updated!`
    );
  };

  const isFilteredView = Boolean(searchTerm.trim()) || categoryFilter !== 'All';

  const handleRowDragStart = (e: React.DragEvent<HTMLTableRowElement>, productId: number) => {
    if (reordering || isFilteredView) {
      e.preventDefault();
      return;
    }
    setDraggedProductId(productId);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', String(productId));
    } catch {
      // ignore dataTransfer restrictions
    }
  };

  const handleRowDragOver = (e: React.DragEvent<HTMLTableRowElement>, targetId: number) => {
    if (draggedProductId === null || draggedProductId === targetId || reordering || isFilteredView) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverProductId !== targetId) {
      setDragOverProductId(targetId);
    }
  };

  const handleRowDrop = async (e: React.DragEvent<HTMLTableRowElement>, targetId: number) => {
    e.preventDefault();
    const sourceId = draggedProductId;
    setDraggedProductId(null);
    setDragOverProductId(null);
    if (sourceId === null || sourceId === targetId || reordering || isFilteredView) return;

    const sourceIdx = products.findIndex((p) => p.id === sourceId);
    const targetIdx = products.findIndex((p) => p.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1 || sourceIdx === targetIdx) return;

    const nextList = [...products];
    const [moved] = nextList.splice(sourceIdx, 1);
    nextList.splice(targetIdx, 0, moved);
    await applyNewProductOrder(
      nextList,
      `Moved "${moved.name}" to position #${targetIdx + 1}. Storefront order updated!`
    );
  };

  const handleRowDragEnd = () => {
    setDraggedProductId(null);
    setDragOverProductId(null);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-[#E5D9C5] p-5 rounded-xs">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#8C2D56]">
            Catalog & Variant Control
          </span>
          <h2 className="font-serif-editorial text-3xl font-bold text-[#161F33]">
            Products Management ({products.length})
          </h2>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-5 py-3 bg-[#3A1042] hover:bg-[#8C2D56] text-white text-xs font-semibold uppercase tracking-wider rounded-xs flex items-center gap-2 self-start sm:self-auto cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4 text-[#D8B572]" />
          <span>Add New Product</span>
        </button>
      </div>

      {saveFeedback && (
        <div
          className={`p-3.5 rounded-xs text-xs font-semibold flex items-center justify-between gap-2 ${
            saveFeedback.type === 'success'
              ? 'bg-[#2E6F73]/15 text-[#2E6F73] border border-[#2E6F73]/30'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {saveFeedback.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{saveFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveFeedback(null)}
            className="underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Category Filter Bar */}
      <div className="bg-white border border-[#E5D9C5] p-3.5 rounded-xs flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Search products by Name, SKU, Category, or Color..."
            className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter products by category"
          className="py-2 px-3 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs font-semibold text-[#161F33] sm:w-56"
        >
          <option value="All">All Categories ({products.length})</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        {(searchTerm || categoryFilter !== 'All') && (
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setCategoryFilter('All');
              setPage(1);
            }}
            className="text-xs text-[#8C2D56] font-semibold hover:underline cursor-pointer px-2"
          >
            Reset
          </button>
        )}
      </div>

      {/* Products Table */}
      <div className="bg-white border border-[#E5D9C5] rounded-xs overflow-hidden">
        {!loading && products.length > 1 && (
          <div className="px-4 py-2.5 bg-[#FAF6F0] border-b border-[#E5D9C5] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#161F33]/80">
            <div className="flex items-center gap-2">
              <GripVertical className="w-3.5 h-3.5 text-[#B8862D] shrink-0" />
              <span>
                <strong>Storefront Display Order:</strong> Use the <strong>Position</strong>{' '}
                dropdown, <strong>↑ / ↓</strong> arrows
                {!isFilteredView ? ', or drag & drop rows' : ''} to change how products appear on
                your live store.
              </span>
            </div>
            {reordering && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#3A1042] text-[#F7E3B5] font-bold animate-pulse">
                Saving position...
              </span>
            )}
          </div>
        )}
        {loading ? (
          <div className="p-12 text-center text-xs text-[#161F33]/60">Loading catalog...</div>
        ) : paginatedProducts.length === 0 ? (
          <div className="p-12 text-center text-xs text-[#161F33]/65">
            No products match your current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F3ECE0] border-b border-[#E5D9C5] text-[#161F33]/75 uppercase tracking-wider">
                  <th className="py-3 px-2.5 text-center whitespace-nowrap">Position</th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3">SKU &amp; Category</th>
                  <th className="py-3 px-3">Pricing</th>
                  <th className="py-3 px-3">Sizes &amp; Color</th>
                  <th className="py-3 px-3">Stock</th>
                  <th className="py-3 px-2 text-center">Featured</th>
                  <th className="py-3 px-2 text-center">Published</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5D9C5]">
                {paginatedProducts.map((prod) => {
                  const globalIdx = products.findIndex((p) => p.id === prod.id);
                  const currentPosition = globalIdx >= 0 ? globalIdx + 1 : 1;
                  const isFirst = globalIdx <= 0;
                  const isLast = globalIdx === -1 || globalIdx >= products.length - 1;
                  const isDragging = draggedProductId === prod.id;
                  const isDragOver = dragOverProductId === prod.id && draggedProductId !== prod.id;
                  return (
                    <tr
                      key={prod.id}
                      draggable={!reordering && !isFilteredView}
                      onDragStart={(e) => handleRowDragStart(e, prod.id)}
                      onDragOver={(e) => handleRowDragOver(e, prod.id)}
                      onDrop={(e) => handleRowDrop(e, prod.id)}
                      onDragEnd={handleRowDragEnd}
                      className={`transition-colors ${
                        isDragging
                          ? 'opacity-45 bg-[#F3ECE0]'
                          : isDragOver
                            ? 'bg-[#3A1042]/10 ring-2 ring-inset ring-[#B8862D]'
                            : 'hover:bg-[#FAF6F0]/70'
                      }`}
                    >
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <div className="flex flex-col items-center gap-1.5">
                          <div className="flex items-center gap-1">
                            <span
                              title={
                                isFilteredView
                                  ? 'Clear search/filter to drag rows'
                                  : 'Drag row to reorder'
                              }
                              className={`p-0.5 rounded ${
                                isFilteredView || reordering
                                  ? 'text-gray-300 cursor-not-allowed'
                                  : 'text-[#B8862D] hover:bg-[#3A1042]/10 cursor-grab active:cursor-grabbing'
                              }`}
                            >
                              <GripVertical className="w-3.5 h-3.5" />
                            </span>
                            <select
                              aria-label={`Position for ${prod.name}`}
                              value={currentPosition}
                              disabled={reordering}
                              onChange={(e) =>
                                handleJumpToPosition(prod, Number(e.target.value))
                              }
                              className="px-1.5 py-1 bg-[#FAF6F0] border border-[#D8B572] rounded-xs font-mono text-[11px] font-extrabold text-[#3A1042] cursor-pointer disabled:opacity-45 focus:outline-none focus:border-[#3A1042]"
                              title="Jump directly to any position"
                            >
                              {products.map((_, idx) => (
                                <option key={idx + 1} value={idx + 1}>
                                  #{idx + 1}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={reordering || isFirst}
                              onClick={() => handleMovePosition(prod, 'up')}
                              title={`Move ${prod.name} up`}
                              className="w-6 h-5 rounded-xs bg-[#FAF6F0] border border-[#E5D9C5] hover:bg-[#3A1042] hover:text-white hover:border-[#3A1042] disabled:opacity-30 disabled:cursor-not-allowed text-[#161F33] flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={reordering || isLast}
                              onClick={() => handleMovePosition(prod, 'down')}
                              title={`Move ${prod.name} down`}
                              className="w-6 h-5 rounded-xs bg-[#FAF6F0] border border-[#E5D9C5] hover:bg-[#3A1042] hover:text-white hover:border-[#3A1042] disabled:opacity-30 disabled:cursor-not-allowed text-[#161F33] flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={prod.primary_image}
                          alt={prod.name}
                          className="w-10 h-14 rounded-xs object-cover object-top border border-[#E5D9C5] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-serif-editorial text-lg font-bold text-[#161F33] leading-tight">
                            {prod.name}
                          </div>
                          <div className="text-[11px] text-[#8C2D56] whitespace-nowrap">
                            {prod.images.length} photos
                            {prod.video_url ? ' + video' : ''}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="font-mono font-semibold text-[#3A1042] whitespace-nowrap">
                        {prod.sku}
                      </div>
                      <div className="text-[11px] text-[#161F33]/65">{prod.category}</div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-bold text-[#3A1042]">
                        {formatPrice(prod.effective_price)}
                      </div>
                      {prod.discounted_price && prod.discounted_price < prod.regular_price && (
                        <div className="text-[11px] text-gray-400 line-through">
                          {formatPrice(prod.regular_price)}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 w-[225px] max-w-[235px]">
                      <div
                        className="truncate font-semibold text-[#161F33] mb-1.5 text-[11px]"
                        title={prod.color_name}
                      >
                        {prod.color_name}
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {STANDARD_SIZES.map((sz) => {
                          const st = Number(prod.inventory.size_stock?.[sz] ?? 0);
                          const isStockBusy = busyStockKey === `${prod.id}::${sz}`;
                          return (
                            <div
                              key={sz}
                              title={`${sz}: ${st} in stock`}
                              className="flex items-center justify-between gap-1 px-1.5 py-1 rounded bg-[#FAF6F0] border border-[#E5D9C5]"
                            >
                              <span className="text-[10px] font-bold text-[#161F33]">
                                {SHORT_SIZE_LABEL[sz] || sz}
                              </span>
                              <div className="inline-flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isStockBusy || st <= 0}
                                  onClick={() => handleQuickTableSizeDelta(prod, sz, 'decrease')}
                                  className="w-5 h-5 rounded bg-[#8C2D56] hover:bg-[#6e2142] disabled:opacity-35 text-white flex items-center justify-center cursor-pointer"
                                  title={`Decrease ${sz}`}
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>
                                <span
                                  className={`min-w-[16px] text-center font-mono text-[11px] font-extrabold ${
                                    st <= 0 ? 'text-red-600' : 'text-[#3A1042]'
                                  }`}
                                >
                                  {st}
                                </span>
                                <button
                                  type="button"
                                  disabled={isStockBusy}
                                  onClick={() => handleQuickTableSizeDelta(prod, sz, 'increase')}
                                  className="w-5 h-5 rounded bg-[#2E6F73] hover:bg-[#23585B] disabled:opacity-35 text-white flex items-center justify-center cursor-pointer"
                                  title={`Increase ${sz}`}
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-1 rounded-xs text-[10px] font-semibold uppercase tracking-wider inline-block ${
                          prod.inventory.stock_status === 'Out of Stock'
                            ? 'bg-red-100 text-red-700'
                            : prod.inventory.stock_status === 'Low Stock'
                              ? 'bg-[#B8862D]/20 text-[#B8862D]'
                              : 'bg-[#2E6F73]/15 text-[#2E6F73]'
                        }`}
                      >
                        {prod.inventory.stock_status} ({prod.inventory.available_stock})
                      </span>
                    </td>

                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        disabled={busyToggleKey === `${prod.id}::is_featured`}
                        onClick={() => handleQuickToggle(prod, 'is_featured')}
                        className={`p-1.5 rounded-full cursor-pointer transition-colors disabled:opacity-45 ${
                          prod.is_featured
                            ? 'bg-[#B8862D]/20 text-[#B8862D]'
                            : 'bg-gray-100 text-gray-400'
                        }`}
                        title="Toggle Featured"
                      >
                        <Star className="w-4 h-4 fill-current" />
                      </button>
                    </td>

                    <td className="py-3 px-2 text-center">
                      <button
                        type="button"
                        disabled={busyToggleKey === `${prod.id}::is_published`}
                        onClick={() => handleQuickToggle(prod, 'is_published')}
                        className={`p-1.5 rounded-full cursor-pointer transition-colors disabled:opacity-45 ${
                          prod.is_published
                            ? 'bg-[#2E6F73]/15 text-[#2E6F73]'
                            : 'bg-gray-100 text-gray-400'
                        }`}
                        title={prod.is_published ? 'Published (Click to Unpublish)' : 'Unpublished'}
                      >
                        {prod.is_published ? (
                          <Eye className="w-4 h-4" />
                        ) : (
                          <EyeOff className="w-4 h-4" />
                        )}
                      </button>
                    </td>

                    <td className="py-3 px-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(prod)}
                        className="px-2.5 py-1.5 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setProductToDelete(prod)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-xs cursor-pointer align-middle"
                        title="Delete Product"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && filteredProducts.length > 0 && (
          <div className="px-4 py-3 bg-[#FAF6F0] border-t border-[#E5D9C5] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#161F33]/75">
            <span>
              Showing <strong>{(safePage - 1) * pageSize + 1}</strong>–
              <strong>{Math.min(safePage * pageSize, filteredProducts.length)}</strong> of{' '}
              <strong>{filteredProducts.length}</strong> products
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 bg-white border border-[#E5D9C5] rounded-xs font-semibold inline-flex items-center gap-1 hover:border-[#3A1042] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="font-mono font-bold text-[#3A1042]">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 bg-white border border-[#E5D9C5] rounded-xs font-semibold inline-flex items-center gap-1 hover:border-[#3A1042] disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div
            onClick={() => setEditorOpen(false)}
            className="fixed inset-0 bg-[#161F33]/65 backdrop-blur-xs"
          />

          <div className="relative z-10 w-full max-w-4xl bg-white border-2 border-[#B8862D] rounded-xs shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="p-5 bg-[#3A1042] text-white flex items-center justify-between">
              <h3 className="font-serif-editorial text-2xl font-bold">
                {form.id ? `Edit Product: ${form.name}` : 'Add New Pret Product'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1 hover:bg-white/10 rounded-full cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-6 overflow-y-auto space-y-6 text-xs">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 font-medium rounded-xs">
                  {formError}
                </div>
              )}

              {/* Basic Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g., ANNA"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Unique SKU *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="RER-PRET-ANNA-01"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Category *
                  </label>
                  <input
                    type="text"
                    required
                    list="rer-product-categories"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    placeholder="2-Piece Stitched Suit"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                  <datalist id="rer-product-categories">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Regular Price (Rs) *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={form.regular_price}
                    onChange={(e) => setForm({ ...form, regular_price: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Discounted Price (Optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.discounted_price}
                    onChange={(e) => setForm({ ...form, discounted_price: e.target.value })}
                    placeholder="Leave blank if no discount"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Display Position (#)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, form.id ? products.length : products.length + 1)}
                    value={form.sort_order}
                    onChange={(e) => setForm({ ...form, sort_order: e.target.value })}
                    placeholder={`1 to ${Math.max(1, form.id ? products.length : products.length + 1)}`}
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#D8B572] rounded-xs font-mono font-bold text-[#3A1042]"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Total Available Stock (Sum of Sizes)
                  </label>
                  <input
                    type="number"
                    readOnly
                    value={form.available_stock}
                    className="w-full p-2.5 bg-[#F3ECE0] border border-[#E5D9C5] rounded-xs font-extrabold text-[#3A1042]"
                  />
                </div>
              </div>

              {/* Per-Size Stock Quantities (Small, Medium, Large, Extra Large) */}
              <div className="p-4 bg-[#FAF6F0] border-2 border-[#D8B572]/60 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#3A1042] block">
                      Sizes, Stock &amp; Shirt Lengths (Small, Medium, Large, Extra Large)
                    </span>
                    <span className="text-[11px] text-[#161F33]/70">
                      Set stock units and custom shirt length (shown on S / M / L / XL buttons) for each size
                    </span>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-[#3A1042] text-[#F7E3B5] text-xs font-bold">
                    Total Stock: {form.available_stock} units
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  {STANDARD_SIZES.map((sz) => {
                    const qty = Number(form.size_stock[sz] ?? 0);
                    return (
                      <div
                        key={sz}
                        className="p-3 rounded-lg bg-white border border-[#E5D9C5] flex flex-col gap-2 shadow-2xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-[#161F33]">{sz}</span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              qty <= 0
                                ? 'bg-red-100 text-red-700'
                                : 'bg-[#2E6F73]/15 text-[#2E6F73]'
                            }`}
                          >
                            {qty <= 0 ? 'Out' : `${qty} pcs`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateFormSizeStock(sz, qty - 1)}
                            disabled={qty <= 0}
                            className="w-8 h-8 rounded bg-[#8C2D56] hover:bg-[#6e2142] disabled:opacity-35 text-white flex items-center justify-center cursor-pointer shrink-0"
                            title={`Decrease ${sz}`}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={qty}
                            onChange={(e) => updateFormSizeStock(sz, Number(e.target.value) || 0)}
                            className="w-full p-1.5 text-center font-mono text-sm font-extrabold bg-[#FAF6F0] border border-[#E5D9C5] rounded"
                          />
                          <button
                            type="button"
                            onClick={() => updateFormSizeStock(sz, qty + 1)}
                            className="w-8 h-8 rounded bg-[#2E6F73] hover:bg-[#23585B] text-white flex items-center justify-center cursor-pointer shrink-0"
                            title={`Increase ${sz}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="pt-2 border-t border-[#E5D9C5]/70 space-y-1">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-[#8C2D56]">
                            Shirt Length
                          </label>
                          <input
                            type="text"
                            value={form.size_shirt_lengths[sz] ?? SIZE_SHIRT_LENGTHS[sz] ?? ''}
                            onChange={(e) => updateFormSizeShirtLength(sz, e.target.value)}
                            placeholder={SIZE_SHIRT_LENGTHS[sz] || '40"'}
                            className="w-full px-2 py-1.5 text-center font-mono text-xs font-bold bg-[#FAF6F0] border border-[#E5D9C5] rounded focus:outline-none focus:border-[#3A1042]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Variants: Sizes, Colors, Fabric, Fit */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E5D9C5]">
                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Available Sizes / Fit Options (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={form.sizes_input}
                    onChange={(e) => setForm({ ...form, sizes_input: e.target.value })}
                    placeholder="e.g., Small, Medium, Large OR Relaxed / Straight Fit"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Color Description *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.color_name}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        color_name: e.target.value,
                        colors_input: e.target.value,
                      })
                    }
                    placeholder="e.g., Classic Black with Ivory/Off-White Embroidery"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Fabric
                  </label>
                  <input
                    type="text"
                    value={form.fabric}
                    onChange={(e) => setForm({ ...form, fabric: e.target.value })}
                    placeholder="e.g., Premium Cambric Fabric"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    Silhouette / Fit
                  </label>
                  <input
                    type="text"
                    value={form.fit}
                    onChange={(e) => setForm({ ...form, fit: e.target.value })}
                    placeholder="e.g., Relaxed / Straight Fit"
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>
              </div>

              {/* Multiple Product Images Upload & Management */}
              <div className="pt-4 border-t border-[#E5D9C5] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold uppercase tracking-wider text-[#161F33] flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-[#B8862D]" />
                    <span>Product Images ({form.images.length})</span>
                  </label>

                  <label className="px-4 py-2 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingImages ? 'Uploading...' : 'Upload Multiple Images'}</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="Or paste an image URL (/assets/products/...)"
                    className="flex-1 p-2 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="px-4 py-2 bg-[#F3ECE0] border border-[#E5D9C5] font-semibold rounded-xs hover:bg-[#E5D9C5] cursor-pointer"
                  >
                    Add URL
                  </button>
                </div>

                {form.images.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <p className="text-[11px] text-[#161F33]/65">
                      Drag &amp; drop images, use <strong>&lt; / &gt;</strong> arrows, or choose a{' '}
                      <strong># position</strong> to change order. Position <strong>#1</strong> is
                      the Primary image.
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                      {form.images.map((url, idx) => {
                        const isDragging = draggedImageIdx === idx;
                        const isDragOver = dragOverImageIdx === idx && draggedImageIdx !== idx;
                        return (
                          <div
                            key={`${url}-${idx}`}
                            draggable
                            onDragStart={(e) => {
                              setDraggedImageIdx(idx);
                              e.dataTransfer.effectAllowed = 'move';
                              try {
                                e.dataTransfer.setData('text/plain', String(idx));
                              } catch {
                                // ignore
                              }
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverImageIdx !== idx) {
                                setDragOverImageIdx(idx);
                              }
                            }}
                            onDragLeave={() => {
                              if (dragOverImageIdx === idx) {
                                setDragOverImageIdx(null);
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const fromIdx =
                                draggedImageIdx !== null
                                  ? draggedImageIdx
                                  : Number(e.dataTransfer.getData('text/plain'));
                              if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
                                handleMoveImage(fromIdx, idx);
                              }
                              setDraggedImageIdx(null);
                              setDragOverImageIdx(null);
                            }}
                            onDragEnd={() => {
                              setDraggedImageIdx(null);
                              setDragOverImageIdx(null);
                            }}
                            className={`flex flex-col rounded-md overflow-hidden border-2 bg-white transition-all cursor-grab active:cursor-grabbing ${
                              isDragOver
                                ? 'border-[#3A1042] ring-2 ring-[#B8862D] scale-[1.02]'
                                : idx === 0
                                  ? 'border-[#B8862D] shadow-sm'
                                  : 'border-[#E5D9C5]'
                            } ${isDragging ? 'opacity-50' : 'opacity-100'}`}
                          >
                            {/* Image Preview */}
                            <div className="relative aspect-[3/4] bg-[#FAF6F0] overflow-hidden">
                              <img
                                src={url}
                                alt={`Product image ${idx + 1}`}
                                draggable={false}
                                className="w-full h-full object-cover object-top"
                              />
                              <span
                                className={`absolute top-1 left-1 px-1.5 py-0.5 text-white text-[9px] font-bold uppercase rounded-xs inline-flex items-center gap-0.5 shadow-xs ${
                                  idx === 0 ? 'bg-[#B8862D]' : 'bg-[#161F33]/80'
                                }`}
                              >
                                <GripVertical className="w-2.5 h-2.5 opacity-80" />
                                {idx === 0 ? '#1 Primary' : `#${idx + 1}`}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveImage(idx)}
                                title="Remove image"
                                aria-label={`Remove image ${idx + 1}`}
                                className="absolute top-1 right-1 p-1 rounded-full bg-black/70 text-red-200 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>

                            {/* Always-Visible Position Controls */}
                            <div className="p-1.5 bg-[#FAF6F0] border-t border-[#E5D9C5] space-y-1">
                              <div className="flex items-center justify-between gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveImage(idx, idx - 1)}
                                  title="Move left"
                                  aria-label={`Move image ${idx + 1} left`}
                                  className="p-1 rounded-xs bg-white border border-[#E5D9C5] text-[#3A1042] hover:bg-[#3A1042] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>

                                <select
                                  aria-label={`Change position of image ${idx + 1}`}
                                  value={idx}
                                  onChange={(e) => handleMoveImage(idx, Number(e.target.value))}
                                  className="flex-1 min-w-0 px-1 py-0.5 text-[11px] font-bold text-center text-[#161F33] bg-white border border-[#E5D9C5] rounded-xs cursor-pointer focus:outline-none focus:border-[#3A1042]"
                                >
                                  {form.images.map((_, posIdx) => (
                                    <option key={posIdx} value={posIdx}>
                                      #{posIdx + 1}
                                    </option>
                                  ))}
                                </select>

                                <button
                                  type="button"
                                  disabled={idx === form.images.length - 1}
                                  onClick={() => handleMoveImage(idx, idx + 1)}
                                  title="Move right"
                                  aria-label={`Move image ${idx + 1} right`}
                                  className="p-1 rounded-xs bg-white border border-[#E5D9C5] text-[#3A1042] hover:bg-[#3A1042] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {idx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleMakePrimary(idx)}
                                  className="w-full py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#3A1042] bg-white border border-[#D8B572]/70 rounded-xs hover:bg-[#B8862D] hover:text-white transition-colors cursor-pointer"
                                >
                                  Set as Primary (#1)
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Product Video (Studio Reel / Lookbook Video) Upload & Management */}
              <div className="pt-4 border-t border-[#E5D9C5] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold uppercase tracking-wider text-[#161F33] flex items-center gap-1.5">
                    <Video className="w-4 h-4 text-[#B8862D]" />
                    <span>Product Video (Optional Studio Reel)</span>
                  </label>

                  <div className="flex items-center gap-2">
                    {form.video_url && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, video_url: '' })}
                        className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Video</span>
                      </button>
                    )}

                    <label className="px-4 py-2 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingVideo ? 'Uploading Video...' : 'Upload Product Video'}</span>
                      <input
                        type="file"
                        accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v,.wmv,.flv,.3gp,.mpeg,.mpg,.ogv,.ts"
                        onChange={handleVideoUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.video_url}
                    onChange={(e) => setForm({ ...form, video_url: e.target.value })}
                    placeholder="Upload any video file (any format or length) or paste a video / YouTube / Drive URL"
                    className="flex-1 p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                {form.video_url && (
                  <div className="p-3 bg-[#FAF6F0] border border-[#D8B572]/60 rounded-xl flex flex-col sm:flex-row items-start sm:items-center gap-4">
                    <div className="w-32 aspect-[3/4] rounded-lg overflow-hidden bg-black border border-[#E5D9C5] shrink-0">
                      <UniversalVideoPlayer
                        src={form.video_url}
                        controls
                        muted
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="space-y-1 flex-1 min-w-0">
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#2E6F73]/15 text-[#2E6F73] text-[10px] font-bold uppercase tracking-wider">
                        Video Attached (Any Format &amp; Length Supported)
                      </span>
                      <p className="text-xs font-semibold text-[#161F33] truncate">
                        {form.video_url.startsWith('data:') || form.video_url.startsWith('idb://')
                          ? 'Uploaded Video File (Ready to Save)'
                          : form.video_url}
                      </p>
                      <p className="text-[11px] text-[#161F33]/65">
                        This video will appear in the product detail card under the &ldquo;Video Reel&rdquo; tab and thumbnail strip.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Descriptions & Specifications */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E5D9C5]">
                <div className="sm:col-span-2">
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    1-Product Overview *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={form.overview}
                    onChange={(e) => setForm({ ...form, overview: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    3-Embroidered Details
                  </label>
                  <textarea
                    rows={3}
                    value={form.embroidered_details}
                    onChange={(e) => setForm({ ...form, embroidered_details: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    4-Suit Stitching
                  </label>
                  <textarea
                    rows={3}
                    value={form.suit_stitching}
                    onChange={(e) => setForm({ ...form, suit_stitching: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    5-Outfit Architecture
                  </label>
                  <textarea
                    rows={3}
                    value={form.outfit_architecture}
                    onChange={(e) => setForm({ ...form, outfit_architecture: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold uppercase tracking-wider text-[#161F33] mb-1">
                    6-Wash & Care Instructions
                  </label>
                  <textarea
                    rows={3}
                    value={form.wash_care}
                    onChange={(e) => setForm({ ...form, wash_care: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="flex flex-wrap items-center gap-6 pt-3 border-t border-[#E5D9C5]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_published}
                    onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
                    className="accent-[#3A1042]"
                  />
                  <span className="font-semibold">Published on Storefront</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_featured}
                    onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                    className="accent-[#3A1042]"
                  />
                  <span className="font-semibold">Featured Product</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_new_arrival}
                    onChange={(e) => setForm({ ...form, is_new_arrival: e.target.checked })}
                    className="accent-[#3A1042]"
                  />
                  <span className="font-semibold">Mark as New Arrival</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E5D9C5]">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setEditorOpen(false)}
                  className="px-5 py-2.5 border border-[#E5D9C5] rounded-xs font-semibold hover:bg-[#FAF6F0] cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingImages || uploadingVideo}
                  className="px-6 py-2.5 bg-[#3A1042] hover:bg-[#8C2D56] text-white font-semibold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save Product'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Dialog Modal Before Deleting Product */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            onClick={() => setProductToDelete(null)}
            className="fixed inset-0 bg-[#161F33]/65 backdrop-blur-xs"
          />
          <div className="relative z-10 w-full max-w-md bg-white border-2 border-red-500 rounded-xs p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="font-serif-editorial text-2xl font-bold">Confirm Product Deletion</h3>
            </div>
            <p className="text-xs text-[#161F33]/80 leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <strong>{productToDelete.name}</strong> (SKU: {productToDelete.sku}) from the store?
              This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                className="px-4 py-2 border border-[#E5D9C5] rounded-xs text-xs font-semibold hover:bg-[#FAF6F0] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDeleteProduct}
                className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xs text-xs font-semibold uppercase tracking-wider cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Yes, Delete Product'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
