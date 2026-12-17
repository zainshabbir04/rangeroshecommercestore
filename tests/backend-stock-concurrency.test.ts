/**
 * Automated Backend Test Suite for Rang e Rosh (rangerosh.com)
 *
 * Tests all 9 backend fixes + atomic stock concurrency against a real SQLite engine
 * wrapped with the Cloudflare D1 prepared-statement & transactional batch interface.
 *
 * Run with: npx tsx tests/backend-stock-concurrency.test.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ADMIN_RATE_LIMIT_MAX_ATTEMPTS,
  MIN_ADMIN_PASSWORD_LENGTH,
  D1DatabaseLike,
  D1PreparedStatementLike,
  adjustProductStockInD1,
  buildAdminSessionCookie,
  checkAdminRateLimit,
  clearAdminRateLimit,
  ensureNormalizedD1Schema,
  extractAdminSessionCookie,
  loadAllProductsFromD1,
  migrateLegacyProductsToNormalizedD1,
  placeOrderAtomicallyInD1,
  recordAdminAuthFailure,
  resetSchemaCacheForTests,
  softDeleteOrderInD1,
  toPublicProduct,
  updateOrderStatusInD1,
} from '../worker/db';

// ============================================================================
// REAL SQLITE -> CLOUDFLARE D1 ADAPTER (with transactional batch() & async tick)
// ============================================================================

class SqliteD1Statement implements D1PreparedStatementLike {
  private sqlite: DatabaseSync;
  public readonly sql: string;
  public readonly params: any[];

  constructor(sqlite: DatabaseSync, sql: string, params: any[] = []) {
    this.sqlite = sqlite;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: any[]): D1PreparedStatementLike {
    return new SqliteD1Statement(this.sqlite, this.sql, values);
  }

  async all<T = any>(): Promise<{ results?: T[] }> {
    await Promise.resolve();
    const stmt = this.sqlite.prepare(this.sql);
    const rows = stmt.all(...this.params) as T[];
    return { results: rows };
  }

  async first<T = any>(): Promise<T | null> {
    await Promise.resolve();
    const stmt = this.sqlite.prepare(this.sql);
    const row = stmt.get(...this.params) as T | undefined;
    return row ?? null;
  }

  async run(): Promise<{ meta?: { last_row_id?: number; changes?: number } }> {
    await Promise.resolve();
    const stmt = this.sqlite.prepare(this.sql);
    const res = stmt.run(...this.params);
    return {
      meta: {
        last_row_id: Number(res.lastInsertRowid ?? 0),
        changes: Number(res.changes ?? 0),
      },
    };
  }
}

class SqliteD1Database implements D1DatabaseLike {
  public readonly sqlite: DatabaseSync;

  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
  }

  prepare(sql: string): D1PreparedStatementLike {
    return new SqliteD1Statement(this.sqlite, sql);
  }

  async batch(statements: D1PreparedStatementLike[]): Promise<any[]> {
    // Yield once so concurrent Promise.all callers interleave realistically
    await Promise.resolve();
    const results: any[] = [];
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      for (const raw of statements) {
        const s = raw as SqliteD1Statement;
        const trimmed = s.sql.trim().toUpperCase();
        const stmt = this.sqlite.prepare(s.sql);
        if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA')) {
          results.push({ results: stmt.all(...s.params) });
        } else {
          const info = stmt.run(...s.params);
          results.push({
            meta: {
              last_row_id: Number(info.lastInsertRowid ?? 0),
              changes: Number(info.changes ?? 0),
            },
          });
        }
      }
      this.sqlite.exec('COMMIT');
      return results;
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // already rolled back
      }
      throw err;
    }
  }
}

// ============================================================================
// LEGACY PRODUCTION SNAPSHOT FIXTURE (mirrors exact pre-migration D1 bugs)
// ============================================================================

function buildLegacySnapshotProducts() {
  const makeLegacyVariants = (color: string) => [
    { id: 1, size_label: 'Small', color_label: color, sku_suffix: 'S', additional_price: 0, is_available: 1 },
    { id: 2, size_label: 'Medium', color_label: color, sku_suffix: 'M', additional_price: 0, is_available: 1 },
    { id: 3, size_label: 'Large', color_label: color, sku_suffix: 'L', additional_price: 0, is_available: 1 },
    { id: 4, size_label: 'Extra Large', color_label: color, sku_suffix: 'XL', additional_price: 0, is_available: 1 },
  ];

  const makeLegacyImages = (slug: string, count: number, ext = 'jpg') =>
    Array.from({ length: count }, (_, idx) => ({
      id: idx + 1,
      image_url: `/assets/products/${slug}/${idx + 1}.${ext}`,
      alt_text: `${slug.toUpperCase()} – Pret Collection View ${idx + 1}`,
      sort_order: idx,
      is_primary: idx === 0 ? 1 : 0,
    }));

  return [
    {
      id: 1,
      slug: 'anna',
      sku: 'RER-PRET-ANNA-01',
      name: 'Anna Black',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Jet Black with Multi-Color Floral Embroidery',
      colors: ['Jet Black with Multi-Color Floral Embroidery'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('anna', 8),
      variants: makeLegacyVariants('Jet Black with Multi-Color Floral Embroidery'),
      // Conflicting stale top-level stock vs authoritative inventory.size_stock!
      available_stock: 12,
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      inventory: {
        available_stock: 9,
        reserved_stock: 0,
        sold_quantity: 3,
        low_stock_threshold: 5,
        size_stock: { Small: 2, Medium: 4, Large: 3, 'Extra Large': 0 },
      },
      created_at: '1970-01-01 00:00:00',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 2,
      slug: 'hazel',
      sku: 'RER-PRET-HAZEL-02',
      name: 'Hazel Red',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Deep Cranberry Red with Antique Gold Embroidery',
      colors: ['Deep Cranberry Red with Antique Gold Embroidery'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('hazel', 8),
      variants: makeLegacyVariants('Deep Cranberry Red with Antique Gold Embroidery'),
      available_stock: 12,
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      inventory: {
        available_stock: 11,
        reserved_stock: 0,
        sold_quantity: 1,
        low_stock_threshold: 5,
        size_stock: { Small: 3, Medium: 2, Large: 3, 'Extra Large': 3 },
      },
      created_at: '1970-01-01 00:00:00',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 3,
      slug: 'olivia',
      sku: 'RER-PRET-OLIVIA-03',
      name: 'Olivia Green',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Muted Olive / Khaki Green with Ivory Embroidery',
      colors: ['Muted Olive / Khaki Green with Ivory Embroidery'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('olivia', 7),
      variants: makeLegacyVariants('Muted Olive / Khaki Green with Ivory Embroidery'),
      available_stock: 0,
      size_stock: { Small: 0, Medium: 0, Large: 0, 'Extra Large': 0 },
      inventory: {
        available_stock: 0,
        reserved_stock: 0,
        sold_quantity: 5,
        low_stock_threshold: 5,
        size_stock: { Small: 0, Medium: 0, Large: 0, 'Extra Large': 0 },
      },
      created_at: '1970-01-01 00:00:00',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 4,
      slug: 'orchid',
      sku: 'RER-PRET-ORCHID-04',
      name: 'Orchid Purple',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Deep Plum / Royal Purple with Peach, Lavender & Ochre Embroidery',
      // Legacy comma-split bug: 2 fake colors!
      colors: ['Deep Plum / Royal Purple with Peach', 'Lavender & Ochre Embroidery'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('orchid', 8),
      variants: makeLegacyVariants('Deep Plum / Royal Purple with Peach, Lavender & Ochre Embroidery'),
      inventory: {
        available_stock: 9,
        reserved_stock: 0,
        sold_quantity: 3,
        low_stock_threshold: 5,
        size_stock: { Small: 3, Medium: 2, Large: 2, 'Extra Large': 2 },
      },
      created_at: '1970-01-01 00:00:00',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 5,
      slug: 'sabz',
      sku: 'RER-PRET-SABZ-05',
      name: 'Sabz Emerald',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Deep Emerald Green with Antique Gold Tilla',
      colors: ['Deep Emerald Green with Antique Gold Tilla'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      // Legacy PNG paths on Sabz!
      images: makeLegacyImages('sabz', 11, 'png'),
      variants: makeLegacyVariants('Deep Emerald Green with Antique Gold Tilla'),
      available_stock: 11,
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 2 },
      inventory: {
        available_stock: 9,
        reserved_stock: 0,
        sold_quantity: 2,
        low_stock_threshold: 5,
        size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 0 },
      },
      created_at: '1970-01-01 00:00:00',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 6,
      slug: 'zayna',
      sku: 'RER-PRET-ZAYNA-06',
      name: 'Zayna Mustard',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Warm Mustard Gold with Ivory Embroidery',
      colors: ['Warm Mustard Gold with Ivory Embroidery'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('zayna', 7),
      variants: makeLegacyVariants('Warm Mustard Gold with Ivory Embroidery'),
      inventory: {
        available_stock: 0,
        reserved_stock: 0,
        sold_quantity: 6,
        low_stock_threshold: 5,
        size_stock: { Small: 0, Medium: 0, Large: 0, 'Extra Large': 0 },
      },
      created_at: '1970-01-01 00:00:00',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 7,
      slug: 'arabic',
      sku: 'RER-PRET-ARABIC-07',
      name: 'Arabic Midnight Navy',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Midnight Navy with Geometric Threadwork',
      colors: ['Midnight Navy with Geometric Threadwork'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('arabic', 6),
      variants: makeLegacyVariants('Midnight Navy with Geometric Threadwork'),
      inventory: {
        available_stock: 12,
        reserved_stock: 0,
        sold_quantity: 0,
        low_stock_threshold: 5,
        size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      },
      created_at: '2026-12-16T18:00:00.000Z',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 8,
      slug: 'ciel',
      sku: 'RER-PRET-CIEL-08',
      name: 'Ciel Midnight Navy',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Midnight Navy with Ivory Vine Embroidery',
      colors: ['Midnight Navy with Ivory Vine Embroidery'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('ciel', 6),
      variants: makeLegacyVariants('Midnight Navy with Ivory Vine Embroidery'),
      inventory: {
        available_stock: 12,
        reserved_stock: 0,
        sold_quantity: 0,
        low_stock_threshold: 5,
        size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      },
      created_at: '2026-12-16T18:00:00.000Z',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
    {
      id: 9,
      slug: 'green-glaze',
      sku: 'RER-PRET-GREEN-GLAZE-09',
      name: 'Green Glaze Olive',
      regular_price: 4999,
      discounted_price: 3499,
      effective_price: 3499,
      color_name: 'Olive Green with Pastel Floral Embroidery',
      colors: ['Olive Green with Pastel Floral Embroidery'],
      fabric: 'Premium Cambric Fabric',
      fit: 'Relaxed / Straight Fit',
      images: makeLegacyImages('green-glaze', 6),
      variants: makeLegacyVariants('Olive Green with Pastel Floral Embroidery'),
      inventory: {
        available_stock: 12,
        reserved_stock: 0,
        sold_quantity: 0,
        low_stock_threshold: 5,
        size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      },
      created_at: '2026-12-16T18:00:00.000Z',
      updated_at: '2026-12-17T00:00:00.000Z',
    },
  ];
}

const dummyWhatsAppBuilder = (order: any) => ({
  whatsapp_message: `Order #${order.order_number}`,
  store_whatsapp_message: `Order #${order.order_number}`,
  whatsapp_url: `https://wa.me/923130888048?text=Order`,
});

const orderSettings = {
  shipping_charges: 250,
  free_shipping_threshold: 10000,
  store_name: 'Rang e Rosh',
};

async function createSeededTestDb(): Promise<SqliteD1Database> {
  resetSchemaCacheForTests();
  const db = new SqliteD1Database();
  await ensureNormalizedD1Schema(db);
  const legacy = buildLegacySnapshotProducts();
  await db
    .prepare(`INSERT INTO app_state (key, value) VALUES ('products', ?)`)
    .bind(JSON.stringify(legacy))
    .run();
  await migrateLegacyProductsToNormalizedD1(db, legacy);
  return db;
}

// ============================================================================
// TEST RUNNER
// ============================================================================

async function runTests() {
  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  PASS  ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  FAIL  ${name}`);
      console.error(`        ${err?.stack || err}`);
      failed++;
    }
  }

  console.log('\n=== Rang e Rosh Backend & Concurrency Test Suite ===\n');

  // --------------------------------------------------------------------------
  // ITEM 1: Single Stock Source & Confirmed Migration
  // --------------------------------------------------------------------------
  await test('[Item 1] Single stock source migrated with confirmed values & no duplicate top-level stock', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);
    assert.equal(products.length, 9);

    // Legacy app_state 'products' blob removed
    const legacyRow = await db
      .prepare(`SELECT value FROM app_state WHERE key = 'products'`)
      .first();
    assert.equal(legacyRow, null, 'Legacy app_state.products key should be removed after migration');

    const bySlug = new Map(products.map((p) => [p.slug, p]));
    assert.deepEqual(bySlug.get('anna').inventory.size_stock, {
      Small: 2,
      Medium: 4,
      Large: 3,
      'Extra Large': 0,
    });
    assert.equal(bySlug.get('anna').inventory.available_stock, 9);

    assert.deepEqual(bySlug.get('hazel').inventory.size_stock, {
      Small: 3,
      Medium: 2,
      Large: 3,
      'Extra Large': 3,
    });
    assert.equal(bySlug.get('hazel').inventory.available_stock, 11);

    assert.deepEqual(bySlug.get('sabz').inventory.size_stock, {
      Small: 3,
      Medium: 3,
      Large: 3,
      'Extra Large': 0,
    });
    assert.equal(bySlug.get('sabz').inventory.available_stock, 9);

    assert.equal(bySlug.get('olivia').inventory.available_stock, 0);
    assert.equal(bySlug.get('zayna').inventory.available_stock, 0);

    // Verify no conflicting top-level stock fields on either admin or public objects
    for (const p of products) {
      assert.equal('available_stock' in p, false, `${p.slug} must not have top-level available_stock`);
      assert.equal('size_stock' in p, false, `${p.slug} must not have top-level size_stock`);
    }
  });

  // --------------------------------------------------------------------------
  // ITEM 2: Orchid Single Colour (Relational Table, Never Comma-Split)
  // --------------------------------------------------------------------------
  await test('[Item 2] Orchid stores exactly 1 colour in product_colors (never comma-split)', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);
    const orchid = products.find((p) => p.slug === 'orchid')!;
    assert.equal(orchid.colors.length, 1);
    assert.equal(
      orchid.colors[0],
      'Deep Plum / Royal Purple with Peach, Lavender & Ochre Embroidery'
    );
    const rows = await db
      .prepare('SELECT color_label FROM product_colors WHERE product_id = ?')
      .bind(orchid.id)
      .all();
    assert.equal(rows.results?.length, 1);
  });

  // --------------------------------------------------------------------------
  // ITEM 3: Derived variants[].is_available
  // --------------------------------------------------------------------------
  await test('[Item 3] variants[].is_available is derived from real stock (0 when stock === 0)', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);
    const bySlug = new Map(products.map((p) => [p.slug, p]));

    for (const soldOutSlug of ['olivia', 'zayna']) {
      const p = bySlug.get(soldOutSlug)!;
      for (const v of p.variants) {
        assert.equal(v.is_available, 0, `${soldOutSlug} ${v.size_label} must have is_available=0`);
        assert.equal(v.stock_status, 'sold_out');
      }
    }

    const annaXL = bySlug.get('anna')!.variants.find((v: any) => v.size_label === 'Extra Large');
    const annaS = bySlug.get('anna')!.variants.find((v: any) => v.size_label === 'Small');
    assert.equal(annaXL.is_available, 0);
    assert.equal(annaS.is_available, 1);

    const sabzXL = bySlug.get('sabz')!.variants.find((v: any) => v.size_label === 'Extra Large');
    const sabzM = bySlug.get('sabz')!.variants.find((v: any) => v.size_label === 'Medium');
    assert.equal(sabzXL.is_available, 0);
    assert.equal(sabzM.is_available, 1);
  });

  // --------------------------------------------------------------------------
  // ITEM 4: Public API Redacts Internal Business Numbers
  // --------------------------------------------------------------------------
  await test('[Item 4] Public product DTO hides available_stock, reserved_stock, sold_quantity, and exact per-size counts', async () => {
    const db = await createSeededTestDb();
    const adminProducts = await loadAllProductsFromD1(db);
    const publicProducts = adminProducts.map(toPublicProduct);

    const forbiddenInvKeys = [
      'available_stock',
      'reserved_stock',
      'sold_quantity',
      'size_stock',
      'low_stock_threshold',
    ];
    const allowedStatuses = new Set(['in_stock', 'low_stock', 'sold_out']);

    for (const pub of publicProducts) {
      assert.equal('available_stock' in pub, false);
      assert.equal('size_stock' in pub, false);
      assert.equal(allowedStatuses.has(pub.inventory.stock_status), true);

      for (const key of forbiddenInvKeys) {
        assert.equal(key in pub.inventory, false, `Public inventory must not leak ${key}`);
      }
      assert.ok(pub.inventory.size_status, 'Public inventory must include size_status');
      for (const status of Object.values(pub.inventory.size_status)) {
        assert.equal(allowedStatuses.has(String(status)), true);
      }

      for (const v of pub.variants) {
        assert.equal('stock' in v, false, 'Public variant must not leak exact stock');
        assert.equal('reserved_stock' in v, false);
        assert.equal('sold_quantity' in v, false);
        assert.equal(allowedStatuses.has(v.stock_status), true);
        assert.equal(v.is_available, v.stock_status === 'sold_out' ? 0 : 1);
      }
    }
  });

  // --------------------------------------------------------------------------
  // ITEM 5: Globally Unique Variant & Image IDs + Order Item Variant Linkage
  // --------------------------------------------------------------------------
  await test('[Item 5] Variant IDs and Image IDs are globally unique across all 9 products', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);

    const variantIds = new Set<number>();
    const variantSkus = new Set<string>();
    const imageIds = new Set<number>();
    let totalVariants = 0;
    let totalImages = 0;

    for (const p of products) {
      for (const v of p.variants) {
        totalVariants++;
        assert.equal(variantIds.has(v.id), false, `Duplicate variant id ${v.id}`);
        assert.equal(variantSkus.has(v.variant_sku), false, `Duplicate variant_sku ${v.variant_sku}`);
        variantIds.add(v.id);
        variantSkus.add(v.variant_sku);
      }
      for (const img of p.images) {
        totalImages++;
        assert.equal(imageIds.has(img.id), false, `Duplicate image id ${img.id}`);
        imageIds.add(img.id);
      }
    }

    assert.equal(totalVariants, 36, '9 products x 4 sizes = 36 unique variants');
    assert.equal(variantIds.size, 36);
    assert.equal(totalImages, 67, 'Expected 67 unique images across 9 products');
    assert.equal(imageIds.size, 67);
  });

  // --------------------------------------------------------------------------
  // ITEM 6: Created Dates Fixed (No 1970-01-01) & NOT NULL Default
  // --------------------------------------------------------------------------
  await test('[Item 6] Products 1-6 have real created_at dates (never 1970-01-01)', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);
    for (const p of products) {
      assert.ok(p.created_at, `${p.slug} created_at must be non-empty`);
      assert.equal(
        String(p.created_at).startsWith('1970-01-01'),
        false,
        `${p.slug} must not have epoch created_at`
      );
      assert.ok(Date.parse(p.created_at) >= Date.UTC(2025, 0, 1));
    }
  });

  // --------------------------------------------------------------------------
  // ITEM 7: Descriptive Alt Text Stored in DB
  // --------------------------------------------------------------------------
  await test('[Item 7] DB product_images.alt_text matches canonical site format ("Hazel Red 2-piece suit — front view")', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);
    const hazel = products.find((p) => p.slug === 'hazel')!;
    assert.equal(hazel.images[0].alt_text, 'Hazel Red 2-piece suit — front view');
    assert.equal(hazel.images[1].alt_text, 'Hazel Red 2-piece suit — embroidery detail view');
    const orchid = products.find((p) => p.slug === 'orchid')!;
    assert.equal(orchid.images[0].alt_text, 'Orchid Purple 2-piece suit — front view');
  });

  // --------------------------------------------------------------------------
  // ITEM 8: Admin Security (Min 10-char password, 5-attempt lockout, Cookie flags)
  // --------------------------------------------------------------------------
  await test('[Item 8] Admin security: min password length 10, 5-try IP lockout, HttpOnly/Secure/SameSite cookie', async () => {
    assert.equal(MIN_ADMIN_PASSWORD_LENGTH, 10);
    assert.equal(ADMIN_RATE_LIMIT_MAX_ATTEMPTS, 5);

    const db = await createSeededTestDb();
    const testIp = '203.0.113.42';
    const baseTime = 1_800_000_000_000;

    // 4 failed attempts still allowed
    for (let i = 1; i <= 4; i++) {
      const checkBefore = await checkAdminRateLimit(db, testIp, 'login', baseTime + i * 1000);
      assert.equal(checkBefore.allowed, true);
      const rec = await recordAdminAuthFailure(db, testIp, 'login', baseTime + i * 1000);
      assert.equal(rec.locked, false);
      assert.equal(rec.attempts, i);
    }

    // 5th failed attempt locks out the IP for 15 minutes
    const fifth = await recordAdminAuthFailure(db, testIp, 'login', baseTime + 5000);
    assert.equal(fifth.locked, true);
    assert.equal(fifth.attempts, 5);

    const blocked = await checkAdminRateLimit(db, testIp, 'login', baseTime + 10_000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds > 800);

    // Change-password has its own independent counter & lockout
    const cpCheck = await checkAdminRateLimit(db, testIp, 'change_password', baseTime + 10_000);
    assert.equal(cpCheck.allowed, true);

    // Clearing lockout restores access
    await clearAdminRateLimit(db, testIp, 'login');
    const afterClear = await checkAdminRateLimit(db, testIp, 'login', baseTime + 11_000);
    assert.equal(afterClear.allowed, true);

    // Cookie flags verification
    const setCookie = buildAdminSessionCookie('header.payload.sig', true);
    assert.ok(setCookie.includes('rer_admin_session='), 'Cookie name present');
    assert.ok(setCookie.includes('HttpOnly'), 'HttpOnly flag present');
    assert.ok(setCookie.includes('Secure'), 'Secure flag present');
    assert.ok(setCookie.includes('SameSite=Lax'), 'SameSite=Lax flag present');
    assert.equal(extractAdminSessionCookie(setCookie), 'header.payload.sig');
  });

  // --------------------------------------------------------------------------
  // ITEM 9: Sabz Images Converted to .webp on Disk + DB + Cache Headers Configured
  // --------------------------------------------------------------------------
  await test('[Item 9] Sabz images are .webp in DB & on disk (0 legacy .png), and public/_headers sets immutable cache', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);
    const sabz = products.find((p) => p.slug === 'sabz')!;
    assert.equal(sabz.images.length, 11);
    for (const img of sabz.images) {
      assert.ok(img.image_url.endsWith('.webp'), `Expected .webp in DB, got ${img.image_url}`);
    }

    const sabzDir = path.resolve(process.cwd(), 'public', 'assets', 'products', 'sabz');
    const diskFiles = fs.readdirSync(sabzDir);
    const pngFiles = diskFiles.filter((f) => f.toLowerCase().endsWith('.png'));
    const webpFiles = diskFiles.filter((f) => f.toLowerCase().endsWith('.webp'));
    assert.equal(pngFiles.length, 0, 'No legacy Sabz .png files should remain');
    assert.equal(webpFiles.length, 11, 'All 11 Sabz .webp files must exist on disk');

    const headersFile = fs.readFileSync(path.resolve(process.cwd(), 'public', '_headers'), 'utf8');
    assert.ok(headersFile.includes('/assets/products/*'));
    assert.ok(headersFile.includes('max-age=31536000'));
    assert.ok(headersFile.includes('immutable'));
  });

  // --------------------------------------------------------------------------
  // REQUIRED TEST A: Placing an order reduces the right size's stock ONCE
  // --------------------------------------------------------------------------
  await test('[REQUIRED TEST A] Placing an order reduces ONLY the ordered size stock once & stores product_id + variant_id + variant_sku', async () => {
    const db = await createSeededTestDb();
    const beforeProducts = await loadAllProductsFromD1(db);
    const hazelBefore = beforeProducts.find((p) => p.slug === 'hazel')!;
    const hazelMedium = hazelBefore.variants.find((v: any) => v.size_label === 'Medium')!;
    assert.equal(hazelMedium.stock, 2);
    assert.equal(hazelBefore.inventory.size_stock.Small, 3);
    assert.equal(hazelBefore.inventory.size_stock.Large, 3);
    assert.equal(hazelBefore.inventory.size_stock['Extra Large'], 3);

    const res = await placeOrderAtomicallyInD1(
      db,
      {
        customer_name: 'Ayesha Test',
        customer_phone: '03001234567',
        shipping_address: 'House 12, Gulberg III',
        city: 'Lahore',
        items: [
          {
            product_id: hazelBefore.id,
            variant_id: hazelMedium.id,
            selected_size: 'Medium',
            quantity: 1,
          },
        ],
      },
      orderSettings,
      dummyWhatsAppBuilder
    );

    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.ok(res.order.id > 0);
    assert.equal(res.order.stock_deducted, true);

    // Check order_items stores product_id + globally unique variant_id + variant_sku
    const oiRow = await db
      .prepare('SELECT product_id, variant_id, variant_sku, selected_size, quantity FROM order_items WHERE order_id = ?')
      .bind(res.order.id)
      .first<any>();
    assert.equal(oiRow.product_id, hazelBefore.id);
    assert.equal(oiRow.variant_id, hazelMedium.id);
    assert.equal(oiRow.variant_sku, 'RER-PRET-HAZEL-02-M');
    assert.equal(oiRow.quantity, 1);

    // Verify ONLY Medium dropped 2 -> 1; S/L/XL untouched
    const afterPlace = (await loadAllProductsFromD1(db)).find((p) => p.slug === 'hazel')!;
    assert.deepEqual(afterPlace.inventory.size_stock, {
      Small: 3,
      Medium: 1,
      Large: 3,
      'Extra Large': 3,
    });
    assert.equal(afterPlace.inventory.available_stock, 10);

    // Confirming the order later MUST NOT double-deduct stock!
    const confirmRes = await updateOrderStatusInD1(db, res.order, 'Confirmed', 'Admin');
    assert.equal(confirmRes.ok, true);
    const afterConfirm = (await loadAllProductsFromD1(db)).find((p) => p.slug === 'hazel')!;
    assert.equal(
      afterConfirm.inventory.size_stock.Medium,
      1,
      'Confirming an already-deducted order must NOT deduct stock a second time'
    );

    // Soft-deleting unshipped order restores Medium back to 2 once
    const delRes = await softDeleteOrderInD1(db, { ...res.order, status: 'Confirmed' }, 'Admin');
    assert.equal(delRes.stock_action, 'restored_available');
    const afterDelete = (await loadAllProductsFromD1(db)).find((p) => p.slug === 'hazel')!;
    assert.equal(afterDelete.inventory.size_stock.Medium, 2);
  });

  // --------------------------------------------------------------------------
  // REQUIRED TEST B: Ordering a sold-out size is rejected by the server
  // --------------------------------------------------------------------------
  await test('[REQUIRED TEST B] Ordering a sold-out size (Anna XL, Sabz XL, Olivia S) is rejected by server with 0 orders created', async () => {
    const db = await createSeededTestDb();
    const products = await loadAllProductsFromD1(db);
    const anna = products.find((p) => p.slug === 'anna')!;
    const sabz = products.find((p) => p.slug === 'sabz')!;
    const olivia = products.find((p) => p.slug === 'olivia')!;

    const soldOutAttempts = [
      { prod: anna, size: 'Extra Large' },
      { prod: sabz, size: 'Extra Large' },
      { prod: olivia, size: 'Small' },
    ];

    for (const { prod, size } of soldOutAttempts) {
      const res = await placeOrderAtomicallyInD1(
        db,
        {
          customer_name: 'SoldOut Buyer',
          customer_phone: '03009876543',
          shipping_address: 'DHA Phase 6',
          city: 'Karachi',
          items: [{ product_id: prod.id, selected_size: size, quantity: 1 }],
        },
        orderSettings,
        dummyWhatsAppBuilder
      );
      assert.equal(res.ok, false, `Ordering ${prod.slug} (${size}) must be rejected`);
      if (!res.ok) {
        assert.equal(res.status, 400);
        assert.match(res.error, /sold out|out of stock/i);
      }
    }

    const orderCount = await db
      .prepare('SELECT COUNT(*) as c FROM orders')
      .first<{ c: number }>();
    assert.equal(orderCount?.c, 0, 'Zero orders should be written for sold-out attempts');
  });

  // --------------------------------------------------------------------------
  // REQUIRED TEST C: Two simultaneous orders for the LAST item -> ONLY ONE succeeds
  // --------------------------------------------------------------------------
  await test('[REQUIRED TEST C] Two simultaneous orders for the last 1 item -> ONLY ONE succeeds, stock ends at 0 (never negative)', async () => {
    const db = await createSeededTestDb();
    const initialProducts = await loadAllProductsFromD1(db);
    const hazel = initialProducts.find((p) => p.slug === 'hazel')!;

    // Set Hazel Medium to exactly 1 remaining unit
    const adj = await adjustProductStockInD1(
      db,
      hazel.id,
      { mode: 'set', size: 'Medium', quantity: 1, note: 'Concurrency test: last unit' },
      'Test'
    );
    assert.equal(adj.ok, true);
    const hazelMedium = (await loadAllProductsFromD1(db))
      .find((p) => p.slug === 'hazel')!
      .variants.find((v: any) => v.size_label === 'Medium')!;
    assert.equal(hazelMedium.stock, 1);

    // Fire TWO simultaneous orders for the last 1 unit of Hazel Medium
    const [orderA, orderB] = await Promise.all([
      placeOrderAtomicallyInD1(
        db,
        {
          customer_name: 'Customer Alpha',
          customer_phone: '03011111111',
          shipping_address: 'Street 1, F-7',
          city: 'Islamabad',
          items: [
            {
              product_id: hazel.id,
              variant_id: hazelMedium.id,
              selected_size: 'Medium',
              quantity: 1,
            },
          ],
        },
        orderSettings,
        dummyWhatsAppBuilder
      ),
      placeOrderAtomicallyInD1(
        db,
        {
          customer_name: 'Customer Beta',
          customer_phone: '03022222222',
          shipping_address: 'Street 2, F-8',
          city: 'Islamabad',
          items: [
            {
              product_id: hazel.id,
              variant_id: hazelMedium.id,
              selected_size: 'Medium',
              quantity: 1,
            },
          ],
        },
        orderSettings,
        dummyWhatsAppBuilder
      ),
    ]);

    const successes = [orderA, orderB].filter((r) => r.ok);
    const failures = [orderA, orderB].filter((r) => !r.ok);

    assert.equal(successes.length, 1, 'Exactly ONE simultaneous order must succeed for the last item');
    assert.equal(failures.length, 1, 'Exactly ONE simultaneous order must be rejected');

    const failedRes = failures[0] as { ok: false; status: number; error: string };
    assert.ok(
      failedRes.status === 409 || failedRes.status === 400,
      `Rejected concurrent order should return 409 or 400, got ${failedRes.status}`
    );

    // Verify final DB stock is 0 (never -1), is_available flipped to 0, and only 1 order persisted
    const finalHazel = (await loadAllProductsFromD1(db)).find((p) => p.slug === 'hazel')!;
    const finalMedium = finalHazel.variants.find((v: any) => v.size_label === 'Medium')!;
    assert.equal(finalMedium.stock, 0, 'Final stock must be exactly 0');
    assert.equal(finalMedium.is_available, 0, 'is_available must flip to 0 when stock reaches 0');
    assert.equal(finalMedium.stock_status, 'sold_out');

    const totalOrders = await db
      .prepare('SELECT COUNT(*) as c FROM orders')
      .first<{ c: number }>();
    assert.equal(totalOrders?.c, 1, 'Exactly 1 order row must exist in the database');

    const totalOrderItems = await db
      .prepare('SELECT COUNT(*) as c FROM order_items')
      .first<{ c: number }>();
    assert.equal(totalOrderItems?.c, 1, 'Exactly 1 order_items row must exist in the database');
  });

  // --------------------------------------------------------------------------
  // BONUS CONCURRENCY TEST: Two simultaneous orders when stock = 2 -> BOTH succeed cleanly
  // --------------------------------------------------------------------------
  await test('[BONUS] Two simultaneous orders when stock = 2 -> both succeed with distinct order numbers & stock ends at 0', async () => {
    const db = await createSeededTestDb();
    const hazel = (await loadAllProductsFromD1(db)).find((p) => p.slug === 'hazel')!;
    const hazelMedium = hazel.variants.find((v: any) => v.size_label === 'Medium')!;
    assert.equal(hazelMedium.stock, 2);

    const [orderA, orderB] = await Promise.all([
      placeOrderAtomicallyInD1(
        db,
        {
          customer_name: 'Buyer One',
          customer_phone: '03033333333',
          shipping_address: 'Model Town',
          city: 'Lahore',
          items: [{ product_id: hazel.id, variant_id: hazelMedium.id, selected_size: 'Medium', quantity: 1 }],
        },
        orderSettings,
        dummyWhatsAppBuilder
      ),
      placeOrderAtomicallyInD1(
        db,
        {
          customer_name: 'Buyer Two',
          customer_phone: '03044444444',
          shipping_address: 'Johar Town',
          city: 'Lahore',
          items: [{ product_id: hazel.id, variant_id: hazelMedium.id, selected_size: 'Medium', quantity: 1 }],
        },
        orderSettings,
        dummyWhatsAppBuilder
      ),
    ]);

    assert.equal(orderA.ok, true);
    assert.equal(orderB.ok, true);
    if (orderA.ok && orderB.ok) {
      assert.notEqual(orderA.order.order_number, orderB.order.order_number);
    }

    const finalHazel = (await loadAllProductsFromD1(db)).find((p) => p.slug === 'hazel')!;
    assert.equal(finalHazel.inventory.size_stock.Medium, 0);
    const totalOrders = await db.prepare('SELECT COUNT(*) as c FROM orders').first<{ c: number }>();
    assert.equal(totalOrders?.c, 2);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
