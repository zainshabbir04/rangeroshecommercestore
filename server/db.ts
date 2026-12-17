import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { INITIAL_PRODUCTS, syncOriginalAssetsToPublic } from './seed-data.ts';

dotenv.config();

const ROOT_DIR = process.cwd();
const DB_REL_PATH = process.env.DATABASE_PATH || './data/rangerosh.sqlite';
const DB_FULL_PATH = path.resolve(ROOT_DIR, DB_REL_PATH);

fs.mkdirSync(path.dirname(DB_FULL_PATH), { recursive: true });

export const db = new DatabaseSync(DB_FULL_PATH);

// Enable WAL mode and foreign keys for concurrency & relational integrity
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export const STANDARD_SIZES = ['Small', 'Medium', 'Large', 'Extra Large'] as const;

export function distributeStockAcrossSizes(totalStock: number): Record<string, number> {
  const safeTotal = Math.max(0, Math.floor(Number(totalStock) || 0));
  const base = Math.floor(safeTotal / STANDARD_SIZES.length);
  const remainder = safeTotal % STANDARD_SIZES.length;
  const result: Record<string, number> = {};
  STANDARD_SIZES.forEach((size, idx) => {
    result[size] = base + (idx < remainder ? 1 : 0);
  });
  return result;
}

export function parseSizeStock(
  rawJson: string | null | undefined,
  fallbackTotal: number
): Record<string, number> {
  if (rawJson && typeof rawJson === 'string' && rawJson.trim()) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object') {
        const result: Record<string, number> = {};
        let hasValid = false;
        for (const size of STANDARD_SIZES) {
          const val = Number(parsed[size]);
          if (!isNaN(val) && val >= 0) {
            result[size] = Math.floor(val);
            hasValid = true;
          } else {
            result[size] = 0;
          }
        }
        if (hasValid) return result;
      }
    } catch {
      // fall through
    }
  }
  return distributeStockAcrossSizes(fallbackTotal);
}

export function initializeDatabase(): void {
  const schemaPath = path.resolve(ROOT_DIR, 'supabase', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
  // Execute table creation first; indexes referencing migrated columns are created right after migrations
  const [tablesPart] = schemaSql.split('-- PERFORMANCE INDEXES');
  db.exec(tablesPart || schemaSql);

  // Safe migration: ensure inventory table has size_stock_json column
  const invCols = db.prepare(`PRAGMA table_info(inventory)`).all() as Array<{ name: string }>;
  const hasSizeStockCol = invCols.some((c) => c.name === 'size_stock_json');
  if (!hasSizeStockCol) {
    db.exec(`ALTER TABLE inventory ADD COLUMN size_stock_json TEXT NOT NULL DEFAULT '';`);
  }

  // Safe migration: ensure store_settings has tiktok_pixel_id, meta_pixel_id, coming_soon_mode
  const settingsCols = db.prepare(`PRAGMA table_info(store_settings)`).all() as Array<{ name: string }>;
  if (!settingsCols.some((c) => c.name === 'tiktok_pixel_id')) {
    db.exec(`ALTER TABLE store_settings ADD COLUMN tiktok_pixel_id TEXT NOT NULL DEFAULT 'DC4QQU3C77U0A5LSPG3G';`);
  }
  if (!settingsCols.some((c) => c.name === 'meta_pixel_id')) {
    db.exec(`ALTER TABLE store_settings ADD COLUMN meta_pixel_id TEXT NOT NULL DEFAULT '2635132979997484';`);
  }
  if (!settingsCols.some((c) => c.name === 'coming_soon_mode')) {
    db.exec(`ALTER TABLE store_settings ADD COLUMN coming_soon_mode INTEGER NOT NULL DEFAULT 0;`);
  }

  // Safe migration: ensure orders table has soft-delete & stock restoration tracking columns
  const orderCols = db.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>;
  if (!orderCols.some((c) => c.name === 'stock_restored')) {
    db.exec(`ALTER TABLE orders ADD COLUMN stock_restored INTEGER NOT NULL DEFAULT 0;`);
    db.exec(`UPDATE orders SET stock_restored = 1 WHERE status = 'Cancelled' AND stock_deducted = 0 AND stock_reserved = 0;`);
  }
  if (!orderCols.some((c) => c.name === 'deleted_at')) {
    db.exec(`ALTER TABLE orders ADD COLUMN deleted_at TEXT DEFAULT NULL;`);
  }
  if (!orderCols.some((c) => c.name === 'deleted_by')) {
    db.exec(`ALTER TABLE orders ADD COLUMN deleted_by TEXT DEFAULT NULL;`);
  }

  // Safe migration: ensure products table has sort_order column for display positioning
  const prodCols = db.prepare(`PRAGMA table_info(products)`).all() as Array<{ name: string }>;
  if (!prodCols.some((c) => c.name === 'sort_order')) {
    db.exec(`ALTER TABLE products ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;`);
  }
  const unsetSortRows = db
    .prepare(`SELECT id FROM products WHERE sort_order IS NULL OR sort_order <= 0 ORDER BY id ASC`)
    .all() as Array<{ id: number }>;
  if (unsetSortRows.length > 0) {
    const maxRow = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) as maxSort FROM products`).get() as {
      maxSort: number;
    };
    let nextPos = Number(maxRow?.maxSort || 0) + 1;
    const setPosStmt = db.prepare(`UPDATE products SET sort_order = ? WHERE id = ?`);
    for (const r of unsetSortRows) {
      setPosStmt.run(nextPos++, r.id);
    }
  }

  // Safe migration: ensure product_variants has stock and variant_sku columns
  const pvCols = db.prepare(`PRAGMA table_info(product_variants)`).all() as Array<{ name: string }>;
  if (!pvCols.some((c) => c.name === 'variant_sku')) {
    db.exec(`ALTER TABLE product_variants ADD COLUMN variant_sku TEXT NOT NULL DEFAULT '';`);
  }
  if (!pvCols.some((c) => c.name === 'stock')) {
    db.exec(`ALTER TABLE product_variants ADD COLUMN stock INTEGER NOT NULL DEFAULT 0;`);
  }

  // Safe migration: ensure order_items has variant_id and variant_sku columns
  const oiCols = db.prepare(`PRAGMA table_info(order_items)`).all() as Array<{ name: string }>;
  if (!oiCols.some((c) => c.name === 'variant_id')) {
    db.exec(`ALTER TABLE order_items ADD COLUMN variant_id INTEGER DEFAULT NULL;`);
  }
  if (!oiCols.some((c) => c.name === 'variant_sku')) {
    db.exec(`ALTER TABLE order_items ADD COLUMN variant_sku TEXT NOT NULL DEFAULT '';`);
  }

  // Safe migration: fix any epoch 1970-01-01 created_at values on products
  db.exec(
    `UPDATE products
     SET created_at = '2026-11-20T00:00:00.000Z'
     WHERE created_at IS NULL OR TRIM(created_at) = '' OR created_at LIKE '1970-01-01%';`
  );

  // Safe migration: update Sabz PNG image paths to WebP
  db.exec(
    `UPDATE product_images
     SET image_url = REPLACE(image_url, '.png', '.webp')
     WHERE image_url LIKE '/assets/products/sabz/%.png';`
  );

  // Safe migration: ensure product_reviews table has photo_url and status moderation columns
  const revCols = db.prepare(`PRAGMA table_info(product_reviews)`).all() as Array<{ name: string }>;
  if (!revCols.some((c) => c.name === 'photo_url')) {
    db.exec(`ALTER TABLE product_reviews ADD COLUMN photo_url TEXT DEFAULT NULL;`);
  }
  if (!revCols.some((c) => c.name === 'status')) {
    db.exec(`ALTER TABLE product_reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';`);
  }

  // Ensure secondary performance indexes exist on both new and migrated databases
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_products_sort_order ON products(sort_order ASC, id ASC);
    CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON product_images(product_id, is_primary DESC, sort_order ASC);
    CREATE INDEX IF NOT EXISTS idx_product_variants_product_id ON product_variants(product_id);
    CREATE INDEX IF NOT EXISTS idx_inventory_transactions_product_id ON inventory_transactions(product_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_inventory_transactions_order_id ON inventory_transactions(order_id);
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
    CREATE INDEX IF NOT EXISTS idx_orders_deleted_status_created ON orders(deleted_at, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone);
    CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_product_reviews_slug ON product_reviews(product_slug);
    CREATE INDEX IF NOT EXISTS idx_product_reviews_slug_status ON product_reviews(product_slug, status, created_at DESC);
  `);

  // Sync original logo and product images/videos to public/assets non-destructively
  const assetMap = syncOriginalAssetsToPublic(ROOT_DIR);

  // 1. Seed default Admin User if none exists
  const adminCount = db.prepare('SELECT COUNT(*) as count FROM admin_users').get() as { count: number };
  if (adminCount.count === 0) {
    const adminEmail = (process.env.ADMIN_DEFAULT_EMAIL || 'rangerosh.official@gmail.com').trim().toLowerCase();
    const adminPassword = process.env.ADMIN_DEFAULT_PASSWORD || 'RangeRosh@Admin2026';
    const passwordHash = bcrypt.hashSync(adminPassword, 10);

    db.prepare(
      `INSERT INTO admin_users (email, password_hash, name, role) VALUES (?, ?, ?, ?)`
    ).run(adminEmail, passwordHash, 'Rang e Rosh Administrator', 'super_admin');
  }

  // 2. Seed Store Settings if none exists
  const settingsCount = db.prepare('SELECT COUNT(*) as count FROM store_settings').get() as { count: number };
  if (settingsCount.count === 0) {
    db.prepare(
      `INSERT INTO store_settings (
        id, store_name, store_tagline, logo_url, contact_email, contact_phone,
        whatsapp_number, shipping_charges, free_shipping_threshold, low_stock_threshold,
        currency, announcement_text, hero_badge, hero_title, hero_subtitle,
        promo_banner_title, promo_banner_subtitle,
        instagram_url, youtube_url, tiktok_url, facebook_url, payment_methods_json
      ) VALUES (
        1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PKR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )`
    ).run(
      process.env.STORE_NAME || 'Rang e Rosh',
      process.env.STORE_TAGLINE || 'Ladies Stitched Suits — Pret Collection',
      '/assets/logo/rang-e-rosh-logo-v2.jpg',
      process.env.STORE_EMAIL || 'rangerosh.official@gmail.com',
      process.env.STORE_CONTACT_PHONE || '0313 0888048',
      process.env.STORE_SHIPPING_WHATSAPP || '0313 0888048',
      Number(process.env.DEFAULT_SHIPPING_CHARGE || 250),
      Number(process.env.FREE_SHIPPING_THRESHOLD || 10000),
      Number(process.env.DEFAULT_LOW_STOCK_THRESHOLD || 5),
      '',
      'RANG E ROSH  •  LUXURY PRET COLLECTION',
      'Artisanal Embroidery & Timeless Stitched Elegance',
      'Discover our signature 2-piece stitched ensembles, meticulously tailored with intricate threadwork, Premium Cambric Fabric, and effortless modern silhouettes.',
      'Crafted for Poise & Everyday Luxury',
      'Every Rang e Rosh ensemble features high-density precision tailoring, reinforced embroidery facings, and breathable Premium Cambric Fabric.',
      'https://www.instagram.com/rangerosh/',
      'https://www.youtube.com/@RangeRosh',
      'https://www.tiktok.com/@rangerosh',
      'https://www.facebook.com/RangeRosh/',
      JSON.stringify(['Cash on Delivery (COD)', 'Bank Transfer (Confirm via WhatsApp)'])
    );
  } else {
    // Ensure existing database uses the official Rang e Rosh Clothing logo and WhatsApp number
    db.prepare(
      `UPDATE store_settings
       SET logo_url = '/assets/logo/rang-e-rosh-logo-v2.jpg'
       WHERE logo_url = '/assets/logo/website-logo.jpg'
          OR logo_url = '/uploads/1794056903993-429854-rang-e-rosh-logo.jpg'
          OR logo_url = ''`
    ).run();
    db.prepare(
      `UPDATE store_settings
       SET whatsapp_number = '0313 0888048', contact_phone = '0313 0888048'
       WHERE whatsapp_number = '+923 200 300 552' OR contact_phone = '+923 200 300 552' OR whatsapp_number = ''`
    ).run();
  }

  // 3. Seed the 6 Initial Products if products table is empty
  const productCount = db.prepare('SELECT COUNT(*) as count FROM products').get() as { count: number };
  if (productCount.count === 0) {
    const insertProduct = db.prepare(`
      INSERT INTO products (
        slug, sku, name, collection_name, category, regular_price, discounted_price,
        overview, product_type_detail, color_name, fabric, fit,
        embroidered_details, suit_stitching, outfit_architecture, wash_care, color_disclaimer,
        video_url, is_featured, is_new_arrival, is_published
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const insertImage = db.prepare(`
      INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
      VALUES (?, ?, ?, ?, ?)
    `);

    const insertVariant = db.prepare(`
      INSERT INTO product_variants (product_id, size_label, color_label, sku_suffix, additional_price, is_available)
      VALUES (?, ?, ?, ?, 0, 1)
    `);

    const insertInventory = db.prepare(`
      INSERT INTO inventory (product_id, sku, available_stock, reserved_stock, sold_quantity, low_stock_threshold)
      VALUES (?, ?, ?, 0, 0, ?)
    `);

    const insertInvTx = db.prepare(`
      INSERT INTO inventory_transactions (
        product_id, order_id, change_type, quantity_delta,
        previous_available, new_available, previous_reserved, new_reserved, note, performed_by
      ) VALUES (?, NULL, 'initial_seed', ?, 0, ?, 0, 0, ?, 'System Seed')
    `);

    db.exec('BEGIN');
    try {
      for (const item of INITIAL_PRODUCTS) {
        const assets = assetMap.get(item.slug) || { images: [], videoUrl: null };
        const res = insertProduct.run(
          item.slug,
          item.sku,
          item.name,
          item.collection_name,
          item.category,
          item.regular_price,
          item.discounted_price,
          item.overview,
          item.product_type_detail,
          item.color_name,
          item.fabric,
          item.fit,
          item.embroidered_details,
          item.suit_stitching,
          item.outfit_architecture,
          item.wash_care,
          item.color_disclaimer,
          assets.videoUrl,
          item.is_featured,
          item.is_new_arrival
        );

        const productId = Number(res.lastInsertRowid);

        assets.images.forEach((imgUrl, idx) => {
          insertImage.run(
            productId,
            imgUrl,
            `${item.name} – ${item.collection_name} (${item.color_name}) View ${idx + 1}`,
            idx,
            idx === 0 ? 1 : 0
          );
        });

        for (const v of item.variants) {
          insertVariant.run(productId, v.size_label, v.color_label, v.sku_suffix);
        }

        insertInventory.run(productId, item.sku, item.initial_stock, item.low_stock_threshold);
        insertInvTx.run(
          productId,
          item.initial_stock,
          item.initial_stock,
          `Initial inventory import for ${item.name} (${item.sku})`
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // 4. Ensure every product has the 4 standard sizes (Small, Medium, Large, Extra Large), relational colour, synced variant stock/is_available, and descriptive alt_text
  const allProducts = db.prepare('SELECT id, slug, sku, name, color_name FROM products').all() as Array<{
    id: number;
    slug: string;
    sku: string;
    name: string;
    color_name: string;
  }>;

  const CANONICAL_NAME_BY_SLUG: Record<string, string> = {
    anna: 'Anna Black',
    hazel: 'Hazel Red',
    olivia: 'Olivia Green',
    orchid: 'Orchid Purple',
    sabz: 'Sabz Emerald',
    zayna: 'Zayna Mustard',
    arabic: 'Arabic Midnight Navy',
    ciel: 'Ciel Midnight Navy',
    'green-glaze': 'Green Glaze Olive',
  };
  const GALLERY_VIEW_LABELS = [
    'front view',
    'embroidery detail view',
    'full outfit view',
    'sleeve and cuff detail',
    'back silhouette view',
    'neckline threadwork closeup',
    'daman border detail',
    'trouser hem detail',
    'studio lookbook view',
    'side drape view',
    'fabric texture closeup',
  ];

  for (const prod of allProducts) {
    const invRow = db
      .prepare('SELECT available_stock, size_stock_json FROM inventory WHERE product_id = ?')
      .get(prod.id) as { available_stock: number; size_stock_json: string } | undefined;

    let sizeStock: Record<string, number> = distributeStockAcrossSizes(0);
    if (invRow) {
      sizeStock = parseSizeStock(invRow.size_stock_json, invRow.available_stock);
      const totalFromSizes = Object.values(sizeStock).reduce((sum, n) => sum + n, 0);
      const nextJson = JSON.stringify(sizeStock);
      if (invRow.size_stock_json !== nextJson || invRow.available_stock !== totalFromSizes) {
        db.prepare(
          `UPDATE inventory SET available_stock = ?, size_stock_json = ? WHERE product_id = ?`
        ).run(totalFromSizes, nextJson, prod.id);
      }
    }

    // Ensure relational product_colors entry (single color, never comma-split)
    const existingColorCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM product_colors WHERE product_id = ?')
        .get(prod.id) as { c: number }
    ).c;
    if (existingColorCount === 0 && prod.color_name) {
      db.prepare(
        `INSERT OR IGNORE INTO product_colors (product_id, color_label, sort_order) VALUES (?, ?, 0)`
      ).run(prod.id, prod.color_name.trim());
    }

    const existingVariants = db
      .prepare('SELECT id, size_label FROM product_variants WHERE product_id = ?')
      .all(prod.id) as Array<{ id: number; size_label: string }>;

    const hasAllStandardSizes = STANDARD_SIZES.every((sz) =>
      existingVariants.some((v) => v.size_label === sz)
    );

    if (!hasAllStandardSizes) {
      db.prepare('DELETE FROM product_variants WHERE product_id = ?').run(prod.id);
      const insertVar = db.prepare(
        `INSERT INTO product_variants (product_id, size_label, color_label, sku_suffix, variant_sku, stock, additional_price, is_available)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      );
      for (const sz of STANDARD_SIZES) {
        const suffix =
          sz === 'Small'
            ? 'S'
            : sz === 'Medium'
              ? 'M'
              : sz === 'Large'
                ? 'L'
                : 'XL';
        const qty = Number(sizeStock[sz] ?? 0);
        insertVar.run(
          prod.id,
          sz,
          prod.color_name || '',
          suffix,
          `${prod.sku}-${suffix}`,
          qty,
          qty > 0 ? 1 : 0
        );
      }
    } else {
      const updateVar = db.prepare(
        `UPDATE product_variants
         SET variant_sku = ?, stock = ?, is_available = ?
         WHERE product_id = ? AND size_label = ?`
      );
      for (const sz of STANDARD_SIZES) {
        const suffix =
          sz === 'Small'
            ? 'S'
            : sz === 'Medium'
              ? 'M'
              : sz === 'Large'
                ? 'L'
                : 'XL';
        const qty = Number(sizeStock[sz] ?? 0);
        updateVar.run(`${prod.sku}-${suffix}`, qty, qty > 0 ? 1 : 0, prod.id, sz);
      }
    }

    // Normalize image alt_text to canonical storefront format
    const canonicalName = CANONICAL_NAME_BY_SLUG[String(prod.slug || '').toLowerCase()] || prod.name;
    const prodImgs = db
      .prepare('SELECT id, alt_text FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC, id ASC')
      .all(prod.id) as Array<{ id: number; alt_text: string }>;
    const updAlt = db.prepare('UPDATE product_images SET alt_text = ? WHERE id = ?');
    prodImgs.forEach((img, idx) => {
      const viewLabel = GALLERY_VIEW_LABELS[idx] || `view ${idx + 1}`;
      const expectedAlt = `${canonicalName} 2-piece suit — ${viewLabel}`;
      if (img.alt_text !== expectedAlt) {
        updAlt.run(expectedAlt, img.id);
      }
    });
  }
}

export function computeStockStatus(available: number, threshold: number): 'In Stock' | 'Low Stock' | 'Out of Stock' {
  if (available <= 0) return 'Out of Stock';
  if (available <= threshold) return 'Low Stock';
  return 'In Stock';
}
