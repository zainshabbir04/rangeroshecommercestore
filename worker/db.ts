import {
  getCanonicalProductName,
  getDescriptiveGalleryAlt,
  normalizeSizeShirtLengths,
  STANDARD_FIT,
} from '../src/constants/store';

export const STANDARD_SIZES = ['Small', 'Medium', 'Large', 'Extra Large'] as const;
export const SIZE_SUFFIX_MAP: Record<string, string> = {
  Small: 'S',
  Medium: 'M',
  Large: 'L',
  'Extra Large': 'XL',
};

export const MIN_ADMIN_PASSWORD_LENGTH = 10;
export const ADMIN_RATE_LIMIT_MAX_ATTEMPTS = 5;
export const ADMIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_SESSION_COOKIE_NAME = 'rer_admin_session';

export const LAUNCH_CREATED_AT = '2026-11-20T00:00:00.000Z';

export type PublicStockStatus = 'in_stock' | 'low_stock' | 'sold_out';

export interface D1PreparedStatementLike {
  bind(...values: any[]): D1PreparedStatementLike;
  all<T = any>(): Promise<{ results?: T[] }>;
  first<T = any>(): Promise<T | null>;
  run(): Promise<{ meta?: { last_row_id?: number; changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<any[]>;
}

export function computeAdminStockStatus(
  available: number,
  threshold = 5
): 'In Stock' | 'Low Stock' | 'Out of Stock' {
  if (available <= 0) return 'Out of Stock';
  if (available <= threshold) return 'Low Stock';
  return 'In Stock';
}

export function computePublicProductStockStatus(
  available: number,
  threshold = 5
): PublicStockStatus {
  if (available <= 0) return 'sold_out';
  if (available <= threshold) return 'low_stock';
  return 'in_stock';
}

export function computePublicSizeStockStatus(
  sizeStock: number,
  lowThreshold = 5
): PublicStockStatus {
  if (sizeStock <= 0) return 'sold_out';
  const perSizeLow = Math.max(1, Math.min(2, Math.floor(Math.max(1, lowThreshold) / 2)));
  if (sizeStock <= perSizeLow) return 'low_stock';
  return 'in_stock';
}

export function normalizeSabzWebpUrl(url: string): string {
  return String(url || '').replace(/(\/assets\/products\/sabz\/\d+)\.png$/i, '$1.webp');
}

export function sanitizeCreatedAt(raw: unknown, productId?: number): string {
  const str = String(raw || '').trim();
  if (!str || str.startsWith('1970-01-01')) {
    return productId && productId <= 6 ? LAUNCH_CREATED_AT : new Date().toISOString();
  }
  const parsed = Date.parse(str.includes('T') ? str : str.replace(' ', 'T') + 'Z');
  if (isNaN(parsed) || parsed < Date.UTC(2020, 0, 1)) {
    return productId && productId <= 6 ? LAUNCH_CREATED_AT : new Date().toISOString();
  }
  return str;
}

export function buildVariantSku(productSku: string, sizeLabel: string): string {
  const suffix = SIZE_SUFFIX_MAP[sizeLabel] || sizeLabel.slice(0, 2).toUpperCase();
  const base = String(productSku || 'RER-SUIT').trim().toUpperCase();
  return `${base}-${suffix}`;
}

export function distributeStockEvenly(total: number): Record<string, number> {
  const safe = Math.max(0, Math.floor(Number(total) || 0));
  const base = Math.floor(safe / STANDARD_SIZES.length);
  const rem = safe % STANDARD_SIZES.length;
  const out: Record<string, number> = {};
  STANDARD_SIZES.forEach((s, idx) => {
    out[s] = base + (idx < rem ? 1 : 0);
  });
  return out;
}

let normalizedSchemaReady = false;

export function resetSchemaCacheForTests(): void {
  normalizedSchemaReady = false;
}

/**
 * Creates all normalized relational tables and runs safe column migrations in D1/SQLite.
 */
export async function ensureNormalizedD1Schema(db: D1DatabaseLike): Promise<void> {
  if (!db || normalizedSchemaReady) return;

  const statements = [
    `CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      collection_name TEXT NOT NULL DEFAULT 'Rang e Rosh Pret Collection',
      category TEXT NOT NULL DEFAULT '2-Piece Stitched Suit',
      regular_price REAL NOT NULL,
      discounted_price REAL DEFAULT NULL,
      effective_price REAL NOT NULL,
      overview TEXT NOT NULL DEFAULT '',
      product_type_detail TEXT NOT NULL DEFAULT '2-Piece Stitched Suit (Shirt + Trouser)',
      color_name TEXT NOT NULL DEFAULT '',
      fabric TEXT NOT NULL DEFAULT 'Premium Cambric Fabric',
      fit TEXT NOT NULL DEFAULT 'Relaxed / Straight Fit',
      embroidered_details TEXT NOT NULL DEFAULT '',
      suit_stitching TEXT NOT NULL DEFAULT '',
      outfit_architecture TEXT NOT NULL DEFAULT '',
      wash_care TEXT NOT NULL DEFAULT '',
      color_disclaimer TEXT NOT NULL DEFAULT '',
      video_url TEXT DEFAULT NULL,
      is_featured INTEGER NOT NULL DEFAULT 1,
      is_new_arrival INTEGER NOT NULL DEFAULT 0,
      is_published INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      low_stock_threshold INTEGER NOT NULL DEFAULT 5,
      shirt_lengths_json TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS product_colors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      color_label TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(product_id, color_label)
    )`,
    `CREATE TABLE IF NOT EXISTS product_variants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      size_label TEXT NOT NULL,
      color_label TEXT NOT NULL DEFAULT '',
      sku_suffix TEXT NOT NULL DEFAULT '',
      variant_sku TEXT NOT NULL UNIQUE,
      additional_price REAL NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      reserved_stock INTEGER NOT NULL DEFAULT 0 CHECK (reserved_stock >= 0),
      sold_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sold_quantity >= 0),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(product_id, size_label)
    )`,
    `CREATE TABLE IF NOT EXISTS product_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      alt_text TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_primary INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_email TEXT NOT NULL DEFAULT '',
      shipping_address TEXT NOT NULL,
      city TEXT NOT NULL,
      order_notes TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery (COD)',
      subtotal REAL NOT NULL,
      shipping_charges REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      stock_deducted INTEGER NOT NULL DEFAULT 0,
      stock_reserved INTEGER NOT NULL DEFAULT 0,
      stock_restored INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT DEFAULT NULL,
      deleted_by TEXT DEFAULT NULL,
      postex_tracking_number TEXT DEFAULT NULL,
      postex_status TEXT DEFAULT NULL,
      postex_booked_at TEXT DEFAULT NULL,
      postex_order_type TEXT DEFAULT NULL,
      postex_cancelled_at TEXT DEFAULT NULL,
      whatsapp_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL,
      variant_id INTEGER DEFAULT NULL,
      variant_sku TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL,
      product_sku TEXT NOT NULL,
      product_image TEXT NOT NULL DEFAULT '',
      selected_size TEXT NOT NULL DEFAULT '',
      selected_color TEXT NOT NULL DEFAULT '',
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      line_total REAL NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS inventory_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      variant_id INTEGER DEFAULT NULL,
      product_name TEXT NOT NULL DEFAULT '',
      product_sku TEXT NOT NULL DEFAULT '',
      order_id INTEGER DEFAULT NULL,
      order_number TEXT DEFAULT NULL,
      change_type TEXT NOT NULL,
      quantity_delta INTEGER NOT NULL,
      previous_available INTEGER NOT NULL DEFAULT 0,
      new_available INTEGER NOT NULL DEFAULT 0,
      previous_reserved INTEGER NOT NULL DEFAULT 0,
      new_reserved INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      performed_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS product_reviews (
      id TEXT PRIMARY KEY,
      product_slug TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL,
      selected_size TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL,
      photo_url TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS admin_rate_limits (
      ip TEXT NOT NULL,
      action TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      window_start INTEGER NOT NULL,
      locked_until INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (ip, action)
    )`,
    `CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'super_admin',
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      token_version INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  ];

  for (const sql of statements) {
    await db.prepare(sql).run();
  }

  // Safe column additions for existing tables
  const safeAlters = [
    `ALTER TABLE orders ADD COLUMN stock_restored INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE orders ADD COLUMN deleted_at TEXT DEFAULT NULL`,
    `ALTER TABLE orders ADD COLUMN deleted_by TEXT DEFAULT NULL`,
    `ALTER TABLE orders ADD COLUMN postex_tracking_number TEXT DEFAULT NULL`,
    `ALTER TABLE orders ADD COLUMN postex_status TEXT DEFAULT NULL`,
    `ALTER TABLE orders ADD COLUMN postex_booked_at TEXT DEFAULT NULL`,
    `ALTER TABLE orders ADD COLUMN postex_order_type TEXT DEFAULT NULL`,
    `ALTER TABLE orders ADD COLUMN postex_cancelled_at TEXT DEFAULT NULL`,
    `ALTER TABLE order_items ADD COLUMN variant_id INTEGER DEFAULT NULL`,
    `ALTER TABLE order_items ADD COLUMN variant_sku TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE products ADD COLUMN shirt_lengths_json TEXT DEFAULT NULL`,
    `ALTER TABLE product_reviews ADD COLUMN photo_url TEXT DEFAULT NULL`,
    `ALTER TABLE product_reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'`,
  ];
  for (const alterSql of safeAlters) {
    try {
      await db.prepare(alterSql).run();
    } catch {
      // column already exists
    }
  }

  const indexes = [
    `CREATE INDEX IF NOT EXISTS idx_products_sort ON products(sort_order ASC, id ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_product_variants_prod ON product_variants(product_id, id ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_product_images_prod ON product_images(product_id, is_primary DESC, sort_order ASC, id ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_product_colors_prod ON product_colors(product_id, sort_order ASC)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_deleted_created ON orders(deleted_at, id DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)`,
    `CREATE INDEX IF NOT EXISTS idx_order_items_variant ON order_items(variant_id)`,
    `CREATE INDEX IF NOT EXISTS idx_inv_tx_created ON inventory_transactions(id DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_reviews_slug_status ON product_reviews(product_slug, status, created_at DESC)`,
  ];
  for (const idxSql of indexes) {
    try {
      await db.prepare(idxSql).run();
    } catch {
      // ignore
    }
  }

  normalizedSchemaReady = true;
}

/**
 * One-time safe migration from legacy app_state.products JSON blob (or fallback seed list)
 * into normalized products / product_colors / product_variants / product_images tables.
 * Uses authoritative inventory.size_stock (never stale top-level duplicates), fixes 1970 dates,
 * fixes Orchid comma-split colors, converts Sabz .png -> .webp, assigns globally unique IDs,
 * and sets canonical descriptive image alt_text.
 */
export async function migrateLegacyProductsToNormalizedD1(
  db: D1DatabaseLike,
  fallbackSeedProducts: any[]
): Promise<void> {
  if (!db) return;
  await ensureNormalizedD1Schema(db);

  const countRow = await db.prepare('SELECT COUNT(*) as c FROM products').first<{ c: number }>();
  if (Number(countRow?.c || 0) === 0) {
    let sourceProducts: any[] = fallbackSeedProducts;
    try {
      const legacyRow = await db
        .prepare("SELECT value FROM app_state WHERE key = 'products'")
        .first<{ value: string }>();
      if (legacyRow?.value) {
        const parsed = JSON.parse(legacyRow.value);
        if (Array.isArray(parsed) && parsed.length > 0) {
          sourceProducts = parsed;
        }
      }
    } catch {
      // use fallbackSeedProducts
    }

    // Sort by existing sort_order then id so display ordering is preserved
    const sorted = [...sourceProducts].sort((a, b) => {
      const oa = Number(a.sort_order || 999);
      const ob = Number(b.sort_order || 999);
      return oa - ob || Number(a.id || 0) - Number(b.id || 0);
    });

    for (let idx = 0; idx < sorted.length; idx++) {
      const p = sorted[idx];
      const productId = Number(p.id) || idx + 1;
      const canonicalName = getCanonicalProductName(p);
      const createdAt = sanitizeCreatedAt(p.created_at, productId);
      const updatedAt = sanitizeCreatedAt(p.updated_at, productId);
      const colorName = String(p.color_name || '').trim() || 'Standard';
      const lowThreshold = Math.max(1, Number(p.inventory?.low_stock_threshold ?? 5));

      await db
        .prepare(
          `INSERT INTO products (
            id, slug, sku, name, collection_name, category,
            regular_price, discounted_price, effective_price,
            overview, product_type_detail, color_name, fabric, fit,
            embroidered_details, suit_stitching, outfit_architecture,
            wash_care, color_disclaimer, video_url,
            is_featured, is_new_arrival, is_published, sort_order,
            low_stock_threshold, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          productId,
          String(p.slug || '').trim().toLowerCase(),
          String(p.sku || '').trim().toUpperCase(),
          canonicalName,
          String(p.collection_name || 'Rang e Rosh Pret Collection'),
          String(p.category || '2-Piece Stitched Suit'),
          Number(p.regular_price ?? 4999),
          p.discounted_price !== undefined ? p.discounted_price : 3499,
          Number(p.effective_price ?? p.discounted_price ?? p.regular_price ?? 3499),
          String(p.overview || ''),
          String(p.product_type_detail || '2-Piece Stitched Suit (Shirt + Trouser)'),
          colorName,
          String(p.fabric || 'Premium Cambric Fabric'),
          STANDARD_FIT,
          String(p.embroidered_details || ''),
          String(p.suit_stitching || ''),
          String(p.outfit_architecture || ''),
          String(p.wash_care || ''),
          String(p.color_disclaimer || ''),
          p.video_url || null,
          p.is_featured ? 1 : 0,
          p.is_new_arrival ? 1 : 0,
          p.is_published === false ? 0 : 1,
          idx + 1,
          lowThreshold,
          createdAt,
          updatedAt
        )
        .run();

      // Proper single-colour row (never comma-split)
      await db
        .prepare(
          `INSERT OR IGNORE INTO product_colors (product_id, color_label, sort_order) VALUES (?, ?, 0)`
        )
        .bind(productId, colorName)
        .run();

      // Authoritative stock source: p.inventory.size_stock (never stale top-level duplicate)
      const invSizeStock =
        p.inventory?.size_stock && typeof p.inventory.size_stock === 'object'
          ? p.inventory.size_stock
          : distributeStockEvenly(Number(p.inventory?.available_stock ?? 0));
      const totalSold = Math.max(0, Number(p.inventory?.sold_quantity || 0));
      const totalReserved = Math.max(0, Number(p.inventory?.reserved_stock || 0));

      for (let sIdx = 0; sIdx < STANDARD_SIZES.length; sIdx++) {
        const sizeLabel = STANDARD_SIZES[sIdx];
        const szStock = Math.max(0, Math.floor(Number(invSizeStock[sizeLabel] ?? 0)));
        const suffix = SIZE_SUFFIX_MAP[sizeLabel];
        const variantSku = buildVariantSku(p.sku, sizeLabel);
        await db
          .prepare(
            `INSERT INTO product_variants (
              product_id, size_label, color_label, sku_suffix, variant_sku,
              additional_price, stock, reserved_stock, sold_quantity, updated_at
            ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
          )
          .bind(
            productId,
            sizeLabel,
            colorName,
            suffix,
            variantSku,
            szStock,
            sIdx === 0 ? totalReserved : 0,
            sIdx === 0 ? totalSold : 0,
            updatedAt
          )
          .run();
      }

      // Images with globally unique AUTOINCREMENT IDs, WebP paths for Sabz, and descriptive alt_text
      const rawImages = Array.isArray(p.images) ? p.images : [];
      const imageList =
        rawImages.length > 0
          ? rawImages
          : p.primary_image
            ? [{ image_url: p.primary_image, sort_order: 0, is_primary: 1 }]
            : [];

      const sortedImgs = [...imageList].sort((a, b) => {
        const pDiff = Number(b.is_primary || 0) - Number(a.is_primary || 0);
        if (pDiff !== 0) return pDiff;
        return Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
      });

      for (let imgIdx = 0; imgIdx < sortedImgs.length; imgIdx++) {
        const img = sortedImgs[imgIdx];
        const rawUrl = typeof img === 'string' ? img : img?.image_url || '';
        const cleanUrl = normalizeSabzWebpUrl(rawUrl);
        if (!cleanUrl) continue;
        const altText = getDescriptiveGalleryAlt({ slug: p.slug, name: canonicalName }, imgIdx);
        await db
          .prepare(
            `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
             VALUES (?, ?, ?, ?, ?)`
          )
          .bind(productId, cleanUrl, altText, imgIdx, imgIdx === 0 ? 1 : 0)
          .run();
      }
    }

    // Backfill existing order_items with real variant_id and variant_sku
    await db
      .prepare(
        `UPDATE order_items
         SET variant_id = (
               SELECT pv.id FROM product_variants pv
               WHERE pv.product_id = order_items.product_id
                 AND LOWER(pv.size_label) = LOWER(COALESCE(NULLIF(order_items.selected_size, ''), 'Small'))
               LIMIT 1
             ),
             variant_sku = COALESCE((
               SELECT pv.variant_sku FROM product_variants pv
               WHERE pv.product_id = order_items.product_id
                 AND LOWER(pv.size_label) = LOWER(COALESCE(NULLIF(order_items.selected_size, ''), 'Small'))
               LIMIT 1
             ), order_items.product_sku)
         WHERE variant_id IS NULL`
      )
      .run();

    // Migrate legacy transactions into inventory_transactions table if empty
    try {
      const txCount = await db
        .prepare('SELECT COUNT(*) as c FROM inventory_transactions')
        .first<{ c: number }>();
      if (Number(txCount?.c || 0) === 0) {
        const legacyTxRow = await db
          .prepare("SELECT value FROM app_state WHERE key = 'transactions'")
          .first<{ value: string }>();
        if (legacyTxRow?.value) {
          const parsedTx = JSON.parse(legacyTxRow.value);
          if (Array.isArray(parsedTx)) {
            for (const tx of parsedTx.slice(0, 100).reverse()) {
              await db
                .prepare(
                  `INSERT INTO inventory_transactions (
                    product_id, product_name, product_sku, order_id, order_number,
                    change_type, quantity_delta, previous_available, new_available,
                    previous_reserved, new_reserved, note, performed_by, created_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                )
                .bind(
                  Number(tx.product_id || 0),
                  String(tx.product_name || ''),
                  String(tx.product_sku || ''),
                  tx.order_id ?? null,
                  tx.order_number ?? null,
                  String(tx.change_type || 'manual_adjustment'),
                  Number(tx.quantity_delta || 0),
                  Number(tx.previous_available || 0),
                  Number(tx.new_available || 0),
                  Number(tx.previous_reserved || 0),
                  Number(tx.new_reserved || 0),
                  String(tx.note || ''),
                  String(tx.performed_by || 'System'),
                  sanitizeCreatedAt(tx.created_at)
                )
                .run();
            }
          }
        }
      }
    } catch {
      // non-fatal
    }

    // Remove legacy duplicate products blob from app_state so product_variants is sole source of truth
    await db.prepare("DELETE FROM app_state WHERE key = 'products'").run();
  }
}

/**
 * Loads all products assembled cleanly from normalized tables (Admin full representation,
 * ZERO duplicate top-level available_stock / size_stock fields).
 */
export async function loadAllProductsFromD1(
  db: D1DatabaseLike,
  reviewStatsMap?: Map<string, { average_rating: number; review_count: number }>
): Promise<any[]> {
  await ensureNormalizedD1Schema(db);

  const [prodRes, colorRes, varRes, imgRes] = await Promise.all([
    db.prepare('SELECT * FROM products ORDER BY sort_order ASC, id ASC').all(),
    db.prepare('SELECT * FROM product_colors ORDER BY product_id ASC, sort_order ASC, id ASC').all(),
    db.prepare('SELECT * FROM product_variants ORDER BY product_id ASC, id ASC').all(),
    db
      .prepare(
        'SELECT * FROM product_images ORDER BY product_id ASC, is_primary DESC, sort_order ASC, id ASC'
      )
      .all(),
  ]);

  const colorsByProd = new Map<number, string[]>();
  for (const c of colorRes?.results || []) {
    const pid = Number(c.product_id);
    const list = colorsByProd.get(pid) || [];
    if (c.color_label && !list.includes(c.color_label)) list.push(String(c.color_label));
    colorsByProd.set(pid, list);
  }

  const varsByProd = new Map<number, any[]>();
  for (const v of varRes?.results || []) {
    const pid = Number(v.product_id);
    const list = varsByProd.get(pid) || [];
    list.push(v);
    varsByProd.set(pid, list);
  }

  const imgsByProd = new Map<number, any[]>();
  for (const img of imgRes?.results || []) {
    const pid = Number(img.product_id);
    const list = imgsByProd.get(pid) || [];
    list.push({
      id: Number(img.id),
      image_url: normalizeSabzWebpUrl(String(img.image_url || '')),
      alt_text: String(img.alt_text || ''),
      sort_order: Number(img.sort_order ?? 0),
      is_primary: Number(img.is_primary ?? 0),
    });
    imgsByProd.set(pid, list);
  }

  return (prodRes?.results || []).map((row: any) => {
    const pid = Number(row.id);
    const threshold = Math.max(1, Number(row.low_stock_threshold ?? 5));
    const rawVars = varsByProd.get(pid) || [];
    const sizeOrder = new Map<string, number>(STANDARD_SIZES.map((s, i) => [s, i]));
    rawVars.sort(
      (a, b) =>
        (sizeOrder.get(a.size_label) ?? 99) - (sizeOrder.get(b.size_label) ?? 99) ||
        Number(a.id) - Number(b.id)
    );

    const sizeStock: Record<string, number> = {};
    const sizeStatus: Record<string, PublicStockStatus> = {};
    let totalAvail = 0;
    let totalReserved = 0;
    let totalSold = 0;
    let latestInvUpdated = row.updated_at;

    const variants = rawVars.map((v: any) => {
      const stk = Math.max(0, Number(v.stock ?? 0));
      const resv = Math.max(0, Number(v.reserved_stock ?? 0));
      const sold = Math.max(0, Number(v.sold_quantity ?? 0));
      sizeStock[v.size_label] = stk;
      const stStatus = computePublicSizeStockStatus(stk, threshold);
      sizeStatus[v.size_label] = stStatus;
      totalAvail += stk;
      totalReserved += resv;
      totalSold += sold;
      if (v.updated_at && String(v.updated_at) > String(latestInvUpdated || '')) {
        latestInvUpdated = v.updated_at;
      }
      return {
        id: Number(v.id),
        product_id: pid,
        size_label: String(v.size_label),
        color_label: String(v.color_label || row.color_name || ''),
        sku_suffix: String(v.sku_suffix || SIZE_SUFFIX_MAP[v.size_label] || ''),
        variant_sku: String(v.variant_sku || buildVariantSku(row.sku, v.size_label)),
        additional_price: Number(v.additional_price ?? 0),
        stock: stk,
        is_available: stk > 0 ? 1 : 0,
        stock_status: stStatus,
      };
    });

    const images = imgsByProd.get(pid) || [];
    const primaryImg = images[0]?.image_url || '/assets/logo/rang-e-rosh-logo-v2.jpg';
    const secondaryImg = images[1]?.image_url || primaryImg;
    const colors = colorsByProd.get(pid);
    const resolvedColors =
      colors && colors.length > 0 ? colors : [String(row.color_name || 'Standard')];
    const stat = reviewStatsMap?.get(String(row.slug || '').toLowerCase());
    let parsedShirtLengths: Record<string, unknown> | null = null;
    if (row.shirt_lengths_json) {
      try {
        const parsed = JSON.parse(String(row.shirt_lengths_json));
        if (parsed && typeof parsed === 'object') parsedShirtLengths = parsed;
      } catch {
        parsedShirtLengths = null;
      }
    }
    const sizeShirtLengths = normalizeSizeShirtLengths(parsedShirtLengths);

    return {
      id: pid,
      slug: String(row.slug),
      sku: String(row.sku),
      name: String(row.name),
      collection_name: String(row.collection_name || 'Rang e Rosh Pret Collection'),
      category: String(row.category || '2-Piece Stitched Suit'),
      regular_price: Number(row.regular_price),
      discounted_price:
        row.discounted_price !== null && row.discounted_price !== undefined
          ? Number(row.discounted_price)
          : null,
      effective_price: Number(row.effective_price),
      overview: String(row.overview || ''),
      product_type_detail: String(row.product_type_detail || ''),
      color_name: String(row.color_name || resolvedColors[0] || ''),
      fabric: String(row.fabric || 'Premium Cambric Fabric'),
      fit: String(row.fit || STANDARD_FIT),
      embroidered_details: String(row.embroidered_details || ''),
      suit_stitching: String(row.suit_stitching || ''),
      outfit_architecture: String(row.outfit_architecture || ''),
      wash_care: String(row.wash_care || ''),
      color_disclaimer: String(row.color_disclaimer || ''),
      video_url: row.video_url || null,
      is_featured: Boolean(row.is_featured),
      is_new_arrival: Boolean(row.is_new_arrival),
      is_published: Boolean(row.is_published),
      sort_order: Number(row.sort_order || 0),
      average_rating: stat ? stat.average_rating : 0,
      review_count: stat ? stat.review_count : 0,
      primary_image: primaryImg,
      secondary_image: secondaryImg,
      images,
      variants,
      sizes: variants.length > 0 ? variants.map((v) => v.size_label) : [...STANDARD_SIZES],
      colors: resolvedColors,
      size_shirt_lengths: sizeShirtLengths,
      inventory: {
        available_stock: totalAvail,
        reserved_stock: totalReserved,
        sold_quantity: totalSold,
        low_stock_threshold: threshold,
        stock_status: computeAdminStockStatus(totalAvail, threshold),
        size_stock: sizeStock,
        size_status: sizeStatus,
        updated_at: String(latestInvUpdated || row.updated_at),
      },
      created_at: sanitizeCreatedAt(row.created_at, pid),
      updated_at: String(row.updated_at),
    };
  });
}

/**
 * Redacts all internal business/stock numbers for public endpoints
 * (/api/products, /api/products/:slug, /api/storefront/init, SSR bootstrap).
 * Exposes ONLY stock_status per product and per size ("in_stock" | "low_stock" | "sold_out")
 * and variants[].is_available derived from real stock.
 */
function sanitizePublicImageUrl(url: any): string {
  const str = String(url || '').trim();
  if (!str || /^data:/i.test(str)) return '';
  return str;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

/**
 * Extracts any base64 `data:image/...` URL into the D1 `media_assets` table and
 * returns a compact, cacheable URL (`/api/media/img-<hash>.<ext>`), ensuring
 * base64 blobs are never stored in `product_images` or serialized into HTML/JSON.
 */
export async function persistMediaDataUrlInD1(
  db: D1DatabaseLike | undefined,
  rawUrl: any
): Promise<string> {
  const str = String(rawUrl || '').trim();
  if (!str) return '';
  if (!/^data:image\//i.test(str)) {
    return normalizeSabzWebpUrl(str);
  }
  const match = str.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([\s\S]+)$/i);
  if (!match || !db) return '';

  const mimeType = match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data) return '';

  await ensureNormalizedD1Schema(db);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base64Data));
  const hashHex = Array.from(new Uint8Array(digest))
    .slice(0, 10)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const ext = MIME_TO_EXT[mimeType] || 'webp';
  const assetId = `img-${hashHex}.${ext}`;

  await db
    .prepare(
      `INSERT OR IGNORE INTO media_assets (id, mime_type, data_base64, created_at)
       VALUES (?, ?, ?, ?)`
    )
    .bind(assetId, mimeType, base64Data, new Date().toISOString())
    .run();

  return `/api/media/${assetId}`;
}

export async function loadMediaAssetFromD1(
  db: D1DatabaseLike | undefined,
  assetId: string
): Promise<{ mime_type: string; data_base64: string } | null> {
  if (!db || !assetId) return null;
  await ensureNormalizedD1Schema(db);
  const row = await db
    .prepare('SELECT mime_type, data_base64 FROM media_assets WHERE id = ? LIMIT 1')
    .bind(assetId)
    .first<{ mime_type: string; data_base64: string }>();
  return row || null;
}

export function toPublicProduct(adminProduct: any): any {
  const threshold = Number(adminProduct?.inventory?.low_stock_threshold ?? 5);
  const avail = Number(adminProduct?.inventory?.available_stock ?? 0);
  const productStatus: PublicStockStatus =
    typeof adminProduct?.inventory?.available_stock === 'number'
      ? computePublicProductStockStatus(avail, threshold)
      : (adminProduct?.inventory?.stock_status as PublicStockStatus) || 'in_stock';

  const sizeStatus: Record<string, PublicStockStatus> = {};
  const publicVariants = (adminProduct.variants || []).map((v: any) => {
    const vStatus: PublicStockStatus =
      v.stock_status ||
      (typeof v.stock === 'number'
        ? computePublicSizeStockStatus(v.stock, threshold)
        : v.is_available
          ? 'in_stock'
          : 'sold_out');
    sizeStatus[v.size_label] = vStatus;
    return {
      id: Number(v.id),
      product_id: Number(v.product_id ?? adminProduct.id),
      size_label: String(v.size_label),
      color_label: String(v.color_label || adminProduct.color_name || ''),
      sku_suffix: String(v.sku_suffix || ''),
      variant_sku: String(v.variant_sku || buildVariantSku(adminProduct.sku, v.size_label)),
      additional_price: Number(v.additional_price ?? 0),
      is_available: vStatus === 'sold_out' ? 0 : 1,
      stock_status: vStatus,
    };
  });

  // Explicitly construct clean object (no stray top-level available_stock / size_stock)
  return {
    id: adminProduct.id,
    slug: adminProduct.slug,
    sku: adminProduct.sku,
    name: adminProduct.name,
    collection_name: adminProduct.collection_name,
    category: adminProduct.category,
    regular_price: adminProduct.regular_price,
    discounted_price: adminProduct.discounted_price,
    effective_price: adminProduct.effective_price,
    overview: adminProduct.overview,
    product_type_detail: adminProduct.product_type_detail,
    color_name: adminProduct.color_name,
    fabric: adminProduct.fabric,
    fit: adminProduct.fit,
    embroidered_details: adminProduct.embroidered_details,
    suit_stitching: adminProduct.suit_stitching,
    outfit_architecture: adminProduct.outfit_architecture,
    wash_care: adminProduct.wash_care,
    color_disclaimer: adminProduct.color_disclaimer,
    video_url: adminProduct.video_url,
    is_featured: adminProduct.is_featured,
    is_new_arrival: adminProduct.is_new_arrival,
    is_published: adminProduct.is_published,
    sort_order: adminProduct.sort_order,
    average_rating: adminProduct.average_rating ?? 0,
    review_count: adminProduct.review_count ?? 0,
    primary_image: sanitizePublicImageUrl(adminProduct.primary_image),
    secondary_image: sanitizePublicImageUrl(adminProduct.secondary_image),
    images: (Array.isArray(adminProduct.images) ? adminProduct.images : [])
      .map((img: any) => ({
        ...img,
        image_url: sanitizePublicImageUrl(img?.image_url),
      }))
      .filter((img: any) => Boolean(img.image_url)),
    variants: publicVariants,
    sizes: adminProduct.sizes,
    colors: adminProduct.colors,
    size_shirt_lengths: normalizeSizeShirtLengths(adminProduct.size_shirt_lengths),
    inventory: {
      stock_status: productStatus,
      size_status: sizeStatus,
      updated_at: adminProduct.inventory?.updated_at || adminProduct.updated_at,
    },
    created_at: adminProduct.created_at,
    updated_at: adminProduct.updated_at,
  };
}

export interface PlaceOrderInput {
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  shipping_address: string;
  city: string;
  order_notes?: string;
  payment_method?: string;
  items: Array<{
    product_id: number;
    variant_id?: number;
    quantity: number;
    selected_size?: string;
    selected_color?: string;
  }>;
}

export interface PlaceOrderSettings {
  shipping_charges: number;
  free_shipping_threshold: number;
  store_name: string;
}

/**
 * Atomically checks stock, decrements product_variants.stock (protected by CHECK (stock >= 0)),
 * creates orders + order_items (storing product_id + variant_id + variant_sku) + inventory_transactions
 * inside ONE single D1 batch transaction so two concurrent orders for the last item can NEVER both succeed.
 */
export async function placeOrderAtomicallyInD1(
  db: D1DatabaseLike,
  input: PlaceOrderInput,
  settings: PlaceOrderSettings,
  buildWhatsAppFn: (orderData: any, items: any[]) => Record<string, any>
): Promise<{ ok: true; order: any } | { ok: false; status: number; error: string }> {
  await ensureNormalizedD1Schema(db);

  const customerName = String(input.customer_name || '').trim();
  const customerPhone = String(input.customer_phone || '').trim();
  const customerEmail = String(input.customer_email || '').trim();
  const shippingAddress = String(input.shipping_address || '').trim();
  const city = String(input.city || '').trim();
  const orderNotes = String(input.order_notes || '').trim();
  const paymentMethod = String(input.payment_method || 'Cash on Delivery (COD)').trim();
  const rawItems = Array.isArray(input.items) ? input.items : [];

  if (!customerName) return { ok: false, status: 400, error: 'Customer full name is required.' };
  if (customerPhone.replace(/\D/g, '').length < 10) {
    return {
      ok: false,
      status: 400,
      error: 'A valid WhatsApp / mobile phone number is required.',
    };
  }
  if (!shippingAddress) {
    return { ok: false, status: 400, error: 'Complete shipping address is required.' };
  }
  if (!city) return { ok: false, status: 400, error: 'City is required.' };
  if (rawItems.length === 0) {
    return { ok: false, status: 400, error: 'Your cart is empty. Please add at least one item.' };
  }

  // Load current products & variants from the single source of truth
  const allProducts = await loadAllProductsFromD1(db);
  const prodById = new Map<number, any>();
  for (const p of allProducts) prodById.set(Number(p.id), p);

  const consolidatedByVariant = new Map<
    number,
    { product: any; variant: any; quantity: number }
  >();
  const resolvedItems: any[] = [];
  let subtotal = 0;

  for (const item of rawItems) {
    const pid = Number(item.product_id);
    const qty = Number(item.quantity);
    if (!pid || !Number.isInteger(qty) || qty <= 0) {
      return { ok: false, status: 400, error: 'Invalid product quantity in order.' };
    }
    const prod = prodById.get(pid);
    if (!prod || !prod.is_published) {
      return { ok: false, status: 400, error: 'Selected product is no longer available.' };
    }

    const reqSize = String(item.selected_size || '').trim();
    let variant: any = null;
    if (item.variant_id) {
      variant = (prod.variants || []).find((v: any) => Number(v.id) === Number(item.variant_id));
    }
    if (!variant && reqSize) {
      variant = (prod.variants || []).find(
        (v: any) => String(v.size_label).toLowerCase() === reqSize.toLowerCase()
      );
    }
    if (!variant) {
      return {
        ok: false,
        status: 400,
        error: `Please select a valid size for "${prod.name}".`,
      };
    }

    const prev = consolidatedByVariant.get(variant.id);
    if (prev) {
      prev.quantity += qty;
    } else {
      consolidatedByVariant.set(variant.id, { product: prod, variant, quantity: qty });
    }

    const unitPrice = Number(prod.effective_price) + Number(variant.additional_price || 0);
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;

    resolvedItems.push({
      product_id: prod.id,
      variant_id: variant.id,
      variant_sku: variant.variant_sku,
      product_name: prod.name,
      product_sku: prod.sku,
      product_image: prod.primary_image,
      selected_size: variant.size_label,
      selected_color: item.selected_color || variant.color_label || prod.color_name,
      unit_price: unitPrice,
      quantity: qty,
      line_total: lineTotal,
    });
  }

  // Fast pre-check for crisp user-facing errors before attempting the atomic DB transaction
  for (const entry of consolidatedByVariant.values()) {
    const avail = Number(entry.variant.stock ?? 0);
    if (avail <= 0) {
      return {
        ok: false,
        status: 400,
        error: `"${entry.product.name}" (${entry.variant.size_label}) is currently sold out.`,
      };
    }
    if (entry.quantity > avail) {
      return {
        ok: false,
        status: 400,
        error: `Insufficient stock for "${entry.product.name}" (${entry.variant.size_label}). Please reduce quantity.`,
      };
    }
  }

  const shipping =
    settings.free_shipping_threshold > 0 && subtotal >= settings.free_shipping_threshold
      ? 0
      : Number(settings.shipping_charges || 0);
  const totalAmount = subtotal + shipping;
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

  // Retry loop ONLY if two concurrent requests collide on order_number uniqueness
  for (let attempt = 0; attempt < 5; attempt++) {
    const maxRow = await db
      .prepare('SELECT COALESCE(MAX(id), 0) as max_id FROM orders')
      .first<{ max_id: number }>();
    const baseSeq = 1001 + Number(maxRow?.max_id || 0) + attempt;
    const orderNumber =
      attempt === 0
        ? `RER-${baseSeq}`
        : `RER-${baseSeq}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    const baseOrder = {
      order_number: orderNumber,
      customer_name: customerName,
      customer_phone: customerPhone,
      customer_email: customerEmail,
      shipping_address: shippingAddress,
      city,
      order_notes: orderNotes,
      payment_method: paymentMethod,
      subtotal,
      shipping_charges: shipping,
      total_amount: totalAmount,
      status: 'Pending',
      stock_deducted: true,
      stock_reserved: false,
      stock_restored: false,
      deleted_at: null,
      deleted_by: null,
      items: resolvedItems,
      created_at: nowStr,
      updated_at: nowStr,
    };
    const msgs = buildWhatsAppFn(baseOrder, resolvedItems);

    const batchStmts: D1PreparedStatementLike[] = [];

    // 1. Atomic stock decrements — CHECK (stock >= 0) guarantees zero overselling under concurrency
    for (const entry of consolidatedByVariant.values()) {
      batchStmts.push(
        db
          .prepare(
            `UPDATE product_variants
             SET stock = stock - ?,
                 sold_quantity = sold_quantity + ?,
                 updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(entry.quantity, entry.quantity, entry.variant.id)
      );
    }

    // 2. Insert order row with stock_deducted = 1
    batchStmts.push(
      db
        .prepare(
          `INSERT INTO orders (
            order_number, customer_name, customer_phone, customer_email,
            shipping_address, city, order_notes, payment_method,
            subtotal, shipping_charges, total_amount, status,
            stock_deducted, stock_reserved, stock_restored,
            whatsapp_message, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 1, 0, 0, ?, ?, ?)`
        )
        .bind(
          orderNumber,
          customerName,
          customerPhone,
          customerEmail,
          shippingAddress,
          city,
          orderNotes,
          paymentMethod,
          subtotal,
          shipping,
          totalAmount,
          msgs.whatsapp_message || '',
          nowStr,
          nowStr
        )
    );

    // 3. Insert order_items linked via product_id + variant_id + variant_sku
    for (const rItem of resolvedItems) {
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO order_items (
              order_id, product_id, variant_id, variant_sku,
              product_name, product_sku, product_image,
              selected_size, selected_color, unit_price, quantity, line_total
            ) VALUES (
              (SELECT id FROM orders WHERE order_number = ?),
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            )`
          )
          .bind(
            orderNumber,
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
          )
      );
    }

    // 4. Insert inventory_transactions audit entries
    for (const entry of consolidatedByVariant.values()) {
      const prevAvail = Number(entry.product.inventory.available_stock || 0);
      const newAvail = Math.max(0, prevAvail - entry.quantity);
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO inventory_transactions (
              product_id, variant_id, product_name, product_sku,
              order_id, order_number, change_type, quantity_delta,
              previous_available, new_available, previous_reserved, new_reserved,
              note, performed_by, created_at
            ) VALUES (
              ?, ?, ?, ?,
              (SELECT id FROM orders WHERE order_number = ?), ?, 'order_placed', ?,
              ?, ?, 0, 0,
              ?, ?, ?
            )`
          )
          .bind(
            entry.product.id,
            entry.variant.id,
            entry.product.name,
            entry.variant.variant_sku,
            orderNumber,
            orderNumber,
            -entry.quantity,
            prevAvail,
            newAvail,
            `Order #${orderNumber} placed — deducted ${entry.quantity} unit(s) of ${entry.variant.size_label}`,
            customerName,
            nowStr
          )
      );
    }

    try {
      await db.batch(batchStmts);
      const inserted = await db
        .prepare('SELECT id FROM orders WHERE order_number = ?')
        .bind(orderNumber)
        .first<{ id: number }>();

      return {
        ok: true,
        order: {
          id: Number(inserted?.id || 0),
          ...baseOrder,
          ...msgs,
        },
      };
    } catch (err: any) {
      const errMsg = String(err?.message || '');
      if (errMsg.includes('CHECK constraint failed') || errMsg.includes('SQLITE_CONSTRAINT_CHECK')) {
        return {
          ok: false,
          status: 409,
          error:
            'Sorry — one of the selected sizes just sold out before your order could be completed.',
        };
      }
      if (
        errMsg.includes('UNIQUE constraint failed: orders.order_number') &&
        attempt < 4
      ) {
        continue;
      }
      console.error('[D1 Atomic Order Transaction Error]', {
        order_number: orderNumber,
        error: errMsg,
      });
      return {
        ok: false,
        status: 500,
        error: `Database write failed while saving order: ${errMsg || 'D1 Error'}`,
      };
    }
  }

  return {
    ok: false,
    status: 500,
    error: 'Could not allocate an order number due to high contention. Please try again.',
  };
}

/**
 * Checks IP rate limiting / lockout (5 failed tries per 15 minutes per IP -> 15 min lockout).
 */
export async function checkAdminRateLimit(
  db: D1DatabaseLike | null | undefined,
  ip: string,
  action: 'login' | 'change_password',
  nowMs = Date.now()
): Promise<{ allowed: boolean; retryAfterSeconds: number; attempts: number }> {
  if (!db) return { allowed: true, retryAfterSeconds: 0, attempts: 0 };
  await ensureNormalizedD1Schema(db);

  const row = await db
    .prepare('SELECT attempts, window_start, locked_until FROM admin_rate_limits WHERE ip = ? AND action = ?')
    .bind(ip, action)
    .first<{ attempts: number; window_start: number; locked_until: number }>();

  if (!row) return { allowed: true, retryAfterSeconds: 0, attempts: 0 };

  if (Number(row.locked_until || 0) > nowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((Number(row.locked_until) - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds, attempts: Number(row.attempts || 0) };
  }

  if (nowMs - Number(row.window_start || 0) > ADMIN_RATE_LIMIT_WINDOW_MS) {
    await db
      .prepare('DELETE FROM admin_rate_limits WHERE ip = ? AND action = ?')
      .bind(ip, action)
      .run();
    return { allowed: true, retryAfterSeconds: 0, attempts: 0 };
  }

  return { allowed: true, retryAfterSeconds: 0, attempts: Number(row.attempts || 0) };
}

export async function recordAdminAuthFailure(
  db: D1DatabaseLike | null | undefined,
  ip: string,
  action: 'login' | 'change_password',
  nowMs = Date.now()
): Promise<{ locked: boolean; retryAfterSeconds: number; attempts: number }> {
  if (!db) return { locked: false, retryAfterSeconds: 0, attempts: 1 };
  await ensureNormalizedD1Schema(db);

  const row = await db
    .prepare('SELECT attempts, window_start, locked_until FROM admin_rate_limits WHERE ip = ? AND action = ?')
    .bind(ip, action)
    .first<{ attempts: number; window_start: number; locked_until: number }>();

  let attempts = 1;
  let windowStart = nowMs;
  if (row && nowMs - Number(row.window_start || 0) <= ADMIN_RATE_LIMIT_WINDOW_MS) {
    attempts = Number(row.attempts || 0) + 1;
    windowStart = Number(row.window_start);
  }

  const locked = attempts >= ADMIN_RATE_LIMIT_MAX_ATTEMPTS;
  const lockedUntil = locked ? nowMs + ADMIN_RATE_LIMIT_WINDOW_MS : 0;

  await db
    .prepare(
      `INSERT INTO admin_rate_limits (ip, action, attempts, window_start, locked_until)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(ip, action) DO UPDATE SET
         attempts = excluded.attempts,
         window_start = excluded.window_start,
         locked_until = excluded.locked_until`
    )
    .bind(ip, action, attempts, windowStart, lockedUntil)
    .run();

  return {
    locked,
    retryAfterSeconds: locked ? Math.ceil(ADMIN_RATE_LIMIT_WINDOW_MS / 1000) : 0,
    attempts,
  };
}

export async function clearAdminRateLimit(
  db: D1DatabaseLike | null | undefined,
  ip: string,
  action: 'login' | 'change_password'
): Promise<void> {
  if (!db) return;
  await ensureNormalizedD1Schema(db);
  await db
    .prepare('DELETE FROM admin_rate_limits WHERE ip = ? AND action = ?')
    .bind(ip, action)
    .run();
}

export function buildAdminSessionCookie(token: string, isSecure: boolean): string {
  const parts = [
    `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    ...(isSecure ? ['Secure'] : []),
    'SameSite=Lax',
    'Path=/',
    'Max-Age=86400',
  ];
  return parts.join('; ');
}

export function clearAdminSessionCookie(isSecure: boolean): string {
  const parts = [
    `${ADMIN_SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    ...(isSecure ? ['Secure'] : []),
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  return parts.join('; ');
}

export function extractAdminSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === ADMIN_SESSION_COOKIE_NAME) {
      const val = part.slice(eq + 1).trim();
      return val ? decodeURIComponent(val) : null;
    }
  }
  return null;
}

// ============================================================================
// PBKDF2-SHA256 PASSWORD HASHING & MULTI-ADMIN D1 STORE
// ============================================================================

export const PBKDF2_ITERATIONS = 100_000;
const DUMMY_PBKDF2_HASH =
  'pbkdf2$100000$00112233445566778899aabbccddeeff$00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Sha256(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return new Uint8Array(derivedBits);
}

export async function hashAdminPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2Sha256(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export async function verifyAdminPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  const raw = String(storedHash || '');
  const parts = raw.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') {
    // Perform dummy derivation to keep timing uniform
    const dummyParts = DUMMY_PBKDF2_HASH.split('$');
    await derivePbkdf2Sha256(password, hexToBytes(dummyParts[2])!, PBKDF2_ITERATIONS);
    return false;
  }
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 500_000 || !salt || !expected) {
    return false;
  }
  const actual = await derivePbkdf2Sha256(password, salt, iterations);
  return timingSafeEqualBytes(actual, expected);
}

export interface AdminUserRecord {
  id: number;
  email: string;
  name: string;
  role: string;
  password_hash: string;
  is_active: number;
  token_version: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SafeAdminUser {
  id: number;
  email: string;
  name: string;
  role: string;
  is_active: boolean;
  token_version: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export function toSafeAdminUser(row: AdminUserRecord): SafeAdminUser {
  return {
    id: Number(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role),
    is_active: Boolean(row.is_active),
    token_version: Number(row.token_version || 1),
    last_login_at: row.last_login_at || null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export async function findAdminUserByEmail(
  db: D1DatabaseLike,
  email: string
): Promise<AdminUserRecord | null> {
  await ensureNormalizedD1Schema(db);
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  return await db
    .prepare('SELECT * FROM admin_users WHERE lower(email) = ? LIMIT 1')
    .bind(cleanEmail)
    .first<AdminUserRecord>();
}

export async function findAdminUserById(
  db: D1DatabaseLike,
  id: number
): Promise<AdminUserRecord | null> {
  await ensureNormalizedD1Schema(db);
  if (!Number.isInteger(id) || id <= 0) return null;
  return await db
    .prepare('SELECT * FROM admin_users WHERE id = ? LIMIT 1')
    .bind(id)
    .first<AdminUserRecord>();
}

export async function listAdminUsers(db: D1DatabaseLike): Promise<SafeAdminUser[]> {
  await ensureNormalizedD1Schema(db);
  const res = await db
    .prepare(
      'SELECT id, email, name, role, is_active, token_version, last_login_at, created_at, updated_at FROM admin_users ORDER BY id ASC'
    )
    .all<AdminUserRecord>();
  return (res?.results || []).map(toSafeAdminUser);
}

export async function upsertAdminUserInD1(
  db: D1DatabaseLike,
  input: {
    email: string;
    name: string;
    role: string;
    passwordHash: string;
    isActive?: boolean;
  }
): Promise<SafeAdminUser> {
  await ensureNormalizedD1Schema(db);
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  const cleanName = String(input.name || '').trim() || cleanEmail;
  const cleanRole = input.role === 'admin' ? 'admin' : 'super_admin';
  const activeInt = input.isActive === false ? 0 : 1;

  const existing = await findAdminUserByEmail(db, cleanEmail);
  if (existing) {
    await db
      .prepare(
        `UPDATE admin_users
         SET name = ?, role = ?, password_hash = ?, is_active = ?, token_version = token_version + 1, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(cleanName, cleanRole, input.passwordHash, activeInt, existing.id)
      .run();
    const updated = (await findAdminUserById(db, existing.id))!;
    return toSafeAdminUser(updated);
  }

  await db
    .prepare(
      `INSERT INTO admin_users (email, name, role, password_hash, is_active, token_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))`
    )
    .bind(cleanEmail, cleanName, cleanRole, input.passwordHash, activeInt)
    .run();
  const inserted = (await findAdminUserByEmail(db, cleanEmail))!;
  return toSafeAdminUser(inserted);
}

export async function recordAdminLoginSuccess(db: D1DatabaseLike, id: number): Promise<void> {
  await ensureNormalizedD1Schema(db);
  await db
    .prepare("UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?")
    .bind(id)
    .run();
}

export async function updateAdminPasswordInD1(
  db: D1DatabaseLike,
  id: number,
  newPasswordHash: string
): Promise<number> {
  await ensureNormalizedD1Schema(db);
  await db
    .prepare(
      `UPDATE admin_users
       SET password_hash = ?, token_version = token_version + 1, updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(newPasswordHash, id)
    .run();
  const row = await findAdminUserById(db, id);
  return Number(row?.token_version || 1);
}

export async function revokeAdminSessionsInD1(db: D1DatabaseLike, id: number): Promise<number> {
  await ensureNormalizedD1Schema(db);
  await db
    .prepare(
      `UPDATE admin_users
       SET token_version = token_version + 1, updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(id)
    .run();
  const row = await findAdminUserById(db, id);
  return Number(row?.token_version || 1);
}

export async function loadInventoryTransactionsFromD1(
  db: D1DatabaseLike,
  limit = 200
): Promise<any[]> {
  await ensureNormalizedD1Schema(db);
  const res = await db
    .prepare('SELECT * FROM inventory_transactions ORDER BY id DESC LIMIT ?')
    .bind(limit)
    .all();
  return res?.results || [];
}

export async function createProductInD1(
  db: D1DatabaseLike,
  body: any,
  performedBy: string
): Promise<{ ok: true; product: any } | { ok: false; status: number; error: string }> {
  await ensureNormalizedD1Schema(db);
  const name = String(body.name || '').trim();
  if (!name) return { ok: false, status: 400, error: 'Product name is required.' };

  const regPrice = Number(body.regular_price) || 0;
  if (regPrice <= 0) {
    return { ok: false, status: 400, error: 'Regular price must be greater than 0.' };
  }
  const discPrice =
    body.discounted_price !== null &&
    body.discounted_price !== undefined &&
    body.discounted_price !== ''
      ? Number(body.discounted_price)
      : null;
  if (discPrice !== null && (isNaN(discPrice) || discPrice <= 0 || discPrice >= regPrice)) {
    return {
      ok: false,
      status: 400,
      error: 'Discounted price must be greater than 0 and less than the regular price.',
    };
  }
  const effPrice = discPrice && discPrice < regPrice ? discPrice : regPrice;

  const existing = await loadAllProductsFromD1(db);
  const nextId = existing.reduce((m, p) => Math.max(m, Number(p.id || 0)), 0) + 1;
  const cleanSku = String(body.sku || `RER-PRET-0${nextId}`).trim().toUpperCase();
  if (existing.some((p) => String(p.sku || '').toUpperCase() === cleanSku)) {
    return { ok: false, status: 400, error: `A product with SKU "${cleanSku}" already exists.` };
  }

  const baseSlug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `product-${nextId}`;
  let slug = baseSlug;
  let counter = 2;
  while (existing.some((p) => p.slug === slug)) {
    slug = `${baseSlug}-${counter++}`;
  }

  const sizeStock =
    body.size_stock && typeof body.size_stock === 'object'
      ? body.size_stock
      : distributeStockEvenly(Number(body.available_stock) || 12);
  const totalStock = STANDARD_SIZES.reduce(
    (s, sz) => s + Math.max(0, Math.floor(Number(sizeStock[sz] ?? 0))),
    0
  );
  const colorName = String(body.color_name || '').trim() || 'Standard';
  const colors =
    Array.isArray(body.colors) && body.colors.filter(Boolean).length > 0
      ? body.colors.map((c: any) => String(c).trim()).filter(Boolean)
      : [colorName];
  const threshold = Math.max(1, Number(body.low_stock_threshold) || 5);
  const sizeShirtLengths = normalizeSizeShirtLengths(body.size_shirt_lengths);
  const shirtLengthsJson = JSON.stringify(sizeShirtLengths);
  const nowIso = new Date().toISOString();
  const nowSql = nowIso.replace('T', ' ').slice(0, 19);
  const sortOrder = existing.length + 1;

  const insertProd = await db
    .prepare(
      `INSERT INTO products (
        slug, sku, name, collection_name, category,
        regular_price, discounted_price, effective_price,
        overview, product_type_detail, color_name, fabric, fit,
        embroidered_details, suit_stitching, outfit_architecture,
        wash_care, color_disclaimer, video_url,
        is_featured, is_new_arrival, is_published, sort_order,
        low_stock_threshold, shirt_lengths_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      slug,
      cleanSku,
      name,
      String(body.collection_name || 'Rang e Rosh Pret Collection'),
      String(body.category || '2-Piece Stitched Suit'),
      regPrice,
      discPrice,
      effPrice,
      String(body.overview || ''),
      String(body.product_type_detail || '2-Piece Stitched Suit (Shirt + Trouser)'),
      colorName,
      String(body.fabric || 'Premium Cambric Fabric'),
      String(body.fit || STANDARD_FIT),
      String(body.embroidered_details || ''),
      String(body.suit_stitching || ''),
      String(body.outfit_architecture || ''),
      String(body.wash_care || ''),
      String(body.color_disclaimer || ''),
      body.video_url || null,
      body.is_featured ? 1 : 0,
      body.is_new_arrival ? 1 : 0,
      body.is_published === false ? 0 : 1,
      sortOrder,
      threshold,
      shirtLengthsJson,
      nowIso,
      nowIso
    )
    .run();

  const newId = Number(insertProd?.meta?.last_row_id || nextId);

  for (let cIdx = 0; cIdx < colors.length; cIdx++) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO product_colors (product_id, color_label, sort_order) VALUES (?, ?, ?)`
      )
      .bind(newId, colors[cIdx], cIdx)
      .run();
  }

  for (const sz of STANDARD_SIZES) {
    const qty = Math.max(0, Math.floor(Number(sizeStock[sz] ?? 0)));
    await db
      .prepare(
        `INSERT INTO product_variants (
          product_id, size_label, color_label, sku_suffix, variant_sku,
          additional_price, stock, reserved_stock, sold_quantity, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, 0, 0, ?)`
      )
      .bind(newId, sz, colorName, SIZE_SUFFIX_MAP[sz], buildVariantSku(cleanSku, sz), qty, nowIso)
      .run();
  }

  const rawImgs = Array.isArray(body.images) ? body.images.filter(Boolean) : [];
  for (let i = 0; i < rawImgs.length; i++) {
    const rawCandidate = typeof rawImgs[i] === 'string' ? rawImgs[i] : rawImgs[i]?.image_url;
    const url = await persistMediaDataUrlInD1(db, rawCandidate);
    if (!url) continue;
    await db
      .prepare(
        `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(newId, url, getDescriptiveGalleryAlt({ slug, name }, i), i, i === 0 ? 1 : 0)
      .run();
  }

  await db
    .prepare(
      `INSERT INTO inventory_transactions (
        product_id, product_name, product_sku, change_type, quantity_delta,
        previous_available, new_available, previous_reserved, new_reserved,
        note, performed_by, created_at
      ) VALUES (?, ?, ?, 'initial_seed', ?, 0, ?, 0, 0, ?, ?, ?)`
    )
    .bind(newId, name, cleanSku, totalStock, totalStock, `Product created with initial stock of ${totalStock}`, performedBy, nowSql)
    .run();

  if (body.sort_order !== undefined && body.sort_order !== null && body.sort_order !== '') {
    const reqPos = Math.floor(Number(body.sort_order));
    if (!isNaN(reqPos) && reqPos >= 1) {
      await moveProductPositionInD1(db, newId, reqPos);
    }
  }

  const fresh = await loadAllProductsFromD1(db);
  return { ok: true, product: fresh.find((p) => p.id === newId) };
}

export async function updateProductInD1(
  db: D1DatabaseLike,
  productId: number,
  body: any,
  performedBy: string
): Promise<{ ok: true; product: any } | { ok: false; status: number; error: string }> {
  await ensureNormalizedD1Schema(db);
  const all = await loadAllProductsFromD1(db);
  const existing = all.find((p) => Number(p.id) === Number(productId));
  if (!existing) return { ok: false, status: 404, error: 'Product not found' };

  const regPrice =
    body.regular_price !== undefined ? Number(body.regular_price) : existing.regular_price;
  if (isNaN(regPrice) || regPrice <= 0) {
    return { ok: false, status: 400, error: 'Regular price must be greater than 0.' };
  }
  const discPrice =
    body.discounted_price !== undefined
      ? body.discounted_price !== null && body.discounted_price !== ''
        ? Number(body.discounted_price)
        : null
      : existing.discounted_price;
  if (discPrice !== null && (isNaN(discPrice) || discPrice <= 0 || discPrice >= regPrice)) {
    return {
      ok: false,
      status: 400,
      error: 'Discounted price must be greater than 0 and less than the regular price.',
    };
  }
  const cleanSku = String(body.sku ?? existing.sku).trim().toUpperCase();
  if (all.some((p) => p.id !== productId && String(p.sku || '').toUpperCase() === cleanSku)) {
    return { ok: false, status: 400, error: `Another product already uses SKU "${cleanSku}".` };
  }

  const effPrice = discPrice && discPrice < regPrice ? discPrice : regPrice;
  const name = String(body.name ?? existing.name).trim();
  const colorName = String(body.color_name ?? existing.color_name).trim() || 'Standard';
  const threshold =
    body.low_stock_threshold !== undefined
      ? Math.max(1, Number(body.low_stock_threshold))
      : existing.inventory.low_stock_threshold;
  const nextShirtLengths =
    body.size_shirt_lengths !== undefined
      ? normalizeSizeShirtLengths(body.size_shirt_lengths)
      : normalizeSizeShirtLengths(existing.size_shirt_lengths);
  const shirtLengthsJson = JSON.stringify(nextShirtLengths);
  const nowIso = new Date().toISOString();
  const nowSql = nowIso.replace('T', ' ').slice(0, 19);

  await db
    .prepare(
      `UPDATE products SET
        sku = ?, name = ?, collection_name = ?, category = ?,
        regular_price = ?, discounted_price = ?, effective_price = ?,
        overview = ?, product_type_detail = ?, color_name = ?, fabric = ?, fit = ?,
        embroidered_details = ?, suit_stitching = ?, outfit_architecture = ?,
        wash_care = ?, color_disclaimer = ?, video_url = ?,
        is_featured = ?, is_new_arrival = ?, is_published = ?,
        low_stock_threshold = ?, shirt_lengths_json = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      cleanSku,
      name,
      String(body.collection_name ?? existing.collection_name),
      String(body.category ?? existing.category),
      regPrice,
      discPrice,
      effPrice,
      String(body.overview ?? existing.overview),
      String(body.product_type_detail ?? existing.product_type_detail),
      colorName,
      String(body.fabric ?? existing.fabric),
      String(body.fit ?? existing.fit ?? STANDARD_FIT),
      String(body.embroidered_details ?? existing.embroidered_details),
      String(body.suit_stitching ?? existing.suit_stitching),
      String(body.outfit_architecture ?? existing.outfit_architecture),
      String(body.wash_care ?? existing.wash_care),
      String(body.color_disclaimer ?? existing.color_disclaimer),
      body.video_url !== undefined ? body.video_url || null : existing.video_url,
      body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : existing.is_featured ? 1 : 0,
      body.is_new_arrival !== undefined
        ? body.is_new_arrival
          ? 1
          : 0
        : existing.is_new_arrival
          ? 1
          : 0,
      body.is_published !== undefined
        ? body.is_published
          ? 1
          : 0
        : existing.is_published
          ? 1
          : 0,
      threshold,
      shirtLengthsJson,
      nowIso,
      productId
    )
    .run();

  // Proper color list update (never comma-split)
  const nextColors =
    Array.isArray(body.colors) && body.colors.filter(Boolean).length > 0
      ? body.colors.map((c: any) => String(c).trim()).filter(Boolean)
      : [colorName];
  await db.prepare('DELETE FROM product_colors WHERE product_id = ?').bind(productId).run();
  for (let i = 0; i < nextColors.length; i++) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO product_colors (product_id, color_label, sort_order) VALUES (?, ?, ?)`
      )
      .bind(productId, nextColors[i], i)
      .run();
  }

  // Update variant stock in single source of truth (product_variants)
  const prevAvail = Number(existing.inventory.available_stock || 0);
  const nextSizeStock: Record<string, number> = {
    ...(existing.inventory.size_stock || {}),
    ...(body.size_stock && typeof body.size_stock === 'object' ? body.size_stock : {}),
  };
  let nextTotal = 0;
  for (const sz of STANDARD_SIZES) {
    const qty = Math.max(0, Math.floor(Number(nextSizeStock[sz] ?? 0)));
    nextTotal += qty;
    const suffix = SIZE_SUFFIX_MAP[sz];
    const vSku = buildVariantSku(cleanSku, sz);
    const existsVar = (existing.variants || []).find((v: any) => v.size_label === sz);
    if (existsVar) {
      await db
        .prepare(
          `UPDATE product_variants
           SET color_label = ?, variant_sku = ?, stock = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(colorName, vSku, qty, nowIso, existsVar.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO product_variants (
            product_id, size_label, color_label, sku_suffix, variant_sku,
            additional_price, stock, reserved_stock, sold_quantity, updated_at
          ) VALUES (?, ?, ?, ?, ?, 0, ?, 0, 0, ?)`
        )
        .bind(productId, sz, colorName, suffix, vSku, qty, nowIso)
        .run();
    }
  }

  // Update product_images if provided (globally unique AUTOINCREMENT IDs + canonical descriptive alt_text)
  if (Array.isArray(body.images)) {
    const resolvedUrls: string[] = [];
    for (const item of body.images) {
      const rawCandidate = typeof item === 'string' ? item : item?.image_url;
      const persisted = await persistMediaDataUrlInD1(db, rawCandidate);
      if (persisted) resolvedUrls.push(persisted);
    }
    if (resolvedUrls.length > 0) {
      await db.prepare('DELETE FROM product_images WHERE product_id = ?').bind(productId).run();
      for (let i = 0; i < resolvedUrls.length; i++) {
        await db
          .prepare(
            `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
             VALUES (?, ?, ?, ?, ?)`
          )
          .bind(
            productId,
            resolvedUrls[i],
            getDescriptiveGalleryAlt({ slug: existing.slug, name }, i),
            i,
            i === 0 ? 1 : 0
          )
          .run();
      }
    }
  }

  if (nextTotal !== prevAvail) {
    await db
      .prepare(
        `INSERT INTO inventory_transactions (
          product_id, product_name, product_sku, change_type, quantity_delta,
          previous_available, new_available, previous_reserved, new_reserved,
          note, performed_by, created_at
        ) VALUES (?, ?, ?, 'manual_adjustment', ?, ?, ?, ?, ?, 'Stock updated via Product Editor', ?, ?)`
      )
      .bind(
        productId,
        name,
        cleanSku,
        nextTotal - prevAvail,
        prevAvail,
        nextTotal,
        Number(existing.inventory.reserved_stock || 0),
        Number(existing.inventory.reserved_stock || 0),
        performedBy,
        nowSql
      )
      .run();
  }

  if (body.sort_order !== undefined && body.sort_order !== null && body.sort_order !== '') {
    const reqPos = Math.floor(Number(body.sort_order));
    if (!isNaN(reqPos) && reqPos >= 1) {
      await moveProductPositionInD1(db, productId, reqPos);
    }
  }

  const fresh = await loadAllProductsFromD1(db);
  return { ok: true, product: fresh.find((p) => p.id === productId) };
}

export async function reorderProductsInD1(
  db: D1DatabaseLike,
  orderedIds: number[]
): Promise<any[]> {
  await ensureNormalizedD1Schema(db);
  const all = await loadAllProductsFromD1(db);
  const existingIds = all.map((p) => Number(p.id));
  const finalOrder: number[] = [];
  const seen = new Set<number>();
  for (const raw of orderedIds) {
    const id = Number(raw);
    if (existingIds.includes(id) && !seen.has(id)) {
      seen.add(id);
      finalOrder.push(id);
    }
  }
  for (const id of existingIds) {
    if (!seen.has(id)) finalOrder.push(id);
  }
  const nowIso = new Date().toISOString();
  const stmts = finalOrder.map((id, idx) =>
    db
      .prepare('UPDATE products SET sort_order = ?, updated_at = ? WHERE id = ?')
      .bind(idx + 1, nowIso, id)
  );
  if (stmts.length > 0) await db.batch(stmts);
  return loadAllProductsFromD1(db);
}

export async function moveProductPositionInD1(
  db: D1DatabaseLike,
  productId: number,
  targetPosition: number
): Promise<any[]> {
  const all = await loadAllProductsFromD1(db);
  const ids = all.map((p) => Number(p.id));
  const currentIdx = ids.indexOf(Number(productId));
  if (currentIdx === -1) return all;
  ids.splice(currentIdx, 1);
  const clamped = Math.max(0, Math.min(ids.length, Math.floor(targetPosition) - 1));
  ids.splice(clamped, 0, Number(productId));
  return reorderProductsInD1(db, ids);
}

export async function deleteProductInD1(
  db: D1DatabaseLike,
  productId: number
): Promise<boolean> {
  await ensureNormalizedD1Schema(db);
  const existing = await db
    .prepare('SELECT id FROM products WHERE id = ?')
    .bind(productId)
    .first();
  if (!existing) return false;
  await db.batch([
    db.prepare('DELETE FROM product_colors WHERE product_id = ?').bind(productId),
    db.prepare('DELETE FROM product_variants WHERE product_id = ?').bind(productId),
    db.prepare('DELETE FROM product_images WHERE product_id = ?').bind(productId),
    db.prepare('DELETE FROM products WHERE id = ?').bind(productId),
  ]);
  const remaining = await loadAllProductsFromD1(db);
  await reorderProductsInD1(
    db,
    remaining.map((p) => p.id)
  );
  return true;
}

export async function adjustProductStockInD1(
  db: D1DatabaseLike,
  productId: number,
  body: any,
  performedBy: string
): Promise<{ ok: true; product: any } | { ok: false; status: number; error: string }> {
  await ensureNormalizedD1Schema(db);
  const all = await loadAllProductsFromD1(db);
  const prod = all.find((p) => Number(p.id) === Number(productId));
  if (!prod) return { ok: false, status: 404, error: 'Product not found' };

  const prevAvail = Number(prod.inventory.available_stock || 0);
  const nextSizeStock: Record<string, number> = { ...(prod.inventory.size_stock || {}) };
  const rawQty = Number(body.quantity);

  const mode = String(body.mode || body.change_type || '').toLowerCase();
  const targetSize = body.size || body.size_label;

  if (body.size_stock && typeof body.size_stock === 'object') {
    for (const s of STANDARD_SIZES) {
      if (body.size_stock[s] !== undefined) {
        const v = Number(body.size_stock[s]);
        if (isNaN(v) || v < 0) {
          return { ok: false, status: 400, error: `Stock quantity for ${s} cannot be negative.` };
        }
        nextSizeStock[s] = Math.floor(v);
      }
    }
  } else if (targetSize && STANDARD_SIZES.includes(targetSize)) {
    const cur = Number(nextSizeStock[targetSize] ?? 0);
    if (mode === 'set') {
      if (isNaN(rawQty) || rawQty < 0) {
        return {
          ok: false,
          status: 400,
          error: `Stock quantity for ${targetSize} cannot be negative.`,
        };
      }
      nextSizeStock[targetSize] = Math.floor(rawQty);
    } else if (mode === 'increase' || mode === 'restock' || mode === 'add') {
      if (isNaN(rawQty) || rawQty <= 0) {
        return { ok: false, status: 400, error: 'Increase amount must be greater than 0.' };
      }
      nextSizeStock[targetSize] = cur + Math.floor(rawQty);
    } else if (mode === 'decrease' || mode === 'deduct' || mode === 'reduce') {
      if (isNaN(rawQty) || rawQty <= 0) {
        return { ok: false, status: 400, error: 'Decrease amount must be greater than 0.' };
      }
      if (cur - Math.floor(rawQty) < 0) {
        return {
          ok: false,
          status: 400,
          error: `Cannot decrease ${targetSize} stock below 0.`,
        };
      }
      nextSizeStock[targetSize] = cur - Math.floor(rawQty);
    }
  } else if (mode === 'increase' || mode === 'restock' || mode === 'add') {
    if (isNaN(rawQty) || rawQty <= 0) {
      return { ok: false, status: 400, error: 'Increase amount must be greater than 0.' };
    }
    const added = distributeStockEvenly(Math.floor(rawQty));
    for (const s of STANDARD_SIZES) {
      nextSizeStock[s] = (nextSizeStock[s] || 0) + (added[s] || 0);
    }
  } else if (mode === 'decrease' || mode === 'deduct' || mode === 'reduce') {
    if (isNaN(rawQty) || rawQty <= 0) {
      return { ok: false, status: 400, error: 'Decrease amount must be greater than 0.' };
    }
    if (prevAvail - Math.floor(rawQty) < 0) {
      return { ok: false, status: 400, error: 'Cannot decrease available stock below 0.' };
    }
    let toDeduct = Math.floor(rawQty);
    for (const s of STANDARD_SIZES) {
      const take = Math.min(nextSizeStock[s] || 0, toDeduct);
      nextSizeStock[s] = (nextSizeStock[s] || 0) - take;
      toDeduct -= take;
      if (toDeduct <= 0) break;
    }
  } else if (mode === 'set' || body.quantity !== undefined) {
    if (isNaN(rawQty) || rawQty < 0) {
      return { ok: false, status: 400, error: 'Stock quantity cannot be negative.' };
    }
    const dist = distributeStockEvenly(Math.floor(rawQty));
    for (const s of STANDARD_SIZES) nextSizeStock[s] = dist[s];
  }

  const nextTotal = STANDARD_SIZES.reduce(
    (sum, s) => sum + Math.max(0, Math.floor(Number(nextSizeStock[s] ?? 0))),
    0
  );
  const nextThreshold =
    body.low_stock_threshold !== undefined
      ? Math.max(1, Number(body.low_stock_threshold))
      : prod.inventory.low_stock_threshold;
  const nowIso = new Date().toISOString();
  const nowSql = nowIso.replace('T', ' ').slice(0, 19);

  const stmts: D1PreparedStatementLike[] = [
    db
      .prepare('UPDATE products SET low_stock_threshold = ?, updated_at = ? WHERE id = ?')
      .bind(nextThreshold, nowIso, productId),
  ];

  for (const s of STANDARD_SIZES) {
    const qty = Math.max(0, Math.floor(Number(nextSizeStock[s] ?? 0)));
    stmts.push(
      db
        .prepare(
          'UPDATE product_variants SET stock = ?, updated_at = ? WHERE product_id = ? AND size_label = ?'
        )
        .bind(qty, nowIso, productId, s)
    );
  }

  stmts.push(
    db
      .prepare(
        `INSERT INTO inventory_transactions (
          product_id, product_name, product_sku, change_type, quantity_delta,
          previous_available, new_available, previous_reserved, new_reserved,
          note, performed_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        productId,
        prod.name,
        prod.sku,
        String(body.change_type || 'manual_adjustment'),
        nextTotal - prevAvail,
        prevAvail,
        nextTotal,
        Number(prod.inventory.reserved_stock || 0),
        Number(prod.inventory.reserved_stock || 0),
        String(
          body.note ||
            `Updated per-size stock (S:${nextSizeStock.Small}, M:${nextSizeStock.Medium}, L:${nextSizeStock.Large}, XL:${nextSizeStock['Extra Large']})`
        ),
        performedBy,
        nowSql
      )
  );

  await db.batch(stmts);
  const fresh = await loadAllProductsFromD1(db);
  return { ok: true, product: fresh.find((p) => p.id === productId) };
}

export async function updateOrderStatusInD1(
  db: D1DatabaseLike,
  order: any,
  nextStatus: string,
  performedBy: string
): Promise<
  | { ok: true; stock_deducted: boolean; stock_reserved: boolean; stock_restored: boolean }
  | { ok: false; status: number; error: string }
> {
  await ensureNormalizedD1Schema(db);
  const isConfirming = ['Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(nextStatus);
  const isCancelling = nextStatus === 'Cancelled';

  let stockDeducted = Boolean(order.stock_deducted);
  let stockReserved = Boolean(order.stock_reserved);
  let stockRestored = Boolean(order.stock_restored);
  const nowSql = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const stmts: D1PreparedStatementLike[] = [];

  if (isConfirming && !stockDeducted) {
    // Legacy Pending orders created before atomic order-placement deduction
    const allProds = await loadAllProductsFromD1(db);
    for (const item of order.items || []) {
      const p = allProds.find((pr) => pr.id === Number(item.product_id));
      const sz = item.selected_size || 'Small';
      const v = p?.variants?.find((vr: any) =>
        item.variant_id ? vr.id === Number(item.variant_id) : vr.size_label === sz
      );
      if (v && Number(v.stock || 0) < Number(item.quantity || 1)) {
        return {
          ok: false,
          status: 400,
          error: `Cannot confirm order: Insufficient stock for "${p.name}" (${sz}).`,
        };
      }
    }
    for (const item of order.items || []) {
      const qty = Number(item.quantity || 1);
      const sz = item.selected_size || 'Small';
      if (item.variant_id) {
        stmts.push(
          db
            .prepare(
              `UPDATE product_variants
               SET stock = stock - ?, sold_quantity = sold_quantity + ?,
                   reserved_stock = MAX(0, reserved_stock - ?), updated_at = datetime('now')
               WHERE id = ?`
            )
            .bind(qty, qty, qty, Number(item.variant_id))
        );
      } else {
        stmts.push(
          db
            .prepare(
              `UPDATE product_variants
               SET stock = stock - ?, sold_quantity = sold_quantity + ?,
                   reserved_stock = MAX(0, reserved_stock - ?), updated_at = datetime('now')
               WHERE product_id = ? AND size_label = ?`
            )
            .bind(qty, qty, qty, Number(item.product_id), sz)
        );
      }
      stmts.push(
        db
          .prepare(
            `INSERT INTO inventory_transactions (
              product_id, variant_id, product_name, product_sku, order_id, order_number,
              change_type, quantity_delta, note, performed_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'order_confirmed', ?, ?, ?, ?)`
          )
          .bind(
            Number(item.product_id),
            item.variant_id ?? null,
            item.product_name,
            item.variant_sku || item.product_sku,
            order.id,
            order.order_number,
            -qty,
            `Order #${order.order_number} confirmed (${nextStatus}) — deducted ${qty} unit(s) of ${sz}`,
            performedBy,
            nowSql
          )
      );
    }
    stockDeducted = true;
    stockReserved = false;
    stockRestored = false;
  } else if (isCancelling && !stockRestored) {
    for (const item of order.items || []) {
      const qty = Number(item.quantity || 1);
      const sz = item.selected_size || 'Small';
      if (stockDeducted) {
        if (item.variant_id) {
          stmts.push(
            db
              .prepare(
                `UPDATE product_variants
                 SET stock = stock + ?, sold_quantity = MAX(0, sold_quantity - ?), updated_at = datetime('now')
                 WHERE id = ?`
              )
              .bind(qty, qty, Number(item.variant_id))
          );
        } else {
          stmts.push(
            db
              .prepare(
                `UPDATE product_variants
                 SET stock = stock + ?, sold_quantity = MAX(0, sold_quantity - ?), updated_at = datetime('now')
                 WHERE product_id = ? AND size_label = ?`
              )
              .bind(qty, qty, Number(item.product_id), sz)
          );
        }
        stmts.push(
          db
            .prepare(
              `INSERT INTO inventory_transactions (
                product_id, variant_id, product_name, product_sku, order_id, order_number,
                change_type, quantity_delta, note, performed_by, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, 'order_cancelled', ?, ?, ?, ?)`
            )
            .bind(
              Number(item.product_id),
              item.variant_id ?? null,
              item.product_name,
              item.variant_sku || item.product_sku,
              order.id,
              order.order_number,
              qty,
              `Order #${order.order_number} cancelled — restored ${qty} unit(s) of ${sz}`,
              performedBy,
              nowSql
            )
        );
      } else if (stockReserved) {
        stmts.push(
          db
            .prepare(
              `UPDATE product_variants
               SET reserved_stock = MAX(0, reserved_stock - ?), updated_at = datetime('now')
               WHERE product_id = ? AND size_label = ?`
            )
            .bind(qty, Number(item.product_id), sz)
        );
      }
    }
    stockDeducted = false;
    stockReserved = false;
    stockRestored = true;
  }

  stmts.push(
    db
      .prepare(
        `UPDATE orders
         SET status = ?, stock_deducted = ?, stock_reserved = ?, stock_restored = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(nextStatus, stockDeducted ? 1 : 0, stockReserved ? 1 : 0, stockRestored ? 1 : 0, order.id)
  );

  try {
    await db.batch(stmts);
    return {
      ok: true,
      stock_deducted: stockDeducted,
      stock_reserved: stockReserved,
      stock_restored: stockRestored,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 400,
      error: `Unable to update order status: ${err?.message || 'Stock constraint failed'}`,
    };
  }
}

export interface UpdateOrderDetailsInput {
  customer_name?: string;
  customer_phone?: string;
  customer_email?: string;
  shipping_address?: string;
  city?: string;
  order_notes?: string;
  payment_method?: string;
  shipping_charges?: number;
  items?: Array<{
    id?: number;
    index?: number;
    selected_size?: string;
  }>;
}

export async function updateOrderDetailsInD1(
  db: D1DatabaseLike,
  order: any,
  input: UpdateOrderDetailsInput,
  performedBy: string
): Promise<{ ok: true; order: any } | { ok: false; status: number; error: string }> {
  await ensureNormalizedD1Schema(db);

  const customerName = String(
    input.customer_name !== undefined ? input.customer_name : order.customer_name || ''
  ).trim();
  const customerPhone = String(
    input.customer_phone !== undefined ? input.customer_phone : order.customer_phone || ''
  ).trim();
  const customerEmail = String(
    input.customer_email !== undefined ? input.customer_email : order.customer_email || ''
  ).trim();
  const shippingAddress = String(
    input.shipping_address !== undefined ? input.shipping_address : order.shipping_address || ''
  ).trim();
  const city = String(input.city !== undefined ? input.city : order.city || '').trim();
  const orderNotes = String(
    input.order_notes !== undefined ? input.order_notes : order.order_notes || ''
  ).trim();
  const paymentMethod = String(
    input.payment_method !== undefined
      ? input.payment_method
      : order.payment_method || 'Cash on Delivery (COD)'
  ).trim();

  if (!customerName) {
    return { ok: false, status: 400, error: 'Customer name is required.' };
  }
  if (customerPhone.replace(/\D/g, '').length < 10) {
    return { ok: false, status: 400, error: 'A valid phone / WhatsApp number is required.' };
  }
  if (!city) {
    return { ok: false, status: 400, error: 'Delivery city is required.' };
  }
  if (!shippingAddress) {
    return { ok: false, status: 400, error: 'Shipping address is required.' };
  }

  const rawShipping =
    input.shipping_charges !== undefined && input.shipping_charges !== null
      ? Number(input.shipping_charges)
      : Number(order.shipping_charges || 0);
  if (!Number.isFinite(rawShipping) || rawShipping < 0) {
    return { ok: false, status: 400, error: 'Shipping charges must be 0 or greater.' };
  }
  const shippingCharges = Math.round(rawShipping);
  const subtotal = Number(order.subtotal || 0);
  const totalAmount = subtotal + shippingCharges;
  const nowSql = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const stmts: D1PreparedStatementLike[] = [];
  const nextItems = (Array.isArray(order.items) ? order.items : []).map((it: any) => ({ ...it }));

  // Handle optional item size changes (with atomic variant stock swap when stock was deducted)
  if (Array.isArray(input.items) && input.items.length > 0 && nextItems.length > 0) {
    const needsStockSwap =
      Boolean(order.stock_deducted) && !Boolean(order.stock_restored) && order.status !== 'Cancelled';
    const allProducts = needsStockSwap ? await loadAllProductsFromD1(db) : [];

    for (let i = 0; i < input.items.length; i++) {
      const patchItem = input.items[i];
      if (!patchItem || !patchItem.selected_size) continue;
      const targetIdx =
        patchItem.id !== undefined
          ? nextItems.findIndex((x: any) => Number(x.id) === Number(patchItem.id))
          : patchItem.index !== undefined
            ? Number(patchItem.index)
            : i;
      if (targetIdx < 0 || targetIdx >= nextItems.length) continue;

      const existingItem = nextItems[targetIdx];
      const nextSize = String(patchItem.selected_size).trim();
      const prevSize = String(existingItem.selected_size || '').trim();
      if (!nextSize || nextSize === prevSize) continue;

      const qty = Math.max(1, Number(existingItem.quantity || 1));
      let nextVariantId = existingItem.variant_id ?? null;
      let nextVariantSku = existingItem.variant_sku || existingItem.product_sku || '';

      if (needsStockSwap) {
        const prod = allProducts.find((p) => Number(p.id) === Number(existingItem.product_id));
        const newVariant = prod?.variants?.find(
          (v: any) => String(v.size_label || '').toLowerCase() === nextSize.toLowerCase()
        );
        if (newVariant) {
          if (Number(newVariant.stock || 0) < qty) {
            return {
              ok: false,
              status: 400,
              error: `Insufficient stock to change "${existingItem.product_name}" to size ${nextSize} (Available: ${newVariant.stock}, Needed: ${qty}).`,
            };
          }
          nextVariantId = Number(newVariant.id);
          nextVariantSku = String(newVariant.variant_sku || nextVariantSku);

          // Restore old size stock
          if (existingItem.variant_id) {
            stmts.push(
              db
                .prepare(
                  `UPDATE product_variants
                   SET stock = stock + ?, sold_quantity = MAX(0, sold_quantity - ?), updated_at = datetime('now')
                   WHERE id = ?`
                )
                .bind(qty, qty, Number(existingItem.variant_id))
            );
          } else if (prevSize) {
            stmts.push(
              db
                .prepare(
                  `UPDATE product_variants
                   SET stock = stock + ?, sold_quantity = MAX(0, sold_quantity - ?), updated_at = datetime('now')
                   WHERE product_id = ? AND size_label = ?`
                )
                .bind(qty, qty, Number(existingItem.product_id), prevSize)
            );
          }

          // Deduct new size stock
          stmts.push(
            db
              .prepare(
                `UPDATE product_variants
                 SET stock = stock - ?, sold_quantity = sold_quantity + ?, updated_at = datetime('now')
                 WHERE id = ? AND stock >= ?`
              )
              .bind(qty, qty, nextVariantId, qty)
          );

          stmts.push(
            db
              .prepare(
                `INSERT INTO inventory_transactions (
                  product_id, variant_id, product_name, product_sku, order_id, order_number,
                  change_type, quantity_delta, note, performed_by, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'order_size_change', 0, ?, ?, ?)`
              )
              .bind(
                Number(existingItem.product_id),
                nextVariantId,
                existingItem.product_name,
                nextVariantSku,
                order.id,
                order.order_number,
                `Order #${order.order_number} edited: changed size ${prevSize || 'N/A'} -> ${nextSize} (${qty} unit)`,
                performedBy,
                nowSql
              )
          );
        }
      }

      if (existingItem.id) {
        stmts.push(
          db
            .prepare(
              `UPDATE order_items
               SET selected_size = ?, variant_id = ?, variant_sku = ?
               WHERE id = ? AND order_id = ?`
            )
            .bind(nextSize, nextVariantId, nextVariantSku, Number(existingItem.id), Number(order.id))
        );
      } else {
        stmts.push(
          db
            .prepare(
              `UPDATE order_items
               SET selected_size = ?, variant_id = ?, variant_sku = ?
               WHERE order_id = ? AND product_id = ? AND selected_size = ?`
            )
            .bind(nextSize, nextVariantId, nextVariantSku, Number(order.id), Number(existingItem.product_id), prevSize)
        );
      }

      nextItems[targetIdx] = {
        ...existingItem,
        selected_size: nextSize,
        variant_id: nextVariantId,
        variant_sku: nextVariantSku,
      };
    }
  }

  stmts.push(
    db
      .prepare(
        `UPDATE orders
         SET customer_name = ?, customer_phone = ?, customer_email = ?,
             shipping_address = ?, city = ?, order_notes = ?,
             payment_method = ?, shipping_charges = ?, total_amount = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(
        customerName,
        customerPhone,
        customerEmail,
        shippingAddress,
        city,
        orderNotes,
        paymentMethod,
        shippingCharges,
        totalAmount,
        nowSql,
        Number(order.id)
      )
  );

  try {
    await db.batch(stmts);
    return {
      ok: true,
      order: {
        ...order,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        shipping_address: shippingAddress,
        city,
        order_notes: orderNotes,
        payment_method: paymentMethod,
        shipping_charges: shippingCharges,
        total_amount: totalAmount,
        items: nextItems,
        updated_at: nowSql,
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 400,
      error: `Unable to update order details: ${err?.message || 'Database constraint failed'}`,
    };
  }
}

export async function softDeleteOrderInD1(
  db: D1DatabaseLike,
  order: any,
  performedBy: string
): Promise<{
  stock_action:
    | 'restored_available'
    | 'released_reserved'
    | 'kept_shipped'
    | 'already_restored'
    | 'none';
  restored_units: number;
  deleted_at: string;
}> {
  await ensureNormalizedD1Schema(db);
  const isShippedOrDelivered = order.status === 'Shipped' || order.status === 'Delivered';
  const alreadyRestored = Boolean(order.stock_restored) || order.status === 'Cancelled';
  const deletedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

  let stockAction:
    | 'restored_available'
    | 'released_reserved'
    | 'kept_shipped'
    | 'already_restored'
    | 'none' = 'none';
  let restoredUnits = 0;
  let nextStockDeducted = Boolean(order.stock_deducted);
  let nextStockReserved = Boolean(order.stock_reserved);
  let nextStockRestored = Boolean(order.stock_restored);

  const stmts: D1PreparedStatementLike[] = [];

  if (isShippedOrDelivered) {
    stockAction = 'kept_shipped';
  } else if (alreadyRestored) {
    stockAction = 'already_restored';
  } else if (order.stock_deducted) {
    for (const item of order.items || []) {
      const qty = Number(item.quantity || 1);
      const sz = item.selected_size || 'Small';
      if (item.variant_id) {
        stmts.push(
          db
            .prepare(
              `UPDATE product_variants
               SET stock = stock + ?, sold_quantity = MAX(0, sold_quantity - ?), updated_at = datetime('now')
               WHERE id = ?`
            )
            .bind(qty, qty, Number(item.variant_id))
        );
      } else {
        stmts.push(
          db
            .prepare(
              `UPDATE product_variants
               SET stock = stock + ?, sold_quantity = MAX(0, sold_quantity - ?), updated_at = datetime('now')
               WHERE product_id = ? AND size_label = ?`
            )
            .bind(qty, qty, Number(item.product_id), sz)
        );
      }
      stmts.push(
        db
          .prepare(
            `INSERT INTO inventory_transactions (
              product_id, variant_id, product_name, product_sku, order_id, order_number,
              change_type, quantity_delta, note, performed_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'order_deleted', ?, ?, ?, ?)`
          )
          .bind(
            Number(item.product_id),
            item.variant_id ?? null,
            item.product_name,
            item.variant_sku || item.product_sku,
            order.id,
            order.order_number,
            qty,
            `Order #${order.order_number} deleted (${order.status}, unshipped) — restored ${qty} unit(s) of ${sz}`,
            performedBy,
            deletedAt
          )
      );
      restoredUnits += qty;
    }
    nextStockDeducted = false;
    nextStockReserved = false;
    nextStockRestored = true;
    stockAction = 'restored_available';
  } else if (order.stock_reserved) {
    for (const item of order.items || []) {
      const qty = Number(item.quantity || 1);
      const sz = item.selected_size || 'Small';
      stmts.push(
        db
          .prepare(
            `UPDATE product_variants
             SET reserved_stock = MAX(0, reserved_stock - ?), updated_at = datetime('now')
             WHERE product_id = ? AND size_label = ?`
          )
          .bind(qty, Number(item.product_id), sz)
      );
      restoredUnits += qty;
    }
    nextStockReserved = false;
    nextStockRestored = true;
    stockAction = 'released_reserved';
  }

  stmts.push(
    db
      .prepare(
        `UPDATE orders
         SET deleted_at = ?, deleted_by = ?, stock_deducted = ?, stock_reserved = ?, stock_restored = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        deletedAt,
        performedBy,
        nextStockDeducted ? 1 : 0,
        nextStockReserved ? 1 : 0,
        nextStockRestored ? 1 : 0,
        order.id
      )
  );

  await db.batch(stmts);
  return { stock_action: stockAction, restored_units: restoredUnits, deleted_at: deletedAt };
}

export async function saveOrderPostExFieldsInD1(
  db: D1DatabaseLike,
  orderId: number,
  fields: {
    postex_tracking_number?: string | null;
    postex_status?: string | null;
    postex_booked_at?: string | null;
    postex_order_type?: string | null;
    postex_cancelled_at?: string | null;
  }
): Promise<void> {
  await ensureNormalizedD1Schema(db);
  await db
    .prepare(
      `UPDATE orders
       SET postex_tracking_number = ?,
           postex_status = ?,
           postex_booked_at = ?,
           postex_order_type = ?,
           postex_cancelled_at = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(
      fields.postex_tracking_number ?? null,
      fields.postex_status ?? null,
      fields.postex_booked_at ?? null,
      fields.postex_order_type ?? null,
      fields.postex_cancelled_at ?? null,
      orderId
    )
    .run();
}
