import {
  Product,
  StoreSettings,
  Order,
  DashboardData,
  InventoryTransaction,
  PaginationMeta,
  ProductReview,
  ReviewSummary,
  ReviewStatus,
  PostExConfig,
  PostExOrderType,
  PostExPickupAddress,
  PostExOperationalCity,
  PostExTrackingResult,
  SafeAdminUser,
} from '../types';
import { fallbackStore } from './fallbackStore';
import { compressImageToDataUrl, saveFileToMediaStore } from './mediaStorage';
import { formatPrice as formatUnifiedPrice } from '../utils/pricing';

function emitStoreSync(scope: 'storefront' | 'orders' | 'all' = 'storefront'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('rer-store-sync', { detail: { scope } }));
  }
}

const TOKEN_KEY = 'rer_admin_token';

export function getAdminToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

const CLOUD_API_ORIGIN = 'https://rangerosh.com';

function mergeOrdersList(primary: Order[], secondary: Order[]): Order[] {
  const byOrderNumber = new Map<string, Order>();
  for (const ord of [...primary, ...secondary]) {
    if (!ord || !ord.order_number) continue;
    if (!byOrderNumber.has(ord.order_number)) {
      byOrderNumber.set(ord.order_number, ord);
    }
  }
  return Array.from(byOrderNumber.values()).sort((a, b) => {
    const tA = new Date(a.created_at || 0).getTime() || 0;
    const tB = new Date(b.created_at || 0).getTime() || 0;
    return tB - tA || (b.id || 0) - (a.id || 0);
  });
}

function mergeProductsWithAdminEdits(serverProducts: Product[]): Product[] {
  try {
    const dirty = fallbackStore.getDirtyMeta();
    const localProducts = fallbackStore.getAdminProducts().products || [];
    const localById = new Map<number, Product>();
    for (const lp of localProducts) {
      localById.set(lp.id, lp);
    }

    const merged: Product[] = [];
    const seenIds = new Set<number>();

    for (const sp of serverProducts || []) {
      if (dirty.deletedProductIds?.[String(sp.id)]) {
        continue;
      }
      seenIds.add(sp.id);
      if (dirty.productsModified?.[String(sp.id)] && localById.has(sp.id)) {
        merged.push(localById.get(sp.id)!);
      } else {
        merged.push(sp);
      }
    }

    // Also include any newly created products saved locally by Admin
    for (const lp of localProducts) {
      if (dirty.deletedProductIds?.[String(lp.id)]) continue;
      if (!seenIds.has(lp.id) && dirty.productsModified?.[String(lp.id)]) {
        merged.push(lp);
      }
    }

    const hasCustomOrder = merged.some(
      (p) => typeof p.sort_order === 'number' && p.sort_order > 0
    );
    if (hasCustomOrder) {
      merged.sort((a, b) => {
        const oa = typeof a.sort_order === 'number' && a.sort_order > 0 ? a.sort_order : Number.MAX_SAFE_INTEGER;
        const ob = typeof b.sort_order === 'number' && b.sort_order > 0 ? b.sort_order : Number.MAX_SAFE_INTEGER;
        return oa - ob || a.id - b.id;
      });
    }

    return merged;
  } catch {
    return serverProducts;
  }
}

function mergeSettingsWithAdminEdits(serverSettings: StoreSettings): StoreSettings {
  try {
    const dirty = fallbackStore.getDirtyMeta();
    if (dirty.settingsModified) {
      const localSettings = fallbackStore.getSettings().settings;
      if (localSettings) {
        return {
          ...serverSettings,
          ...localSettings,
        };
      }
    }
    return serverSettings;
  } catch {
    return serverSettings;
  }
}

async function request<T>(
  url: string,
  options: RequestInit = {},
  fallbackFn?: () => T | Promise<T>
): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    let res = await fetch(url, {
      ...options,
      credentials: 'include',
      headers,
    });

    let contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json') && url.startsWith('/api/')) {
      try {
        const cloudRes = await fetch(`${CLOUD_API_ORIGIN}${url}`, {
          ...options,
          credentials: 'include',
          headers,
        });
        const cloudCt = cloudRes.headers.get('content-type') || '';
        if (cloudCt.includes('application/json')) {
          res = cloudRes;
          contentType = cloudCt;
        }
      } catch {
        // fallback handled below
      }
    }

    if (!contentType.includes('application/json')) {
      if (fallbackFn) {
        return await fallbackFn();
      }
      throw new Error(`Unexpected response from server (${res.status})`);
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (
        res.status === 401 &&
        url.startsWith('/api/admin/') &&
        !url.startsWith('/api/admin/login') &&
        !url.startsWith('/api/admin/change-password')
      ) {
        setAdminToken(null);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('rer-admin-unauthorized'));
        }
        throw new Error(data.error || 'Admin session expired. Please sign in again.');
      }

      if (
        ((res.status === 502 || res.status === 503) ||
          (res.status === 404 && !data?.error)) &&
        fallbackFn
      ) {
        return await fallbackFn();
      }
      throw new Error(data.error || `Request failed with status ${res.status}`);
    }
    return data as T;
  } catch (err: any) {
    if (
      fallbackFn &&
      (err instanceof TypeError ||
        String(err?.message || '').includes('Failed to fetch') ||
        String(err?.message || '').includes('NetworkError') ||
        String(err?.message || '').includes('Unexpected response'))
    ) {
      return await fallbackFn();
    }
    throw err;
  }
}

export const api = {
  // Storefront
  getStorefrontInit: async () => {
    const res = await request<{
      persisted?: boolean;
      settings: StoreSettings;
      products: Product[];
      categories: string[];
    }>('/api/storefront/init', {}, () => fallbackStore.getStorefrontInit());
    if (res?.persisted) {
      fallbackStore.clearAllDirty();
      const published = (res.products || []).filter((p) => p.is_published);
      return {
        settings: res.settings,
        products: published,
        categories: Array.from(new Set(published.map((p) => p.category))),
      };
    }
    const mergedSettings = mergeSettingsWithAdminEdits(res.settings);
    const mergedProducts = mergeProductsWithAdminEdits(res.products || []).filter(
      (p) => p.is_published
    );
    const categories = Array.from(new Set(mergedProducts.map((p) => p.category)));
    return {
      settings: mergedSettings,
      products: mergedProducts,
      categories,
    };
  },

  getProducts: async (params?: {
    category?: string;
    search?: string;
    sort?: string;
    availability?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.search) qs.set('search', params.search);
    if (params?.sort) qs.set('sort', params.sort);
    if (params?.availability) qs.set('availability', params.availability);
    const queryStr = qs.toString();
    const res = await request<{ persisted?: boolean; products: Product[] }>(
      `/api/products${queryStr ? `?${queryStr}` : ''}`,
      {},
      () => fallbackStore.getProducts(params)
    );
    if (res?.persisted) {
      return {
        products: (res.products || []).filter((p) => p.is_published),
      };
    }
    return {
      products: mergeProductsWithAdminEdits(res.products || []).filter((p) => p.is_published),
    };
  },

  getProductDetail: async (slugOrId: string) => {
    const res = await request<{
      persisted?: boolean;
      product: Product;
      relatedProducts: Product[];
    }>(`/api/products/${slugOrId}`, {}, () => fallbackStore.getProductDetail(slugOrId));
    if (res?.persisted) {
      return { product: res.product, relatedProducts: res.relatedProducts || [] };
    }
    const mergedAll = mergeProductsWithAdminEdits([res.product, ...(res.relatedProducts || [])]);
    const product =
      mergedAll.find((p) => p.slug === slugOrId || String(p.id) === slugOrId) || res.product;
    const relatedProducts = mergedAll.filter((p) => p.id !== product.id && p.is_published);
    return { product, relatedProducts };
  },

  getProductReviews: (slug: string) =>
    request<{ persisted?: boolean; reviews: ProductReview[]; summary?: ReviewSummary }>(
      `/api/products/${encodeURIComponent(slug)}/reviews`,
      {},
      () => ({
        reviews: [],
        summary: {
          average_rating: 0,
          review_count: 0,
          rating_counts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
        },
      })
    ),

  createProductReview: (
    slug: string,
    payload: {
      name: string;
      city?: string;
      rating: number;
      text: string;
      photoUrl?: string | null;
    }
  ) =>
    request<{ persisted?: boolean; review: ProductReview; message?: string }>(
      `/api/products/${encodeURIComponent(slug)}/reviews`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // Admin Reviews Moderation
  getAdminReviews: (params?: { status?: string; product?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.product) qs.set('product', params.product);
    if (params?.search) qs.set('search', params.search);
    const queryStr = qs.toString();
    return request<{
      persisted?: boolean;
      reviews: ProductReview[];
      counts: { all: number; pending: number; approved: number; rejected: number };
    }>(`/api/admin/reviews${queryStr ? `?${queryStr}` : ''}`);
  },

  updateAdminReviewStatus: async (id: string, status: ReviewStatus) => {
    const res = await request<{ persisted?: boolean; review: ProductReview }>(
      `/api/admin/reviews/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
    emitStoreSync('storefront');
    return res;
  },

  deleteAdminReview: async (id: string) => {
    const res = await request<{ persisted?: boolean; deleted: boolean; id: string }>(
      `/api/admin/reviews/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    );
    emitStoreSync('storefront');
    return res;
  },

  createOrder: async (payload: {
    customer_name: string;
    customer_phone: string;
    customer_email?: string;
    shipping_address: string;
    city: string;
    order_notes?: string;
    payment_method: string;
    meta_fbp?: string;
    meta_fbc?: string;
    event_source_url?: string;
    items: Array<{
      product_id: number;
      variant_id?: number;
      quantity: number;
      selected_size?: string;
      selected_color?: string;
    }>;
  }) => {
    let usedFallback = false;
    const res = await request<{ order: Order }>(
      '/api/orders',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      () => {
        usedFallback = true;
        return fallbackStore.createOrder(payload);
      }
    );
    if (!usedFallback) {
      try {
        // Reserve stock in local fallback too so inventory stays in sync
        const localProds = fallbackStore.getAdminProducts().products || [];
        for (const item of payload.items || []) {
          const p = localProds.find((pr) => pr.id === Number(item.product_id));
          if (p) {
            p.inventory.reserved_stock = Number(p.inventory.reserved_stock || 0) + Number(item.quantity || 1);
            fallbackStore.syncProduct(p, true);
          }
        }
        if (res?.order) {
          fallbackStore.syncOrder(res.order);
        }
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync();
    return res;
  },

  lookupOrder: (orderNumber: string) =>
    request<{ order: Order }>(
      `/api/orders/lookup/${encodeURIComponent(orderNumber)}`,
      {},
      () => fallbackStore.lookupOrder(orderNumber)
    ),

  subscribeNewsletter: (email: string) =>
    request<{ message: string }>(
      '/api/newsletter',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
      () => ({ message: 'Subscribed successfully! Welcome to Rang e Rosh.' })
    ),

  // Admin Auth (strictly server-verified — zero client-side fallback or localStorage password storage)
  adminLogin: (email: string, password: string) =>
    request<{
      token?: string;
      admin: { id: number; email: string; name: string; role: string };
    }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  adminLogout: () =>
    request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' }, () => ({ ok: true })),

  adminLogoutAll: () =>
    request<{ ok: boolean; message: string }>('/api/admin/logout-all', { method: 'POST' }),

  adminMe: () =>
    request<{ admin: { id: number; email: string; name: string; role: string } }>('/api/admin/me'),

  getAdminUsers: () =>
    request<{ users: SafeAdminUser[] }>('/api/admin/users'),

  revokeAdminSessions: (userId: number) =>
    request<{ ok: boolean; revoked_self?: boolean; message: string }>(
      `/api/admin/users/${userId}/revoke-sessions`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  changeAdminPassword: async (payload: {
    email?: string;
    current_password: string;
    new_password: string;
  }) =>
    request<{ message: string }>('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Admin Dashboard
  getDashboard: async (range = 'all') => {
    const res = await request<DashboardData & { persisted?: boolean }>(
      `/api/admin/dashboard?range=${encodeURIComponent(range)}`,
      {},
      () => fallbackStore.getDashboard(range)
    );
    // When backed by a durable database (SQLite / Cloudflare D1), trust the server response directly
    if (res?.persisted) {
      return res;
    }
    try {
      const daysLimit =
        range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : null;
      const cutoffMs = daysLimit ? Date.now() - daysLimit * 24 * 60 * 60 * 1000 : null;
      const localOrders = (fallbackStore.getAdminOrders().orders || []).filter((o) => {
        if (!cutoffMs) return true;
        const t = new Date(String(o.created_at || '').replace(' ', 'T')).getTime();
        return !isNaN(t) && t >= cutoffMs;
      });
      const mergedAllOrders = mergeOrdersList(res.recent_orders || [], localOrders);
      const allKnownProducts = mergeProductsWithAdminEdits(
        res.top_selling_products || fallbackStore.getAdminProducts().products || []
      );
      const confirmedStatuses = ['Confirmed', 'Processing', 'Shipped', 'Delivered'];
      const confirmedOrders = mergedAllOrders.filter((o) => confirmedStatuses.includes(o.status));
      const pendingOrders = mergedAllOrders.filter((o) => o.status === 'Pending');
      const cancelledOrders = mergedAllOrders.filter((o) => o.status === 'Cancelled');
      const totalSales = confirmedOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
      const pendingSales = pendingOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
      const lowStockProducts = allKnownProducts.filter(
        (p) => p.inventory.stock_status === 'Low Stock'
      );
      const outOfStockProducts = allKnownProducts.filter(
        (p) => p.inventory.stock_status === 'Out of Stock'
      );

      const dailyMap = new Map<string, { date: string; order_count: number; revenue: number }>();
      for (const o of mergedAllOrders) {
        const day = String(o.created_at || '').slice(0, 10);
        if (!day) continue;
        const entry = dailyMap.get(day) || { date: day, order_count: 0, revenue: 0 };
        entry.order_count += 1;
        if (o.status !== 'Cancelled') {
          entry.revenue += Number(o.total_amount || 0);
        }
        dailyMap.set(day, entry);
      }
      const dailyAnalytics =
        res.daily_analytics && res.daily_analytics.length > 0
          ? res.daily_analytics
          : Array.from(dailyMap.values())
              .sort((a, b) => a.date.localeCompare(b.date))
              .slice(-30);

      return {
        ...res,
        summary: {
          ...res.summary,
          total_products: Math.max(res.summary?.total_products || 0, allKnownProducts.length),
          total_orders: mergedAllOrders.length,
          confirmed_orders: confirmedOrders.length,
          pending_orders: pendingOrders.length,
          cancelled_orders: cancelledOrders.length,
          total_sales: totalSales,
          pending_sales: pendingSales,
          low_stock_count: lowStockProducts.length,
          out_of_stock_count: outOfStockProducts.length,
        },
        low_stock_products: lowStockProducts,
        out_of_stock_products: outOfStockProducts,
        top_selling_products: [...allKnownProducts].sort(
          (a, b) => (b.inventory.sold_quantity ?? 0) - (a.inventory.sold_quantity ?? 0)
        ),
        daily_analytics: dailyAnalytics,
        recent_orders: mergedAllOrders.slice(0, 15),
      };
    } catch {
      return res;
    }
  },

  // Admin Products
  getAdminProducts: async (params?: {
    search?: string;
    category?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.category && params.category !== 'All') qs.set('category', params.category);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const queryStr = qs.toString();
    const res = await request<{
      products: Product[];
      categories?: string[];
      pagination?: PaginationMeta;
      persisted?: boolean;
    }>(`/api/admin/products${queryStr ? `?${queryStr}` : ''}`, {}, () =>
      fallbackStore.getAdminProducts()
    );
    if (res?.persisted) {
      fallbackStore.clearAllDirty();
      const prods = res.products || [];
      return {
        products: prods,
        categories: res.categories || Array.from(new Set(prods.map((p) => p.category).filter(Boolean))),
        pagination: res.pagination || {
          page: 1,
          limit: Math.max(prods.length, 1),
          total: prods.length,
          total_pages: 1,
        },
      };
    }
    const merged = mergeProductsWithAdminEdits(res.products || []);
    return {
      products: merged,
      categories: res.categories || Array.from(new Set(merged.map((p) => p.category).filter(Boolean))),
      pagination: res.pagination || {
        page: 1,
        limit: Math.max(merged.length, 1),
        total: merged.length,
        total_pages: 1,
      },
    };
  },

  createProduct: async (payload: any) => {
    let usedFallback = false;
    const res = await request<{ product: Product; persisted?: boolean }>(
      '/api/admin/products',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      () => {
        usedFallback = true;
        return fallbackStore.createProduct(payload);
      }
    );
    if (!usedFallback && res?.product) {
      try {
        fallbackStore.syncProduct(res.product, !res.persisted);
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync();
    return res;
  },

  updateProduct: async (id: number, payload: any) => {
    let usedFallback = false;
    const res = await request<{ product: Product; persisted?: boolean }>(
      `/api/admin/products/${id}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      () => {
        usedFallback = true;
        return fallbackStore.updateProduct(id, payload);
      }
    );
    if (!usedFallback && res?.product) {
      try {
        fallbackStore.syncProduct(res.product, !res.persisted);
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync();
    return res;
  },

  reorderProducts: async (orderedIds: number[]) => {
    let usedFallback = false;
    const res = await request<{ products: Product[]; persisted?: boolean }>(
      '/api/admin/products/reorder',
      {
        method: 'PUT',
        body: JSON.stringify({ orderedIds }),
      },
      () => {
        usedFallback = true;
        return fallbackStore.reorderProducts(orderedIds, true);
      }
    );
    if (!usedFallback && Array.isArray(res?.products)) {
      try {
        fallbackStore.reorderProducts(
          res.products.map((p) => p.id),
          !res.persisted
        );
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync('storefront');
    return res;
  },

  deleteProduct: async (id: number) => {
    let usedFallback = false;
    const res = await request<{ message: string; persisted?: boolean }>(
      `/api/admin/products/${id}`,
      {
        method: 'DELETE',
      },
      () => {
        usedFallback = true;
        return fallbackStore.deleteProduct(id);
      }
    );
    if (!usedFallback) {
      try {
        fallbackStore.deleteProduct(id, !res?.persisted);
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync();
    return res;
  },

  uploadFiles: async (files: FileList | File[]) => {
    const fileList = Array.from(files);
    const isLocalhost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    if (isLocalhost) {
      const formData = new FormData();
      fileList.forEach((f) => formData.append('files', f));
      return request<{ urls: string[] }>(
        '/api/admin/upload',
        {
          method: 'POST',
          body: formData,
        },
        async () => {
          const urls = await Promise.all(
            fileList.map(async (file) => {
              const isVideo =
                file.type.startsWith('video/') ||
                /\.(mp4|webm|mov|m4v|avi|mkv|wmv|flv|3gp|ogg|ogv|mpeg|mpg|ts|m2ts)$/i.test(
                  file.name
                );
              if (isVideo) return saveFileToMediaStore(file);
              return compressImageToDataUrl(file);
            })
          );
          return { urls };
        }
      );
    }

    // On cloud deployment, compress images to WebP (max 1200px, q=80) and persist
    // them via /api/admin/upload-media so only compact /api/media/<id>.webp URLs are stored
    // (never inline base64 data URIs inside product records or SSR HTML).
    const urls = await Promise.all(
      fileList.map(async (file) => {
        const isVideo =
          file.type.startsWith('video/') ||
          /\.(mp4|webm|mov|m4v|avi|mkv|wmv|flv|3gp|ogg|ogv|mpeg|mpg|ts|m2ts)$/i.test(file.name);
        if (isVideo) {
          if (file.size <= 12 * 1024 * 1024) {
            return new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.readAsDataURL(file);
            });
          }
          return saveFileToMediaStore(file);
        }
        const webpDataUrl = await compressImageToDataUrl(file, 1200);
        try {
          const uploaded = await request<{ urls?: string[] }>('/api/admin/upload-media', {
            method: 'POST',
            body: JSON.stringify({ data_urls: [webpDataUrl] }),
          });
          if (uploaded?.urls?.[0]) {
            return uploaded.urls[0];
          }
        } catch {
          // Fallback to data URL only if upload endpoint is unreachable (e.g. offline preview)
        }
        return webpDataUrl;
      })
    );
    return { urls };
  },

  // Admin Inventory
  getInventory: async (params?: { tx_page?: number; tx_limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.tx_page) qs.set('tx_page', String(params.tx_page));
    if (params?.tx_limit) qs.set('tx_limit', String(params.tx_limit));
    const queryStr = qs.toString();
    const res = await request<{
      products: Product[];
      transactions: InventoryTransaction[];
      tx_pagination?: PaginationMeta;
      persisted?: boolean;
    }>(`/api/admin/inventory${queryStr ? `?${queryStr}` : ''}`, {}, () =>
      fallbackStore.getInventory()
    );
    if (res?.persisted) {
      return {
        products: res.products || [],
        transactions: res.transactions || [],
        tx_pagination: res.tx_pagination,
      };
    }
    const localInv = fallbackStore.getInventory();
    const seenTxIds = new Set<string>();
    const mergedTxs: InventoryTransaction[] = [];
    for (const tx of [...(res.transactions || []), ...(localInv.transactions || [])]) {
      const key = `${tx.product_id}-${tx.change_type}-${tx.created_at}-${tx.note}`;
      if (!seenTxIds.has(key)) {
        seenTxIds.add(key);
        mergedTxs.push(tx);
      }
    }
    return {
      products: mergeProductsWithAdminEdits(res.products || []),
      transactions: mergedTxs,
      tx_pagination: res.tx_pagination,
    };
  },

  adjustInventory: async (
    productId: number,
    payload: {
      mode: 'set' | 'increase' | 'decrease';
      quantity: number;
      size?: string;
      size_stock?: Record<string, number>;
      low_stock_threshold?: number;
      note?: string;
    }
  ) => {
    let usedFallback = false;
    const res = await request<{ product: Product; persisted?: boolean }>(
      `/api/admin/inventory/${productId}/adjust`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      () => {
        usedFallback = true;
        return fallbackStore.adjustInventory(productId, payload);
      }
    );
    if (!usedFallback && res?.product) {
      try {
        fallbackStore.syncProduct(res.product, !res.persisted);
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync();
    return res;
  },

  // Admin Orders
  getAdminOrders: async (params?: {
    status?: string;
    search?: string;
    date_from?: string;
    date_to?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    if (params?.date_from) qs.set('date_from', params.date_from);
    if (params?.date_to) qs.set('date_to', params.date_to);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const queryStr = qs.toString();
    const res = await request<{
      orders: Order[];
      pagination?: PaginationMeta;
      persisted?: boolean;
    }>(`/api/admin/orders${queryStr ? `?${queryStr}` : ''}`, {}, () =>
      fallbackStore.getAdminOrders(params)
    );
    if (res?.persisted) {
      const list = res.orders || [];
      return {
        orders: list,
        pagination: res.pagination || {
          page: 1,
          limit: Math.max(list.length, 1),
          total: list.length,
          total_pages: 1,
        },
      };
    }
    try {
      const localRes = fallbackStore.getAdminOrders(params);
      const merged = mergeOrdersList(res.orders || [], localRes.orders || []).filter(
        (o) => !o.deleted_at
      );
      return {
        orders: merged,
        pagination: res.pagination || localRes.pagination,
      };
    } catch {
      return res;
    }
  },

  updateOrderStatus: async (id: number, status: string) => {
    let usedFallback = false;
    const res = await request<{ order: Order; persisted?: boolean }>(
      `/api/admin/orders/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
      () => {
        usedFallback = true;
        return fallbackStore.updateOrderStatus(id, status);
      }
    );
    if (!usedFallback && res?.order) {
      try {
        fallbackStore.syncOrder(res.order);
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync('storefront');
    return res;
  },

  updateOrderDetails: async (
    id: number,
    payload: {
      customer_name: string;
      customer_phone: string;
      customer_email?: string;
      shipping_address: string;
      city: string;
      order_notes?: string;
      payment_method: string;
      shipping_charges: number;
      items?: Array<{ id?: number; index?: number; selected_size?: string }>;
    }
  ) => {
    const res = await request<{ order: Order; persisted?: boolean }>(
      `/api/admin/orders/${id}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
    if (res?.order) {
      try {
        fallbackStore.syncOrder(res.order);
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync('storefront');
    return res;
  },

  deleteOrder: async (id: number) => {
    let usedFallback = false;
    const res = await request<{
      persisted?: boolean;
      deleted: boolean;
      id: number;
      order_number: string;
      stock_action?: string;
      restored_units?: number;
      message: string;
    }>(
      `/api/admin/orders/${id}`,
      {
        method: 'DELETE',
      },
      () => {
        usedFallback = true;
        return fallbackStore.deleteOrder(id);
      }
    );
    if (!usedFallback) {
      try {
        fallbackStore.markOrderDeletedLocal(id);
      } catch {
        // keep local cache in sync
      }
    }
    emitStoreSync('storefront');
    return res;
  },

  // Admin Settings
  getSettings: async () => {
    const res = await request<{ settings: StoreSettings; persisted?: boolean }>(
      '/api/admin/settings',
      {},
      () => fallbackStore.getSettings()
    );
    if (res?.persisted) {
      return { settings: res.settings };
    }
    return {
      settings: mergeSettingsWithAdminEdits(res.settings),
    };
  },

  updateSettings: async (payload: Partial<StoreSettings>) => {
    let usedFallback = false;
    const res = await request<{ settings: StoreSettings; persisted?: boolean }>(
      '/api/admin/settings',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      () => {
        usedFallback = true;
        return fallbackStore.updateSettings(payload);
      }
    );
    if (!usedFallback && res?.settings) {
      try {
        fallbackStore.updateSettings(res.settings, !res.persisted);
      } catch {
        // keep local fallback in sync
      }
    }
    emitStoreSync();
    return res;
  },

  // PostEx Courier Integration (Admin-only)
  getPostExConfig: () =>
    request<{ persisted?: boolean; config: PostExConfig }>('/api/admin/postex/config'),

  updatePostExConfig: (payload: {
    api_token?: string;
    clear_token?: boolean;
    pickup_address_code?: string;
    pickup_address?: string;
    store_address_code?: string;
    default_order_type?: PostExOrderType;
  }) =>
    request<{ persisted?: boolean; config: PostExConfig }>('/api/admin/postex/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getPostExPickupAddresses: (cityName?: string) => {
    const qs = cityName ? `?cityName=${encodeURIComponent(cityName)}` : '';
    return request<{ addresses: PostExPickupAddress[] }>(
      `/api/admin/postex/pickup-addresses${qs}`
    );
  },

  getPostExCities: (type?: 'Pickup' | 'Delivery') => {
    const qs = type ? `?type=${encodeURIComponent(type)}` : '';
    return request<{ cities: PostExOperationalCity[] }>(`/api/admin/postex/cities${qs}`);
  },

  bookOrderOnPostEx: (
    orderId: number,
    payload?: {
      order_type?: PostExOrderType;
      city_name?: string;
      delivery_address?: string;
      invoice_payment?: number;
      invoice_division?: number;
      pickup_address_code?: string;
      store_address_code?: string;
      transaction_notes?: string;
      order_detail?: string;
    }
  ) =>
    request<{
      persisted?: boolean;
      postex: { trackingNumber: string; orderStatus: string; orderDate: string; statusMessage: string };
      order: Order;
    }>(`/api/admin/orders/${orderId}/postex/book`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  cancelOrderOnPostEx: (orderId: number) =>
    request<{ persisted?: boolean; cancelled: boolean; message: string; order: Order }>(
      `/api/admin/orders/${orderId}/postex/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    ),

  trackOrderOnPostEx: (orderId: number) =>
    request<{ tracking: PostExTrackingResult; order: Order }>(
      `/api/admin/orders/${orderId}/postex/track`
    ),

  downloadPostExAirwayBillPdf: async (trackingNumbers: string[]) => {
    const clean = trackingNumbers.map((s) => s.trim()).filter(Boolean);
    if (clean.length === 0) throw new Error('Select at least one PostEx tracking number.');
    if (clean.length > 10) {
      throw new Error('PostEx Airway Bill PDF supports at most 10 tracking numbers at a time.');
    }
    const url = `/api/admin/postex/airway-bill?trackingNumbers=${encodeURIComponent(clean.join(','))}`;
    const filename =
      clean.length === 1
        ? `postex-awb-${clean[0].replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`
        : `postex-awb-${clean.length}-orders.pdf`;
    await fetchAndOpenPdf(url, { method: 'GET' }, filename);
  },

  downloadPostExLoadSheetPdf: async (trackingNumbers: string[], pickupAddress?: string) => {
    const clean = trackingNumbers.map((s) => s.trim()).filter(Boolean);
    if (clean.length === 0) throw new Error('Select at least one booked PostEx order.');
    const dateTag = new Date().toISOString().slice(0, 10);
    await fetchAndOpenPdf(
      '/api/admin/postex/load-sheet',
      {
        method: 'POST',
        body: JSON.stringify({
          trackingNumbers: clean,
          ...(pickupAddress ? { pickupAddress } : {}),
        }),
      },
      `postex-load-sheet-${dateTag}.pdf`
    );
  },
};

async function fetchAndOpenPdf(
  url: string,
  options: RequestInit,
  filename: string
): Promise<void> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  let ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/pdf') && !ct.includes('application/json') && url.startsWith('/api/')) {
    const cloudRes = await fetch(`${CLOUD_API_ORIGIN}${url}`, {
      ...options,
      credentials: 'include',
      headers,
    });
    res = cloudRes;
    ct = cloudRes.headers.get('content-type') || '';
  }

  if (!res.ok || ct.includes('application/json')) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `PDF download failed (HTTP ${res.status})`);
  }

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

export function formatPrice(amount: number, _currency?: string): string {
  return formatUnifiedPrice(amount);
}
