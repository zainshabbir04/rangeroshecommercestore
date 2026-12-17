import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import dotenv from 'dotenv';
import {
  db,
  initializeDatabase,
  computeStockStatus,
  STANDARD_SIZES,
  parseSizeStock,
  distributeStockAcrossSizes,
} from './db.ts';
import {
  buildCustomerOrderWhatsAppMessage,
  buildAdminToCustomerWhatsAppMessage,
  createWhatsAppUrl,
  normalizeWhatsAppNumber,
  tryAutoSendWhatsAppToClient,
} from './whatsapp.ts';
import { sendMetaCapiEvent, buildMetaCatalogCsv } from '../lib/metaCapi.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

// Initialize DB & sync original assets on startup
initializeDatabase();

const app = express();
const PORT = Number(process.env.PORT || 3001);
const JWT_SECRET = process.env.JWT_SECRET || 'rang-e-rosh-super-secret-jwt-key-change-in-production-2026';
const ROOT_DIR = process.cwd();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '500mb' }));
app.use(express.urlencoded({ limit: '500mb', extended: true }));

// Ensure uploads directory exists
const UPLOADS_DIR = path.join(ROOT_DIR, 'public', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Serve public static assets with long-term immutable caching for product images
app.use(
  '/assets/products',
  express.static(path.join(ROOT_DIR, 'public', 'assets', 'products'), {
    maxAge: '1y',
    immutable: true,
  })
);
app.use(
  '/assets',
  express.static(path.join(ROOT_DIR, 'public', 'assets'), {
    maxAge: '1y',
    immutable: true,
  })
);
app.use('/uploads', express.static(UPLOADS_DIR));

// Configure multer for image & video uploads (any video type & any video length)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.mp4';
    const safeBase = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .toLowerCase()
      .slice(0, 40);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}-${safeBase}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: Infinity },
  fileFilter: (_req, file, cb) => {
    if (
      file.mimetype.startsWith('video/') ||
      file.mimetype.startsWith('image/') ||
      /\.(jpg|jpeg|png|webp|gif|svg|avif|mp4|webm|mov|m4v|avi|mkv|wmv|flv|3gp|ogg|ogv|mpeg|mpg|ts|m2ts)$/i.test(
        file.originalname
      )
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only image and video files are allowed'));
    }
  },
});

function computePublicStockStatus(available: number, threshold = 5): 'in_stock' | 'low_stock' | 'sold_out' {
  if (available <= 0) return 'sold_out';
  if (available <= threshold) return 'low_stock';
  return 'in_stock';
}

function computePublicSizeStatus(qty: number, threshold = 5): 'in_stock' | 'low_stock' | 'sold_out' {
  if (qty <= 0) return 'sold_out';
  const perSizeLow = Math.max(1, Math.min(2, Math.floor(Math.max(1, threshold) / 2)));
  return qty <= perSizeLow ? 'low_stock' : 'in_stock';
}

function toPublicExpressProduct(p: any) {
  const threshold = Number(p.inventory?.low_stock_threshold ?? 5);
  const avail = Number(p.inventory?.available_stock ?? 0);
  const sizeStatus: Record<string, 'in_stock' | 'low_stock' | 'sold_out'> = {};
  const publicVariants = (p.variants || []).map((v: any) => {
    const qty = Number(p.inventory?.size_stock?.[v.size_label] ?? 0);
    const st = computePublicSizeStatus(qty, threshold);
    sizeStatus[v.size_label] = st;
    return {
      id: v.id,
      product_id: p.id,
      size_label: v.size_label,
      color_label: v.color_label,
      sku_suffix: v.sku_suffix,
      variant_sku: `${p.sku}-${v.sku_suffix}`,
      additional_price: Number(v.additional_price || 0),
      is_available: qty > 0 ? 1 : 0,
      stock_status: st,
    };
  });
  return {
    ...p,
    variants: publicVariants,
    inventory: {
      stock_status: computePublicStockStatus(avail, threshold),
      size_status: sizeStatus,
      updated_at: p.inventory?.updated_at || p.updated_at,
    },
  };
}

// Helper to assemble an enriched product from pre-fetched rows (eliminates N+1 queries)
function formatEnrichedProduct(prodRow: any, images: any[], variants: any[], inv: any) {
  const rawAvail = inv ? Number(inv.available_stock) : 0;
  const sizeStock = parseSizeStock(inv?.size_stock_json, rawAvail);
  const availableStock = Object.values(sizeStock).reduce((sum, n) => sum + n, 0);
  const reservedStock = inv ? Number(inv.reserved_stock) : 0;
  const soldQuantity = inv ? Number(inv.sold_quantity) : 0;
  const lowStockThreshold = inv ? Number(inv.low_stock_threshold) : 5;
  const stockStatus = computeStockStatus(availableStock, lowStockThreshold);

  const effectivePrice =
    prodRow.discounted_price !== null &&
    prodRow.discounted_price !== undefined &&
    Number(prodRow.discounted_price) > 0 &&
    Number(prodRow.discounted_price) < Number(prodRow.regular_price)
      ? Number(prodRow.discounted_price)
      : Number(prodRow.regular_price);

  const sizes = [...STANDARD_SIZES];
  const colorStr = String(prodRow.color_name || '').trim();
  const colors = colorStr ? [colorStr] : ['Standard'];
  const sizeStatus: Record<string, 'in_stock' | 'low_stock' | 'sold_out'> = {};
  const enrichedVariants = variants.map((v: any) => {
    const qty = Number(sizeStock[v.size_label] ?? 0);
    const st = computePublicSizeStatus(qty, lowStockThreshold);
    sizeStatus[v.size_label] = st;
    return {
      ...v,
      product_id: Number(prodRow.id),
      variant_sku: `${prodRow.sku}-${v.sku_suffix}`,
      stock: qty,
      is_available: qty > 0 ? 1 : 0,
      stock_status: st,
    };
  });

  return {
    ...prodRow,
    regular_price: Number(prodRow.regular_price),
    discounted_price:
      prodRow.discounted_price !== null && prodRow.discounted_price !== undefined
        ? Number(prodRow.discounted_price)
        : null,
    effective_price: effectivePrice,
    is_featured: Boolean(prodRow.is_featured),
    is_new_arrival: Boolean(prodRow.is_new_arrival),
    is_published: Boolean(prodRow.is_published),
    sort_order: Number(prodRow.sort_order || 0),
    primary_image: images[0]?.image_url || '/assets/logo/rang-e-rosh-logo-v2.jpg',
    secondary_image: images[1]?.image_url || images[0]?.image_url || '/assets/logo/rang-e-rosh-logo-v2.jpg',
    images,
    variants: enrichedVariants,
    sizes,
    colors,
    inventory: {
      available_stock: availableStock,
      size_stock: sizeStock,
      size_status: sizeStatus,
      reserved_stock: reservedStock,
      sold_quantity: soldQuantity,
      low_stock_threshold: lowStockThreshold,
      stock_status: stockStatus,
      updated_at: inv?.updated_at || prodRow.updated_at,
    },
  };
}

function sanitizeReviewInput(value: unknown, maxLen: number): string {
  let str = String(value ?? '');
  str = str.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ');
  str = str.replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ');
  str = str.replace(/<[^>]*>/g, '');
  str = str.replace(/(?:javascript|vbscript|data)\s*:/gi, '');
  str = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  str = str.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return str.slice(0, maxLen);
}

function validateReviewPhotoUrl(
  value: unknown
): { ok: true; url: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || String(value).trim() === '') {
    return { ok: true, url: null };
  }
  const str = String(value).trim();
  if (str.length > 1_500_000) {
    return { ok: false, error: 'Review photo is too large. Please upload a smaller image.' };
  }
  if (
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(str) ||
    /^\/uploads\/[A-Za-z0-9._/-]+$/.test(str) ||
    /^https:\/\/[^\s"'<>]+$/i.test(str)
  ) {
    return { ok: true, url: str };
  }
  return { ok: false, error: 'Invalid photo format. Please upload a JPG, PNG, or WebP image.' };
}

function formatReviewRow(r: any) {
  const productSlug = String(r.product_slug || r.productSlug || '').toLowerCase();
  const name = String(r.customer_name || r.name || '').trim();
  const city = String(r.city || '').trim();
  const rating = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 1)));
  const text = String(r.comment || r.text || '').trim();
  const photoUrl = r.photo_url || r.photoUrl || null;
  const rawStatus = String(r.status || 'pending').toLowerCase();
  const status = rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';
  const createdAt = String(r.created_at || r.createdAt || new Date().toISOString());
  return {
    id: String(r.id),
    productSlug,
    product_slug: productSlug,
    name,
    customer_name: name,
    city,
    rating,
    text,
    comment: text,
    photoUrl,
    photo_url: photoUrl,
    status,
    createdAt,
    created_at: createdAt,
  };
}

function computeReviewSummary(approvedReviews: any[]) {
  const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  const total = approvedReviews.length;
  if (total === 0) {
    return { average_rating: 0, review_count: 0, rating_counts: counts };
  }
  let sum = 0;
  for (const r of approvedReviews) {
    const star = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5)));
    counts[star] = (counts[star] || 0) + 1;
    sum += star;
  }
  return {
    average_rating: Number((sum / total).toFixed(1)),
    review_count: total,
    rating_counts: counts,
  };
}

function getApprovedReviewStatsMap(): Map<string, { average_rating: number; review_count: number }> {
  const map = new Map<string, { average_rating: number; review_count: number }>();
  try {
    const rows = db
      .prepare(
        `SELECT LOWER(product_slug) as slug, COUNT(*) as review_count, ROUND(AVG(rating), 1) as average_rating
         FROM product_reviews
         WHERE status = 'approved'
         GROUP BY LOWER(product_slug)`
      )
      .all() as any[];
    for (const row of rows) {
      map.set(String(row.slug || '').toLowerCase(), {
        average_rating: Number(row.average_rating || 0),
        review_count: Number(row.review_count || 0),
      });
    }
  } catch {
    // ignore if table empty
  }
  return map;
}

function enrichProductsBatch(prodRows: any[]) {
  if (!prodRows || prodRows.length === 0) return [];
  const ids = prodRows.map((p) => Number(p.id));
  const placeholders = ids.map(() => '?').join(',');

  const allImages = db
    .prepare(
      `SELECT id, product_id, image_url, alt_text, sort_order, is_primary
       FROM product_images
       WHERE product_id IN (${placeholders})
       ORDER BY is_primary DESC, sort_order ASC, id ASC`
    )
    .all(...ids) as any[];

  const allVariants = db
    .prepare(
      `SELECT id, product_id, size_label, color_label, sku_suffix, additional_price, is_available
       FROM product_variants
       WHERE product_id IN (${placeholders})
       ORDER BY id ASC`
    )
    .all(...ids) as any[];

  const allInv = db
    .prepare(
      `SELECT product_id, available_stock, size_stock_json, reserved_stock, sold_quantity, low_stock_threshold, updated_at
       FROM inventory
       WHERE product_id IN (${placeholders})`
    )
    .all(...ids) as any[];

  const imgsByProd = new Map<number, any[]>();
  for (const img of allImages) {
    const pid = Number(img.product_id);
    const list = imgsByProd.get(pid) || [];
    list.push({
      id: img.id,
      image_url: img.image_url,
      alt_text: img.alt_text,
      sort_order: img.sort_order,
      is_primary: img.is_primary,
    });
    imgsByProd.set(pid, list);
  }

  const varsByProd = new Map<number, any[]>();
  for (const v of allVariants) {
    const pid = Number(v.product_id);
    const list = varsByProd.get(pid) || [];
    list.push({
      id: v.id,
      size_label: v.size_label,
      color_label: v.color_label,
      sku_suffix: v.sku_suffix,
      additional_price: v.additional_price,
      is_available: v.is_available,
    });
    varsByProd.set(pid, list);
  }

  const invByProd = new Map<number, any>();
  for (const inv of allInv) {
    invByProd.set(Number(inv.product_id), inv);
  }

  const reviewStatsMap = getApprovedReviewStatsMap();

  return prodRows.map((row) => {
    const formatted = formatEnrichedProduct(
      row,
      imgsByProd.get(Number(row.id)) || [],
      varsByProd.get(Number(row.id)) || [],
      invByProd.get(Number(row.id)) || null
    );
    const stat = reviewStatsMap.get(String(row.slug || '').toLowerCase());
    return {
      ...formatted,
      average_rating: stat ? stat.average_rating : 0,
      review_count: stat ? stat.review_count : 0,
    };
  });
}

// Single-row helper backed by batch loader
function enrichProduct(prodRow: any) {
  return enrichProductsBatch([prodRow])[0];
}

function getOrderItemsMap(orderIds: number[]): Map<number, any[]> {
  const map = new Map<number, any[]>();
  if (!orderIds || orderIds.length === 0) return map;
  const placeholders = orderIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`)
    .all(...orderIds) as any[];
  for (const row of rows) {
    const oid = Number(row.order_id);
    const list = map.get(oid) || [];
    list.push(row);
    map.set(oid, list);
  }
  return map;
}

function recalculateCustomerTotals(customerId: number | null | undefined): void {
  if (!customerId) return;
  const agg = db
    .prepare(
      `SELECT COUNT(*) as total_orders,
              COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_amount ELSE 0 END), 0) as total_spent
       FROM orders
       WHERE customer_id = ? AND deleted_at IS NULL`
    )
    .get(Number(customerId)) as { total_orders: number; total_spent: number };

  db.prepare(
    `UPDATE customers
     SET total_orders = ?, total_spent = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(Number(agg?.total_orders || 0), Number(agg?.total_spent || 0), Number(customerId));
}

function generateNextOrderNumber(): string {
  const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) as max_id FROM orders').get() as {
    max_id: number;
  };
  let seqNum = 1001 + Number(maxRow?.max_id || 0);
  while (db.prepare('SELECT id FROM orders WHERE order_number = ?').get(`RER-${seqNum}`)) {
    seqNum += 1;
  }
  return `RER-${seqNum}`;
}

function getStoreSettings() {
  const row = db.prepare('SELECT * FROM store_settings WHERE id = 1').get() as any;
  let paymentMethods: string[] = ['Cash on Delivery (COD)', 'Bank Transfer (Confirm via WhatsApp)'];
  if (row?.payment_methods_json) {
    try {
      paymentMethods = JSON.parse(row.payment_methods_json);
    } catch {
      // keep default
    }
  }
  const logoUrl =
    !row?.logo_url ||
    row.logo_url === '/assets/logo/website-logo.jpg' ||
    row.logo_url === '/uploads/1794056903993-429854-rang-e-rosh-logo.jpg'
      ? '/assets/logo/rang-e-rosh-logo-v2.jpg'
      : row.logo_url;

  const waNum =
    !row?.whatsapp_number || row.whatsapp_number === '+923 200 300 552'
      ? '0313 0888048'
      : row.whatsapp_number;

  return {
    ...row,
    logo_url: logoUrl,
    contact_phone:
      !row?.contact_phone || row.contact_phone === '+923 200 300 552'
        ? '0313 0888048'
        : row.contact_phone,
    whatsapp_number: waNum,
    shipping_charges: Number(row?.shipping_charges ?? 250),
    free_shipping_threshold: Number(row?.free_shipping_threshold ?? 10000),
    low_stock_threshold: Number(row?.low_stock_threshold ?? 5),
    tiktok_pixel_id: row?.tiktok_pixel_id ?? 'DC4QQU3C77U0A5LSPG3G',
    meta_pixel_id: row?.meta_pixel_id ?? '2635132979997484',
    coming_soon_mode: row?.coming_soon_mode !== undefined ? Boolean(row.coming_soon_mode) : false,
    payment_methods: paymentMethods,
    whatsapp_clean: normalizeWhatsAppNumber(waNum),
  };
}

// ============================================================================
// ADMIN AUTH MIDDLEWARE
// ============================================================================
interface AuthenticatedRequest extends Request {
  admin?: {
    id: number;
    email: string;
    name: string;
    role: string;
  };
}

const ADMIN_SESSION_COOKIE = 'rer_admin_session';
const MIN_ADMIN_PASSWORD_LEN = 10;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const adminRateLimits = new Map<string, { attempts: number; windowStart: number; lockedUntil: number }>();

function extractCookieToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === ADMIN_SESSION_COOKIE) {
      const val = part.slice(eq + 1).trim();
      return val ? decodeURIComponent(val) : null;
    }
  }
  return null;
}

function getExpressClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : req.ip;
  return String(raw || '127.0.0.1').trim();
}

function checkExpressRateLimit(ip: string, action: string): { allowed: boolean; retryAfterSeconds: number } {
  const key = `${ip}::${action}`;
  const now = Date.now();
  const entry = adminRateLimits.get(key);
  if (!entry) return { allowed: true, retryAfterSeconds: 0 };
  if (entry.lockedUntil > now) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)) };
  }
  if (now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    adminRateLimits.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function recordExpressAuthFailure(ip: string, action: string): { locked: boolean; retryAfterSeconds: number } {
  const key = `${ip}::${action}`;
  const now = Date.now();
  const existing = adminRateLimits.get(key);
  const attempts =
    existing && now - existing.windowStart <= RATE_LIMIT_WINDOW_MS ? existing.attempts + 1 : 1;
  const windowStart =
    existing && now - existing.windowStart <= RATE_LIMIT_WINDOW_MS ? existing.windowStart : now;
  const locked = attempts >= RATE_LIMIT_MAX_ATTEMPTS;
  const lockedUntil = locked ? now + RATE_LIMIT_WINDOW_MS : 0;
  adminRateLimits.set(key, { attempts, windowStart, lockedUntil });
  return { locked, retryAfterSeconds: locked ? Math.ceil(RATE_LIMIT_WINDOW_MS / 1000) : 0 };
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const cookieToken = extractCookieToken(req.headers.cookie);
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = cookieToken || bearerToken;
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please log in as Administrator.' });
    return;
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as {
      id: number;
      email: string;
      name: string;
      role: string;
    };
    const role = String(decoded?.role || '').toLowerCase();
    if (role !== 'super_admin' && role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: Administrator permissions are required.' });
      return;
    }
    req.admin = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired admin session. Please sign in again.' });
  }
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    persisted: true,
    storage: 'sqlite',
    timestamp: new Date().toISOString(),
  });
});

// ============================================================================
// PUBLIC STOREFRONT ENDPOINTS
// ============================================================================

app.post('/api/meta-capi', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const eventName = String(body.event_name || '').trim();
    if (!eventName) {
      res.status(400).json({ error: 'event_name is required.' });
      return;
    }

    const cfConnectingIp = req.headers['cf-connecting-ip'];
    const forwardedFor = req.headers['x-forwarded-for'];
    const clientIp =
      (cfConnectingIp
        ? String(cfConnectingIp)
        : Array.isArray(forwardedFor)
          ? forwardedFor[0]
          : typeof forwardedFor === 'string'
            ? forwardedFor.split(',')[0]
            : (req.headers['x-real-ip'] as string) || req.socket?.remoteAddress || ''
      )
        ?.toString()
        .trim() || undefined;

    const userAgent =
      (req.headers['user-agent'] || body.user_data?.client_user_agent || '')
        .toString()
        .trim() || undefined;

    const result = await sendMetaCapiEvent(
      {
        event_name: eventName,
        event_id: String(body.event_id || `evt_${Date.now()}`).trim(),
        event_time: Number(body.event_time) || Math.floor(Date.now() / 1000),
        event_source_url: body.event_source_url || (req.headers.referer as string) || undefined,
        action_source: 'website',
        user_data: body.user_data,
        custom_data: body.custom_data,
      },
      {
        ip: clientIp,
        userAgent,
        referer: req.headers.referer as string,
      }
    );

    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Meta CAPI dispatch error' });
  }
});

app.get('/api/meta-catalog', (_req: Request, res: Response) => {
  try {
    const rows = db
      .prepare('SELECT * FROM products WHERE is_published = 1 ORDER BY sort_order ASC, id ASC')
      .all() as any[];
    const products = enrichProductsBatch(rows);
    const csv = buildMetaCatalogCsv(products, 'https://rangerosh.com');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="rang-e-rosh-meta-catalog.csv"');
    res.status(200).send(csv);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to generate Meta catalog feed' });
  }
});

app.get('/api/storefront/init', (_req: Request, res: Response) => {
  try {
    const settings = getStoreSettings();
    const rawProducts = db
      .prepare('SELECT * FROM products WHERE is_published = 1 ORDER BY sort_order ASC, id ASC')
      .all() as any[];
    const products = enrichProductsBatch(rawProducts);
    const categories = Array.from(new Set(products.map((p) => p.category)));

    res.json({
      persisted: true,
      settings,
      products: products.map(toPublicExpressProduct),
      categories,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load storefront data' });
  }
});

app.get('/api/products', (req: Request, res: Response) => {
  try {
    const { category, search, sort, availability } = req.query;
    const rawProducts = db
      .prepare('SELECT * FROM products WHERE is_published = 1 ORDER BY sort_order ASC, id ASC')
      .all() as any[];
    let products = enrichProductsBatch(rawProducts);

    if (category && typeof category === 'string' && category !== 'All') {
      products = products.filter((p) => p.category.toLowerCase() === category.toLowerCase());
    }

    if (availability && typeof availability === 'string') {
      if (availability === 'in_stock') {
        products = products.filter((p) => p.inventory.available_stock > 0);
      } else if (availability === 'out_of_stock') {
        products = products.filter((p) => p.inventory.available_stock <= 0);
      }
    }

    if (search && typeof search === 'string' && search.trim()) {
      const tokens = search
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      products = products.filter((p) => {
        const searchable = `${p.name || ''} ${p.color_name || ''} ${p.fabric || ''}`.toLowerCase();
        return tokens.every((token) => {
          const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return new RegExp(`(?:^|[^a-z0-9])${escaped}`, 'i').test(searchable);
        });
      });
    }

    if (sort && typeof sort === 'string') {
      if (sort === 'price_asc') {
        products.sort((a, b) => a.effective_price - b.effective_price);
      } else if (sort === 'price_desc') {
        products.sort((a, b) => b.effective_price - a.effective_price);
      } else if (sort === 'name_asc') {
        products.sort((a, b) => a.name.localeCompare(b.name));
      } else if (sort === 'newest') {
        products.sort((a, b) => b.id - a.id);
      }
    }

    res.json({ persisted: true, products: products.map(toPublicExpressProduct) });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch products' });
  }
});

app.get('/api/products/:slug/reviews', (req: Request, res: Response) => {
  try {
    const slugKey = String(req.params.slug || '').toLowerCase();
    const rows = db
      .prepare(
        `SELECT * FROM product_reviews
         WHERE LOWER(product_slug) = ? AND status = 'approved'
         ORDER BY created_at DESC, rowid DESC`
      )
      .all(slugKey) as any[];
    const reviews = rows.map(formatReviewRow);
    res.json({
      persisted: true,
      reviews,
      summary: computeReviewSummary(reviews),
    });
  } catch {
    res.json({
      persisted: true,
      reviews: [],
      summary: { average_rating: 0, review_count: 0, rating_counts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } },
    });
  }
});

app.post('/api/products/:slug/reviews', (req: Request, res: Response) => {
  try {
    const slugKey = String(req.params.slug || '').toLowerCase();
    const prod = db.prepare('SELECT id FROM products WHERE LOWER(slug) = ?').get(slugKey);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const body = req.body || {};
    const cleanName = sanitizeReviewInput(body.name ?? body.customer_name, 80);
    const cleanCity = sanitizeReviewInput(body.city ?? '', 80);
    const cleanText = sanitizeReviewInput(body.text ?? body.comment, 1200);
    const rawRating = Number(body.rating);
    const photoCheck = validateReviewPhotoUrl(body.photoUrl ?? body.photo_url);

    if (!cleanName || cleanName.length < 2) {
      res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
      return;
    }
    if (!Number.isInteger(rawRating) || rawRating < 1 || rawRating > 5) {
      res.status(400).json({ error: 'Please select a star rating between 1 and 5.' });
      return;
    }
    if (cleanText.length < 10 || cleanText.length > 1000) {
      res.status(400).json({ error: 'Review text must be between 10 and 1000 characters.' });
      return;
    }
    if (!photoCheck.ok) {
      res.status(400).json({ error: photoCheck.error });
      return;
    }

    const normText = cleanText.toLowerCase().replace(/\s+/g, ' ');
    const normName = cleanName.toLowerCase().replace(/\s+/g, ' ');
    const existingRows = db
      .prepare('SELECT customer_name, comment FROM product_reviews WHERE LOWER(product_slug) = ?')
      .all(slugKey) as any[];
    const isDup = existingRows.some((row) => {
      const exText = String(row.comment || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const exName = String(row.customer_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      return exText === normText && (exName === normName || normText.length >= 15);
    });
    if (isDup) {
      res.status(409).json({ error: 'This review has already been submitted.' });
      return;
    }

    const createdAt = new Date().toISOString();
    const id = `rev-${slugKey}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    db.prepare(
      `INSERT INTO product_reviews (
        id, product_slug, customer_name, city, rating, selected_size, title, comment, photo_url, status, verified, created_at
      ) VALUES (?, ?, ?, ?, ?, '', '', ?, ?, 'pending', 0, ?)`
    ).run(id, slugKey, cleanName, cleanCity, rawRating, cleanText, photoCheck.url, createdAt);

    const newRev = formatReviewRow({
      id,
      product_slug: slugKey,
      customer_name: cleanName,
      city: cleanCity,
      rating: rawRating,
      comment: cleanText,
      photo_url: photoCheck.url,
      status: 'pending',
      created_at: createdAt,
    });

    res.status(201).json({
      persisted: true,
      review: newRev,
      message: 'Thank you! Your review has been submitted and will appear once approved.',
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to save review' });
  }
});

app.get('/api/products/:slugOrId', (req: Request, res: Response) => {
  try {
    const { slugOrId } = req.params;
    const isNumeric = /^\d+$/.test(slugOrId);
    const prodRow = isNumeric
      ? db.prepare('SELECT * FROM products WHERE id = ? AND is_published = 1').get(Number(slugOrId))
      : db.prepare('SELECT * FROM products WHERE slug = ? AND is_published = 1').get(slugOrId);

    if (!prodRow) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const product = enrichProduct(prodRow);
    const relatedRaw = db
      .prepare('SELECT * FROM products WHERE is_published = 1 AND id != ? ORDER BY sort_order ASC, id ASC LIMIT 4')
      .all(product.id) as any[];
    const relatedProducts = enrichProductsBatch(relatedRaw);

    res.json({
      persisted: true,
      product: toPublicExpressProduct(product),
      relatedProducts: relatedProducts.map(toPublicExpressProduct),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch product details' });
  }
});

// Create Customer Order + Server-Side Stock Validation + WhatsApp Message Generation
app.post('/api/orders', (req: Request, res: Response) => {
  try {
    const {
      customer_name,
      customer_phone,
      customer_email,
      shipping_address,
      city,
      order_notes,
      payment_method,
      items,
    } = req.body;

    // Input validation
    if (!customer_name || typeof customer_name !== 'string' || !customer_name.trim()) {
      res.status(400).json({ error: 'Customer full name is required.' });
      return;
    }
    if (!customer_phone || typeof customer_phone !== 'string' || customer_phone.replace(/\D/g, '').length < 10) {
      res.status(400).json({ error: 'A valid WhatsApp / mobile phone number is required.' });
      return;
    }
    if (!shipping_address || typeof shipping_address !== 'string' || !shipping_address.trim()) {
      res.status(400).json({ error: 'Complete shipping address is required.' });
      return;
    }
    if (!city || typeof city !== 'string' || !city.trim()) {
      res.status(400).json({ error: 'City is required.' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty. Please add at least one item.' });
      return;
    }

    const settings = getStoreSettings();

    // Consolidate quantities by product_id to prevent bypassing stock limits via multiple variant rows
    const qtyByProduct = new Map<number, number>();
    for (const item of items) {
      const pid = Number(item.product_id);
      const q = Number(item.quantity);
      if (!pid || !Number.isInteger(q) || q <= 0) {
        res.status(400).json({ error: 'Invalid product quantity in order.' });
        return;
      }
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + q);
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      // 1. Validate availability against current server-side stock (both total & per-size)
      const productMap = new Map<number, any>();
      for (const [pid, requestedQty] of qtyByProduct.entries()) {
        const prodRow = db
          .prepare('SELECT * FROM products WHERE id = ? AND is_published = 1')
          .get(pid) as any;
        if (!prodRow) {
          throw new Error(`One of the selected products is no longer available.`);
        }
        const enriched = enrichProduct(prodRow);
        if (enriched.inventory.available_stock <= 0) {
          throw new Error(`"${enriched.name}" is currently Out of Stock.`);
        }
        if (requestedQty > enriched.inventory.available_stock) {
          throw new Error(
            `Insufficient stock for "${enriched.name}". Only ${enriched.inventory.available_stock} unit(s) available.`
          );
        }
        productMap.set(pid, enriched);
      }

      // Validate per-size availability
      const qtyByProductAndSize = new Map<string, { pid: number; size: string; qty: number }>();
      for (const item of items) {
        const pid = Number(item.product_id);
        const q = Number(item.quantity);
        const product = productMap.get(pid)!;
        const selSize = (item.selected_size || 'Medium').toString().trim();
        const key = `${pid}::${selSize}`;
        const existing = qtyByProductAndSize.get(key);
        qtyByProductAndSize.set(key, {
          pid,
          size: selSize,
          qty: (existing?.qty || 0) + q,
        });
      }

      for (const { pid, size, qty } of qtyByProductAndSize.values()) {
        const product = productMap.get(pid)!;
        const sizeStockMap = product.inventory?.size_stock || {};
        if (size in sizeStockMap) {
          const availForSize = Number(sizeStockMap[size] ?? 0);
          if (availForSize <= 0) {
            throw new Error(`"${product.name}" in size "${size}" is currently Out of Stock.`);
          }
          if (qty > availForSize) {
            throw new Error(
              `Insufficient stock for "${product.name}" (${size}). Only ${availForSize} unit(s) available in ${size}.`
            );
          }
        }
      }

      // 2. Calculate pricing server-side & resolve unique variant_id + variant_sku
      let subtotal = 0;
      const resolvedItems: Array<{
        product_id: number;
        variant_id: number | null;
        variant_sku: string;
        product_name: string;
        product_sku: string;
        product_image: string;
        selected_size: string;
        selected_color: string;
        unit_price: number;
        quantity: number;
        line_total: number;
      }> = [];

      for (const item of items) {
        const pid = Number(item.product_id);
        const qty = Number(item.quantity);
        const product = productMap.get(pid)!;
        const unitPrice = product.effective_price;
        const lineTotal = unitPrice * qty;
        subtotal += lineTotal;
        const selSize = (item.selected_size || 'Medium').toString().trim();
        const matchedVariant = (product.variants || []).find(
          (v: any) => String(v.size_label || '').toLowerCase() === selSize.toLowerCase()
        );
        const suffix =
          selSize === 'Small'
            ? 'S'
            : selSize === 'Medium'
              ? 'M'
              : selSize === 'Large'
                ? 'L'
                : 'XL';

        resolvedItems.push({
          product_id: pid,
          variant_id: matchedVariant?.id ?? null,
          variant_sku: matchedVariant?.variant_sku || `${product.sku}-${suffix}`,
          product_name: product.name,
          product_sku: product.sku,
          product_image: product.primary_image,
          selected_size: selSize,
          selected_color: (item.selected_color || product.color_name || '').toString().trim(),
          unit_price: unitPrice,
          quantity: qty,
          line_total: lineTotal,
        });
      }

      const shippingCharges =
        settings.free_shipping_threshold > 0 && subtotal >= settings.free_shipping_threshold
          ? 0
          : settings.shipping_charges;
      const totalAmount = subtotal + shippingCharges;

      // 3. Upsert or create Customer record
      const cleanName = customer_name.trim();
      const cleanPhone = customer_phone.trim();
      const cleanEmail = (customer_email || '').trim();
      const cleanAddress = shipping_address.trim();
      const cleanCity = city.trim();
      const cleanNotes = (order_notes || '').trim();
      const cleanPayment = (payment_method || 'Cash on Delivery (COD)').trim();

      const existingCustomer = db
        .prepare('SELECT id, total_orders, total_spent FROM customers WHERE phone = ?')
        .get(cleanPhone) as any;

      let customerId: number;
      if (existingCustomer) {
        customerId = Number(existingCustomer.id);
        db.prepare(
          `UPDATE customers
           SET full_name = ?, email = ?, address = ?, city = ?,
               total_orders = total_orders + 1,
               total_spent = total_spent + ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(cleanName, cleanEmail, cleanAddress, cleanCity, totalAmount, customerId);
      } else {
        const custRes = db
          .prepare(
            `INSERT INTO customers (full_name, phone, email, address, city, total_orders, total_spent)
             VALUES (?, ?, ?, ?, ?, 1, ?)`
          )
          .run(cleanName, cleanPhone, cleanEmail, cleanAddress, cleanCity, totalAmount);
        customerId = Number(custRes.lastInsertRowid);
      }

      // 4. Generate unique human-readable Order ID safe against soft-deleted rows
      const orderNumber = generateNextOrderNumber();

      const autoConfirm = Boolean(req.body.auto_confirm);
      const initialStatus = autoConfirm ? 'Confirmed' : 'Pending';

      // 5. Build Store -> Client WhatsApp Confirmation message (from 03130888048 to Client WhatsApp)
      const orderPayloadForWhatsApp = {
        order_number: orderNumber,
        customer_name: cleanName,
        customer_phone: cleanPhone,
        customer_email: cleanEmail,
        shipping_address: cleanAddress,
        city: cleanCity,
        order_notes: cleanNotes,
        payment_method: cleanPayment,
        subtotal,
        shipping_charges: shippingCharges,
        total_amount: totalAmount,
        status: initialStatus,
        items: resolvedItems,
      };

      const clientConfirmationMessage = buildAdminToCustomerWhatsAppMessage(
        orderPayloadForWhatsApp,
        settings.store_name,
        '03130888048'
      );

      const customerToStoreMessage = buildCustomerOrderWhatsAppMessage(
        orderPayloadForWhatsApp,
        settings.store_name
      );

      // 6. Insert Order row (atomic stock deduction happens immediately inside BEGIN IMMEDIATE)
      const orderRes = db
        .prepare(
          `INSERT INTO orders (
            order_number, customer_id, customer_name, customer_phone, customer_email,
            shipping_address, city, order_notes, payment_method,
            subtotal, shipping_charges, total_amount, status,
            stock_deducted, stock_reserved, whatsapp_message
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
        )
        .run(
          orderNumber,
          customerId,
          cleanName,
          cleanPhone,
          cleanEmail,
          cleanAddress,
          cleanCity,
          cleanNotes,
          cleanPayment,
          subtotal,
          shippingCharges,
          totalAmount,
          initialStatus,
          clientConfirmationMessage
        );

      const orderId = Number(orderRes.lastInsertRowid);

      // 7. Insert Order Items with product_id + variant_id + variant_sku
      const insertOrderItem = db.prepare(
        `INSERT INTO order_items (
          order_id, product_id, variant_id, variant_sku, product_name, product_sku, product_image,
          selected_size, selected_color, unit_price, quantity, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const rItem of resolvedItems) {
        insertOrderItem.run(
          orderId,
          rItem.product_id,
          rItem.variant_id,
          rItem.variant_sku,
          rItem.product_name,
          rItem.product_sku,
          rItem.product_image,
          rItem.selected_size,
          rItem.selected_color,
          rItem.unit_price,
          rItem.quantity,
          rItem.line_total
        );
      }

      // 8. Atomically deduct per-size stock immediately inside the BEGIN IMMEDIATE transaction
      for (const [pid, requestedQty] of qtyByProduct.entries()) {
        const invRow = db
          .prepare('SELECT available_stock, reserved_stock, sold_quantity, size_stock_json FROM inventory WHERE product_id = ?')
          .get(pid) as any;

        const prevAvail = Number(invRow.available_stock);
        const prevRes = Number(invRow.reserved_stock);
        const prevSold = Number(invRow.sold_quantity);
        const sizeStock = parseSizeStock(invRow.size_stock_json, prevAvail);

        for (const oi of resolvedItems.filter((x) => x.product_id === pid)) {
          const sz = String(oi.selected_size || 'Medium').trim();
          if (STANDARD_SIZES.includes(sz)) {
            const currentSizeStock = Number(sizeStock[sz] ?? 0);
            if (currentSizeStock < oi.quantity) {
              throw new Error(`Insufficient stock for "${oi.product_name}" (${sz}).`);
            }
            const nextSizeStock = currentSizeStock - oi.quantity;
            sizeStock[sz] = nextSizeStock;
            db.prepare(
              `UPDATE product_variants
               SET stock = ?, is_available = ?
               WHERE product_id = ? AND size_label = ?`
            ).run(nextSizeStock, nextSizeStock > 0 ? 1 : 0, pid, sz);
          }
        }

        const newAvail = Object.values(sizeStock).reduce((sum, n) => sum + n, 0);
        const newSold = prevSold + requestedQty;

        db.prepare(
          `UPDATE inventory
           SET available_stock = ?, sold_quantity = ?, size_stock_json = ?, updated_at = datetime('now')
           WHERE product_id = ?`
        ).run(newAvail, newSold, JSON.stringify(sizeStock), pid);

        db.prepare(
          `INSERT INTO inventory_transactions (
            product_id, order_id, change_type, quantity_delta,
            previous_available, new_available, previous_reserved, new_reserved, note, performed_by
          ) VALUES (?, ?, 'order_placed', ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          pid,
          orderId,
          -requestedQty,
          prevAvail,
          newAvail,
          prevRes,
          prevRes,
          `Order #${orderNumber} placed — atomically deducted ${requestedQty} unit(s)`,
          cleanName
        );
      }

      recalculateCustomerTotals(customerId);
      db.exec('COMMIT');

      // Direct WhatsApp URL from Store Owner's WhatsApp (03130888048) -> Client's WhatsApp (`cleanPhone`)
      const clientWhatsappUrl = createWhatsAppUrl(cleanPhone, clientConfirmationMessage);
      // Secondary URL from Client -> Store WhatsApp (03130888048)
      const storeWhatsappUrl = createWhatsAppUrl('03130888048', customerToStoreMessage);

      // Also trigger optional background API dispatch to both Client WhatsApp and Store Owner WhatsApp (03130888048)
      tryAutoSendWhatsAppToClient(cleanPhone, clientConfirmationMessage).catch(() => {});
      tryAutoSendWhatsAppToClient('03130888048', clientConfirmationMessage).catch(() => {});

      res.status(201).json({
        order: {
          id: orderId,
          order_number: orderNumber,
          customer_name: cleanName,
          customer_phone: cleanPhone,
          customer_email: cleanEmail,
          shipping_address: cleanAddress,
          city: cleanCity,
          order_notes: cleanNotes,
          payment_method: cleanPayment,
          subtotal,
          shipping_charges: shippingCharges,
          total_amount: totalAmount,
          status: initialStatus,
          stock_deducted: autoConfirm,
          stock_reserved: !autoConfirm,
          items: resolvedItems,
          whatsapp_message: clientConfirmationMessage,
          whatsapp_url: clientWhatsappUrl,
          customer_whatsapp_message: clientConfirmationMessage,
          customer_whatsapp_url: clientWhatsappUrl,
          store_whatsapp_message: customerToStoreMessage,
          store_whatsapp_url: storeWhatsappUrl,
          store_whatsapp: '03130888048',
        },
      });
    } catch (txErr: any) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: txErr.message || 'Unable to process order.' });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Server error creating order' });
  }
});

// Lookup order by order_number for Order Confirmation screen
app.get('/api/orders/lookup/:orderNumber', (req: Request, res: Response) => {
  try {
    const orderRow = db
      .prepare('SELECT * FROM orders WHERE order_number = ? AND deleted_at IS NULL')
      .get(req.params.orderNumber) as any;

    if (!orderRow) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const items = db
      .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC')
      .all(orderRow.id) as any[];

    const settings = getStoreSettings();
    const orderPayload = {
      ...orderRow,
      subtotal: Number(orderRow.subtotal),
      shipping_charges: Number(orderRow.shipping_charges),
      total_amount: Number(orderRow.total_amount),
      items,
    };

    const clientConfirmationMessage = buildAdminToCustomerWhatsAppMessage(
      orderPayload,
      settings.store_name,
      settings.contact_phone
    );
    const clientWhatsappUrl = createWhatsAppUrl(orderRow.customer_phone, clientConfirmationMessage);
    const customerToStoreMessage = buildCustomerOrderWhatsAppMessage(
      orderPayload,
      settings.store_name
    );
    const storeWhatsappUrl = createWhatsAppUrl(settings.whatsapp_number, customerToStoreMessage);

    res.json({
      order: {
        ...orderPayload,
        whatsapp_message: clientConfirmationMessage,
        whatsapp_url: clientWhatsappUrl,
        customer_whatsapp_message: clientConfirmationMessage,
        customer_whatsapp_url: clientWhatsappUrl,
        store_whatsapp_message: customerToStoreMessage,
        store_whatsapp_url: storeWhatsappUrl,
        store_whatsapp: settings.whatsapp_number,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to lookup order' });
  }
});

// Newsletter subscription
app.post('/api/newsletter', (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    db.prepare('INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)').run(cleanEmail);
    res.json({ message: 'Thank you for subscribing to the Rang e Rosh newsletter.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to subscribe' });
  }
});

// ============================================================================
// ADMIN AUTHENTICATION ENDPOINTS
// ============================================================================

app.post('/api/admin/logout', (req: Request, res: Response) => {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_SESSION_COOKIE}=; HttpOnly; ${isSecure ? 'Secure; ' : ''}SameSite=Lax; Path=/; Max-Age=0`
  );
  res.json({ ok: true, message: 'Signed out.' });
});

app.post('/api/admin/login', (req: Request, res: Response) => {
  try {
    const clientIp = getExpressClientIp(req);
    const rate = checkExpressRateLimit(clientIp, 'login');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `Too many failed login attempts. Please try again in ${Math.max(1, Math.ceil(rate.retryAfterSeconds / 60))} minute(s).`,
      });
      return;
    }

    const { email, password } = req.body;
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const adminRow = db
      .prepare('SELECT * FROM admin_users WHERE lower(email) = ?')
      .get(cleanEmail) as any;

    const isValidPassword = Boolean(
      adminRow && bcrypt.compareSync(String(password), adminRow.password_hash)
    );

    if (!adminRow || !isValidPassword) {
      const fail = recordExpressAuthFailure(clientIp, 'login');
      if (fail.locked) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many failed login attempts. Account login is locked for 15 minutes.',
        });
        return;
      }
      res.status(401).json({ error: 'Invalid admin email or password.' });
      return;
    }

    adminRateLimits.delete(`${clientIp}::login`);
    db.prepare("UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?").run(adminRow.id);

    const payload = {
      id: Number(adminRow.id),
      email: adminRow.email,
      name: adminRow.name,
      role: adminRow.role,
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
    const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; ${isSecure ? 'Secure; ' : ''}SameSite=Lax; Path=/; Max-Age=604800`
    );

    res.json({
      token,
      admin: payload,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Login failed' });
  }
});

app.get('/api/admin/me', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  res.json({ admin: req.admin });
});

app.post('/api/admin/change-password', (req: Request, res: Response) => {
  try {
    const clientIp = getExpressClientIp(req);
    const rate = checkExpressRateLimit(clientIp, 'change_password');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `Too many failed password change attempts. Please try again in ${Math.max(1, Math.ceil(rate.retryAfterSeconds / 60))} minute(s).`,
      });
      return;
    }

    const { email, current_password, new_password } = req.body || {};
    if (!current_password || !new_password) {
      res.status(400).json({ error: 'Current password and new password are required.' });
      return;
    }
    if (String(new_password).trim().length < MIN_ADMIN_PASSWORD_LEN) {
      res.status(400).json({
        error: `New password must be at least ${MIN_ADMIN_PASSWORD_LEN} characters long.`,
      });
      return;
    }

    let targetEmail = email ? String(email).trim().toLowerCase() : '';
    const cookieToken = extractCookieToken(req.headers.cookie);
    const authHeader = req.headers.authorization;
    const rawToken =
      cookieToken || (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '');
    if (!targetEmail && rawToken) {
      try {
        const decoded = jwt.verify(rawToken, JWT_SECRET) as { email?: string };
        if (decoded?.email) targetEmail = decoded.email.trim().toLowerCase();
      } catch {
        // ignore invalid token here; require explicit email below
      }
    }
    if (!targetEmail) {
      targetEmail = (process.env.ADMIN_DEFAULT_EMAIL || 'rangerosh.official@gmail.com')
        .trim()
        .toLowerCase();
    }

    const adminRow = db
      .prepare('SELECT * FROM admin_users WHERE lower(email) = ?')
      .get(targetEmail) as any;

    if (!adminRow) {
      recordExpressAuthFailure(clientIp, 'change_password');
      res.status(404).json({ error: 'Admin account not found for that email address.' });
      return;
    }

    const isValidCurrent = bcrypt.compareSync(String(current_password), adminRow.password_hash);

    if (!isValidCurrent) {
      const fail = recordExpressAuthFailure(clientIp, 'change_password');
      if (fail.locked) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many failed password change attempts. Please try again in 15 minutes.',
        });
        return;
      }
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    adminRateLimits.delete(`${clientIp}::change_password`);
    const newHash = bcrypt.hashSync(String(new_password).trim(), 10);
    db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(newHash, adminRow.id);

    res.json({ message: 'Admin password updated successfully!', persisted: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update password' });
  }
});

// ============================================================================
// ADMIN DASHBOARD & ANALYTICS
// ============================================================================

app.get('/api/admin/dashboard', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const range = (req.query.range as string) || 'all';
    let dateFilterSql = '';
    if (range === '7d') {
      dateFilterSql = "AND created_at >= datetime('now', '-7 days')";
    } else if (range === '30d') {
      dateFilterSql = "AND created_at >= datetime('now', '-30 days')";
    } else if (range === '90d') {
      dateFilterSql = "AND created_at >= datetime('now', '-90 days')";
    }

    const rawProducts = db.prepare('SELECT * FROM products ORDER BY sort_order ASC, id ASC').all() as any[];
    const products = enrichProductsBatch(rawProducts);

    const totalProducts = products.length;
    const lowStockProducts = products.filter((p) => p.inventory.stock_status === 'Low Stock');
    const outOfStockProducts = products.filter((p) => p.inventory.stock_status === 'Out of Stock');

    const totalOrdersRow = db
      .prepare(`SELECT COUNT(*) as count FROM orders WHERE deleted_at IS NULL ${dateFilterSql}`)
      .get() as { count: number };
    const pendingOrdersRow = db
      .prepare(`SELECT COUNT(*) as count FROM orders WHERE deleted_at IS NULL AND status = 'Pending' ${dateFilterSql}`)
      .get() as { count: number };
    const confirmedOrdersRow = db
      .prepare(
        `SELECT COUNT(*) as count FROM orders WHERE deleted_at IS NULL AND status IN ('Confirmed', 'Processing', 'Shipped', 'Delivered') ${dateFilterSql}`
      )
      .get() as { count: number };
    const cancelledOrdersRow = db
      .prepare(`SELECT COUNT(*) as count FROM orders WHERE deleted_at IS NULL AND status = 'Cancelled' ${dateFilterSql}`)
      .get() as { count: number };

    // Total Sales from Confirmed/Processing/Shipped/Delivered non-deleted orders
    const salesRow = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as total_sales
         FROM orders
         WHERE deleted_at IS NULL AND status IN ('Confirmed', 'Processing', 'Shipped', 'Delivered') ${dateFilterSql}`
      )
      .get() as { total_sales: number };

    const pendingValueRow = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as pending_sales
         FROM orders
         WHERE deleted_at IS NULL AND status = 'Pending' ${dateFilterSql}`
      )
      .get() as { pending_sales: number };

    // Daily orders & revenue breakdown for analytics chart
    const dailyAnalytics = db
      .prepare(
        `SELECT substr(created_at, 1, 10) as date,
                COUNT(*) as order_count,
                COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_amount ELSE 0 END), 0) as revenue
         FROM orders
         WHERE deleted_at IS NULL ${dateFilterSql}
         GROUP BY substr(created_at, 1, 10)
         ORDER BY date ASC
         LIMIT 30`
      )
      .all() as any[];

    // Recent orders (batched order_items query)
    const recentOrdersRaw = db
      .prepare(`SELECT * FROM orders WHERE deleted_at IS NULL ${dateFilterSql} ORDER BY id DESC LIMIT 10`)
      .all() as any[];
    const recentItemsMap = getOrderItemsMap(recentOrdersRaw.map((o) => Number(o.id)));
    const recentOrders = recentOrdersRaw.map((o) => ({
      ...o,
      subtotal: Number(o.subtotal),
      shipping_charges: Number(o.shipping_charges),
      total_amount: Number(o.total_amount),
      stock_deducted: Boolean(o.stock_deducted),
      stock_reserved: Boolean(o.stock_reserved),
      stock_restored: Boolean(o.stock_restored),
      items: recentItemsMap.get(Number(o.id)) || [],
    }));

    // Top products by sold quantity
    const topSellingProducts = [...products]
      .sort((a, b) => b.inventory.sold_quantity - a.inventory.sold_quantity)
      .slice(0, 6);

    res.json({
      persisted: true,
      summary: {
        total_products: totalProducts,
        total_orders: Number(totalOrdersRow.count),
        pending_orders: Number(pendingOrdersRow.count),
        confirmed_orders: Number(confirmedOrdersRow.count),
        cancelled_orders: Number(cancelledOrdersRow.count),
        total_sales: Number(salesRow.total_sales),
        pending_sales: Number(pendingValueRow.pending_sales),
        low_stock_count: lowStockProducts.length,
        out_of_stock_count: outOfStockProducts.length,
      },
      low_stock_products: lowStockProducts,
      out_of_stock_products: outOfStockProducts,
      top_selling_products: topSellingProducts,
      daily_analytics: dailyAnalytics,
      recent_orders: recentOrders,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load dashboard overview' });
  }
});

// ============================================================================
// ADMIN PRODUCT MANAGEMENT ENDPOINTS
// ============================================================================

app.get('/api/admin/products', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const pageParam = req.query.page ? Math.max(1, Number(req.query.page) || 1) : null;
    const limitParam = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit) || 20)) : null;

    const rawProducts = db.prepare('SELECT * FROM products ORDER BY sort_order ASC, id ASC').all() as any[];
    let products = enrichProductsBatch(rawProducts);
    const categories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));

    if (category && category !== 'All') {
      products = products.filter((p) => p.category.toLowerCase() === category.toLowerCase());
    }
    if (search) {
      products = products.filter(
        (p) =>
          p.name.toLowerCase().includes(search) ||
          p.sku.toLowerCase().includes(search) ||
          p.category.toLowerCase().includes(search) ||
          p.color_name.toLowerCase().includes(search)
      );
    }

    const total = products.length;
    if (pageParam && limitParam) {
      const totalPages = Math.max(1, Math.ceil(total / limitParam));
      const safePage = Math.min(pageParam, totalPages);
      const start = (safePage - 1) * limitParam;
      res.json({
        persisted: true,
        products: products.slice(start, start + limitParam),
        categories,
        pagination: { page: safePage, limit: limitParam, total, total_pages: totalPages },
      });
      return;
    }

    res.json({
      persisted: true,
      products,
      categories,
      pagination: { page: 1, limit: Math.max(total, 1), total, total_pages: 1 },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load products' });
  }
});

app.post(
  '/api/admin/upload',
  requireAdmin,
  upload.array('files', 15),
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      const uploadedUrls = files.map((f) => `/uploads/${f.filename}`);
      res.json({ urls: uploadedUrls });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Upload failed' });
    }
  }
);

app.post('/api/admin/products', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      name,
      sku,
      collection_name = 'Rang e Rosh Pret Collection',
      category = '2-Piece Stitched Suit',
      regular_price,
      discounted_price,
      overview = '',
      product_type_detail = '2-Piece Stitched Suit (Shirt + Trouser)',
      color_name = '',
      fabric = '',
      fit = 'Relaxed / Straight Fit',
      embroidered_details = '',
      suit_stitching = '',
      outfit_architecture = '',
      wash_care = '',
      color_disclaimer = '',
      video_url = null,
      is_featured = true,
      is_new_arrival = true,
      is_published = true,
      sort_order,
      available_stock = 12,
      low_stock_threshold = 5,
      images = [],
      sizes = [...STANDARD_SIZES],
      colors = [],
      size_stock,
    } = req.body;

    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }
    if (!sku || !String(sku).trim()) {
      res.status(400).json({ error: 'Unique Product SKU is required.' });
      return;
    }
    const regPrice = Number(regular_price);
    if (isNaN(regPrice) || regPrice <= 0) {
      res.status(400).json({ error: 'Regular price must be greater than 0.' });
      return;
    }

    if (discounted_price !== null && discounted_price !== undefined && discounted_price !== '') {
      const dPrice = Number(discounted_price);
      if (isNaN(dPrice) || dPrice <= 0 || dPrice >= regPrice) {
        res
          .status(400)
          .json({ error: 'Discounted price must be greater than 0 and less than the regular price.' });
        return;
      }
    }

    const cleanSku = String(sku).trim().toUpperCase();
    const existingSku = db.prepare('SELECT id FROM products WHERE upper(sku) = ?').get(cleanSku);
    if (existingSku) {
      res.status(400).json({ error: `A product with SKU "${cleanSku}" already exists.` });
      return;
    }

    let baseSlug = String(name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (!baseSlug) baseSlug = `product-${Date.now()}`;
    let finalSlug = baseSlug;
    let counter = 2;
    while (db.prepare('SELECT id FROM products WHERE slug = ?').get(finalSlug)) {
      finalSlug = `${baseSlug}-${counter++}`;
    }

    const discPrice =
      discounted_price !== null && discounted_price !== undefined && discounted_price !== ''
        ? Number(discounted_price)
        : null;

    db.exec('BEGIN IMMEDIATE');
    try {
      const maxSortRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as maxSort FROM products').get() as {
        maxSort: number;
      };
      const defaultNextSort = Number(maxSortRow?.maxSort || 0) + 1;

      const prodRes = db
        .prepare(
          `INSERT INTO products (
            slug, sku, name, collection_name, category, regular_price, discounted_price,
            overview, product_type_detail, color_name, fabric, fit,
            embroidered_details, suit_stitching, outfit_architecture, wash_care, color_disclaimer,
            video_url, is_featured, is_new_arrival, is_published, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          finalSlug,
          cleanSku,
          String(name).trim(),
          String(collection_name).trim(),
          String(category).trim(),
          regPrice,
          discPrice,
          String(overview).trim(),
          String(product_type_detail).trim(),
          String(color_name).trim(),
          String(fabric).trim(),
          String(fit).trim(),
          String(embroidered_details).trim(),
          String(suit_stitching).trim(),
          String(outfit_architecture).trim(),
          String(wash_care).trim(),
          String(color_disclaimer).trim(),
          video_url ? String(video_url).trim() : null,
          is_featured ? 1 : 0,
          is_new_arrival ? 1 : 0,
          is_published ? 1 : 0,
          defaultNextSort
        );

      const productId = Number(prodRes.lastInsertRowid);

      // Insert images
      const imgList: string[] = Array.isArray(images) ? images.filter(Boolean) : [];
      const insertImg = db.prepare(
        `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
         VALUES (?, ?, ?, ?, ?)`
      );
      imgList.forEach((url, idx) => {
        insertImg.run(productId, url, `${name} View ${idx + 1}`, idx, idx === 0 ? 1 : 0);
      });

      // Insert variants from sizes & colors
      const sizeList: string[] =
        Array.isArray(sizes) && sizes.length > 0
          ? sizes.map((s) => String(s).trim()).filter(Boolean)
          : [...STANDARD_SIZES];
      const colorList: string[] = Array.isArray(colors)
        ? colors.map((c) => String(c).trim()).filter(Boolean)
        : [String(color_name).trim()].filter(Boolean);

      const insertVariant = db.prepare(
        `INSERT INTO product_variants (product_id, size_label, color_label, sku_suffix, additional_price, is_available)
         VALUES (?, ?, ?, ?, 0, 1)`
      );

      for (const s of sizeList) {
        const cLabel = colorList[0] || String(color_name).trim() || '';
        const suffix = s === 'Extra Large' ? 'XL' : s.slice(0, 1).toUpperCase();
        insertVariant.run(productId, s, cLabel, suffix);
      }

      // Insert inventory with per-size breakdown
      const rawInitStock = Math.max(0, Number(available_stock) || 0);
      const initialSizeStock: Record<string, number> =
        size_stock && typeof size_stock === 'object'
          ? {
              Small: Math.max(0, Math.floor(Number(size_stock.Small) || 0)),
              Medium: Math.max(0, Math.floor(Number(size_stock.Medium) || 0)),
              Large: Math.max(0, Math.floor(Number(size_stock.Large) || 0)),
              'Extra Large': Math.max(0, Math.floor(Number(size_stock['Extra Large']) || 0)),
            }
          : distributeStockAcrossSizes(rawInitStock);

      const initStock = Object.values(initialSizeStock).reduce((sum, n) => sum + n, 0);
      const lowThreshold = Math.max(1, Number(low_stock_threshold) || 5);

      db.prepare(
        `INSERT INTO inventory (product_id, sku, available_stock, reserved_stock, sold_quantity, low_stock_threshold, size_stock_json)
         VALUES (?, ?, ?, 0, 0, ?, ?)`
      ).run(productId, cleanSku, initStock, lowThreshold, JSON.stringify(initialSizeStock));

      db.prepare(
        `INSERT INTO inventory_transactions (
          product_id, order_id, change_type, quantity_delta,
          previous_available, new_available, previous_reserved, new_reserved, note, performed_by
        ) VALUES (?, NULL, 'initial_seed', ?, 0, ?, 0, 0, ?, ?)`
      ).run(
        productId,
        initStock,
        initStock,
        `Product created with initial stock of ${initStock}`,
        req.admin?.name || 'Admin'
      );

      if (sort_order !== undefined && sort_order !== null && sort_order !== '') {
        const reqPos = Math.floor(Number(sort_order));
        if (!isNaN(reqPos) && reqPos >= 1) {
          const orderedRows = db
            .prepare('SELECT id FROM products ORDER BY sort_order ASC, id ASC')
            .all() as Array<{ id: number }>;
          const ids = orderedRows.map((r) => Number(r.id)).filter((pid) => pid !== Number(productId));
          const clampedIdx = Math.max(0, Math.min(ids.length, reqPos - 1));
          ids.splice(clampedIdx, 0, Number(productId));
          const updSort = db.prepare('UPDATE products SET sort_order = ? WHERE id = ?');
          ids.forEach((pid, idx) => updSort.run(idx + 1, pid));
        }
      }

      db.exec('COMMIT');

      const createdRow = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      res.status(201).json({ persisted: true, product: enrichProduct(createdRow) });
    } catch (txErr: any) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: txErr.message || 'Failed to create product' });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Server error creating product' });
  }
});

app.put('/api/admin/products/reorder', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawIds = req.body?.orderedIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      res.status(400).json({ error: 'orderedIds must be a non-empty array of product IDs.' });
      return;
    }

    const existingRows = db
      .prepare('SELECT id FROM products ORDER BY sort_order ASC, id ASC')
      .all() as Array<{ id: number }>;
    const existingSet = new Set(existingRows.map((r) => Number(r.id)));
    const finalOrder: number[] = [];
    const seen = new Set<number>();

    for (const rawId of rawIds) {
      const pid = Number(rawId);
      if (existingSet.has(pid) && !seen.has(pid)) {
        seen.add(pid);
        finalOrder.push(pid);
      }
    }
    for (const row of existingRows) {
      const pid = Number(row.id);
      if (!seen.has(pid)) {
        seen.add(pid);
        finalOrder.push(pid);
      }
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const updStmt = db.prepare(
        `UPDATE products SET sort_order = ?, updated_at = datetime('now') WHERE id = ?`
      );
      finalOrder.forEach((pid, idx) => {
        updStmt.run(idx + 1, pid);
      });
      db.exec('COMMIT');
    } catch (txErr: any) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const updatedRows = db
      .prepare('SELECT * FROM products ORDER BY sort_order ASC, id ASC')
      .all() as any[];
    res.json({ persisted: true, products: enrichProductsBatch(updatedRows) });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to reorder products' });
  }
});

app.put('/api/admin/products/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const productId = Number(req.params.id);
    const existingProd = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as any;
    if (!existingProd) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const {
      name = existingProd.name,
      sku = existingProd.sku,
      collection_name = existingProd.collection_name,
      category = existingProd.category,
      regular_price = existingProd.regular_price,
      discounted_price = existingProd.discounted_price,
      overview = existingProd.overview,
      product_type_detail = existingProd.product_type_detail,
      color_name = existingProd.color_name,
      fabric = existingProd.fabric,
      fit = existingProd.fit,
      embroidered_details = existingProd.embroidered_details,
      suit_stitching = existingProd.suit_stitching,
      outfit_architecture = existingProd.outfit_architecture,
      wash_care = existingProd.wash_care,
      color_disclaimer = existingProd.color_disclaimer,
      video_url = existingProd.video_url,
      is_featured = Boolean(existingProd.is_featured),
      is_new_arrival = Boolean(existingProd.is_new_arrival),
      is_published = Boolean(existingProd.is_published),
      sort_order,
      images,
      sizes,
      colors,
      available_stock,
      low_stock_threshold,
      size_stock,
    } = req.body;

    if (!String(name).trim()) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }
    const cleanSku = String(sku).trim().toUpperCase();
    if (!cleanSku) {
      res.status(400).json({ error: 'Unique Product SKU is required.' });
      return;
    }
    const dupSku = db
      .prepare('SELECT id FROM products WHERE upper(sku) = ? AND id != ?')
      .get(cleanSku, productId);
    if (dupSku) {
      res.status(400).json({ error: `Another product already uses SKU "${cleanSku}".` });
      return;
    }

    const regPrice = Number(regular_price);
    if (isNaN(regPrice) || regPrice <= 0) {
      res.status(400).json({ error: 'Regular price must be greater than 0.' });
      return;
    }
    const discPrice =
      discounted_price !== null && discounted_price !== undefined && discounted_price !== ''
        ? Number(discounted_price)
        : null;

    if (discPrice !== null && (isNaN(discPrice) || discPrice <= 0 || discPrice >= regPrice)) {
      res
        .status(400)
        .json({ error: 'Discounted price must be greater than 0 and less than the regular price.' });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE products SET
          sku = ?, name = ?, collection_name = ?, category = ?,
          regular_price = ?, discounted_price = ?, overview = ?,
          product_type_detail = ?, color_name = ?, fabric = ?, fit = ?,
          embroidered_details = ?, suit_stitching = ?, outfit_architecture = ?,
          wash_care = ?, color_disclaimer = ?, video_url = ?,
          is_featured = ?, is_new_arrival = ?, is_published = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        cleanSku,
        String(name).trim(),
        String(collection_name).trim(),
        String(category).trim(),
        regPrice,
        discPrice,
        String(overview).trim(),
        String(product_type_detail).trim(),
        String(color_name).trim(),
        String(fabric).trim(),
        String(fit).trim(),
        String(embroidered_details).trim(),
        String(suit_stitching).trim(),
        String(outfit_architecture).trim(),
        String(wash_care).trim(),
        String(color_disclaimer).trim(),
        video_url ? String(video_url).trim() : null,
        is_featured ? 1 : 0,
        is_new_arrival ? 1 : 0,
        is_published ? 1 : 0,
        productId
      );

      if (Array.isArray(images)) {
        db.prepare('DELETE FROM product_images WHERE product_id = ?').run(productId);
        const insertImg = db.prepare(
          `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
           VALUES (?, ?, ?, ?, ?)`
        );
        images.filter(Boolean).forEach((url: string, idx: number) => {
          insertImg.run(productId, url, `${name} View ${idx + 1}`, idx, idx === 0 ? 1 : 0);
        });
      }

      if (Array.isArray(sizes) || Array.isArray(colors)) {
        db.prepare('DELETE FROM product_variants WHERE product_id = ?').run(productId);
        const sizeList: string[] = Array.isArray(sizes)
          ? sizes.map((s) => String(s).trim()).filter(Boolean)
          : [];
        const colorList: string[] = Array.isArray(colors)
          ? colors.map((c) => String(c).trim()).filter(Boolean)
          : [String(color_name).trim()].filter(Boolean);

        const insertVariant = db.prepare(
          `INSERT INTO product_variants (product_id, size_label, color_label, sku_suffix, additional_price, is_available)
           VALUES (?, ?, ?, ?, 0, 1)`
        );

        if (sizeList.length > 0 && colorList.length > 0) {
          for (const s of sizeList) {
            for (const c of colorList) {
              insertVariant.run(productId, s, c, s.slice(0, 3).toUpperCase());
            }
          }
        } else if (sizeList.length > 0) {
          for (const s of sizeList) {
            insertVariant.run(productId, s, String(color_name).trim(), s.slice(0, 3).toUpperCase());
          }
        } else {
          for (const c of colorList) {
            insertVariant.run(productId, String(fit).trim(), c, '');
          }
        }
      }

      // Update inventory SKU and optional stock fields (including per-size stock)
      const invRow = db
        .prepare('SELECT * FROM inventory WHERE product_id = ?')
        .get(productId) as any;

      if (invRow) {
        const prevAvail = Number(invRow.available_stock);
        let updatedSizeStock = parseSizeStock(invRow.size_stock_json, prevAvail);

        if (size_stock && typeof size_stock === 'object') {
          for (const s of STANDARD_SIZES) {
            if (size_stock[s] !== undefined) {
              updatedSizeStock[s] = Math.max(0, Math.floor(Number(size_stock[s]) || 0));
            }
          }
        } else if (available_stock !== undefined) {
          const targetTotal = Math.max(0, Math.floor(Number(available_stock) || 0));
          if (targetTotal !== prevAvail) {
            updatedSizeStock = distributeStockAcrossSizes(targetTotal);
          }
        }

        const newAvail = Object.values(updatedSizeStock).reduce((sum, n) => sum + n, 0);
        const newThreshold =
          low_stock_threshold !== undefined
            ? Math.max(1, Number(low_stock_threshold))
            : Number(invRow.low_stock_threshold);

        db.prepare(
          `UPDATE inventory
           SET sku = ?, available_stock = ?, low_stock_threshold = ?, size_stock_json = ?, updated_at = datetime('now')
           WHERE product_id = ?`
        ).run(cleanSku, newAvail, newThreshold, JSON.stringify(updatedSizeStock), productId);

        if (newAvail !== prevAvail) {
          db.prepare(
            `INSERT INTO inventory_transactions (
              product_id, order_id, change_type, quantity_delta,
              previous_available, new_available, previous_reserved, new_reserved, note, performed_by
            ) VALUES (?, NULL, 'manual_adjustment', ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            productId,
            newAvail - prevAvail,
            prevAvail,
            newAvail,
            Number(invRow.reserved_stock),
            Number(invRow.reserved_stock),
            `Stock updated via Product Editor (S:${updatedSizeStock.Small}, M:${updatedSizeStock.Medium}, L:${updatedSizeStock.Large}, XL:${updatedSizeStock['Extra Large']})`,
            req.admin?.name || 'Admin'
          );
        }
      }

      if (sort_order !== undefined && sort_order !== null && sort_order !== '') {
        const reqPos = Math.floor(Number(sort_order));
        if (!isNaN(reqPos) && reqPos >= 1) {
          const orderedRows = db
            .prepare('SELECT id FROM products ORDER BY sort_order ASC, id ASC')
            .all() as Array<{ id: number }>;
          const ids = orderedRows.map((r) => Number(r.id)).filter((pid) => pid !== productId);
          const clampedIdx = Math.max(0, Math.min(ids.length, reqPos - 1));
          ids.splice(clampedIdx, 0, productId);
          const updSort = db.prepare('UPDATE products SET sort_order = ? WHERE id = ?');
          ids.forEach((pid, idx) => updSort.run(idx + 1, pid));
        }
      }

      db.exec('COMMIT');

      const updatedRow = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      res.json({ persisted: true, product: enrichProduct(updatedRow) });
    } catch (txErr: any) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: txErr.message || 'Failed to update product' });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Server error updating product' });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const productId = Number(req.params.id);
    const existing = db.prepare('SELECT id, name FROM products WHERE id = ?').get(productId) as any;
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    db.prepare('DELETE FROM products WHERE id = ?').run(productId);
    const remainingRows = db
      .prepare('SELECT id FROM products ORDER BY sort_order ASC, id ASC')
      .all() as Array<{ id: number }>;
    const renumStmt = db.prepare('UPDATE products SET sort_order = ? WHERE id = ?');
    remainingRows.forEach((r, idx) => renumStmt.run(idx + 1, r.id));
    res.json({ persisted: true, message: `Product "${existing.name}" deleted successfully.` });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete product' });
  }
});

// ============================================================================
// ADMIN STOCK & INVENTORY MANAGEMENT ENDPOINTS
// ============================================================================

app.get('/api/admin/inventory', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawProducts = db.prepare('SELECT * FROM products ORDER BY sort_order ASC, id ASC').all() as any[];
    const products = enrichProductsBatch(rawProducts);

    const txPage = Math.max(1, Number(req.query.tx_page) || 1);
    const txLimit = Math.min(100, Math.max(1, Number(req.query.tx_limit) || 25));
    const txCountRow = db
      .prepare('SELECT COUNT(*) as total FROM inventory_transactions')
      .get() as { total: number };
    const totalTx = Number(txCountRow?.total || 0);
    const totalTxPages = Math.max(1, Math.ceil(totalTx / txLimit));
    const safeTxPage = Math.min(txPage, totalTxPages);
    const txOffset = (safeTxPage - 1) * txLimit;

    const transactions = db
      .prepare(
        `SELECT it.*, p.name as product_name, p.sku as product_sku, o.order_number
         FROM inventory_transactions it
         LEFT JOIN products p ON p.id = it.product_id
         LEFT JOIN orders o ON o.id = it.order_id
         ORDER BY it.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(txLimit, txOffset) as any[];

    res.json({
      persisted: true,
      products,
      transactions,
      tx_pagination: {
        page: safeTxPage,
        limit: txLimit,
        total: totalTx,
        total_pages: totalTxPages,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load inventory data' });
  }
});

app.post(
  '/api/admin/inventory/:productId/adjust',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const productId = Number(req.params.productId);
      const { mode, quantity, low_stock_threshold, note, size, size_stock } = req.body;
      // mode: 'set' | 'increase' | 'decrease'
      // size?: 'Small' | 'Medium' | 'Large' | 'Extra Large'

      const invRow = db
        .prepare('SELECT * FROM inventory WHERE product_id = ?')
        .get(productId) as any;
      if (!invRow) {
        res.status(404).json({ error: 'Inventory record not found for this product.' });
        return;
      }

      const prevRes = Number(invRow.reserved_stock);
      const currentSizeStock = parseSizeStock(invRow.size_stock_json, Number(invRow.available_stock));
      const prevAvail = Object.values(currentSizeStock).reduce((sum, n) => sum + n, 0);
      const qtyVal = Number(quantity);

      let updatedSizeStock: Record<string, number> = { ...currentSizeStock };
      let adjustmentTargetLabel = 'All Sizes';

      if (size_stock && typeof size_stock === 'object') {
        for (const s of STANDARD_SIZES) {
          if (size_stock[s] !== undefined) {
            const v = Number(size_stock[s]);
            if (isNaN(v) || v < 0) {
              res.status(400).json({ error: `Stock quantity for ${s} cannot be negative.` });
              return;
            }
            updatedSizeStock[s] = Math.floor(v);
          }
        }
        adjustmentTargetLabel = 'Per-Size Map';
      } else if (size && STANDARD_SIZES.includes(size)) {
        adjustmentTargetLabel = `Size: ${size}`;
        const prevSizeQty = Number(updatedSizeStock[size] ?? 0);
        let newSizeQty = prevSizeQty;

        if (mode === 'set') {
          if (isNaN(qtyVal) || qtyVal < 0) {
            res.status(400).json({ error: `Stock quantity for ${size} cannot be negative.` });
            return;
          }
          newSizeQty = Math.floor(qtyVal);
        } else if (mode === 'increase') {
          if (isNaN(qtyVal) || qtyVal <= 0) {
            res.status(400).json({ error: 'Increase amount must be greater than 0.' });
            return;
          }
          newSizeQty = prevSizeQty + Math.floor(qtyVal);
        } else if (mode === 'decrease') {
          if (isNaN(qtyVal) || qtyVal <= 0) {
            res.status(400).json({ error: 'Decrease amount must be greater than 0.' });
            return;
          }
          if (prevSizeQty - Math.floor(qtyVal) < 0) {
            res.status(400).json({ error: `Cannot decrease ${size} stock below 0.` });
            return;
          }
          newSizeQty = prevSizeQty - Math.floor(qtyVal);
        }
        updatedSizeStock[size] = newSizeQty;
      } else {
        let targetTotal = prevAvail;
        if (mode === 'set') {
          if (isNaN(qtyVal) || qtyVal < 0) {
            res.status(400).json({ error: 'Stock quantity cannot be negative.' });
            return;
          }
          targetTotal = Math.floor(qtyVal);
        } else if (mode === 'increase') {
          if (isNaN(qtyVal) || qtyVal <= 0) {
            res.status(400).json({ error: 'Increase amount must be greater than 0.' });
            return;
          }
          targetTotal = prevAvail + Math.floor(qtyVal);
        } else if (mode === 'decrease') {
          if (isNaN(qtyVal) || qtyVal <= 0) {
            res.status(400).json({ error: 'Decrease amount must be greater than 0.' });
            return;
          }
          if (prevAvail - Math.floor(qtyVal) < 0) {
            res.status(400).json({ error: 'Cannot decrease available stock below 0.' });
            return;
          }
          targetTotal = prevAvail - Math.floor(qtyVal);
        }
        updatedSizeStock = distributeStockAcrossSizes(targetTotal);
      }

      const newAvail = Object.values(updatedSizeStock).reduce((sum, n) => sum + n, 0);

      const newThreshold =
        low_stock_threshold !== undefined
          ? Math.max(1, Number(low_stock_threshold))
          : Number(invRow.low_stock_threshold);

      const delta = newAvail - prevAvail;

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `UPDATE inventory
           SET available_stock = ?, low_stock_threshold = ?, size_stock_json = ?, updated_at = datetime('now')
           WHERE product_id = ?`
        ).run(newAvail, newThreshold, JSON.stringify(updatedSizeStock), productId);

        const defaultNote =
          size && STANDARD_SIZES.includes(size)
            ? `Adjusted ${size} stock (${mode} by ${qtyVal}) → ${size}: ${updatedSizeStock[size]} units`
            : `Manual stock adjustment (${mode} — ${adjustmentTargetLabel})`;

        db.prepare(
          `INSERT INTO inventory_transactions (
            product_id, order_id, change_type, quantity_delta,
            previous_available, new_available, previous_reserved, new_reserved, note, performed_by
          ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          productId,
          delta > 0 ? 'restock' : 'manual_adjustment',
          delta,
          prevAvail,
          newAvail,
          prevRes,
          prevRes,
          note ? String(note).trim() : defaultNote,
          req.admin?.name || 'Admin'
        );

        db.exec('COMMIT');
      } catch (txErr: any) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const prodRow = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      res.json({ persisted: true, product: enrichProduct(prodRow) });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to adjust inventory' });
    }
  }
);

// ============================================================================
// ADMIN ORDER MANAGEMENT & WHATSAPP CONFIRMATION WORKFLOW
// ============================================================================

app.get('/api/admin/orders', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status, search, date_from, date_to, page, limit } = req.query;
    const whereClauses: string[] = ['deleted_at IS NULL'];
    const params: any[] = [];

    if (status && typeof status === 'string' && status !== 'All') {
      whereClauses.push('status = ?');
      params.push(status);
    }
    if (date_from && typeof date_from === 'string' && date_from.trim()) {
      whereClauses.push('substr(created_at, 1, 10) >= ?');
      params.push(date_from.trim());
    }
    if (date_to && typeof date_to === 'string' && date_to.trim()) {
      whereClauses.push('substr(created_at, 1, 10) <= ?');
      params.push(date_to.trim());
    }
    if (search && typeof search === 'string' && search.trim()) {
      const like = `%${search.trim().toLowerCase()}%`;
      whereClauses.push(
        '(lower(order_number) LIKE ? OR lower(customer_name) LIKE ? OR lower(customer_phone) LIKE ? OR lower(city) LIKE ?)'
      );
      params.push(like, like, like, like);
    }

    const whereSql = whereClauses.join(' AND ');
    const countRow = db
      .prepare(`SELECT COUNT(*) as total FROM orders WHERE ${whereSql}`)
      .get(...params) as { total: number };
    const total = Number(countRow?.total || 0);

    const hasPagination = Boolean(page || limit);
    const parsedLimit = hasPagination
      ? Math.min(100, Math.max(1, Number(limit) || 15))
      : Math.max(total, 1);
    const totalPages = Math.max(1, Math.ceil(total / parsedLimit));
    const parsedPage = hasPagination
      ? Math.min(Math.max(1, Number(page) || 1), totalPages)
      : 1;
    const offset = (parsedPage - 1) * parsedLimit;

    const rawOrders = hasPagination
      ? (db
          .prepare(`SELECT * FROM orders WHERE ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
          .all(...params, parsedLimit, offset) as any[])
      : (db
          .prepare(`SELECT * FROM orders WHERE ${whereSql} ORDER BY id DESC`)
          .all(...params) as any[]);

    const settings = getStoreSettings();
    const itemsMap = getOrderItemsMap(rawOrders.map((o) => Number(o.id)));

    const orders = rawOrders.map((o) => {
      const items = itemsMap.get(Number(o.id)) || [];

      const orderObj = {
        ...o,
        subtotal: Number(o.subtotal),
        shipping_charges: Number(o.shipping_charges),
        total_amount: Number(o.total_amount),
        stock_deducted: Boolean(o.stock_deducted),
        stock_reserved: Boolean(o.stock_reserved),
        stock_restored: Boolean(o.stock_restored),
        items,
      };

      const adminToCustomerMsg = buildAdminToCustomerWhatsAppMessage(
        orderObj,
        settings.store_name,
        settings.contact_phone
      );
      const customerWhatsappUrl = createWhatsAppUrl(o.customer_phone, adminToCustomerMsg);

      return {
        ...orderObj,
        customer_whatsapp_message: adminToCustomerMsg,
        customer_whatsapp_url: customerWhatsappUrl,
      };
    });

    res.json({
      persisted: true,
      orders,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        total_pages: totalPages,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load orders' });
  }
});

// Update Order Status with Atomic Inventory Deduction / Release
app.patch('/api/admin/orders/:id/status', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    const { status } = req.body;
    const validStatuses = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];

    if (!status || !validStatuses.includes(status)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }

    const orderRow = db
      .prepare('SELECT * FROM orders WHERE id = ? AND deleted_at IS NULL')
      .get(orderId) as any;
    if (!orderRow) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const orderItems = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(orderId) as any[];

    const isConfirming = ['Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(status);
    const isCancelling = status === 'Cancelled';

    db.exec('BEGIN IMMEDIATE');
    try {
      let stockDeducted = Number(orderRow.stock_deducted);
      let stockReserved = Number(orderRow.stock_reserved);
      let stockRestored = Number(orderRow.stock_restored || 0);

      // CASE 1: Confirming an order that hasn't deducted available_stock yet
      if (isConfirming && stockDeducted === 0) {
        const qtyByProd = new Map<number, number>();
        for (const item of orderItems) {
          if (item.product_id) {
            qtyByProd.set(
              Number(item.product_id),
              (qtyByProd.get(Number(item.product_id)) || 0) + Number(item.quantity)
            );
          }
        }

        for (const [pid, qty] of qtyByProd.entries()) {
          const inv = db
            .prepare('SELECT * FROM inventory WHERE product_id = ?')
            .get(pid) as any;
          if (!inv) continue;

          const prevAvail = Number(inv.available_stock);
          const prevRes = Number(inv.reserved_stock);
          const prevSold = Number(inv.sold_quantity);

          if (prevAvail < qty) {
            const pRow = db.prepare('SELECT name FROM products WHERE id = ?').get(pid) as any;
            throw new Error(
              `Cannot confirm order: Insufficient stock for "${pRow?.name || 'Product'}". Available: ${prevAvail}, Required: ${qty}.`
            );
          }

          const sizeStock = parseSizeStock(inv.size_stock_json, prevAvail);
          const prodOrderItems = orderItems.filter((oi) => Number(oi.product_id) === pid);
          for (const oi of prodOrderItems) {
            const itemSize = String(oi.selected_size || '').trim();
            const itemQty = Number(oi.quantity) || 0;
            if (STANDARD_SIZES.includes(itemSize as any)) {
              sizeStock[itemSize] = Math.max(0, (sizeStock[itemSize] ?? 0) - itemQty);
            } else {
              let rem = itemQty;
              for (const s of STANDARD_SIZES) {
                if (rem <= 0) break;
                const take = Math.min(rem, sizeStock[s] || 0);
                sizeStock[s] = (sizeStock[s] || 0) - take;
                rem -= take;
              }
            }
          }

          const newAvail = Object.values(sizeStock).reduce((sum, n) => sum + n, 0);
          const newRes = stockReserved === 1 ? Math.max(0, prevRes - qty) : prevRes;
          const newSold = prevSold + qty;

          db.prepare(
            `UPDATE inventory
             SET available_stock = ?, reserved_stock = ?, sold_quantity = ?, size_stock_json = ?, updated_at = datetime('now')
             WHERE product_id = ?`
          ).run(newAvail, newRes, newSold, JSON.stringify(sizeStock), pid);

          db.prepare(
            `INSERT INTO inventory_transactions (
              product_id, order_id, change_type, quantity_delta,
              previous_available, new_available, previous_reserved, new_reserved, note, performed_by
            ) VALUES (?, ?, 'order_confirmed', ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            pid,
            orderId,
            -qty,
            prevAvail,
            newAvail,
            prevRes,
            newRes,
            `Order #${orderRow.order_number} confirmed (${status}) — deducted ${qty} unit(s)`,
            req.admin?.name || 'Admin'
          );
        }

        stockDeducted = 1;
        stockReserved = 0;
        stockRestored = 0;
      }

      // CASE 2: Cancelling an order
      if (isCancelling) {
        const qtyByProd = new Map<number, number>();
        for (const item of orderItems) {
          if (item.product_id) {
            qtyByProd.set(
              Number(item.product_id),
              (qtyByProd.get(Number(item.product_id)) || 0) + Number(item.quantity)
            );
          }
        }

        if (stockRestored === 0) {
          for (const [pid, qty] of qtyByProd.entries()) {
            const inv = db
              .prepare('SELECT * FROM inventory WHERE product_id = ?')
              .get(pid) as any;
            if (!inv) continue;

            const prevAvail = Number(inv.available_stock);
            const prevRes = Number(inv.reserved_stock);
            const prevSold = Number(inv.sold_quantity);

            if (stockDeducted === 1) {
              const sizeStock = parseSizeStock(inv.size_stock_json, prevAvail);
              const prodOrderItems = orderItems.filter((oi) => Number(oi.product_id) === pid);
              for (const oi of prodOrderItems) {
                const itemSize = String(oi.selected_size || '').trim();
                const itemQty = Number(oi.quantity) || 0;
                if (STANDARD_SIZES.includes(itemSize as any)) {
                  sizeStock[itemSize] = (sizeStock[itemSize] ?? 0) + itemQty;
                } else {
                  sizeStock['Medium'] = (sizeStock['Medium'] ?? 0) + itemQty;
                }
              }
              const newAvail = Object.values(sizeStock).reduce((sum, n) => sum + n, 0);
              const newSold = Math.max(0, prevSold - qty);

              db.prepare(
                `UPDATE inventory
                 SET available_stock = ?, sold_quantity = ?, size_stock_json = ?, updated_at = datetime('now')
                 WHERE product_id = ?`
              ).run(newAvail, newSold, JSON.stringify(sizeStock), pid);

              db.prepare(
                `INSERT INTO inventory_transactions (
                  product_id, order_id, change_type, quantity_delta,
                  previous_available, new_available, previous_reserved, new_reserved, note, performed_by
                ) VALUES (?, ?, 'order_cancelled', ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                pid,
                orderId,
                qty,
                prevAvail,
                newAvail,
                prevRes,
                prevRes,
                `Order #${orderRow.order_number} cancelled — restored ${qty} unit(s) to available stock`,
                req.admin?.name || 'Admin'
              );
            } else if (stockReserved === 1) {
              const newRes = Math.max(0, prevRes - qty);

              db.prepare(
                `UPDATE inventory
                 SET reserved_stock = ?, updated_at = datetime('now')
                 WHERE product_id = ?`
              ).run(newRes, pid);

              db.prepare(
                `INSERT INTO inventory_transactions (
                  product_id, order_id, change_type, quantity_delta,
                  previous_available, new_available, previous_reserved, new_reserved, note, performed_by
                ) VALUES (?, ?, 'order_cancelled', 0, ?, ?, ?, ?, ?, ?)`
              ).run(
                pid,
                orderId,
                prevAvail,
                prevAvail,
                prevRes,
                newRes,
                `Pending Order #${orderRow.order_number} cancelled — released ${qty} reserved unit(s)`,
                req.admin?.name || 'Admin'
              );
            }
          }
        }

        stockDeducted = 0;
        stockReserved = 0;
        stockRestored = 1;
      }

      db.prepare(
        `UPDATE orders
         SET status = ?, stock_deducted = ?, stock_reserved = ?, stock_restored = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(status, stockDeducted, stockReserved, stockRestored, orderId);

      recalculateCustomerTotals(orderRow.customer_id);
      db.exec('COMMIT');

      const updatedOrderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
      const settings = getStoreSettings();
      const orderObj = {
        ...updatedOrderRow,
        subtotal: Number(updatedOrderRow.subtotal),
        shipping_charges: Number(updatedOrderRow.shipping_charges),
        total_amount: Number(updatedOrderRow.total_amount),
        stock_deducted: Boolean(updatedOrderRow.stock_deducted),
        stock_reserved: Boolean(updatedOrderRow.stock_reserved),
        stock_restored: Boolean(updatedOrderRow.stock_restored),
        items: orderItems,
      };

      const adminToCustomerMsg = buildAdminToCustomerWhatsAppMessage(
        orderObj,
        settings.store_name,
        settings.contact_phone
      );
      const customerWhatsappUrl = createWhatsAppUrl(
        updatedOrderRow.customer_phone,
        adminToCustomerMsg
      );

      tryAutoSendWhatsAppToClient(updatedOrderRow.customer_phone, adminToCustomerMsg).catch(
        () => {}
      );

      res.json({
        persisted: true,
        order: {
          ...orderObj,
          customer_whatsapp_message: adminToCustomerMsg,
          customer_whatsapp_url: customerWhatsappUrl,
        },
      });
    } catch (txErr: any) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: txErr.message || 'Failed to update order status' });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Server error updating order status' });
  }
});

// Soft-Delete Order (Admin Only + Smart Stock Restoration)
app.delete('/api/admin/orders/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }

    const orderRow = db
      .prepare('SELECT * FROM orders WHERE id = ? AND deleted_at IS NULL')
      .get(orderId) as any;
    if (!orderRow) {
      res.status(404).json({ error: 'Order not found or already deleted.' });
      return;
    }

    const orderItems = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(orderId) as any[];

    const isShippedOrDelivered =
      orderRow.status === 'Shipped' || orderRow.status === 'Delivered';
    const alreadyRestored =
      Boolean(orderRow.stock_restored) || orderRow.status === 'Cancelled';

    let stockDeducted = Number(orderRow.stock_deducted || 0);
    let stockReserved = Number(orderRow.stock_reserved || 0);
    let stockRestored = Number(orderRow.stock_restored || 0);
    let stockAction: 'restored_available' | 'released_reserved' | 'kept_shipped' | 'already_restored' | 'none' =
      'none';
    let restoredUnits = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      if (isShippedOrDelivered) {
        stockAction = 'kept_shipped';
      } else if (alreadyRestored) {
        stockAction = 'already_restored';
      } else {
        const qtyByProd = new Map<number, number>();
        for (const item of orderItems) {
          if (item.product_id) {
            qtyByProd.set(
              Number(item.product_id),
              (qtyByProd.get(Number(item.product_id)) || 0) + Number(item.quantity)
            );
          }
        }

        if (stockDeducted === 1) {
          for (const [pid, qty] of qtyByProd.entries()) {
            const inv = db
              .prepare('SELECT * FROM inventory WHERE product_id = ?')
              .get(pid) as any;
            if (!inv) continue;

            const prevAvail = Number(inv.available_stock);
            const prevRes = Number(inv.reserved_stock);
            const prevSold = Number(inv.sold_quantity);
            const sizeStock = parseSizeStock(inv.size_stock_json, prevAvail);
            const prodOrderItems = orderItems.filter((oi) => Number(oi.product_id) === pid);
            for (const oi of prodOrderItems) {
              const itemSize = String(oi.selected_size || '').trim();
              const itemQty = Number(oi.quantity) || 0;
              if (STANDARD_SIZES.includes(itemSize as any)) {
                sizeStock[itemSize] = (sizeStock[itemSize] ?? 0) + itemQty;
              } else {
                sizeStock['Medium'] = (sizeStock['Medium'] ?? 0) + itemQty;
              }
            }
            const newAvail = Object.values(sizeStock).reduce((sum, n) => sum + n, 0);
            const newSold = Math.max(0, prevSold - qty);

            db.prepare(
              `UPDATE inventory
               SET available_stock = ?, sold_quantity = ?, size_stock_json = ?, updated_at = datetime('now')
               WHERE product_id = ?`
            ).run(newAvail, newSold, JSON.stringify(sizeStock), pid);

            db.prepare(
              `INSERT INTO inventory_transactions (
                product_id, order_id, change_type, quantity_delta,
                previous_available, new_available, previous_reserved, new_reserved, note, performed_by
              ) VALUES (?, ?, 'order_deleted', ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              pid,
              orderId,
              qty,
              prevAvail,
              newAvail,
              prevRes,
              prevRes,
              `Order #${orderRow.order_number} deleted (${orderRow.status}, unshipped) — restored ${qty} unit(s) to available stock`,
              req.admin?.name || 'Admin'
            );
            restoredUnits += qty;
          }
          stockDeducted = 0;
          stockReserved = 0;
          stockRestored = 1;
          stockAction = 'restored_available';
        } else if (stockReserved === 1) {
          for (const [pid, qty] of qtyByProd.entries()) {
            const inv = db
              .prepare('SELECT * FROM inventory WHERE product_id = ?')
              .get(pid) as any;
            if (!inv) continue;

            const prevAvail = Number(inv.available_stock);
            const prevRes = Number(inv.reserved_stock);
            const newRes = Math.max(0, prevRes - qty);

            db.prepare(
              `UPDATE inventory
               SET reserved_stock = ?, updated_at = datetime('now')
               WHERE product_id = ?`
            ).run(newRes, pid);

            db.prepare(
              `INSERT INTO inventory_transactions (
                product_id, order_id, change_type, quantity_delta,
                previous_available, new_available, previous_reserved, new_reserved, note, performed_by
              ) VALUES (?, ?, 'order_deleted', 0, ?, ?, ?, ?, ?, ?)`
            ).run(
              pid,
              orderId,
              prevAvail,
              prevAvail,
              prevRes,
              newRes,
              `Pending Order #${orderRow.order_number} deleted — released ${qty} reserved unit(s)`,
              req.admin?.name || 'Admin'
            );
            restoredUnits += qty;
          }
          stockReserved = 0;
          stockRestored = 1;
          stockAction = 'released_reserved';
        }
      }

      db.prepare(
        `UPDATE orders
         SET deleted_at = datetime('now'),
             deleted_by = ?,
             stock_deducted = ?,
             stock_reserved = ?,
             stock_restored = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        req.admin?.email || req.admin?.name || 'Admin',
        stockDeducted,
        stockReserved,
        stockRestored,
        orderId
      );

      recalculateCustomerTotals(orderRow.customer_id);
      db.exec('COMMIT');

      const actionDetail =
        stockAction === 'restored_available'
          ? `Restored ${restoredUnits} unit(s) to available stock.`
          : stockAction === 'released_reserved'
            ? `Released ${restoredUnits} reserved unit(s).`
            : stockAction === 'kept_shipped'
              ? 'Stock was not restored because this order was already shipped/delivered.'
              : 'Stock was already restored previously.';

      res.json({
        persisted: true,
        deleted: true,
        id: orderId,
        order_number: orderRow.order_number,
        stock_action: stockAction,
        restored_units: restoredUnits,
        message: `Order #${orderRow.order_number} deleted successfully. ${actionDetail}`,
      });
    } catch (txErr: any) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: txErr.message || 'Failed to delete order' });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Server error deleting order' });
  }
});

// ============================================================================
// ADMIN REVIEWS MODERATION
// ============================================================================

app.get('/api/admin/reviews', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
    const productFilter = typeof req.query.product === 'string' ? req.query.product.trim().toLowerCase() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const rows = db
      .prepare('SELECT * FROM product_reviews ORDER BY created_at DESC, rowid DESC')
      .all() as any[];
    const allReviews = rows.map(formatReviewRow);

    const counts = {
      all: allReviews.length,
      pending: allReviews.filter((r) => r.status === 'pending').length,
      approved: allReviews.filter((r) => r.status === 'approved').length,
      rejected: allReviews.filter((r) => r.status === 'rejected').length,
    };

    let filtered = allReviews;
    if (statusFilter && statusFilter !== 'all') {
      filtered = filtered.filter((r) => r.status === statusFilter);
    }
    if (productFilter && productFilter !== 'all') {
      filtered = filtered.filter((r) => r.product_slug === productFilter);
    }
    if (search) {
      filtered = filtered.filter(
        (r) =>
          r.name.toLowerCase().includes(search) ||
          r.city.toLowerCase().includes(search) ||
          r.text.toLowerCase().includes(search) ||
          r.product_slug.toLowerCase().includes(search)
      );
    }

    res.json({ persisted: true, reviews: filtered, counts });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load reviews' });
  }
});

app.patch('/api/admin/reviews/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const reviewId = String(req.params.id || '');
    const nextStatus = String(req.body?.status || '').trim().toLowerCase();
    if (!['approved', 'rejected', 'pending'].includes(nextStatus)) {
      res.status(400).json({ error: 'Status must be one of: approved, rejected, pending.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM product_reviews WHERE id = ?').get(reviewId) as any;
    if (!existing) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    db.prepare('UPDATE product_reviews SET status = ? WHERE id = ?').run(nextStatus, reviewId);
    res.json({ persisted: true, review: formatReviewRow({ ...existing, status: nextStatus }) });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update review status' });
  }
});

app.delete('/api/admin/reviews/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const reviewId = String(req.params.id || '');
    const existing = db.prepare('SELECT id FROM product_reviews WHERE id = ?').get(reviewId);
    if (!existing) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    db.prepare('DELETE FROM product_reviews WHERE id = ?').run(reviewId);
    res.json({ persisted: true, deleted: true, id: reviewId });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete review' });
  }
});

// ============================================================================
// ADMIN STORE SETTINGS
// ============================================================================

app.get('/api/admin/settings', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ persisted: true, settings: getStoreSettings() });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load settings' });
  }
});

app.put('/api/admin/settings', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  try {
    const current = getStoreSettings();
    const {
      store_name = current.store_name,
      store_tagline = current.store_tagline,
      logo_url = current.logo_url,
      contact_email = current.contact_email,
      contact_phone = current.contact_phone,
      whatsapp_number = current.whatsapp_number,
      shipping_charges = current.shipping_charges,
      free_shipping_threshold = current.free_shipping_threshold,
      low_stock_threshold = current.low_stock_threshold,
      announcement_text = current.announcement_text,
      hero_badge = current.hero_badge,
      hero_title = current.hero_title,
      hero_subtitle = current.hero_subtitle,
      promo_banner_title = current.promo_banner_title,
      promo_banner_subtitle = current.promo_banner_subtitle,
      instagram_url = current.instagram_url,
      youtube_url = current.youtube_url,
      tiktok_url = current.tiktok_url,
      facebook_url = current.facebook_url,
      tiktok_pixel_id = current.tiktok_pixel_id,
      meta_pixel_id = current.meta_pixel_id,
      coming_soon_mode = current.coming_soon_mode,
      payment_methods = current.payment_methods,
    } = req.body;

    const paymentJson = JSON.stringify(
      Array.isArray(payment_methods) && payment_methods.length > 0
        ? payment_methods
        : ['Cash on Delivery (COD)', 'Bank Transfer (Confirm via WhatsApp)']
    );

    db.prepare(
      `UPDATE store_settings SET
        store_name = ?,
        store_tagline = ?,
        logo_url = ?,
        contact_email = ?,
        contact_phone = ?,
        whatsapp_number = ?,
        shipping_charges = ?,
        free_shipping_threshold = ?,
        low_stock_threshold = ?,
        announcement_text = ?,
        hero_badge = ?,
        hero_title = ?,
        hero_subtitle = ?,
        promo_banner_title = ?,
        promo_banner_subtitle = ?,
        instagram_url = ?,
        youtube_url = ?,
        tiktok_url = ?,
        facebook_url = ?,
        tiktok_pixel_id = ?,
        meta_pixel_id = ?,
        coming_soon_mode = ?,
        payment_methods_json = ?,
        updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      String(store_name).trim(),
      String(store_tagline).trim(),
      String(logo_url).trim(),
      String(contact_email).trim(),
      String(contact_phone).trim(),
      String(whatsapp_number).trim(),
      Math.max(0, Number(shipping_charges) || 0),
      Math.max(0, Number(free_shipping_threshold) || 0),
      Math.max(1, Number(low_stock_threshold) || 5),
      String(announcement_text).trim(),
      String(hero_badge).trim(),
      String(hero_title).trim(),
      String(hero_subtitle).trim(),
      String(promo_banner_title).trim(),
      String(promo_banner_subtitle).trim(),
      String(instagram_url).trim(),
      String(youtube_url).trim(),
      String(tiktok_url).trim(),
      String(facebook_url).trim(),
      String(tiktok_pixel_id ?? '').trim(),
      String(meta_pixel_id ?? '').trim(),
      coming_soon_mode ? 1 : 0,
      paymentJson
    );

    res.json({ persisted: true, settings: getStoreSettings() });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update store settings' });
  }
});

// Serve built frontend in production if dist exists
const DIST_DIR = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/assets') || req.path.startsWith('/uploads')) {
      next();
      return;
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`✨ Rang e Rosh E-Commerce Backend API running on http://localhost:${PORT}`);
});
