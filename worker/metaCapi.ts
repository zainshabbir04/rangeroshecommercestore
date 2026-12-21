import { META_PIXEL_ID, META_PIXEL_CURRENCY } from '../src/config/metaPixel';

export interface MetaCapiEnv {
  META_PIXEL_ID?: string;
  NEXT_PUBLIC_META_PIXEL_ID?: string;
  NEXT_PUBLIC_FACEBOOK_PIXEL_ID?: string;
  VITE_META_PIXEL_ID?: string;
  VITE_FACEBOOK_PIXEL_ID?: string;
  META_CAPI_TOKEN?: string;
  META_CAPI_ACCESS_TOKEN?: string;
  META_ACCESS_TOKEN?: string;
  META_TEST_EVENT_CODE?: string;
}

export interface MetaCapiClientContext {
  fbp?: string;
  fbc?: string;
  eventSourceUrl?: string;
}

export interface MetaCapiResult {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  event_id: string;
  status?: number;
}

const META_GRAPH_API_VERSION = 'v21.0';

async function sha256Hex(raw?: string | null): Promise<string | undefined> {
  if (!raw) return undefined;
  const normalized = String(raw).trim().toLowerCase();
  if (!normalized) return undefined;
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPakistaniPhone(raw?: string | null): Promise<string | undefined> {
  if (!raw) return undefined;
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return undefined;
  if (digits.startsWith('0092')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.startsWith('3') && digits.length === 10) {
    digits = `92${digits}`;
  }
  return sha256Hex(digits);
}

function splitFullName(fullName?: string | null): { fn?: string; ln?: string } {
  const cleaned = String(fullName || '').trim();
  if (!cleaned) return {};
  const parts = cleaned.split(/\s+/);
  return {
    fn: parts[0],
    ln: parts.length > 1 ? parts.slice(1).join(' ') : undefined,
  };
}

function readCookieFromHeader(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const val = trimmed.slice(prefix.length).trim();
      if (val) {
        try {
          return decodeURIComponent(val);
        } catch {
          return val;
        }
      }
    }
  }
  return undefined;
}

/**
 * Sends a server-side Meta Conversions API `Purchase` event using the exact same
 * `event_id` (order ID / order number) as the browser Meta Pixel for deduplication.
 *
 * Reads the access token from `env.META_CAPI_TOKEN` (never hardcoded).
 * Safe to invoke inside `ctx.waitUntil(...)` — never throws or blocks checkout.
 */
export async function sendMetaCapiPurchase(
  order: any,
  request: Request,
  env: MetaCapiEnv,
  clientMeta: MetaCapiClientContext = {}
): Promise<MetaCapiResult> {
  const orderId = String(order?.order_number || order?.id || '').trim();
  if (!orderId) {
    return { sent: false, skipped: true, reason: 'Missing order ID', event_id: '' };
  }

  const pixelId = (
    env.META_PIXEL_ID ||
    env.VITE_META_PIXEL_ID ||
    env.NEXT_PUBLIC_META_PIXEL_ID ||
    env.VITE_FACEBOOK_PIXEL_ID ||
    env.NEXT_PUBLIC_FACEBOOK_PIXEL_ID ||
    META_PIXEL_ID
  ).trim();

  const accessToken = (
    env.META_CAPI_TOKEN ||
    env.META_CAPI_ACCESS_TOKEN ||
    env.META_ACCESS_TOKEN ||
    ''
  ).trim();

  if (!pixelId || !accessToken) {
    return {
      sent: false,
      skipped: true,
      reason: 'META_CAPI_TOKEN is not configured in Worker secrets',
      event_id: orderId,
    };
  }

  try {
    const cookieHeader = request.headers.get('cookie');
    const fbp = String(clientMeta.fbp || readCookieFromHeader(cookieHeader, '_fbp') || '').trim();
    const fbc = String(clientMeta.fbc || readCookieFromHeader(cookieHeader, '_fbc') || '').trim();
    const clientIp =
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const { fn: rawFn, ln: rawLn } = splitFullName(order.customer_name);
    const rawCity = order.city ? String(order.city).replace(/[^a-zA-Z]/g, '') : undefined;

    const [em, ph, fn, ln, ct, country, externalId] = await Promise.all([
      sha256Hex(order.customer_email),
      hashPakistaniPhone(order.customer_phone),
      sha256Hex(rawFn),
      sha256Hex(rawLn),
      sha256Hex(rawCity),
      sha256Hex('pk'),
      sha256Hex(orderId),
    ]);

    const userData: Record<string, any> = {};
    if (em) userData.em = [em];
    if (ph) userData.ph = [ph];
    if (fn) userData.fn = [fn];
    if (ln) userData.ln = [ln];
    if (ct) userData.ct = [ct];
    if (country) userData.country = [country];
    if (externalId) userData.external_id = [externalId];
    if (fbp) userData.fbp = fbp;
    if (fbc) userData.fbc = fbc;
    if (clientIp) userData.client_ip_address = clientIp;
    if (userAgent) userData.client_user_agent = userAgent;

    const items = Array.isArray(order.items) ? order.items : [];
    const contentIds = items.map((i: any) => String(i.product_sku || i.product_id));
    const numItems = items.reduce((sum: number, i: any) => sum + (Number(i.quantity) || 0), 0);
    const totalValue = Number(order.total_amount) || 0;

    const eventSourceUrl =
      String(clientMeta.eventSourceUrl || '').trim() ||
      request.headers.get('referer') ||
      `https://rangerosh.com/order-confirmation/${encodeURIComponent(orderId)}`;

    const eventPayload = {
      event_name: 'Purchase',
      event_time: Math.floor(Date.now() / 1000),
      event_id: orderId,
      action_source: 'website',
      event_source_url: eventSourceUrl,
      user_data: userData,
      custom_data: {
        content_ids: contentIds,
        content_type: 'product',
        num_items: numItems,
        value: totalValue,
        currency: META_PIXEL_CURRENCY,
        order_id: orderId,
      },
    };

    const testEventCode = (env.META_TEST_EVENT_CODE || '').trim();
    const graphBody: Record<string, any> = {
      data: [eventPayload],
      access_token: accessToken,
      ...(testEventCode ? { test_event_code: testEventCode } : {}),
    };

    const res = await fetch(
      `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${encodeURIComponent(pixelId)}/events`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(graphBody),
      }
    );

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as any;
      console.error('[Meta CAPI Purchase Error]', {
        order_id: orderId,
        status: res.status,
        message: errData?.error?.message || 'Meta Graph API error',
      });
      return {
        sent: false,
        reason: errData?.error?.message || `HTTP ${res.status}`,
        event_id: orderId,
        status: res.status,
      };
    }

    return {
      sent: true,
      event_id: orderId,
      status: res.status,
    };
  } catch (err: any) {
    console.error('[Meta CAPI Purchase Exception]', {
      order_id: orderId,
      error: err?.message || 'Unknown error',
    });
    return {
      sent: false,
      reason: err?.message || 'Network exception',
      event_id: orderId,
    };
  }
}
