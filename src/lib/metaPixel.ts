import {
  META_PIXEL_ID as DEFAULT_META_PIXEL_ID,
  META_PIXEL_CURRENCY,
} from '../config/metaPixel';

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    _fbq?: any;
  }
}

function readEnvPixelId(): string | undefined {
  try {
    const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
    const viteVal =
      metaEnv?.VITE_META_PIXEL_ID ||
      metaEnv?.NEXT_PUBLIC_META_PIXEL_ID ||
      metaEnv?.VITE_FACEBOOK_PIXEL_ID ||
      metaEnv?.NEXT_PUBLIC_FACEBOOK_PIXEL_ID;
    if (viteVal && String(viteVal).trim()) {
      return String(viteVal).trim();
    }
  } catch {
    // ignore non-Vite runtime
  }

  try {
    if (typeof process !== 'undefined' && process.env) {
      const nodeVal =
        process.env.META_PIXEL_ID ||
        process.env.VITE_META_PIXEL_ID ||
        process.env.NEXT_PUBLIC_META_PIXEL_ID ||
        process.env.VITE_FACEBOOK_PIXEL_ID ||
        process.env.NEXT_PUBLIC_FACEBOOK_PIXEL_ID;
      if (nodeVal && String(nodeVal).trim()) {
        return String(nodeVal).trim();
      }
    }
  } catch {
    // ignore browser without process polyfill
  }

  return undefined;
}

export const META_PIXEL_ID: string = readEnvPixelId() || DEFAULT_META_PIXEL_ID;
export { META_PIXEL_CURRENCY };

export interface MetaEventOptions {
  eventID?: string;
}

export type MetaStandardEventName =
  | 'PageView'
  | 'ViewContent'
  | 'AddToCart'
  | 'InitiateCheckout'
  | 'AddPaymentInfo'
  | 'Purchase'
  | 'Search'
  | 'Contact';

const firedPurchaseOrdersInMemory = new Set<string>();
const PURCHASE_STORAGE_PREFIX = 'rer_meta_purchase_';

let lastViewedProductSlug: string | null = null;
let lastInitiateCheckoutKey: string | null = null;

/**
 * Resets the active product view guard (called when navigating away from /product/:slug).
 */
export function resetViewContentGuard(): void {
  lastViewedProductSlug = null;
}

/**
 * Resets the active checkout guard (called when navigating away from /checkout).
 */
export function resetInitiateCheckoutGuard(): void {
  lastInitiateCheckoutKey = null;
}

/**
 * Fires ViewContent strictly once per product page view (safe against React StrictMode
 * double-effects and background API refreshes), and fires again when navigating to
 * another product or returning after leaving the product page.
 */
export function trackViewContentOncePerView(
  slug: string,
  params: {
    content_ids: string[];
    content_name: string;
    content_type?: 'product' | 'product_group';
    value: number;
    currency?: 'PKR';
  }
): boolean {
  const normalizedSlug = String(slug || '').trim().toLowerCase();
  if (!normalizedSlug) return false;
  if (lastViewedProductSlug === normalizedSlug) {
    return false;
  }
  lastViewedProductSlug = normalizedSlug;
  return trackEvent('ViewContent', {
    content_ids: params.content_ids,
    content_name: params.content_name,
    content_type: params.content_type || 'product',
    value: Number(params.value) || 0,
    currency: META_PIXEL_CURRENCY,
  });
}

/**
 * Fires InitiateCheckout strictly once per checkout visit (safe against React StrictMode).
 */
export function trackInitiateCheckoutOncePerVisit(
  visitKey: string,
  params: {
    content_ids: string[];
    content_type?: 'product' | 'product_group';
    num_items: number;
    value: number;
    currency?: 'PKR';
  }
): boolean {
  const normalizedKey = String(visitKey || '').trim();
  if (!normalizedKey || lastInitiateCheckoutKey === normalizedKey) {
    return false;
  }
  lastInitiateCheckoutKey = normalizedKey;
  return trackEvent('InitiateCheckout', {
    content_ids: params.content_ids,
    content_type: params.content_type || 'product',
    num_items: Number(params.num_items) || 0,
    value: Number(params.value) || 0,
    currency: META_PIXEL_CURRENCY,
  });
}

function normalizeParams(params?: Record<string, any>): Record<string, any> | undefined {
  if (!params) return undefined;
  const cleaned: Record<string, any> = {};

  for (const [key, rawVal] of Object.entries(params)) {
    if (rawVal === undefined || rawVal === null) continue;

    if (key === 'value' || key === 'num_items') {
      const num = Number(rawVal);
      if (Number.isFinite(num)) {
        cleaned[key] = num;
      }
      continue;
    }

    if (key === 'currency') {
      cleaned.currency = META_PIXEL_CURRENCY;
      continue;
    }

    if (key === 'content_ids' && Array.isArray(rawVal)) {
      cleaned.content_ids = rawVal.map((id) => String(id));
      continue;
    }

    cleaned[key] = rawVal;
  }

  // Ensure PKR currency is always present whenever a monetary value is sent
  if ('value' in cleaned && !cleaned.currency) {
    cleaned.currency = META_PIXEL_CURRENCY;
  }

  return cleaned;
}

/**
 * Safely fires a Meta Pixel standard event if window.fbq is available.
 * Never throws when blocked by ad blockers or privacy extensions.
 */
export function trackEvent(
  name: MetaStandardEventName | string,
  params?: Record<string, any>,
  options?: MetaEventOptions
): boolean {
  if (typeof window === 'undefined' || typeof window.fbq !== 'function' || !META_PIXEL_ID) {
    return false;
  }

  try {
    const normalized = normalizeParams(params);
    const hasEventId = Boolean(options?.eventID && String(options.eventID).trim());
    const fbqOptions = hasEventId ? { eventID: String(options!.eventID).trim() } : undefined;

    if (fbqOptions) {
      window.fbq('track', name, normalized || {}, fbqOptions);
    } else if (normalized && Object.keys(normalized).length > 0) {
      window.fbq('track', name, normalized);
    } else {
      window.fbq('track', name);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Fires a Meta Pixel PageView event (used on SPA client-side route transitions).
 */
export function trackPageView(options?: MetaEventOptions): boolean {
  return trackEvent('PageView', undefined, options);
}

/**
 * Checks whether Purchase has already been tracked for a given order ID
 * (survives page refresh via localStorage + sessionStorage + in-memory guard).
 */
export function hasPurchaseEventFired(orderId: string | number): boolean {
  const normalizedId = String(orderId || '').trim();
  if (!normalizedId) return false;
  if (firedPurchaseOrdersInMemory.has(normalizedId)) return true;

  const storageKey = `${PURCHASE_STORAGE_PREFIX}${normalizedId}`;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(storageKey) === '1') {
      firedPurchaseOrdersInMemory.add(normalizedId);
      return true;
    }
  } catch {
    // ignore storage restrictions
  }
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(storageKey) === '1') {
      firedPurchaseOrdersInMemory.add(normalizedId);
      return true;
    }
  } catch {
    // ignore storage restrictions
  }
  return false;
}

function markPurchaseEventFired(orderId: string | number): void {
  const normalizedId = String(orderId || '').trim();
  if (!normalizedId) return;
  firedPurchaseOrdersInMemory.add(normalizedId);

  const storageKey = `${PURCHASE_STORAGE_PREFIX}${normalizedId}`;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(storageKey, '1');
    }
  } catch {
    // ignore storage restrictions
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(storageKey, '1');
    }
  } catch {
    // ignore storage restrictions
  }
}

/**
 * Reads Meta browser identifiers (`_fbp` and `_fbc` cookies, or derives `_fbc` from URL `fbclid`)
 * so server-side Conversions API Purchase events achieve high Event Match Quality.
 */
export function getMetaBrowserIds(): { fbp?: string; fbc?: string } {
  if (typeof document === 'undefined') return {};

  const readCookie = (cookieName: string): string | undefined => {
    try {
      const escaped = cookieName.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1');
      const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
      return match ? decodeURIComponent(match[1]) : undefined;
    } catch {
      return undefined;
    }
  };

  const fbp = readCookie('_fbp');
  let fbc = readCookie('_fbc');

  if (!fbc && typeof window !== 'undefined') {
    try {
      const fbclid = new URLSearchParams(window.location.search).get('fbclid');
      if (fbclid) {
        fbc = `fb.1.${Date.now()}.${fbclid}`;
      }
    } catch {
      // ignore URL parse errors
    }
  }

  return { fbp, fbc };
}

/**
 * Fires the Meta Pixel Purchase event strictly ONCE per order ID,
 * passing `{ eventID: orderId }` for deduplication and guarding against page refreshes.
 */
export function trackPurchaseOnce(
  orderId: string | number,
  params: {
    content_ids: string[];
    content_type?: 'product' | 'product_group';
    num_items: number;
    value: number;
    currency?: 'PKR';
  }
): boolean {
  const normalizedId = String(orderId || '').trim();
  if (!normalizedId || hasPurchaseEventFired(normalizedId)) {
    return false;
  }

  markPurchaseEventFired(normalizedId);
  return trackEvent(
    'Purchase',
    {
      content_ids: params.content_ids,
      content_type: params.content_type || 'product',
      num_items: Number(params.num_items) || 0,
      value: Number(params.value) || 0,
      currency: META_PIXEL_CURRENCY,
    },
    { eventID: normalizedId }
  );
}
