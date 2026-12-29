import crypto from 'node:crypto';
import { buildSitemapXml, renderStorefrontSsrPage } from './ssr';
import { sendMetaCapiPurchase } from './metaCapi';
import { matchesWholeWordProductSearch } from '../src/constants/store';
import { META_PIXEL_ID } from '../src/config/metaPixel';
import {
  MIN_ADMIN_PASSWORD_LENGTH,
  ensureNormalizedD1Schema,
  migrateLegacyProductsToNormalizedD1,
  loadAllProductsFromD1,
  loadInventoryTransactionsFromD1,
  toPublicProduct,
  placeOrderAtomicallyInD1,
  createProductInD1,
  updateProductInD1,
  reorderProductsInD1,
  deleteProductInD1,
  adjustProductStockInD1,
  updateOrderStatusInD1,
  updateOrderDetailsInD1,
  softDeleteOrderInD1,
  saveOrderPostExFieldsInD1,
  persistMediaDataUrlInD1,
  loadMediaAssetFromD1,
  checkAdminRateLimit,
  recordAdminAuthFailure,
  clearAdminRateLimit,
  buildAdminSessionCookie,
  clearAdminSessionCookie,
  extractAdminSessionCookie,
  hashAdminPassword,
  verifyAdminPassword,
  findAdminUserByEmail,
  findAdminUserById,
  listAdminUsers,
  recordAdminLoginSuccess,
  updateAdminPasswordInD1,
  revokeAdminSessionsInD1,
} from './db';
import {
  PostExApiError,
  PostExOrderType,
  getPostExOperationalCities,
  getPostExPickupAddresses,
  createPostExOrder,
  cancelPostExOrder,
  trackPostExOrder,
  getPostExAirwayBillPdf,
  generatePostExLoadSheetPdf,
} from './postex';

export interface Env {
  DB?: any; // Optional Cloudflare D1Database binding (`[[d1_databases]] binding = "DB"`)
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
  JWT_SECRET?: string;
  POSTEX_API_TOKEN?: string;
  META_PIXEL_ID?: string;
  NEXT_PUBLIC_META_PIXEL_ID?: string;
  NEXT_PUBLIC_FACEBOOK_PIXEL_ID?: string;
  VITE_META_PIXEL_ID?: string;
  VITE_FACEBOOK_PIXEL_ID?: string;
  META_CAPI_TOKEN?: string;
  META_CAPI_ACCESS_TOKEN?: string;
  META_ACCESS_TOKEN?: string;
  META_TEST_EVENT_CODE?: string;
  ADMIN_DEFAULT_EMAIL?: string;
  ADMIN_DEFAULT_PASSWORD?: string;
  WEBHOOK_SECRET?: string;
}

const STANDARD_SIZES = ['Small', 'Medium', 'Large', 'Extra Large'];
const OFFICIAL_LOGO_URL = '/assets/logo/rang-e-rosh-logo-v2.jpg';

const DEFAULT_SETTINGS = {
  id: 1,
  store_name: 'Rang e Rosh',
  store_tagline: 'Ladies Stitched Suits — Pret Collection',
  logo_url: OFFICIAL_LOGO_URL,
  contact_email: 'rangerosh.official@gmail.com',
  contact_phone: '0313 0888048',
  whatsapp_number: '0313 0888048',
  whatsapp_clean: '923130888048',
  shipping_charges: 250,
  free_shipping_threshold: 10000,
  low_stock_threshold: 5,
  currency: 'PKR',
  announcement_text: '',
  hero_badge: 'NEW PRET COLLECTION 2026',
  hero_title: 'Timeless Craftsmanship in Every Thread',
  hero_subtitle:
    'Discover the signature Rang e Rosh 2-Piece Stitched Pret Collection. Precision tailoring, Premium Cambric Fabric, and intricate embroidery designed for effortless grace.',
  promo_banner_title: 'Artisanal Embroidery Meets Modern Silhouette',
  promo_banner_subtitle:
    'Every Rang e Rosh ensemble is crafted from Premium Cambric Fabric with high-density seam tailoring, structured necklines, and fluid trousers for everyday luxury.',
  instagram_url: 'https://www.instagram.com/rangerosh/',
  youtube_url: 'https://www.youtube.com/@RangeRosh',
  tiktok_url: 'https://www.tiktok.com/@rangerosh',
  facebook_url: 'https://www.facebook.com/RangeRosh/',
  tiktok_pixel_id: 'DC4QQU3C77U0A5LSPG3G',
  meta_pixel_id: META_PIXEL_ID,
  coming_soon_mode: false,
  payment_methods: ['Cash on Delivery (COD)', 'Bank Transfer (Confirm via WhatsApp)'],
  updated_at: new Date().toISOString(),
};

function computeStockStatus(available: number, threshold: number): string {
  if (available <= 0) return 'Out of Stock';
  if (available <= threshold) return 'Low Stock';
  return 'In Stock';
}

function distributeStock(total: number): Record<string, number> {
  const safe = Math.max(0, Math.floor(Number(total) || 0));
  const base = Math.floor(safe / 4);
  const rem = safe % 4;
  return {
    Small: base + (0 < rem ? 1 : 0),
    Medium: base + (1 < rem ? 1 : 0),
    Large: base + (2 < rem ? 1 : 0),
    'Extra Large': base + (3 < rem ? 1 : 0),
  };
}

function makeImages(slug: string, count: number, ext: string, primaryIdx = 0) {
  const imgs = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    image_url: `/assets/products/${slug}/${i + 1}.${ext}`,
    alt_text: `${slug.toUpperCase()} View ${i + 1}`,
    sort_order: i === primaryIdx ? 0 : i < primaryIdx ? i + 1 : i,
    is_primary: i === primaryIdx ? 1 : 0,
  }));
  imgs.sort((a, b) => a.sort_order - b.sort_order);
  return imgs;
}

function makeVariants(colorLabel: string) {
  return STANDARD_SIZES.map((s, idx) => ({
    id: idx + 1,
    size_label: s,
    color_label: colorLabel,
    sku_suffix: s === 'Extra Large' ? 'XL' : s.slice(0, 1).toUpperCase(),
    additional_price: 0,
    is_available: 1,
  }));
}

const SEED_PRODUCTS = [
  {
    id: 1,
    slug: 'anna',
    sku: 'RER-PRET-ANNA-01',
    name: 'Anna Black',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'ANNA from the Rang e Rosh collection features an embroidered shirt paired with a plain-dyed trouser. The intricate light-toned embroidery adds a refined, elegant touch to the rich black Premium Cambric Fabric, complemented by the understated simplicity of the trouser for a beautifully balanced ensemble.',
    product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
    color_name: 'Classic Black with Ivory/Off-White Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline: Intricate embroidery along the rounded neckline.\nFront Panel & Hemline: Delicately embroidered vertical panel borders framing the front, leading to a richly detailed floral and vine hemline (daman).\nSleeves: Wide-cut loose sleeves finished with coordinating embroidered sleeve cuffs.\nTrouser: Plain dyed trouser with a subtle tulip-style/relaxed cut.',
    suit_stitching:
      'Precision Tailoring: High-density, fine thread seams built to maintain silhouette shape and long-term durability.\nFlawless Neckline & Panel Facing: Reinforced embroidery backing ensures the panels lie flat and structured without puckering.\nClean Edge Finishing: Fully enclosed internal seams and thread-trimmed edges prevent fraying and ensure comfortable wear.',
    outfit_architecture:
      'Shirt (Kameez): Straight longline shirt featuring vertical paneling, wide bell sleeves, and a curved embroidered hemline.\nTrouser: Plain-dyed, wide-leg relaxed trousers with a comfortable elasticated waistband for effortless elegance.',
    wash_care:
      'Dry clean recommended to maintain fabric weave and embroidery integrity.\nIf hand washing, wash gently in cold water with mild detergent.\nDo not bleach, wring, or tumble dry.\nLine dry in the shade to prevent color fading.\nIron on low-to-medium heat on the reverse side; avoid direct iron contact on embroidered areas.',
    color_disclaimer:
      'Actual product colors may slightly vary from the images shown due to photographic lighting sources, professional shoot editing, or individual device screen settings.',
    video_url: '/assets/products/anna/anna-video.mp4',
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/anna/1.jpg',
    secondary_image: '/assets/products/anna/2.jpg',
    images: makeImages('anna', 9, 'jpg', 0),
    variants: makeVariants('Classic Black with Ivory/Off-White Embroidery'),
    sizes: [...STANDARD_SIZES],
    colors: ['Classic Black with Ivory/Off-White Embroidery'],
    inventory: {
      available_stock: 14,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 4, Medium: 4, Large: 3, 'Extra Large': 3 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 2,
    slug: 'hazel',
    sku: 'RER-PRET-HAZEL-02',
    name: 'Hazel Red',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'Hazel is a beautifully crafted ensemble that brings together timeless elegance and contemporary charm. Featuring intricate embroidery on a Premium Cambric Fabric shirt, this sophisticated design is paired with a plain-dyed trouser for a graceful, effortlessly coordinated look.',
    product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
    color_name: 'Cranberry Red with Floral Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Featuring intricate floral embroidery with delicate threadwork and traditional motifs along the neckline, front panel, sleeve cuffs, and matching border.',
    suit_stitching:
      'Precision Tailoring: High-density stitching ensures seamless drape, optimal durability, and pristine garment structural integrity.\nNeat Finishing: Fully finished inner seams prevent fraying and offer maximum skin comfort.',
    outfit_architecture:
      'Shirt (Kameez): A straight-cut longline shirt with a structured V-neckline, full relaxed bell sleeves, and side vents for fluid movement.\nTrouser: Straight-leg matching plain-dyed trousers designed with a comfortable elastic waistband and clean hemline.',
    wash_care:
      "Dry clean recommended to preserve the fabric's texture and intricate embroidery.\nIf washing at home, hand wash gently in cold water with a mild detergent.",
    color_disclaimer:
      'Please note that the actual product colour may vary slightly from the images displayed on our website due to lighting conditions, photography, and differences in screen settings.',
    video_url: '/assets/products/hazel/hazel-video.mp4',
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/hazel/1.jpg',
    secondary_image: '/assets/products/hazel/2.jpg',
    images: makeImages('hazel', 9, 'jpg', 0),
    variants: makeVariants('Cranberry Red with Floral Embroidery'),
    sizes: [...STANDARD_SIZES],
    colors: ['Cranberry Red with Floral Embroidery'],
    inventory: {
      available_stock: 12,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 3,
    slug: 'olivia',
    sku: 'RER-PRET-OLIVIA-03',
    name: 'Olivia Green',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'OLIVIA from the Rang e Rosh Pret collection is a sophisticated 2-piece stitched ensemble in a rich olive green tone. Adorned with delicate floral embroidery in vibrant shades of magenta, teal, blue, and gold threadwork.',
    product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
    color_name: 'Deep Olive Green with Multi-color (Magenta, Teal, Gold) Threadwork',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline: Delicate slit neck adorned with fine floral thread embroidery.\nFront & Side Panels: Swirling vine and floral motifs extending along the side panel and hemline.',
    suit_stitching:
      'Precision Tailoring: High-density, fine thread seam construction ensures garment durability and structural integrity.',
    outfit_architecture:
      'Shirt (Kameez): A straight-cut longline tunic featuring a split V-neckline, broad relaxed sleeves, panel embroidery, and side vents.',
    wash_care: 'Dry clean recommended to preserve fabric richness and intricate threadwork.',
    color_disclaimer: 'Actual product colors may vary slightly from the images shown.',
    video_url: null,
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/olivia/1.jpg',
    secondary_image: '/assets/products/olivia/2.jpg',
    images: makeImages('olivia', 6, 'jpg', 0),
    variants: makeVariants('Deep Olive Green with Multi-color Threadwork'),
    sizes: [...STANDARD_SIZES],
    colors: ['Deep Olive Green with Multi-color Threadwork'],
    inventory: {
      available_stock: 10,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 3, Large: 2, 'Extra Large': 2 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 4,
    slug: 'orchid',
    sku: 'RER-PRET-ORCHID-04',
    name: 'Orchid Purple',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'ORCHID from the Rang e Rosh Pret collection is a regal 2-piece stitched suit presented in a deep plum purple tone. Accented with delicate floral thread embroidery and refined schiffli cutwork detailing.',
    product_type_detail: '2-Piece Stitched Suit (Kameez / Long Shirt + Straight Trouser)',
    color_name: 'Deep Plum / Royal Purple with Peach, Lavender & Ochre Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline: Delicate notch neck accented with fine floral branch embroidery.\nSleeves: Wide relaxed bell sleeves embellished with floral threadwork and schiffli cutwork borders.',
    suit_stitching:
      'Precision Seams: High-density stitching ensures structural longevity and clean garment lines.',
    outfit_architecture:
      'Shirt (Kameez): A straight, longline tunic featuring side slits, broad relaxed sleeves, notch neck, and panel embroidery.',
    wash_care: 'Dry clean recommended to retain fabric richness and delicate cutwork embroidery.',
    color_disclaimer: 'Actual product color may slightly vary from the pictures.',
    video_url: null,
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/orchid/1.webp',
    secondary_image: '/assets/products/orchid/2.webp',
    images: makeImages('orchid', 8, 'webp', 0),
    variants: makeVariants('Deep Plum / Royal Purple with Peach, Lavender & Ochre Embroidery'),
    sizes: [...STANDARD_SIZES],
    colors: ['Deep Plum / Royal Purple with Peach, Lavender & Ochre Embroidery'],
    inventory: {
      available_stock: 9,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 2, Large: 2, 'Extra Large': 2 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 5,
    slug: 'sabz',
    sku: 'RER-PRET-SABZ-05',
    name: 'Sabz Emerald',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'SABZ from the Rang e Rosh Pret collection is a luxurious 2-piece stitched ensemble in a rich jewel-toned emerald green. Showcasing delicate antique gold tilla and tonal threadwork.',
    product_type_detail: '2-Piece Stitched Suit (Long Shirt + Straight Trouser)',
    color_name: 'Deep Emerald Green with Antique Gold & Tonal Green Threadwork',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline & Placket: Intricate split V-neckline adorned with delicate antique gold hand-accented stitchwork.',
    suit_stitching:
      'Master Tailoring: High-density, fine-thread seaming designed for a smooth drape and structural permanence.',
    outfit_architecture:
      'Shirt (Kameez): An extended longline straight tunic with a V-split neckline.',
    wash_care: 'Dry clean recommended to retain deep jewel tones and preserve delicate tilla embroidery.',
    color_disclaimer: 'Actual product colors may vary slightly from the images shown.',
    video_url: null,
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/sabz/5.webp',
    secondary_image: '/assets/products/sabz/1.webp',
    images: makeImages('sabz', 11, 'webp', 4),
    variants: makeVariants('Deep Emerald Green with Antique Gold & Tonal Green Threadwork'),
    sizes: [...STANDARD_SIZES],
    colors: ['Deep Emerald Green with Antique Gold & Tonal Green Threadwork'],
    inventory: {
      available_stock: 9,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 0 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 6,
    slug: 'zayna',
    sku: 'RER-PRET-ZAYNA-06',
    name: 'Zayna Mustard',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'ZAYNA from the Rang e Rosh collection is a vibrant 2-piece stitched suit crafted in a warm mustard-yellow shade. Featuring traditional embroidered motifs scattered across the shirt.',
    product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
    color_name: 'Mustard Yellow with Maroon & Cream Accents',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline & Placket: Embroidered round neckline with an extended placket detailed with delicate contrast stitchwork.',
    suit_stitching:
      'Precision Tailoring: High-density, fine thread seams crafted for structural durability and a smooth fit.',
    outfit_architecture:
      'Shirt (Kameez): A straight longline tunic with a split keyhole neckline, broad statement sleeves with slit cuffs.',
    wash_care: 'Dry clean recommended to preserve fabric quality and detailed embroidery work.',
    color_disclaimer: 'Product colors may vary slightly from the images shown.',
    video_url: null,
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/zayna/1.webp',
    secondary_image: '/assets/products/zayna/2.webp',
    images: makeImages('zayna', 4, 'webp', 0),
    variants: makeVariants('Mustard Yellow with Maroon & Cream Accents'),
    sizes: [...STANDARD_SIZES],
    colors: ['Mustard Yellow with Maroon & Cream Accents'],
    inventory: {
      available_stock: 15,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 4, Medium: 4, Large: 4, 'Extra Large': 3 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 7,
    slug: 'arabic',
    sku: 'RER-PRET-ARABIC-07',
    name: 'Arabic Midnight Navy',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'Elevate your ready-to-wear wardrobe with ARABIC from the Rang e Rosh Pret Collection. Designed in a deep midnight-navy hue, this 2-piece stitched ensemble pairs a flowing, relaxed ankle-length kurta anchored by bold white floral embroidery across the neckline and chest with a matching plain-dyed trouser.',
    product_type_detail: '2-Piece Stitched Suit (Embroidered Long Kurta + Matching Trouser)',
    color_name: 'Midnight Navy with White Floral Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline & Front Yoke: Bold, dense white threadwork forming an ornate floral and leafy motif across the round neckline and front yoke.\nSleeves: Full-length wide sleeves finished with minimalist double-row white running-stitch detailing above the cuffs for a clean, modern contrast.',
    suit_stitching:
      'Finely tailored ready-to-wear stitching with a fluid drape, clean seam finishes, and high side slits for effortless movement.',
    outfit_architecture:
      'Shirt (Kurta): Embroidered Midnight Navy long relaxed-fit kurta with round embroidered yoke, wide sleeves, and high side slits.\nTrouser: Matching midnight navy plain-dyed trouser tailored for effortless everyday poise.',
    wash_care:
      'Dry clean recommended to preserve the dense embroidery and fabric drape.\nIf hand washing, use cold water with mild detergent and avoid wringing.\nIron on low heat from the reverse side, avoiding direct contact with the embroidered areas.\nStore in a cool, dry place away from direct sunlight.',
    color_disclaimer:
      'Actual product color may vary slightly due to photographic lighting, studio setup, and individual screen or monitor display settings.',
    video_url: null,
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/arabic/1.jpg',
    secondary_image: '/assets/products/arabic/2.jpg',
    images: makeImages('arabic', 8, 'jpg', 0),
    variants: makeVariants('Midnight Navy with White Floral Embroidery'),
    sizes: [...STANDARD_SIZES],
    colors: ['Midnight Navy with White Floral Embroidery'],
    inventory: {
      available_stock: 12,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 8,
    slug: 'ciel',
    sku: 'RER-PRET-CIEL-08',
    name: 'Ciel Midnight Navy',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'Elevate your everyday wardrobe with CIEL from the Rang e Rosh Pret Collection. Designed in a rich midnight-navy, this 2-piece ready-to-wear stitched suit pairs a timeless, straight-cut embroidered kurta with delicate white floral threadwork and matching straight-leg trousers for an effortlessly refined look.',
    product_type_detail: '2-Piece Stitched Suit (Embroidered Kurta + Matching Trouser)',
    color_name: 'Midnight Navy with White Floral & Vine Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline & Placket: Intricate white threadwork along the embroidered round neckline with a subtle V-slit placket and framed floral motif below.\nFront Panel & Hem: Scattered floral bootis and delicate vine patterns across the front panel and lower sides with an ornate scalloped floral border.\nSleeves: Full-length relaxed sleeves finished with matching geometric and floral border embroidery along the cuffs.',
    suit_stitching:
      'Finely tailored, ready-to-wear stitching with clean seam finishes, side slits for ease of movement, and a structured drape that holds its shape.',
    outfit_architecture:
      'Shirt (Kurta): Embroidered midnight navy straight-cut kurta with V-slit neckline placket, relaxed embroidered cuffs, and scalloped floral hemline.\nTrouser: Matching midnight navy plain-dyed wide-leg trousers tailored for comfort and poise.',
    wash_care:
      'Dry clean recommended to preserve embroidery and fabric finish.\nIf hand washing, use cold water with mild detergent and avoid wringing.\nIron on low heat from the reverse side, avoiding direct contact with the embroidered areas.\nStore in a cool, dry place away from direct sunlight.',
    color_disclaimer:
      'Actual product color may vary slightly due to photographic lighting, studio setup, and individual screen or monitor display settings.',
    video_url: null,
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/ciel/1.jpg',
    secondary_image: '/assets/products/ciel/2.jpg',
    images: makeImages('ciel', 6, 'jpg', 0),
    variants: makeVariants('Midnight Navy with White Floral & Vine Embroidery'),
    sizes: [...STANDARD_SIZES],
    colors: ['Midnight Navy with White Floral & Vine Embroidery'],
    inventory: {
      available_stock: 12,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 9,
    slug: 'green-glaze',
    sku: 'RER-PRET-GREENGLAZE-09',
    name: 'Green Glaze Olive',
    collection_name: 'Rang e Rosh Pret Collection',
    category: '2-Piece Stitched Suit',
    regular_price: 4999,
    discounted_price: 3499,
    effective_price: 3499,
    overview:
      'Make a refined statement with GREEN GLAZE from the Rang e Rosh Pret Collection. Crafted in a rich olive-green hue, this 2-piece ready-to-wear stitched suit pairs a structured straight-cut kurta with matching wide-leg trousers, elevated by intricate tonal and light-champagne embroidery.',
    product_type_detail: '2-Piece Stitched Suit (Embroidered Kurta + Embroidered Wide-Leg Trouser)',
    color_name: 'Olive Green with Tonal & Light-Champagne Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline & Placket: Band collar with a keyhole V-slit placket framed by detailed floral and geometric embroidery, accented with three pairs of decorative buttons.\nFront & Side Panels: Vertical embroidered panel seams running down the front of the kurta, complemented by scattered floral bootis on the side panels.\nSleeves: Full-length flared bell sleeves with richly embroidered paisley and floral cuffs, finished with delicate scalloped lace edging.\nHemline & Trouser: Matching embroidered border with scalloped lace trim along the kurta hemline (daman) and subtle embroidered detailing at the trouser hems.',
    suit_stitching:
      'Precision ready-to-wear tailoring with clean panel seams, structured drape, and neat lace-trimmed finishes at the cuffs and hem.',
    outfit_architecture:
      'Shirt (Kurta): Structured straight-cut olive green kurta featuring a band collar with keyhole placket, vertical panel seams, and flared lace-trimmed embroidered bell sleeves.\nTrouser: Matching olive green wide-leg trousers with subtle embroidered hem detailing.',
    wash_care:
      'Dry clean recommended to preserve the embroidery, lace trim, and fabric finish.\nIf hand washing, use cold water with mild detergent and avoid wringing.\nIron on low heat from the reverse side, avoiding direct contact with the embroidered areas.\nStore in a cool, dry place away from direct sunlight.',
    color_disclaimer:
      'Actual product color may vary slightly due to photographic lighting, studio setup, and individual screen or monitor display settings.',
    video_url: null,
    is_featured: true,
    is_new_arrival: true,
    is_published: true,
    primary_image: '/assets/products/green-glaze/1.jpg',
    secondary_image: '/assets/products/green-glaze/2.jpg',
    images: makeImages('green-glaze', 9, 'jpg', 0),
    variants: makeVariants('Olive Green with Tonal & Light-Champagne Embroidery'),
    sizes: [...STANDARD_SIZES],
    colors: ['Olive Green with Tonal & Light-Champagne Embroidery'],
    inventory: {
      available_stock: 12,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 3 },
      updated_at: new Date().toISOString(),
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

// Global isolate memory state (used alongside optional Cloudflare D1 `env.DB`)
const memoryState: {
  settings: any;
  products: any[];
  orders: any[];
  transactions: any[];
  reviews: Record<string, any[]>;
  postex_config: {
    api_token: string;
    pickup_address_code: string;
    pickup_address: string;
    store_address_code: string;
    default_order_type: PostExOrderType;
    updated_at: string;
  };
} = {
  settings: { ...DEFAULT_SETTINGS },
  products: SEED_PRODUCTS.map((p, idx) => ({
    ...JSON.parse(JSON.stringify(p)),
    sort_order: idx + 1,
  })),
  orders: [],
  transactions: [],
  reviews: {},
  postex_config: {
    api_token: '',
    pickup_address_code: '',
    pickup_address: '',
    store_address_code: '',
    default_order_type: 'Normal',
    updated_at: '',
  },
};

function resolvePostExToken(env: Env): { token: string; source: 'env' | 'db' | 'none' } {
  const envTok = String(env.POSTEX_API_TOKEN || '').trim();
  if (envTok) return { token: envTok, source: 'env' };
  const dbTok = String(memoryState.postex_config.api_token || '').trim();
  if (dbTok) return { token: dbTok, source: 'db' };
  return { token: '', source: 'none' };
}

function toSafePostExConfig(env: Env) {
  const { token, source } = resolvePostExToken(env);
  const preview = token.length >= 6 ? `••••••${token.slice(-4)}` : token ? '••••••' : '';
  return {
    has_token: Boolean(token),
    token_preview: preview,
    token_source: source,
    pickup_address_code: memoryState.postex_config.pickup_address_code || '',
    pickup_address: memoryState.postex_config.pickup_address || '',
    store_address_code: memoryState.postex_config.store_address_code || '',
    default_order_type: memoryState.postex_config.default_order_type || 'Normal',
    updated_at: memoryState.postex_config.updated_at || '',
  };
}

let d1Initialized = false;

/**
 * Ensures Cloudflare D1 tables, soft-delete columns, and performance indexes exist when `env.DB` is bound.
 */
async function ensureD1Schema(db: any): Promise<void> {
  if (!db || d1Initialized) return;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS app_state (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      )
      .run();

    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS orders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_number TEXT NOT NULL UNIQUE,
          customer_id INTEGER,
          customer_name TEXT NOT NULL,
          customer_phone TEXT NOT NULL,
          customer_email TEXT DEFAULT '',
          shipping_address TEXT NOT NULL,
          city TEXT NOT NULL,
          order_notes TEXT DEFAULT '',
          payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery (COD)',
          subtotal REAL NOT NULL,
          shipping_charges REAL NOT NULL,
          total_amount REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'Pending',
          stock_deducted INTEGER NOT NULL DEFAULT 0,
          stock_reserved INTEGER NOT NULL DEFAULT 1,
          stock_restored INTEGER NOT NULL DEFAULT 0,
          deleted_at TEXT DEFAULT NULL,
          deleted_by TEXT DEFAULT NULL,
          whatsapp_message TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      )
      .run();

    // Safe migration for existing D1 orders tables missing soft-delete columns
    const orderColsRes = await db.prepare('PRAGMA table_info(orders)').all();
    const orderCols = (orderColsRes?.results || []).map((c: any) => c.name);
    if (!orderCols.includes('stock_restored')) {
      await db
        .prepare('ALTER TABLE orders ADD COLUMN stock_restored INTEGER NOT NULL DEFAULT 0')
        .run();
      await db
        .prepare(
          "UPDATE orders SET stock_restored = 1 WHERE status = 'Cancelled' AND stock_deducted = 0 AND stock_reserved = 0"
        )
        .run();
    }
    if (!orderCols.includes('deleted_at')) {
      await db.prepare('ALTER TABLE orders ADD COLUMN deleted_at TEXT DEFAULT NULL').run();
    }
    if (!orderCols.includes('deleted_by')) {
      await db.prepare('ALTER TABLE orders ADD COLUMN deleted_by TEXT DEFAULT NULL').run();
    }

    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS order_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id INTEGER NOT NULL,
          product_id INTEGER,
          product_name TEXT NOT NULL,
          product_sku TEXT NOT NULL,
          product_image TEXT NOT NULL DEFAULT '',
          selected_size TEXT DEFAULT '',
          selected_color TEXT DEFAULT '',
          unit_price REAL NOT NULL,
          quantity INTEGER NOT NULL,
          line_total REAL NOT NULL
        )`
      )
      .run();

    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS product_reviews (
          id TEXT PRIMARY KEY,
          product_slug TEXT NOT NULL,
          customer_name TEXT NOT NULL,
          city TEXT NOT NULL DEFAULT '',
          rating INTEGER NOT NULL DEFAULT 5,
          selected_size TEXT NOT NULL DEFAULT '',
          title TEXT NOT NULL DEFAULT '',
          comment TEXT NOT NULL DEFAULT '',
          photo_url TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          verified INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      )
      .run();

    // Safe migration for existing product_reviews table in D1
    try {
      const revInfo = await db.prepare('PRAGMA table_info(product_reviews)').all();
      const revCols = new Set((revInfo?.results || []).map((c: any) => String(c.name)));
      if (!revCols.has('photo_url')) {
        await db.prepare('ALTER TABLE product_reviews ADD COLUMN photo_url TEXT DEFAULT NULL').run();
      }
      if (!revCols.has('status')) {
        await db
          .prepare("ALTER TABLE product_reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'")
          .run();
      }
    } catch {
      // ignore if already migrated
    }

    // Performance indexes on D1 tables
    await db
      .prepare(
        'CREATE INDEX IF NOT EXISTS idx_orders_deleted_status_created ON orders(deleted_at, status, created_at DESC)'
      )
      .run();
    await db
      .prepare('CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id)')
      .run();
    await db
      .prepare('CREATE INDEX IF NOT EXISTS idx_product_reviews_slug ON product_reviews(product_slug)')
      .run();
    await db
      .prepare(
        'CREATE INDEX IF NOT EXISTS idx_product_reviews_slug_status ON product_reviews(product_slug, status, created_at DESC)'
      )
      .run();

    d1Initialized = true;
  } catch (err: any) {
    console.error('[Cloudflare Worker D1 Init Error]', {
      message: err?.message,
      stack: err?.stack,
    });
  }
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
  if (str.length > 750_000) {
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

async function getApprovedReviewStatsMap(
  db: any
): Promise<Map<string, { average_rating: number; review_count: number }>> {
  const map = new Map<string, { average_rating: number; review_count: number }>();
  if (db) {
    await ensureD1Schema(db);
    try {
      const res = await db
        .prepare(
          `SELECT LOWER(product_slug) as slug, COUNT(*) as review_count, ROUND(AVG(rating), 1) as average_rating
           FROM product_reviews
           WHERE status = 'approved'
           GROUP BY LOWER(product_slug)`
        )
        .all();
      for (const row of res?.results || []) {
        map.set(String(row.slug || '').toLowerCase(), {
          average_rating: Number(row.average_rating || 0),
          review_count: Number(row.review_count || 0),
        });
      }
      return map;
    } catch (err: any) {
      console.error('[Cloudflare Worker Review Stats Error]', { message: err?.message });
    }
  }
  for (const [slug, list] of Object.entries(memoryState.reviews)) {
    const approved = (list || []).filter((r: any) => r.status === 'approved');
    if (approved.length > 0) {
      const summary = computeReviewSummary(approved);
      map.set(slug.toLowerCase(), {
        average_rating: summary.average_rating,
        review_count: summary.review_count,
      });
    }
  }
  return map;
}

function attachReviewStats(
  products: any[],
  statsMap: Map<string, { average_rating: number; review_count: number }>
): any[] {
  return products.map((p) => {
    const stat = statsMap.get(String(p.slug || '').toLowerCase());
    return {
      ...p,
      average_rating: stat ? stat.average_rating : 0,
      review_count: stat ? stat.review_count : 0,
    };
  });
}

function normalizeProductPositions(products: any[]): any[] {
  const indexed = products.map((p, idx) => ({
    p,
    idx,
    ord:
      typeof p?.sort_order === 'number' && Number.isFinite(p.sort_order) && p.sort_order > 0
        ? p.sort_order
        : idx + 1,
  }));
  indexed.sort((a, b) => a.ord - b.ord || a.idx - b.idx);
  return indexed.map((item, idx) => ({
    ...item.p,
    sort_order: idx + 1,
  }));
}

function reorderProductsByIds(products: any[], orderedIds: number[]): any[] {
  const byId = new Map<number, any>();
  for (const p of products) byId.set(Number(p.id), p);
  const next: any[] = [];
  const seen = new Set<number>();
  for (const rawId of orderedIds) {
    const pid = Number(rawId);
    const prod = byId.get(pid);
    if (prod && !seen.has(pid)) {
      seen.add(pid);
      next.push(prod);
    }
  }
  for (const p of products) {
    const pid = Number(p.id);
    if (!seen.has(pid)) {
      seen.add(pid);
      next.push(p);
    }
  }
  return next.map((p, idx) => ({
    ...p,
    sort_order: idx + 1,
    updated_at: new Date().toISOString(),
  }));
}

function moveProductToPosition(products: any[], productId: number, targetPosition: number): any[] {
  const idx = products.findIndex((p) => Number(p.id) === Number(productId));
  if (idx === -1) return normalizeProductPositions(products);
  const copy = [...products];
  const [moved] = copy.splice(idx, 1);
  const clampedIdx = Math.max(0, Math.min(copy.length, Math.floor(targetPosition) - 1));
  copy.splice(clampedIdx, 0, moved);
  return copy.map((p, i) => ({
    ...p,
    sort_order: i + 1,
  }));
}

async function hydrateAppStateFromD1(db: any): Promise<void> {
  if (!db) return;
  await ensureNormalizedD1Schema(db);
  await migrateLegacyProductsToNormalizedD1(db, memoryState.products);
  try {
    const [rowsRes, normalizedProducts, normalizedTransactions] = await Promise.all([
      db
        .prepare("SELECT key, value FROM app_state WHERE key IN ('settings', 'postex_config')")
        .all(),
      loadAllProductsFromD1(db),
      loadInventoryTransactionsFromD1(db, 200),
    ]);
    const rows = rowsRes?.results || [];
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.value);
        if (row.key === 'settings' && parsed && typeof parsed === 'object') {
          memoryState.settings = { ...DEFAULT_SETTINGS, ...parsed };
        } else if (row.key === 'postex_config' && parsed && typeof parsed === 'object') {
          memoryState.postex_config = {
            ...memoryState.postex_config,
            ...parsed,
          };
        }
      } catch {
        // skip corrupted entry
      }
    }
    if (normalizedProducts.length > 0) {
      memoryState.products = normalizedProducts;
    }
    memoryState.transactions = normalizedTransactions;
  } catch (err: any) {
    console.error('[Cloudflare Worker D1 Hydrate Error]', { message: err?.message });
  }
}

async function saveAppStateToD1(db: any, key: string, value: any): Promise<void> {
  if (!db) return;
  await ensureD1Schema(db);
  try {
    await db
      .prepare(
        `INSERT INTO app_state (key, value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      )
      .bind(key, JSON.stringify(value))
      .run();
  } catch (err: any) {
    console.error('[Cloudflare Worker D1 Save State Error]', {
      key,
      message: err?.message,
    });
  }
}

let ephemeralDevJwtSecret: string | null = null;

function isLocalDevHost(request?: Request): boolean {
  if (!request) return false;
  try {
    const host = new URL(request.url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

function getWorkerJwtSecret(env: Env, request?: Request): string | null {
  const secret = String(env.JWT_SECRET || '').trim();
  if (secret.length >= 32) {
    return secret;
  }
  if (isLocalDevHost(request)) {
    if (!ephemeralDevJwtSecret) {
      ephemeralDevJwtSecret = crypto.randomBytes(32).toString('hex');
    }
    return ephemeralDevJwtSecret;
  }
  return null;
}

function signAdminToken(
  payload: { id: number; email: string; name: string; role: string; tv: number },
  env: Env,
  request?: Request
): string | null {
  const secret = getWorkerJwtSecret(env, request);
  if (!secret) return null;
  const now = Date.now();
  const tokenBody = {
    id: payload.id,
    email: payload.email,
    name: payload.name,
    role: payload.role,
    tv: payload.tv,
    iat: now,
    exp: now + 24 * 60 * 60 * 1000, // 24-hour session window
  };
  const encoded = Buffer.from(JSON.stringify(tokenBody), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

async function verifyAdminSession(
  request: Request,
  env: Env
): Promise<{ id: number; email: string; name: string; role: string; tv: number } | null> {
  const secret = getWorkerJwtSecret(env, request);
  if (!secret || !env.DB) return null;

  const cookieToken = extractAdminSessionCookie(request.headers.get('cookie'));
  const authHeader = request.headers.get('authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = cookieToken || bearerToken;
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');

  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    const adminId = Number(parsed.id);
    const tokenVersion = Number(parsed.tv);
    if (!Number.isInteger(adminId) || adminId <= 0 || !Number.isInteger(tokenVersion)) {
      return null;
    }

    // Verify account still exists, is active, and token_version matches D1 (instant revocation!)
    const dbAdmin = await findAdminUserById(env.DB, adminId);
    if (!dbAdmin || !dbAdmin.is_active) return null;
    if (dbAdmin.email.toLowerCase() !== String(parsed.email || '').toLowerCase()) return null;
    if (Number(dbAdmin.token_version) !== tokenVersion) return null;

    return {
      id: dbAdmin.id,
      email: dbAdmin.email,
      name: dbAdmin.name,
      role: dbAdmin.role,
      tv: Number(dbAdmin.token_version),
    };
  } catch {
    return null;
  }
}

/**
 * Hydrates active (non-deleted) orders from Cloudflare D1 (`env.DB`) in batched queries (no N+1).
 */
async function loadOrdersFromD1IfAvailable(db: any): Promise<any[]> {
  if (!db) return memoryState.orders.filter((o) => !o.deleted_at);
  await ensureD1Schema(db);
  try {
    const ordersRes = await db
      .prepare('SELECT * FROM orders WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 500')
      .all();
    const rows = ordersRes?.results || [];
    if (rows.length === 0) {
      memoryState.orders = [];
      return [];
    }

    // Batch-fetch order_items in chunks of 50 order IDs (eliminates N+1 D1 round-trips)
    const itemsByOrderId = new Map<number, any[]>();
    const allIds = rows.map((r: any) => Number(r.id)).filter((id: number) => id > 0);
    const CHUNK = 50;
    for (let i = 0; i < allIds.length; i += CHUNK) {
      const slice = allIds.slice(i, i + CHUNK);
      const placeholders = slice.map(() => '?').join(',');
      const itemsRes = await db
        .prepare(
          `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY order_id ASC, id ASC`
        )
        .bind(...slice)
        .all();
      for (const item of itemsRes?.results || []) {
        const oid = Number(item.order_id);
        const list = itemsByOrderId.get(oid) || [];
        list.push(item);
        itemsByOrderId.set(oid, list);
      }
    }

    const hydrated = rows.map((o: any) => {
      const resolvedItems = itemsByOrderId.get(Number(o.id)) || [];
      const msgs = buildOrderWhatsAppLinks(o, resolvedItems);
      return {
        ...o,
        subtotal: Number(o.subtotal),
        shipping_charges: Number(o.shipping_charges),
        total_amount: Number(o.total_amount),
        stock_deducted: Boolean(o.stock_deducted),
        stock_reserved: Boolean(o.stock_reserved),
        stock_restored: Boolean(o.stock_restored),
        items: resolvedItems,
        ...msgs,
      };
    });
    memoryState.orders = hydrated;
    return hydrated;
  } catch (err: any) {
    console.error('[Cloudflare Worker D1 Read Orders Error]', {
      message: err?.message,
    });
    return memoryState.orders.filter((o) => !o.deleted_at);
  }
}

function buildOrderWhatsAppLinks(orderData: any, items: any[]) {
  const orderNumber = orderData.order_number;
  const totalAmount = Number(orderData.total_amount || 0);
  const subtotal = Number(orderData.subtotal || totalAmount);
  const shipping = Number(orderData.shipping_charges || 0);

  const shortItems = (items || [])
    .map((i: any) => `• ${i.quantity}x *${i.product_name}* (${i.selected_size || 'Small'})`)
    .join('\n');

  const shortStoreMsg = [
    `Assalam-o-Alaikum *${memoryState.settings.store_name}*!`,
    `I placed Order *#${orderNumber}*`,
    shortItems,
    `Total: *Rs ${Math.round(totalAmount).toLocaleString('en-PK')}* (${orderData.payment_method || 'Cash on Delivery (COD)'})`,
    `Name: ${orderData.customer_name}`,
    `City: ${orderData.city}`,
    `Please confirm my order.`,
  ].join('\n');

  const detailedItemsLines = (items || [])
    .map(
      (i: any, idx: number) =>
        `${idx + 1}. *${i.product_name}* (${i.selected_size || 'Small'}${i.selected_color ? ` • ${i.selected_color}` : ''})\n   SKU: ${i.product_sku} | Qty: ${i.quantity} × Rs ${Math.round(Number(i.unit_price || 0)).toLocaleString('en-PK')} = *Rs ${Math.round(Number(i.line_total || 0)).toLocaleString('en-PK')}*`
    )
    .join('\n\n');

  const detailedClientMsg = [
    `Assalam-o-Alaikum *${orderData.customer_name}*!`,
    ``,
    `Great news from *${memoryState.settings.store_name}*!`,
    `Your order *#${orderNumber}* has been *CONFIRMED* ✅ and is being prepared for dispatch.`,
    ``,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🛍️ *ORDER CONFIRMATION: #${orderNumber}*`,
    `📌 *Status:* Confirmed ✅`,
    `💳 *Payment:* ${orderData.payment_method || 'Cash on Delivery (COD)'}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    ``,
    `👗 *PRODUCT & ORDER DETAILS*`,
    detailedItemsLines,
    ``,
    `• Subtotal: Rs ${Math.round(subtotal).toLocaleString('en-PK')}`,
    `• Delivery: ${shipping === 0 ? 'FREE' : `Rs ${Math.round(shipping).toLocaleString('en-PK')}`}`,
    `💰 *Total Payable: Rs ${Math.round(totalAmount).toLocaleString('en-PK')}*`,
    ``,
    `📍 *DELIVERY DETAILS*`,
    `• Name: ${orderData.customer_name}`,
    `• Phone: ${orderData.customer_phone}`,
    `• Address: ${orderData.shipping_address}, ${orderData.city}`,
    ...(orderData.order_notes ? [`• Notes: ${orderData.order_notes}`] : []),
    ``,
    `Thank you for shopping with *${memoryState.settings.store_name}*!`,
    `📞 Official WhatsApp: 0313 0888048`,
  ].join('\n');

  let cleanCustomerPhone = String(orderData.customer_phone || '').replace(/\D/g, '');
  if (cleanCustomerPhone.startsWith('00')) cleanCustomerPhone = cleanCustomerPhone.slice(2);
  else if (cleanCustomerPhone.startsWith('0') && cleanCustomerPhone.length === 11) {
    cleanCustomerPhone = '92' + cleanCustomerPhone.slice(1);
  } else if (cleanCustomerPhone.length === 10 && cleanCustomerPhone.startsWith('3')) {
    cleanCustomerPhone = '92' + cleanCustomerPhone;
  }

  return {
    whatsapp_message: shortStoreMsg,
    whatsapp_url: `https://wa.me/923130888048?text=${encodeURIComponent(shortStoreMsg)}`,
    customer_whatsapp_message: detailedClientMsg,
    customer_whatsapp_url: `https://wa.me/${cleanCustomerPhone}?text=${encodeURIComponent(detailedClientMsg)}`,
    store_whatsapp_message: shortStoreMsg,
    store_whatsapp_url: `https://wa.me/923130888048?text=${encodeURIComponent(shortStoreMsg)}`,
    store_whatsapp: '0313 0888048',
  };
}

function sha256Hash(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const cleaned = String(value).trim().toLowerCase();
  if (!cleaned) return undefined;
  if (/^[a-f0-9]{64}$/.test(cleaned)) return cleaned;
  return crypto.createHash('sha256').update(cleaned, 'utf8').digest('hex');
}

function hashPhone(phone: string | undefined | null): string | undefined {
  if (!phone) return undefined;
  let digits = String(phone).replace(/\D/g, '');
  if (!digits) return undefined;
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = '92' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('3')) digits = '92' + digits;
  return sha256Hash(digits);
}

function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}

function isSecureRequest(urlObj: URL, request: Request): boolean {
  const host = urlObj.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1') {
    return urlObj.protocol === 'https:';
  }
  const cfProto = request.headers.get('x-forwarded-proto');
  return urlObj.protocol === 'https:' || cfProto === 'https' || host.endsWith('rangerosh.com');
}

const ALLOWED_ADMIN_ORIGINS = new Set([
  'https://rangerosh.com',
  'https://www.rangerosh.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
]);

function buildCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get('origin') || '';
  let isAdminRoute = false;
  try {
    if (request) {
      isAdminRoute = new URL(request.url).pathname.startsWith('/api/admin/');
    }
  } catch {
    isAdminRoute = false;
  }

  const securityHeaders: Record<string, string> = isAdminRoute
    ? {
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        Pragma: 'no-cache',
      }
    : {
        'X-Content-Type-Options': 'nosniff',
      };

  if (isAdminRoute) {
    // Strictly allowlist credentialed origins for /api/admin/* (blocks cross-origin CSRF/exfiltration)
    if (origin && ALLOWED_ADMIN_ORIGINS.has(origin)) {
      return {
        ...securityHeaders,
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
        Vary: 'Origin',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      };
    }
    return {
      ...securityHeaders,
      Vary: 'Origin',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    };
  }

  if (origin && ALLOWED_ADMIN_ORIGINS.has(origin)) {
    return {
      ...securityHeaders,
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      Vary: 'Origin',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Webhook-Signature',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    };
  }
  return {
    ...securityHeaders,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Webhook-Signature',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  };
}

let activeRequestForCors: Request | undefined;

function jsonResponse(
  data: any,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...buildCorsHeaders(activeRequestForCors),
      'Content-Type': 'application/json',
      ...(extraHeaders || {}),
    },
  });
}

async function fetchBaseIndexHtml(env: Env, requestUrl: string): Promise<string | null> {
  if (!env.ASSETS) return null;
  const rootUrl = new URL('/', requestUrl);
  let res = await env.ASSETS.fetch(new Request(rootUrl.toString(), { method: 'GET' }));
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    const redirected = new URL(res.headers.get('location')!, rootUrl);
    res = await env.ASSETS.fetch(new Request(redirected.toString(), { method: 'GET' }));
  }
  if (!res.ok) {
    res = await env.ASSETS.fetch(
      new Request(new URL('/index.html', requestUrl).toString(), { method: 'GET' })
    );
  }
  if (!res.ok) return null;
  return await res.text();
}

const STATIC_ASSET_REGEX =
  /\.(?:js|css|mjs|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|mp4|webm|json|txt|webmanifest)$/i;

const HTTPS_SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Content-Security-Policy': 'upgrade-insecure-requests',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export default {
  async fetch(request: Request, env: Env, ctx: any): Promise<Response> {
    const urlObj = new URL(request.url);
    const pathname = urlObj.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();
    activeRequestForCors = request;

    const hostLower = urlObj.hostname.toLowerCase();
    // 301 permanent redirect for any plain HTTP request or www.rangerosh.com -> https://rangerosh.com
    if (
      (hostLower === 'rangerosh.com' || hostLower === 'www.rangerosh.com') &&
      (urlObj.protocol === 'http:' || hostLower === 'www.rangerosh.com')
    ) {
      const targetUrl = `https://rangerosh.com${urlObj.pathname}${urlObj.search}`;
      return Response.redirect(targetUrl, 301);
    }

    // Handle CORS preflight immediately
    if (method === 'OPTIONS' && pathname.startsWith('/api/')) {
      return new Response(null, { status: 200, headers: buildCorsHeaders(request) });
    }

    // Non-API routes: dynamic sitemap, static assets, admin SPA pass-through, and Edge SSR / HTTP 404
    if (!pathname.startsWith('/api/')) {
      if (pathname === '/sitemap.xml' && (method === 'GET' || method === 'HEAD')) {
        await hydrateAppStateFromD1(env.DB);
        const published = memoryState.products.filter((p) => p.is_published);
        const xml = buildSitemapXml(published);
        return new Response(method === 'HEAD' ? null : xml, {
          status: 200,
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
          },
        });
      }

      if (
        pathname === '/robots.txt' ||
        pathname.startsWith('/assets/') ||
        pathname.startsWith('/uploads/') ||
        STATIC_ASSET_REGEX.test(pathname)
      ) {
        if (env.ASSETS) {
          const assetRes = await env.ASSETS.fetch(request);
          if (
            assetRes.ok &&
            (pathname.startsWith('/assets/products/') ||
              pathname.startsWith('/assets/banners/') ||
              pathname.startsWith('/assets/logo/'))
          ) {
            const headers = new Headers(assetRes.headers);
            headers.set('Cache-Control', 'public, max-age=31536000, immutable');
            return new Response(assetRes.body, {
              status: assetRes.status,
              statusText: assetRes.statusText,
              headers,
            });
          }
          return assetRes;
        }
        return new Response('Not Found', { status: 404 });
      }

      if (pathname === '/admin' || pathname.startsWith('/admin/')) {
        const adminHtml = await fetchBaseIndexHtml(env, request.url);
        if (adminHtml) {
          return new Response(method === 'HEAD' ? null : adminHtml, {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              ...HTTPS_SECURITY_HEADERS,
            },
          });
        }
        if (env.ASSETS) {
          return env.ASSETS.fetch(request);
        }
        return new Response('Not Found', { status: 404 });
      }

      if (method === 'GET' || method === 'HEAD') {
        await hydrateAppStateFromD1(env.DB);
        const reviewStats = await getApprovedReviewStatsMap(env.DB);
        const publishedPublic = attachReviewStats(
          memoryState.products.filter((p) => p.is_published),
          reviewStats
        ).map(toPublicProduct);
        const baseHtml = await fetchBaseIndexHtml(env, request.url);
        if (baseHtml) {
          const { status, html } = renderStorefrontSsrPage(
            pathname,
            urlObj.searchParams,
            baseHtml,
            publishedPublic,
            memoryState.settings
          );
          return new Response(method === 'HEAD' ? null : html, {
            status,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control':
                status === 404 ? 'no-store' : 'no-cache, no-store, must-revalidate',
              ...HTTPS_SECURITY_HEADERS,
            },
          });
        }
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response('Not Found', { status: 404 });
    }

    // Parse raw body text first so both JSON routes and signature-verified webhooks work cleanly
    let rawBodyText = '';
    let body: any = {};
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      try {
        rawBodyText = await request.text();
        body = rawBodyText ? JSON.parse(rawBodyText) : {};
      } catch (parseErr: any) {
        console.error('[Cloudflare Worker JSON Parse Error]', {
          pathname,
          method,
          error: parseErr?.message,
        });
        return jsonResponse({ error: 'Invalid JSON request payload.' }, 400);
      }
    }

    try {
      // Hydrate durable products/settings/transactions/auth from Cloudflare D1 if bound
      await hydrateAppStateFromD1(env.DB);

      // 0. Meta Conversions API (CAPI)
      if (pathname === '/api/meta-capi' && method === 'POST') {
        const eventName = String(body.event_name || '').trim();
        if (!eventName) {
          return jsonResponse({ error: 'event_name is required.' }, 400);
        }
        const eventId = String(body.event_id || `evt_${Date.now()}`).trim();
        const pixelId =
          env.META_PIXEL_ID ||
          env.NEXT_PUBLIC_META_PIXEL_ID ||
          env.NEXT_PUBLIC_FACEBOOK_PIXEL_ID ||
          env.VITE_META_PIXEL_ID ||
          env.VITE_FACEBOOK_PIXEL_ID ||
          META_PIXEL_ID;
        const accessToken =
          env.META_CAPI_TOKEN || env.META_CAPI_ACCESS_TOKEN || env.META_ACCESS_TOKEN || '';
        const testEventCode = env.META_TEST_EVENT_CODE || '';

        const clientIp =
          request.headers.get('cf-connecting-ip') ||
          request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
          request.headers.get('x-real-ip') ||
          undefined;
        const userAgent =
          request.headers.get('user-agent') ||
          body.user_data?.client_user_agent ||
          undefined;

        const inputUser = body.user_data || {};
        const userData: Record<string, any> = {};
        const em = sha256Hash(inputUser.em);
        if (em) userData.em = [em];
        const ph = hashPhone(inputUser.ph);
        if (ph) userData.ph = [ph];
        const fn = sha256Hash(inputUser.fn);
        if (fn) userData.fn = [fn];
        const ln = sha256Hash(inputUser.ln);
        if (ln) userData.ln = [ln];
        const ct = sha256Hash(
          inputUser.ct ? String(inputUser.ct).replace(/[^a-zA-Z]/g, '') : undefined
        );
        if (ct) userData.ct = [ct];
        const country = sha256Hash(inputUser.country || 'pk');
        if (country) userData.country = [country];
        const externalId = sha256Hash(inputUser.external_id);
        if (externalId) userData.external_id = [externalId];

        if (inputUser.fbp) userData.fbp = String(inputUser.fbp).trim();
        if (inputUser.fbc) userData.fbc = String(inputUser.fbc).trim();
        if (inputUser.client_ip_address || clientIp) {
          userData.client_ip_address = String(
            inputUser.client_ip_address || clientIp
          ).trim();
        }
        if (userAgent) userData.client_user_agent = userAgent;

        const eventPayload = {
          event_name: eventName,
          event_time: Number(body.event_time) || Math.floor(Date.now() / 1000),
          event_id: eventId,
          action_source: 'website',
          event_source_url:
            body.event_source_url || request.headers.get('referer') || undefined,
          user_data: userData,
          ...(body.custom_data && Object.keys(body.custom_data).length > 0
            ? { custom_data: body.custom_data }
            : {}),
        };

        if (!pixelId || !accessToken) {
          return jsonResponse({
            sent: false,
            skipped: true,
            reason:
              'Missing NEXT_PUBLIC_FACEBOOK_PIXEL_ID or META_ACCESS_TOKEN in Worker environment',
            event_id: eventId,
            prepared_event: eventPayload,
          });
        }

        const graphBody = {
          data: [eventPayload],
          ...(testEventCode.trim() ? { test_event_code: testEventCode.trim() } : {}),
        };

        const graphRes = await fetch(
          `https://graph.facebook.com/v26.0/${encodeURIComponent(
            pixelId
          )}/events?access_token=${encodeURIComponent(accessToken)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(graphBody),
          }
        );
        const graphData = await graphRes.json().catch(() => ({}));
        return jsonResponse(
          {
            sent: graphRes.ok,
            event_id: eventId,
            response: graphData,
          },
          graphRes.ok ? 200 : graphRes.status
        );
      }

      // 0.2. Public Uploaded Media Asset Serving (/api/media/<id>) — immutable CDN-cacheable binary
      const mediaMatch = pathname.match(/^\/api\/media\/([a-zA-Z0-9._-]+)$/);
      if (mediaMatch && (method === 'GET' || method === 'HEAD')) {
        const asset = await loadMediaAssetFromD1(env.DB, mediaMatch[1]);
        if (!asset) {
          return new Response('Not Found', { status: 404 });
        }
        const binStr = atob(asset.data_base64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        return new Response(method === 'HEAD' ? null : bytes, {
          status: 200,
          headers: {
            'Content-Type': asset.mime_type || 'image/webp',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
      }

      // 0.5. Meta Commerce Catalog CSV Feed
      if (pathname === '/api/meta-catalog' && method === 'GET') {
        const escapeCell = (val: any) => {
          const str = String(val ?? '').replace(/\r?\n|\r/g, ' ').trim();
          if (str.includes('"') || str.includes(',') || str.includes('\n')) {
            return `"${str.replace(/"/g, '""')}"`;
          }
          return str;
        };
        const origin = 'https://rangerosh.com';
        const header = 'id,title,description,availability,condition,price,link,image_link,brand';
        const rows = (memoryState.products || [])
          .filter((p) => p && p.is_published)
          .map((p) => {
            const id = String(p.sku || p.id || '').trim();
            const title = String(p.title || p.name || '').trim();
            const description = String(
              p.overview || p.fabric_details || `${title} — Rang e Rosh Ladies Stitched Suit`
            ).trim();
            const avail = Number(p.inventory?.available_stock ?? 14) > 0 ? 'in stock' : 'out of stock';
            const price = `${Math.round(Number(p.effective_price ?? p.discounted_price ?? p.regular_price ?? 3499))} PKR`;
            const link = `${origin}/product/${encodeURIComponent(String(p.slug || p.id))}`;
            const rawImg = String(p.primary_image || '').trim();
            const imageLink = rawImg.startsWith('http')
              ? rawImg
              : `${origin}${rawImg.startsWith('/') ? '' : '/'}${encodeURI(rawImg)}`;
            return [
              escapeCell(id),
              escapeCell(title),
              escapeCell(description),
              escapeCell(avail),
              escapeCell('new'),
              escapeCell(price),
              escapeCell(link),
              escapeCell(imageLink),
              escapeCell('Rang e Rosh'),
            ].join(',');
          });
        const csv = [header, ...rows].join('\n');
        return new Response(csv, {
          status: 200,
          headers: {
            ...buildCorsHeaders(request),
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'inline; filename="rang-e-rosh-meta-catalog.csv"',
          },
        });
      }

      // Health check endpoint
      if (pathname === '/api/health' && method === 'GET') {
        return jsonResponse({
          ok: true,
          persisted: Boolean(env.DB),
          storage: env.DB ? 'cloudflare-d1' : 'memory',
          timestamp: new Date().toISOString(),
        });
      }

      // 1. Storefront Init (Public — redacted stock_status only, no internal stock counts)
      if (pathname === '/api/storefront/init' && method === 'GET') {
        const reviewStats = await getApprovedReviewStatsMap(env.DB);
        const published = attachReviewStats(
          memoryState.products.filter((p) => p.is_published),
          reviewStats
        ).map(toPublicProduct);
        const categories = Array.from(new Set(published.map((p) => p.category)));
        const safeSettings = {
          ...memoryState.settings,
          logo_url: /^data:/i.test(String(memoryState.settings?.logo_url || ''))
            ? OFFICIAL_LOGO_URL
            : memoryState.settings?.logo_url || OFFICIAL_LOGO_URL,
        };
        return jsonResponse({
          persisted: Boolean(env.DB),
          settings: safeSettings,
          products: published,
          categories,
        });
      }

      // 2. Public Products List (Redacted — stock_status per size only)
      if (pathname === '/api/products' && method === 'GET') {
        const reviewStats = await getApprovedReviewStatsMap(env.DB);
        let list = attachReviewStats(
          memoryState.products.filter((p) => p.is_published),
          reviewStats
        );
        const category = urlObj.searchParams.get('category');
        const availability = urlObj.searchParams.get('availability');
        const search = urlObj.searchParams.get('search');
        const sort = urlObj.searchParams.get('sort');

        if (category && category !== 'All') {
          list = list.filter((p) => p.category.toLowerCase() === category.toLowerCase());
        }
        if (availability === 'in_stock') {
          list = list.filter((p) => p.inventory.available_stock > 0);
        } else if (availability === 'out_of_stock') {
          list = list.filter((p) => p.inventory.available_stock <= 0);
        }
        if (search && search.trim()) {
          list = list.filter((p) => matchesWholeWordProductSearch(p, search));
        }
        if (sort === 'price_asc') {
          list.sort((a, b) => a.effective_price - b.effective_price);
        } else if (sort === 'price_desc') {
          list.sort((a, b) => b.effective_price - a.effective_price);
        }
        return jsonResponse({
          persisted: Boolean(env.DB),
          products: list.map(toPublicProduct),
        });
      }

      // 2.5 Product Reviews (Public GET approved only + POST validated pending)
      const revMatch = pathname.match(/^\/api\/products\/([^/]+)\/reviews$/);
      if (revMatch) {
        const slugKey = decodeURIComponent(revMatch[1]).toLowerCase();
        if (method === 'GET') {
          let approved: any[] = [];
          if (env.DB) {
            await ensureD1Schema(env.DB);
            const d1Revs = await env.DB.prepare(
              `SELECT * FROM product_reviews
               WHERE LOWER(product_slug) = ? AND status = 'approved'
               ORDER BY created_at DESC, rowid DESC`
            )
              .bind(slugKey)
              .all();
            approved = (d1Revs?.results || []).map(formatReviewRow);
          } else {
            approved = (memoryState.reviews[slugKey] || [])
              .filter((r: any) => r.status === 'approved')
              .map(formatReviewRow);
          }
          return jsonResponse({
            persisted: Boolean(env.DB),
            reviews: approved,
            summary: computeReviewSummary(approved),
          });
        }

        if (method === 'POST') {
          const productExists = memoryState.products.some(
            (p) => String(p.slug || '').toLowerCase() === slugKey
          );
          if (!productExists) {
            return jsonResponse({ error: 'Product not found.' }, 404);
          }

          const cleanName = sanitizeReviewInput(body.name ?? body.customer_name, 80);
          const cleanCity = sanitizeReviewInput(body.city ?? '', 80);
          const cleanText = sanitizeReviewInput(body.text ?? body.comment, 1200);
          const rawRating = Number(body.rating);
          const photoCheck = validateReviewPhotoUrl(body.photoUrl ?? body.photo_url);

          if (!cleanName || cleanName.length < 2) {
            return jsonResponse({ error: 'Please enter your name (at least 2 characters).' }, 400);
          }
          if (!Number.isInteger(rawRating) || rawRating < 1 || rawRating > 5) {
            return jsonResponse({ error: 'Please select a star rating between 1 and 5.' }, 400);
          }
          if (cleanText.length < 10 || cleanText.length > 1000) {
            return jsonResponse(
              { error: 'Review text must be between 10 and 1000 characters.' },
              400
            );
          }
          if (!photoCheck.ok) {
            return jsonResponse({ error: photoCheck.error }, 400);
          }

          const normText = cleanText.toLowerCase().replace(/\s+/g, ' ');
          const normName = cleanName.toLowerCase().replace(/\s+/g, ' ');

          if (env.DB) {
            await ensureD1Schema(env.DB);
            const existingRes = await env.DB.prepare(
              `SELECT id, customer_name, comment FROM product_reviews WHERE LOWER(product_slug) = ?`
            )
              .bind(slugKey)
              .all();
            const isDup = (existingRes?.results || []).some((row: any) => {
              const exText = String(row.comment || '').trim().toLowerCase().replace(/\s+/g, ' ');
              const exName = String(row.customer_name || '')
                .trim()
                .toLowerCase()
                .replace(/\s+/g, ' ');
              return exText === normText && (exName === normName || normText.length >= 15);
            });
            if (isDup) {
              return jsonResponse(
                { error: 'This review has already been submitted.' },
                409
              );
            }
          } else {
            const existingMem = memoryState.reviews[slugKey] || [];
            const isDup = existingMem.some((row: any) => {
              const exText = String(row.comment || row.text || '')
                .trim()
                .toLowerCase()
                .replace(/\s+/g, ' ');
              const exName = String(row.customer_name || row.name || '')
                .trim()
                .toLowerCase()
                .replace(/\s+/g, ' ');
              return exText === normText && (exName === normName || normText.length >= 15);
            });
            if (isDup) {
              return jsonResponse(
                { error: 'This review has already been submitted.' },
                409
              );
            }
          }

          const createdAt = new Date().toISOString();
          const id = `rev-${slugKey}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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

          if (env.DB) {
            await env.DB.prepare(
              `INSERT INTO product_reviews (
                id, product_slug, customer_name, city, rating, selected_size, title, comment, photo_url, status, verified, created_at
              ) VALUES (?, ?, ?, ?, ?, '', '', ?, ?, 'pending', 0, ?)`
            )
              .bind(
                newRev.id,
                newRev.product_slug,
                newRev.customer_name,
                newRev.city,
                newRev.rating,
                newRev.comment,
                newRev.photo_url,
                newRev.created_at
              )
              .run();
          } else {
            memoryState.reviews[slugKey] = [
              newRev,
              ...(memoryState.reviews[slugKey] || []),
            ];
          }

          return jsonResponse(
            {
              persisted: Boolean(env.DB),
              review: newRev,
              message: 'Thank you! Your review has been submitted and will appear once approved.',
            },
            201
          );
        }
      }

      // 3. Public Product Detail (Redacted — stock_status per size only)
      if (pathname.startsWith('/api/products/') && method === 'GET') {
        const slugOrId = decodeURIComponent(pathname.slice('/api/products/'.length));
        const reviewStats = await getApprovedReviewStatsMap(env.DB);
        const all = attachReviewStats(
          memoryState.products.filter((p) => p.is_published),
          reviewStats
        );
        const product = all.find(
          (p) => p.slug === slugOrId || String(p.id) === slugOrId
        );
        if (!product) return jsonResponse({ error: 'Product not found' }, 404);
        const relatedProducts = all.filter((p) => p.id !== product.id);
        return jsonResponse({
          persisted: Boolean(env.DB),
          product: toPublicProduct(product),
          relatedProducts: relatedProducts.map(toPublicProduct),
        });
      }

      // 4. Create Order (Atomic Transactional Stock Decrement in Normalized D1 product_variants)
      if (pathname === '/api/orders' && method === 'POST') {
        if (env.DB) {
          const result = await placeOrderAtomicallyInD1(
            env.DB,
            body,
            memoryState.settings,
            buildOrderWhatsAppLinks
          );
          if (!result.ok) {
            return jsonResponse({ error: result.error }, result.status);
          }
          // Refresh memory snapshot from D1 single source of truth
          memoryState.products = await loadAllProductsFromD1(env.DB);
          memoryState.orders.unshift(result.order);

          // Non-blocking server-side Meta Conversions API Purchase event (deduplicated via event_id = order_number)
          const capiPromise = sendMetaCapiPurchase(result.order, request, env, {
            fbp: body.meta_fbp,
            fbc: body.meta_fbc,
            eventSourceUrl: body.event_source_url,
          });
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(capiPromise);
          } else {
            capiPromise.catch(() => {});
          }

          return jsonResponse({ order: result.order, persisted: true }, 201);
        }

        // Memory-only fallback (when DB binding is unavailable)
        const customerName = String(body.customer_name || '').trim();
        const customerPhone = String(body.customer_phone || '').trim();
        const customerEmail = String(body.customer_email || '').trim();
        const shippingAddress = String(body.shipping_address || '').trim();
        const city = String(body.city || '').trim();
        const orderNotes = String(body.order_notes || '').trim();
        const paymentMethod = String(
          body.payment_method || 'Cash on Delivery (COD)'
        ).trim();
        const items = Array.isArray(body.items) ? body.items : [];

        if (!customerName) {
          return jsonResponse({ error: 'Customer full name is required.' }, 400);
        }
        if (customerPhone.replace(/\D/g, '').length < 10) {
          return jsonResponse(
            { error: 'A valid WhatsApp / mobile phone number is required.' },
            400
          );
        }
        if (!shippingAddress) {
          return jsonResponse({ error: 'Complete shipping address is required.' }, 400);
        }
        if (!city) {
          return jsonResponse({ error: 'City is required.' }, 400);
        }
        if (items.length === 0) {
          return jsonResponse(
            { error: 'Your cart is empty. Please add at least one item.' },
            400
          );
        }

        const qtyByProdSize = new Map<string, number>();
        for (const item of items) {
          const pid = Number(item.product_id);
          const qty = Number(item.quantity);
          if (!pid || !Number.isInteger(qty) || qty <= 0) {
            return jsonResponse({ error: 'Invalid product quantity in order.' }, 400);
          }
          const selSize = String(item.selected_size || '').trim();
          if (!selSize) {
            return jsonResponse({ error: 'Please select a size for every item.' }, 400);
          }
          const key = `${pid}::${selSize}`;
          qtyByProdSize.set(key, (qtyByProdSize.get(key) || 0) + qty);
        }

        for (const [key, totalReqQty] of qtyByProdSize.entries()) {
          const [pidStr, selSize] = key.split('::');
          const prod = memoryState.products.find((p) => p.id === Number(pidStr));
          if (!prod) {
            return jsonResponse({ error: 'Selected product is no longer available.' }, 400);
          }
          const sizeAvail = Number(prod.inventory.size_stock?.[selSize] ?? 0);
          if (sizeAvail <= 0) {
            return jsonResponse(
              { error: `"${prod.name}" (${selSize}) is currently sold out.` },
              400
            );
          }
          if (totalReqQty > sizeAvail) {
            return jsonResponse(
              { error: `Insufficient stock for "${prod.name}" (${selSize}).` },
              400
            );
          }
        }

        let subtotal = 0;
        const resolvedItems = items.map((item: any) => {
          const prod = memoryState.products.find(
            (p) => p.id === Number(item.product_id)
          )!;
          const qty = Number(item.quantity);
          const selSize = String(item.selected_size).trim();
          const matchedVariant = (prod.variants || []).find(
            (v: any) => v.size_label.toLowerCase() === selSize.toLowerCase()
          );
          const lineTotal = prod.effective_price * qty;
          subtotal += lineTotal;

          if (prod.inventory.size_stock) {
            prod.inventory.size_stock[selSize] = Math.max(
              0,
              Number(prod.inventory.size_stock[selSize] ?? 0) - qty
            );
            prod.inventory.available_stock = Object.values(prod.inventory.size_stock).reduce(
              (s: number, n: any) => s + Number(n || 0),
              0
            );
            prod.inventory.sold_quantity = Number(prod.inventory.sold_quantity || 0) + qty;
          }

          return {
            product_id: prod.id,
            variant_id: matchedVariant?.id ?? null,
            variant_sku: matchedVariant?.variant_sku || prod.sku,
            product_name: prod.name,
            product_sku: prod.sku,
            product_image: prod.primary_image,
            selected_size: selSize,
            selected_color: item.selected_color || prod.color_name,
            unit_price: prod.effective_price,
            quantity: qty,
            line_total: lineTotal,
          };
        });

        const shipping =
          memoryState.settings.free_shipping_threshold > 0 &&
          subtotal >= memoryState.settings.free_shipping_threshold
            ? 0
            : memoryState.settings.shipping_charges;
        const totalAmount = subtotal + shipping;
        const nextSeq = 1001 + memoryState.orders.length;
        const orderNumber = `RER-${nextSeq}`;
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

        const baseOrder = {
          id: memoryState.orders.length + 1,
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
        const newOrder: any = {
          ...baseOrder,
          ...buildOrderWhatsAppLinks(baseOrder, resolvedItems),
        };
        memoryState.orders.unshift(newOrder);

        // Non-blocking server-side Meta Conversions API Purchase event (deduplicated via event_id = order_number)
        const capiPromise = sendMetaCapiPurchase(newOrder, request, env, {
          fbp: body.meta_fbp,
          fbc: body.meta_fbc,
          eventSourceUrl: body.event_source_url,
        });
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(capiPromise);
        } else {
          capiPromise.catch(() => {});
        }

        return jsonResponse({ order: newOrder, persisted: false }, 201);
      }

      // 4.5 Payment / Order Webhook Handler (Verifies Raw Body Signature & Awaits DB Update)
      if (pathname === '/api/webhooks/payment' && method === 'POST') {
        const signature = request.headers.get('x-webhook-signature') || '';
        if (env.WEBHOOK_SECRET) {
          const expectedSig = crypto
            .createHmac('sha256', env.WEBHOOK_SECRET)
            .update(rawBodyText, 'utf8')
            .digest('hex');
          if (signature !== expectedSig) {
            console.error('[Cloudflare Worker Webhook Invalid Signature]', {
              signature,
            });
            return jsonResponse({ error: 'Invalid webhook signature' }, 401);
          }
        }

        const orderNumber = String(body.order_number || '').trim();
        const nextStatus = String(body.status || 'Confirmed').trim();
        if (!orderNumber) {
          return jsonResponse({ error: 'order_number is required in webhook payload' }, 400);
        }

        await loadOrdersFromD1IfAvailable(env.DB);
        const ord = memoryState.orders.find(
          (o) => o.order_number.toUpperCase() === orderNumber.toUpperCase()
        );
        if (!ord) {
          return jsonResponse({ error: `Order ${orderNumber} not found` }, 404);
        }

        ord.status = nextStatus;
        if (env.DB) {
          await env.DB.prepare(
            "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE order_number = ?"
          )
            .bind(nextStatus, ord.order_number)
            .run();
        }
        return jsonResponse({ received: true, order_number: ord.order_number, status: ord.status });
      }

      // 5. Order Lookup
      if (pathname.startsWith('/api/orders/lookup/') && method === 'GET') {
        await loadOrdersFromD1IfAvailable(env.DB);
        const orderNumber = decodeURIComponent(
          pathname.slice('/api/orders/lookup/'.length)
        );
        const order = memoryState.orders.find(
          (o) =>
            !o.deleted_at &&
            o.order_number.toUpperCase() === orderNumber.trim().toUpperCase()
        );
        if (!order) {
          return jsonResponse(
            { error: `No order found with ID "${orderNumber}".` },
            404
          );
        }
        return jsonResponse({ order });
      }

      // 6. Admin Login, Logout, Session Cookie & Password Change (Rate-Limited + Min 10-Char Password)
      if (pathname === '/api/admin/logout' && method === 'POST') {
        const secure = isSecureRequest(urlObj, request);
        return jsonResponse(
          { ok: true, message: 'Signed out.' },
          200,
          { 'Set-Cookie': clearAdminSessionCookie(secure) }
        );
      }

      if (pathname === '/api/admin/login' && method === 'POST') {
        if (!env.DB || !getWorkerJwtSecret(env, request)) {
          return jsonResponse(
            { error: 'Admin authentication is not properly configured on the server.' },
            503
          );
        }

        const clientIp = getClientIp(request);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const emailRateKey = email ? `email:${email}` : '';

        const [ipRateCheck, emailRateCheck] = await Promise.all([
          checkAdminRateLimit(env.DB, clientIp, 'login'),
          emailRateKey
            ? checkAdminRateLimit(env.DB, emailRateKey, 'login')
            : Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
        ]);

        if (!ipRateCheck.allowed || !emailRateCheck.allowed) {
          const retryAfter = Math.max(
            ipRateCheck.retryAfterSeconds,
            emailRateCheck.retryAfterSeconds
          );
          const mins = Math.max(1, Math.ceil(retryAfter / 60));
          return jsonResponse(
            {
              error: `Too many failed login attempts. Please try again in ${mins} minute(s).`,
            },
            429,
            { 'Retry-After': String(retryAfter) }
          );
        }

        const dbAdmin = email ? await findAdminUserByEmail(env.DB, email) : null;
        // Always execute PBKDF2 verification (constant-time even when email does not exist)
        const passwordValid = await verifyAdminPassword(password, dbAdmin?.password_hash);

        if (dbAdmin && Boolean(dbAdmin.is_active) && passwordValid) {
          await Promise.all([
            clearAdminRateLimit(env.DB, clientIp, 'login'),
            emailRateKey ? clearAdminRateLimit(env.DB, emailRateKey, 'login') : Promise.resolve(),
            recordAdminLoginSuccess(env.DB, dbAdmin.id),
          ]);

          const adminUser = {
            id: dbAdmin.id,
            email: dbAdmin.email,
            name: dbAdmin.name,
            role: dbAdmin.role,
          };
          const token = signAdminToken(
            { ...adminUser, tv: Number(dbAdmin.token_version || 1) },
            env,
            request
          );
          if (!token) {
            return jsonResponse({ error: 'Unable to issue session token.' }, 503);
          }
          const secure = isSecureRequest(urlObj, request);
          // Session delivered strictly via HttpOnly cookie — never expose raw token in JSON
          return jsonResponse(
            {
              admin: adminUser,
              persisted: true,
            },
            200,
            { 'Set-Cookie': buildAdminSessionCookie(token, secure) }
          );
        }

        const [ipFail, emailFail] = await Promise.all([
          recordAdminAuthFailure(env.DB, clientIp, 'login'),
          emailRateKey
            ? recordAdminAuthFailure(env.DB, emailRateKey, 'login')
            : Promise.resolve({ locked: false, attempts: 0, retryAfterSeconds: 0 }),
        ]);

        if (ipFail.locked || emailFail.locked) {
          const retryAfter = Math.max(ipFail.retryAfterSeconds, emailFail.retryAfterSeconds);
          const mins = Math.max(1, Math.ceil(retryAfter / 60));
          return jsonResponse(
            {
              error: `Too many failed login attempts. Account login is locked for ${mins} minute(s).`,
            },
            429,
            { 'Retry-After': String(retryAfter) }
          );
        }
        return jsonResponse({ error: 'Invalid admin email or password.' }, 401);
      }

      // Enforce D1-verified authentication & admin role for ALL protected /api/admin/* endpoints
      if (pathname.startsWith('/api/admin/')) {
        const authedAdmin = await verifyAdminSession(request, env);
        if (!authedAdmin) {
          return jsonResponse(
            { error: 'Authentication required. Please log in as Administrator.' },
            401
          );
        }
        const adminRole = String(authedAdmin.role || '').toLowerCase();
        if (adminRole !== 'super_admin' && adminRole !== 'admin') {
          return jsonResponse(
            { error: 'Forbidden: Administrator permissions are required.' },
            403
          );
        }

        if (pathname === '/api/admin/change-password' && method === 'POST') {
          const clientIp = getClientIp(request);
          const rateCheck = await checkAdminRateLimit(env.DB, clientIp, 'change_password');
          if (!rateCheck.allowed) {
            const mins = Math.max(1, Math.ceil(rateCheck.retryAfterSeconds / 60));
            return jsonResponse(
              {
                error: `Too many failed password change attempts. Please try again in ${mins} minute(s).`,
              },
              429,
              { 'Retry-After': String(rateCheck.retryAfterSeconds) }
            );
          }

          const currentPassword = String(body.current_password || '');
          const newPassword = String(body.new_password || '').trim();
          const dbAdmin = await findAdminUserById(env.DB, authedAdmin.id);
          if (!dbAdmin || !dbAdmin.is_active) {
            return jsonResponse({ error: 'Administrator account unavailable.' }, 403);
          }

          const validCurrent = await verifyAdminPassword(currentPassword, dbAdmin.password_hash);
          if (!validCurrent) {
            const failState = await recordAdminAuthFailure(env.DB, clientIp, 'change_password');
            if (failState.locked) {
              return jsonResponse(
                { error: 'Too many failed attempts. Please try again in 15 minutes.' },
                429,
                { 'Retry-After': String(failState.retryAfterSeconds) }
              );
            }
            return jsonResponse({ error: 'Current password is incorrect.' }, 401);
          }

          if (newPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
            return jsonResponse(
              {
                error: `New password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters long.`,
              },
              400
            );
          }
          if (newPassword === currentPassword) {
            return jsonResponse(
              { error: 'New password must be different from your current password.' },
              400
            );
          }

          await clearAdminRateLimit(env.DB, clientIp, 'change_password');
          const newHash = await hashAdminPassword(newPassword);
          const nextTokenVersion = await updateAdminPasswordInD1(env.DB, dbAdmin.id, newHash);
          const freshToken = signAdminToken(
            {
              id: dbAdmin.id,
              email: dbAdmin.email,
              name: dbAdmin.name,
              role: dbAdmin.role,
              tv: nextTokenVersion,
            },
            env,
            request
          );
          const secure = isSecureRequest(urlObj, request);
          return jsonResponse(
            {
              message:
                'Password updated successfully! All other active sessions for this account have been signed out.',
              persisted: true,
            },
            200,
            freshToken ? { 'Set-Cookie': buildAdminSessionCookie(freshToken, secure) } : undefined
          );
        }

        if (pathname === '/api/admin/logout-all' && method === 'POST') {
          await revokeAdminSessionsInD1(env.DB, authedAdmin.id);
          const secure = isSecureRequest(urlObj, request);
          return jsonResponse(
            { ok: true, message: 'Signed out of all devices.' },
            200,
            { 'Set-Cookie': clearAdminSessionCookie(secure) }
          );
        }

        if (pathname === '/api/admin/users' && method === 'GET') {
          const users = await listAdminUsers(env.DB);
          return jsonResponse({ users });
        }

        const revokeMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/revoke-sessions$/);
        if (revokeMatch && method === 'POST') {
          if (adminRole !== 'super_admin' && Number(revokeMatch[1]) !== authedAdmin.id) {
            return jsonResponse({ error: 'Forbidden: Super Admin permission required.' }, 403);
          }
          const targetId = Number(revokeMatch[1]);
          const target = await findAdminUserById(env.DB, targetId);
          if (!target) {
            return jsonResponse({ error: 'Admin account not found.' }, 404);
          }
          await revokeAdminSessionsInD1(env.DB, targetId);
          const secure = isSecureRequest(urlObj, request);
          const isSelf = targetId === authedAdmin.id;
          return jsonResponse(
            {
              ok: true,
              revoked_self: isSelf,
              message: isSelf
                ? 'All your sessions have been revoked. Please sign in again.'
                : `All active sessions for ${target.email} have been revoked.`,
            },
            200,
            isSelf ? { 'Set-Cookie': clearAdminSessionCookie(secure) } : undefined
          );
        }

        if (pathname === '/api/admin/me' && method === 'GET') {
          return jsonResponse({
            admin: {
              id: authedAdmin.id,
              email: authedAdmin.email,
              name: authedAdmin.name,
              role: authedAdmin.role,
            },
            persisted: Boolean(env.DB),
          });
        }

        // 7. Admin Dashboard
        if (pathname === '/api/admin/dashboard' && method === 'GET') {
          await loadOrdersFromD1IfAvailable(env.DB);
          const range = urlObj.searchParams.get('range') || 'all';
          const nowMs = Date.now();
          const daysLimit =
            range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : null;
          const cutoffMs = daysLimit ? nowMs - daysLimit * 24 * 60 * 60 * 1000 : null;

          const activeOrders = memoryState.orders.filter((o) => !o.deleted_at);
          const filteredOrders = cutoffMs
            ? activeOrders.filter((o) => {
                const t = new Date(String(o.created_at || '').replace(' ', 'T')).getTime();
                return !isNaN(t) && t >= cutoffMs;
              })
            : activeOrders;

          const confirmedStatuses = ['Confirmed', 'Processing', 'Shipped', 'Delivered'];
          const confirmedOrders = filteredOrders.filter((o) =>
            confirmedStatuses.includes(o.status)
          );
          const pendingOrders = filteredOrders.filter((o) => o.status === 'Pending');
          const cancelledOrders = filteredOrders.filter(
            (o) => o.status === 'Cancelled'
          );
          const totalSales = confirmedOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
          const pendingSales = pendingOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
          const lowStock = memoryState.products.filter(
            (p) => p.inventory.stock_status === 'Low Stock'
          );
          const outOfStock = memoryState.products.filter(
            (p) => p.inventory.stock_status === 'Out of Stock'
          );

          // Daily analytics breakdown grouped by YYYY-MM-DD
          const dailyMap = new Map<string, { date: string; order_count: number; revenue: number }>();
          for (const o of filteredOrders) {
            const day = String(o.created_at || '').slice(0, 10);
            if (!day) continue;
            const entry = dailyMap.get(day) || { date: day, order_count: 0, revenue: 0 };
            entry.order_count += 1;
            if (o.status !== 'Cancelled') {
              entry.revenue += Number(o.total_amount || 0);
            }
            dailyMap.set(day, entry);
          }
          const dailyAnalytics = Array.from(dailyMap.values())
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(-30);

          return jsonResponse({
            persisted: Boolean(env.DB),
            summary: {
              total_products: memoryState.products.length,
              total_orders: filteredOrders.length,
              pending_orders: pendingOrders.length,
              confirmed_orders: confirmedOrders.length,
              cancelled_orders: cancelledOrders.length,
              total_sales: totalSales,
              pending_sales: pendingSales,
              low_stock_count: lowStock.length,
              out_of_stock_count: outOfStock.length,
            },
            low_stock_products: lowStock,
            out_of_stock_products: outOfStock,
            top_selling_products: [...memoryState.products].sort(
              (a, b) => b.inventory.sold_quantity - a.inventory.sold_quantity
            ),
            daily_analytics: dailyAnalytics,
            recent_orders: filteredOrders.slice(0, 15),
          });
        }

        // 8. Admin Products CRUD
        if (pathname === '/api/admin/products' && method === 'GET') {
          const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();
          const category = (urlObj.searchParams.get('category') || '').trim();
          const pageParam = urlObj.searchParams.get('page')
            ? Math.max(1, Number(urlObj.searchParams.get('page')) || 1)
            : null;
          const limitParam = urlObj.searchParams.get('limit')
            ? Math.min(100, Math.max(1, Number(urlObj.searchParams.get('limit')) || 20))
            : null;

          const categories = Array.from(
            new Set(memoryState.products.map((p) => p.category).filter(Boolean))
          );
          let list = [...memoryState.products];
          if (category && category !== 'All') {
            list = list.filter((p) => p.category.toLowerCase() === category.toLowerCase());
          }
          if (search) {
            list = list.filter(
              (p) =>
                p.name.toLowerCase().includes(search) ||
                p.sku.toLowerCase().includes(search) ||
                p.category.toLowerCase().includes(search) ||
                p.color_name.toLowerCase().includes(search)
            );
          }

          const total = list.length;
          if (pageParam && limitParam) {
            const totalPages = Math.max(1, Math.ceil(total / limitParam));
            const safePage = Math.min(pageParam, totalPages);
            const start = (safePage - 1) * limitParam;
            return jsonResponse({
              persisted: Boolean(env.DB),
              products: list.slice(start, start + limitParam),
              categories,
              pagination: { page: safePage, limit: limitParam, total, total_pages: totalPages },
            });
          }

          return jsonResponse({
            persisted: Boolean(env.DB),
            products: list,
            categories,
            pagination: { page: 1, limit: Math.max(total, 1), total, total_pages: 1 },
          });
        }

        if (pathname === '/api/admin/products' && method === 'POST') {
          if (env.DB) {
            const created = await createProductInD1(env.DB, body, authedAdmin.name);
            if (!created.ok) return jsonResponse({ error: created.error }, created.status);
            memoryState.products = await loadAllProductsFromD1(env.DB);
            return jsonResponse({ persisted: true, product: created.product }, 201);
          }
          if (!body.name || !String(body.name).trim()) {
            return jsonResponse({ error: 'Product name is required.' }, 400);
          }
          const newId =
            memoryState.products.reduce((max, p) => Math.max(max, p.id), 0) + 1;
          const baseSlug =
            String(body.name || `product-${newId}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '') || `product-${newId}`;
          let slug = baseSlug;
          let slugCounter = 2;
          while (memoryState.products.some((p) => p.slug === slug)) {
            slug = `${baseSlug}-${slugCounter++}`;
          }

          const sizeStock =
            body.size_stock || distributeStock(Number(body.available_stock) || 12);
          const totalStock = Object.values(sizeStock).reduce(
            (s: number, n: any) => s + Number(n || 0),
            0
          );
          const regPrice = Number(body.regular_price) || 0;
          if (regPrice <= 0) {
            return jsonResponse({ error: 'Regular price must be greater than 0.' }, 400);
          }
          const discPrice =
            body.discounted_price !== null &&
            body.discounted_price !== undefined &&
            body.discounted_price !== ''
              ? Number(body.discounted_price)
              : null;
          if (discPrice !== null && (isNaN(discPrice) || discPrice <= 0 || discPrice >= regPrice)) {
            return jsonResponse(
              {
                error:
                  'Discounted price must be greater than 0 and less than the regular price.',
              },
              400
            );
          }
          const cleanSku = String(body.sku || `RER-PRET-0${newId}`)
            .trim()
            .toUpperCase();
          if (
            memoryState.products.some(
              (p) => String(p.sku || '').toUpperCase() === cleanSku
            )
          ) {
            return jsonResponse(
              { error: `A product with SKU "${cleanSku}" already exists.` },
              400
            );
          }
          const effPrice = discPrice && discPrice < regPrice ? discPrice : regPrice;
          const imgs = Array.isArray(body.images) ? body.images.filter(Boolean) : [];

          const newProd = {
            id: newId,
            slug,
            sku: cleanSku,
            name: String(body.name).trim(),
            collection_name: body.collection_name || 'Rang e Rosh Pret Collection',
            category: body.category || '2-Piece Stitched Suit',
            regular_price: regPrice,
            discounted_price: discPrice,
            effective_price: effPrice,
            overview: body.overview || '',
            product_type_detail:
              body.product_type_detail || '2-Piece Stitched Suit (Shirt + Trouser)',
            color_name: body.color_name || '',
            fabric: body.fabric || '',
            fit: body.fit || 'Relaxed / Straight Fit',
            embroidered_details: body.embroidered_details || '',
            suit_stitching: body.suit_stitching || '',
            outfit_architecture: body.outfit_architecture || '',
            wash_care: body.wash_care || '',
            color_disclaimer: body.color_disclaimer || '',
            video_url: body.video_url || null,
            is_featured: Boolean(body.is_featured),
            is_new_arrival: Boolean(body.is_new_arrival),
            is_published: Boolean(body.is_published),
            sort_order: memoryState.products.length + 1,
            primary_image: imgs[0] || memoryState.settings.logo_url || OFFICIAL_LOGO_URL,
            secondary_image:
              imgs[1] || imgs[0] || memoryState.settings.logo_url || OFFICIAL_LOGO_URL,
            images: imgs.map((url: string, idx: number) => ({
              id: idx + 1,
              image_url: url,
              alt_text: `${body.name} View ${idx + 1}`,
              sort_order: idx,
              is_primary: idx === 0 ? 1 : 0,
            })),
            variants: makeVariants(body.color_name || ''),
            sizes: [...STANDARD_SIZES],
            colors: [body.color_name || 'Standard'],
            inventory: {
              available_stock: totalStock,
              reserved_stock: 0,
              sold_quantity: 0,
              low_stock_threshold: Math.max(1, Number(body.low_stock_threshold) || 5),
              stock_status: computeStockStatus(
                totalStock,
                Math.max(1, Number(body.low_stock_threshold) || 5)
              ),
              size_stock: sizeStock,
              updated_at: new Date().toISOString(),
            },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };

          memoryState.products.push(newProd);
          if (body.sort_order !== undefined && body.sort_order !== null && body.sort_order !== '') {
            const reqPos = Math.floor(Number(body.sort_order));
            if (!isNaN(reqPos) && reqPos >= 1) {
              memoryState.products = moveProductToPosition(memoryState.products, newProd.id, reqPos);
            }
          } else {
            memoryState.products = normalizeProductPositions(memoryState.products);
          }
          const createdFinal =
            memoryState.products.find((p) => p.id === newProd.id) || newProd;
          memoryState.transactions.unshift({
            id: Date.now(),
            product_id: createdFinal.id,
            product_name: createdFinal.name,
            product_sku: createdFinal.sku,
            order_id: null,
            order_number: null,
            change_type: 'initial_seed',
            quantity_delta: totalStock,
            previous_available: 0,
            new_available: totalStock,
            previous_reserved: 0,
            new_reserved: 0,
            note: `Product created with initial stock of ${totalStock}`,
            performed_by: authedAdmin.name,
            created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
          });

          await saveAppStateToD1(env.DB, 'products', memoryState.products);
          await saveAppStateToD1(env.DB, 'transactions', memoryState.transactions);
          return jsonResponse({ persisted: Boolean(env.DB), product: createdFinal }, 201);
        }

        if (pathname === '/api/admin/products/reorder' && method === 'PUT') {
          const rawIds = body?.orderedIds;
          if (!Array.isArray(rawIds) || rawIds.length === 0) {
            return jsonResponse(
              { error: 'orderedIds must be a non-empty array of product IDs.' },
              400
            );
          }
          if (env.DB) {
            memoryState.products = await reorderProductsInD1(env.DB, rawIds);
            return jsonResponse({ persisted: true, products: memoryState.products });
          }
          memoryState.products = reorderProductsByIds(memoryState.products, rawIds);
          return jsonResponse({
            persisted: false,
            products: memoryState.products,
          });
        }

        if (pathname.startsWith('/api/admin/products/') && method === 'PUT') {
          const id = Number(pathname.slice('/api/admin/products/'.length));
          if (env.DB) {
            const updatedRes = await updateProductInD1(env.DB, id, body, authedAdmin.name);
            if (!updatedRes.ok) {
              return jsonResponse({ error: updatedRes.error }, updatedRes.status);
            }
            memoryState.products = await loadAllProductsFromD1(env.DB);
            return jsonResponse({ persisted: true, product: updatedRes.product });
          }
          const idx = memoryState.products.findIndex((p) => p.id === id);
          if (idx === -1) return jsonResponse({ error: 'Product not found' }, 404);
          const existing = memoryState.products[idx];

          const regPrice =
            body.regular_price !== undefined
              ? Number(body.regular_price)
              : existing.regular_price;
          if (isNaN(regPrice) || regPrice <= 0) {
            return jsonResponse({ error: 'Regular price must be greater than 0.' }, 400);
          }

          const discPrice =
            body.discounted_price !== undefined
              ? body.discounted_price !== null && body.discounted_price !== ''
                ? Number(body.discounted_price)
                : null
              : existing.discounted_price;
          if (discPrice !== null && (isNaN(discPrice) || discPrice <= 0 || discPrice >= regPrice)) {
            return jsonResponse(
              {
                error:
                  'Discounted price must be greater than 0 and less than the regular price.',
              },
              400
            );
          }

          const cleanSku = String(body.sku ?? existing.sku).trim().toUpperCase();
          if (
            memoryState.products.some(
              (p) => p.id !== id && String(p.sku || '').toUpperCase() === cleanSku
            )
          ) {
            return jsonResponse(
              { error: `Another product already uses SKU "${cleanSku}".` },
              400
            );
          }

          const effPrice = discPrice && discPrice < regPrice ? discPrice : regPrice;

          const prevAvail = existing.inventory.available_stock;
          const sizeStock = body.size_stock
            ? { ...existing.inventory.size_stock, ...body.size_stock }
            : existing.inventory.size_stock ||
              distributeStock(existing.inventory.available_stock);
          const totalStock = Object.values(sizeStock).reduce(
            (s: number, n: any) => s + Number(n || 0),
            0
          );
          const imgs = Array.isArray(body.images)
            ? body.images.filter(Boolean).map((url: string, i: number) => ({
                id: i + 1,
                image_url: url,
                alt_text: `${body.name || existing.name} View ${i + 1}`,
                sort_order: i,
                is_primary: i === 0 ? 1 : 0,
              }))
            : existing.images;

          const threshold =
            body.low_stock_threshold !== undefined
              ? Math.max(1, Number(body.low_stock_threshold))
              : existing.inventory.low_stock_threshold;

          const updated = {
            ...existing,
            ...body,
            id: existing.id,
            sku: cleanSku,
            regular_price: regPrice,
            discounted_price: discPrice,
            effective_price: effPrice,
            primary_image: imgs[0]?.image_url || existing.primary_image,
            secondary_image:
              imgs[1]?.image_url || imgs[0]?.image_url || existing.secondary_image,
            images: imgs,
            sizes: [...STANDARD_SIZES],
            colors: Array.isArray(body.colors) && body.colors.length > 0
              ? body.colors
              : [body.color_name || existing.color_name || 'Standard'],
            inventory: {
              ...existing.inventory,
              available_stock: totalStock,
              low_stock_threshold: threshold,
              size_stock: sizeStock,
              stock_status: computeStockStatus(totalStock, threshold),
              updated_at: new Date().toISOString(),
            },
            updated_at: new Date().toISOString(),
          };

          memoryState.products[idx] = updated;
          if (body.sort_order !== undefined && body.sort_order !== null && body.sort_order !== '') {
            const reqPos = Math.floor(Number(body.sort_order));
            if (!isNaN(reqPos) && reqPos >= 1) {
              memoryState.products = moveProductToPosition(memoryState.products, updated.id, reqPos);
            }
          } else {
            memoryState.products = normalizeProductPositions(memoryState.products);
          }
          const finalUpdated =
            memoryState.products.find((p) => p.id === updated.id) || updated;
          if (totalStock !== prevAvail) {
            memoryState.transactions.unshift({
              id: Date.now(),
              product_id: finalUpdated.id,
              product_name: finalUpdated.name,
              product_sku: finalUpdated.sku,
              order_id: null,
              order_number: null,
              change_type: 'manual_adjustment',
              quantity_delta: totalStock - prevAvail,
              previous_available: prevAvail,
              new_available: totalStock,
              previous_reserved: finalUpdated.inventory.reserved_stock,
              new_reserved: finalUpdated.inventory.reserved_stock,
              note: `Stock updated via Product Editor`,
              performed_by: authedAdmin.name,
              created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
            });
          }

          await saveAppStateToD1(env.DB, 'products', memoryState.products);
          await saveAppStateToD1(env.DB, 'transactions', memoryState.transactions);
          return jsonResponse({ persisted: Boolean(env.DB), product: finalUpdated });
        }

        if (pathname.startsWith('/api/admin/products/') && method === 'DELETE') {
          const id = Number(pathname.slice('/api/admin/products/'.length));
          if (env.DB) {
            const removed = await deleteProductInD1(env.DB, id);
            if (!removed) return jsonResponse({ error: 'Product not found' }, 404);
            memoryState.products = await loadAllProductsFromD1(env.DB);
            return jsonResponse({
              persisted: true,
              message: 'Product deleted successfully.',
            });
          }
          const exists = memoryState.products.some((p) => p.id === id);
          if (!exists) return jsonResponse({ error: 'Product not found' }, 404);
          memoryState.products = normalizeProductPositions(
            memoryState.products.filter((p) => p.id !== id)
          );
          await saveAppStateToD1(env.DB, 'products', memoryState.products);
          return jsonResponse({
            persisted: Boolean(env.DB),
            message: 'Product deleted successfully.',
          });
        }

        // 9. Admin Inventory
        if (pathname === '/api/admin/inventory' && method === 'GET') {
          const txPage = Math.max(1, Number(urlObj.searchParams.get('tx_page')) || 1);
          const txLimit = Math.min(100, Math.max(1, Number(urlObj.searchParams.get('tx_limit')) || 25));
          const totalTx = memoryState.transactions.length;
          const totalTxPages = Math.max(1, Math.ceil(totalTx / txLimit));
          const safeTxPage = Math.min(txPage, totalTxPages);
          const start = (safeTxPage - 1) * txLimit;
          return jsonResponse({
            persisted: Boolean(env.DB),
            products: memoryState.products,
            transactions: memoryState.transactions.slice(start, start + txLimit),
            tx_pagination: {
              page: safeTxPage,
              limit: txLimit,
              total: totalTx,
              total_pages: totalTxPages,
            },
          });
        }

        const invMatch = pathname.match(/^\/api\/admin\/inventory\/(\d+)\/adjust$/);
        if (invMatch && method === 'POST') {
          const productId = Number(invMatch[1]);
          if (env.DB) {
            const adj = await adjustProductStockInD1(env.DB, productId, body, authedAdmin.name);
            if (!adj.ok) return jsonResponse({ error: adj.error }, adj.status);
            memoryState.products = await loadAllProductsFromD1(env.DB);
            memoryState.transactions = await loadInventoryTransactionsFromD1(env.DB, 200);
            return jsonResponse({ persisted: true, product: adj.product });
          }
          const idx = memoryState.products.findIndex((p) => p.id === productId);
          if (idx === -1) return jsonResponse({ error: 'Product not found' }, 404);
          const prod = memoryState.products[idx];
          const prevAvail = prod.inventory.available_stock;
          const sizeStock = {
            ...(prod.inventory.size_stock || distributeStock(prevAvail)),
          };
          const rawQty = Number(body.quantity);

          if (body.size_stock && typeof body.size_stock === 'object') {
            for (const s of STANDARD_SIZES) {
              if (body.size_stock[s] !== undefined) {
                const v = Number(body.size_stock[s]);
                if (isNaN(v) || v < 0) {
                  return jsonResponse(
                    { error: `Stock quantity for ${s} cannot be negative.` },
                    400
                  );
                }
                sizeStock[s] = Math.floor(v);
              }
            }
          } else if (body.size && STANDARD_SIZES.includes(body.size)) {
            const cur = Number(sizeStock[body.size] ?? 0);
            if (body.mode === 'set') {
              if (isNaN(rawQty) || rawQty < 0) {
                return jsonResponse(
                  { error: `Stock quantity for ${body.size} cannot be negative.` },
                  400
                );
              }
              sizeStock[body.size] = Math.floor(rawQty);
            } else if (body.mode === 'increase') {
              if (isNaN(rawQty) || rawQty <= 0) {
                return jsonResponse({ error: 'Increase amount must be greater than 0.' }, 400);
              }
              sizeStock[body.size] = cur + Math.floor(rawQty);
            } else if (body.mode === 'decrease') {
              if (isNaN(rawQty) || rawQty <= 0) {
                return jsonResponse({ error: 'Decrease amount must be greater than 0.' }, 400);
              }
              if (cur - Math.floor(rawQty) < 0) {
                return jsonResponse(
                  { error: `Cannot decrease ${body.size} stock below 0.` },
                  400
                );
              }
              sizeStock[body.size] = cur - Math.floor(rawQty);
            }
          } else {
            let nextTotal = prevAvail;
            if (body.mode === 'set') {
              if (isNaN(rawQty) || rawQty < 0) {
                return jsonResponse({ error: 'Stock quantity cannot be negative.' }, 400);
              }
              nextTotal = Math.floor(rawQty);
            } else if (body.mode === 'increase') {
              if (isNaN(rawQty) || rawQty <= 0) {
                return jsonResponse({ error: 'Increase amount must be greater than 0.' }, 400);
              }
              nextTotal = prevAvail + Math.floor(rawQty);
            } else if (body.mode === 'decrease') {
              if (isNaN(rawQty) || rawQty <= 0) {
                return jsonResponse({ error: 'Decrease amount must be greater than 0.' }, 400);
              }
              if (prevAvail - Math.floor(rawQty) < 0) {
                return jsonResponse(
                  { error: 'Cannot decrease available stock below 0.' },
                  400
                );
              }
              nextTotal = prevAvail - Math.floor(rawQty);
            }
            Object.assign(sizeStock, distributeStock(nextTotal));
          }

          const newAvail = Object.values(sizeStock).reduce(
            (s: number, n: any) => s + Number(n || 0),
            0
          );
          const threshold =
            body.low_stock_threshold !== undefined
              ? Math.max(1, Number(body.low_stock_threshold))
              : prod.inventory.low_stock_threshold;

          prod.inventory = {
            ...prod.inventory,
            available_stock: newAvail,
            low_stock_threshold: threshold,
            size_stock: sizeStock,
            stock_status: computeStockStatus(newAvail, threshold),
            updated_at: new Date().toISOString(),
          };

          memoryState.transactions.unshift({
            id: Date.now(),
            product_id: prod.id,
            product_name: prod.name,
            product_sku: prod.sku,
            order_id: null,
            order_number: null,
            change_type: newAvail >= prevAvail ? 'restock' : 'manual_adjustment',
            quantity_delta: newAvail - prevAvail,
            previous_available: prevAvail,
            new_available: newAvail,
            previous_reserved: prod.inventory.reserved_stock,
            new_reserved: prod.inventory.reserved_stock,
            note: body.note || `Adjusted ${body.size || 'stock'} (${body.mode})`,
            performed_by: authedAdmin.name,
            created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
          });

          memoryState.products[idx] = prod;
          await saveAppStateToD1(env.DB, 'products', memoryState.products);
          await saveAppStateToD1(env.DB, 'transactions', memoryState.transactions);
          return jsonResponse({ persisted: Boolean(env.DB), product: prod });
        }

        // 10. Admin Orders
        if (pathname === '/api/admin/orders' && method === 'GET') {
          await loadOrdersFromD1IfAvailable(env.DB);
          let orders = memoryState.orders.filter((o) => !o.deleted_at);
          const status = urlObj.searchParams.get('status');
          const search = urlObj.searchParams.get('search');
          const dateFrom = urlObj.searchParams.get('date_from');
          const dateTo = urlObj.searchParams.get('date_to');
          const pageParam = urlObj.searchParams.get('page');
          const limitParam = urlObj.searchParams.get('limit');
          if (status && status !== 'All') {
            orders = orders.filter((o) => o.status === status);
          }
          if (dateFrom) {
            orders = orders.filter((o) => String(o.created_at || '').slice(0, 10) >= dateFrom);
          }
          if (dateTo) {
            orders = orders.filter((o) => String(o.created_at || '').slice(0, 10) <= dateTo);
          }
          if (search && search.trim()) {
            const q = search.trim().toLowerCase();
            orders = orders.filter(
              (o) =>
                String(o.order_number || '').toLowerCase().includes(q) ||
                String(o.customer_name || '').toLowerCase().includes(q) ||
                String(o.customer_phone || '').toLowerCase().includes(q) ||
                String(o.city || '').toLowerCase().includes(q)
            );
          }
          const total = orders.length;
          const hasPagination = Boolean(pageParam || limitParam);
          const parsedLimit = hasPagination
            ? Math.min(100, Math.max(1, Number(limitParam) || 15))
            : Math.max(total, 1);
          const totalPages = Math.max(1, Math.ceil(total / parsedLimit));
          const parsedPage = hasPagination
            ? Math.min(Math.max(1, Number(pageParam) || 1), totalPages)
            : 1;
          const start = (parsedPage - 1) * parsedLimit;
          const pagedOrders = hasPagination ? orders.slice(start, start + parsedLimit) : orders;

          return jsonResponse({
            persisted: Boolean(env.DB),
            orders: pagedOrders,
            pagination: {
              page: parsedPage,
              limit: parsedLimit,
              total,
              total_pages: totalPages,
            },
          });
        }

        const orderStatusMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
        if (orderStatusMatch && method === 'PATCH') {
          await loadOrdersFromD1IfAvailable(env.DB);
          const id = Number(orderStatusMatch[1]);
          const idx = memoryState.orders.findIndex((o) => o.id === id && !o.deleted_at);
          if (idx === -1) return jsonResponse({ error: 'Order not found' }, 404);
          const order = memoryState.orders[idx];
          const status = body.status;
          const validStatuses = [
            'Pending',
            'Confirmed',
            'Processing',
            'Shipped',
            'Delivered',
            'Cancelled',
          ];
          if (!status || !validStatuses.includes(status)) {
            return jsonResponse({ error: 'Invalid order status.' }, 400);
          }

          if (env.DB) {
            const statusRes = await updateOrderStatusInD1(env.DB, order, status, authedAdmin.name);
            if (!statusRes.ok) {
              return jsonResponse({ error: statusRes.error }, statusRes.status);
            }
            order.status = status;
            order.stock_deducted = statusRes.stock_deducted;
            order.stock_reserved = statusRes.stock_reserved;
            order.stock_restored = statusRes.stock_restored;
            order.updated_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
            const refreshedOrder = {
              ...order,
              ...buildOrderWhatsAppLinks(order, order.items || []),
            };
            memoryState.orders[idx] = refreshedOrder;
            memoryState.products = await loadAllProductsFromD1(env.DB);
            memoryState.transactions = await loadInventoryTransactionsFromD1(env.DB, 200);
            return jsonResponse({ persisted: true, order: refreshedOrder });
          }

          const isConfirming = [
            'Confirmed',
            'Processing',
            'Shipped',
            'Delivered',
          ].includes(status);
          const isCancelling = status === 'Cancelled';

          if (isConfirming && !order.stock_deducted) {
            for (const item of order.items || []) {
              const p = memoryState.products.find((pr) => pr.id === item.product_id);
              if (p && p.inventory.available_stock < item.quantity) {
                return jsonResponse(
                  {
                    error: `Cannot confirm order: Insufficient stock for "${p.name}". Available: ${p.inventory.available_stock}, Required: ${item.quantity}.`,
                  },
                  400
                );
              }
            }

            for (const item of order.items || []) {
              const p = memoryState.products.find((pr) => pr.id === item.product_id);
              if (p && p.inventory.size_stock) {
                const prevAvail = p.inventory.available_stock;
                const prevRes = p.inventory.reserved_stock;
                const sz = item.selected_size || 'Small';
                p.inventory.size_stock[sz] = Math.max(
                  0,
                  (p.inventory.size_stock[sz] || 0) - item.quantity
                );
                p.inventory.available_stock = Object.values(p.inventory.size_stock).reduce(
                  (s: number, n: any) => s + Number(n || 0),
                  0
                );
                p.inventory.sold_quantity += item.quantity;
                p.inventory.reserved_stock = Math.max(
                  0,
                  p.inventory.reserved_stock - item.quantity
                );
                p.inventory.stock_status = computeStockStatus(
                  p.inventory.available_stock,
                  p.inventory.low_stock_threshold
                );
                memoryState.transactions.unshift({
                  id: Date.now() + p.id,
                  product_id: p.id,
                  product_name: p.name,
                  product_sku: p.sku,
                  order_id: order.id,
                  order_number: order.order_number,
                  change_type: 'order_confirmed',
                  quantity_delta: -item.quantity,
                  previous_available: prevAvail,
                  new_available: p.inventory.available_stock,
                  previous_reserved: prevRes,
                  new_reserved: p.inventory.reserved_stock,
                  note: `Order #${order.order_number} confirmed (${status}) — deducted ${item.quantity} unit(s)`,
                  performed_by: authedAdmin.name,
                  created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                });
              }
            }
            order.stock_deducted = true;
            order.stock_reserved = false;
            order.stock_restored = false;
          } else if (isCancelling) {
            if (!order.stock_restored) {
              for (const item of order.items || []) {
                const p = memoryState.products.find((pr) => pr.id === item.product_id);
                if (p && p.inventory.size_stock) {
                  const prevAvail = p.inventory.available_stock;
                  const prevRes = p.inventory.reserved_stock;
                  const sz = item.selected_size || 'Small';
                  if (order.stock_deducted) {
                    p.inventory.size_stock[sz] = (p.inventory.size_stock[sz] || 0) + item.quantity;
                    p.inventory.available_stock = Object.values(p.inventory.size_stock).reduce(
                      (s: number, n: any) => s + Number(n || 0),
                      0
                    );
                    p.inventory.sold_quantity = Math.max(0, p.inventory.sold_quantity - item.quantity);
                    p.inventory.stock_status = computeStockStatus(
                      p.inventory.available_stock,
                      p.inventory.low_stock_threshold
                    );
                    memoryState.transactions.unshift({
                      id: Date.now() + p.id,
                      product_id: p.id,
                      product_name: p.name,
                      product_sku: p.sku,
                      order_id: order.id,
                      order_number: order.order_number,
                      change_type: 'order_cancelled',
                      quantity_delta: item.quantity,
                      previous_available: prevAvail,
                      new_available: p.inventory.available_stock,
                      previous_reserved: prevRes,
                      new_reserved: prevRes,
                      note: `Order #${order.order_number} cancelled — restored ${item.quantity} unit(s)`,
                      performed_by: authedAdmin.name,
                      created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    });
                  } else if (order.stock_reserved) {
                    p.inventory.reserved_stock = Math.max(
                      0,
                      p.inventory.reserved_stock - item.quantity
                    );
                    memoryState.transactions.unshift({
                      id: Date.now() + p.id,
                      product_id: p.id,
                      product_name: p.name,
                      product_sku: p.sku,
                      order_id: order.id,
                      order_number: order.order_number,
                      change_type: 'order_cancelled',
                      quantity_delta: 0,
                      previous_available: prevAvail,
                      new_available: prevAvail,
                      previous_reserved: prevRes,
                      new_reserved: p.inventory.reserved_stock,
                      note: `Pending Order #${order.order_number} cancelled — released ${item.quantity} reserved unit(s)`,
                      performed_by: authedAdmin.name,
                      created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    });
                  }
                }
              }
            }
            order.stock_deducted = false;
            order.stock_reserved = false;
            order.stock_restored = true;
          }

          order.status = status;
          order.updated_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
          const refreshedOrder = {
            ...order,
            ...buildOrderWhatsAppLinks(order, order.items || []),
          };
          memoryState.orders[idx] = refreshedOrder;

          if (env.DB) {
            await env.DB.prepare(
              `UPDATE orders
               SET status = ?, stock_deducted = ?, stock_reserved = ?, stock_restored = ?, updated_at = datetime('now')
               WHERE id = ?`
            )
              .bind(
                refreshedOrder.status,
                refreshedOrder.stock_deducted ? 1 : 0,
                refreshedOrder.stock_reserved ? 1 : 0,
                refreshedOrder.stock_restored ? 1 : 0,
                refreshedOrder.id
              )
              .run();
          }
          await saveAppStateToD1(env.DB, 'products', memoryState.products);
          await saveAppStateToD1(env.DB, 'transactions', memoryState.transactions);

          return jsonResponse({ persisted: Boolean(env.DB), order: refreshedOrder });
        }

        // Update Order Details (Admin Only — Customer info, address, city, notes, payment method, shipping, item sizes)
        const orderEditMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
        if (orderEditMatch && (method === 'PUT' || method === 'PATCH')) {
          await loadOrdersFromD1IfAvailable(env.DB);
          const id = Number(orderEditMatch[1]);
          const idx = memoryState.orders.findIndex((o) => o.id === id && !o.deleted_at);
          if (idx === -1) {
            return jsonResponse({ error: 'Order not found.' }, 404);
          }

          const order = memoryState.orders[idx];
          if (env.DB) {
            const editRes = await updateOrderDetailsInD1(
              env.DB,
              order,
              body || {},
              authedAdmin.email || authedAdmin.name || 'Admin'
            );
            if (!editRes.ok) {
              return jsonResponse({ error: editRes.error }, editRes.status);
            }
            const refreshedOrder = {
              ...editRes.order,
              ...buildOrderWhatsAppLinks(editRes.order, editRes.order.items || []),
            };
            memoryState.orders[idx] = refreshedOrder;
            memoryState.products = await loadAllProductsFromD1(env.DB);
            memoryState.transactions = await loadInventoryTransactionsFromD1(env.DB, 200);
            return jsonResponse({ persisted: true, order: refreshedOrder });
          }

          // Memory-only fallback
          const customerName = String(body.customer_name ?? order.customer_name ?? '').trim();
          const customerPhone = String(body.customer_phone ?? order.customer_phone ?? '').trim();
          const customerEmail = String(body.customer_email ?? order.customer_email ?? '').trim();
          const shippingAddress = String(body.shipping_address ?? order.shipping_address ?? '').trim();
          const city = String(body.city ?? order.city ?? '').trim();
          const orderNotes = String(body.order_notes ?? order.order_notes ?? '').trim();
          const paymentMethod = String(
            body.payment_method ?? order.payment_method ?? 'Cash on Delivery (COD)'
          ).trim();
          const shippingCharges = Math.max(
            0,
            Math.round(Number(body.shipping_charges ?? order.shipping_charges ?? 0))
          );
          if (!customerName || !customerPhone || !city || !shippingAddress) {
            return jsonResponse(
              { error: 'Customer name, phone, city, and shipping address are required.' },
              400
            );
          }
          const updatedOrder = {
            ...order,
            customer_name: customerName,
            customer_phone: customerPhone,
            customer_email: customerEmail,
            shipping_address: shippingAddress,
            city,
            order_notes: orderNotes,
            payment_method: paymentMethod,
            shipping_charges: shippingCharges,
            total_amount: Number(order.subtotal || 0) + shippingCharges,
            updated_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
          };
          const refreshedOrder = {
            ...updatedOrder,
            ...buildOrderWhatsAppLinks(updatedOrder, updatedOrder.items || []),
          };
          memoryState.orders[idx] = refreshedOrder;
          return jsonResponse({ persisted: false, order: refreshedOrder });
        }

        // Soft-Delete Order (Admin Only + Smart Stock Restoration)
        const orderDeleteMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
        if (orderDeleteMatch && method === 'DELETE') {
          await loadOrdersFromD1IfAvailable(env.DB);
          const id = Number(orderDeleteMatch[1]);
          const idx = memoryState.orders.findIndex((o) => o.id === id && !o.deleted_at);
          if (idx === -1) {
            return jsonResponse({ error: 'Order not found or already deleted.' }, 404);
          }

          const order = memoryState.orders[idx];
          if (env.DB) {
            const delRes = await softDeleteOrderInD1(
              env.DB,
              order,
              authedAdmin.email || authedAdmin.name || 'Admin'
            );
            memoryState.orders = memoryState.orders.filter((o) => o.id !== id);
            memoryState.products = await loadAllProductsFromD1(env.DB);
            memoryState.transactions = await loadInventoryTransactionsFromD1(env.DB, 200);
            const detail =
              delRes.stock_action === 'restored_available'
                ? `Restored ${delRes.restored_units} unit(s) to available stock.`
                : delRes.stock_action === 'released_reserved'
                  ? `Released ${delRes.restored_units} reserved unit(s).`
                  : delRes.stock_action === 'kept_shipped'
                    ? 'Stock was not restored because this order was already shipped/delivered.'
                    : delRes.stock_action === 'already_restored'
                      ? 'Stock had already been restored previously.'
                      : 'No stock changes needed.';
            return jsonResponse({
              persisted: true,
              deleted: true,
              order_id: id,
              order_number: order.order_number,
              stock_action: delRes.stock_action,
              restored_units: delRes.restored_units,
              message: `Order #${order.order_number} deleted. ${detail}`,
            });
          }

          const isShippedOrDelivered =
            order.status === 'Shipped' || order.status === 'Delivered';
          const alreadyRestored =
            Boolean(order.stock_restored) || order.status === 'Cancelled';

          let stockAction:
            | 'restored_available'
            | 'released_reserved'
            | 'kept_shipped'
            | 'already_restored'
            | 'none' = 'none';
          let restoredUnits = 0;

          if (isShippedOrDelivered) {
            stockAction = 'kept_shipped';
          } else if (alreadyRestored) {
            stockAction = 'already_restored';
          } else if (order.stock_deducted) {
            for (const item of order.items || []) {
              const p = memoryState.products.find((pr) => pr.id === item.product_id);
              if (p && p.inventory.size_stock) {
                const prevAvail = p.inventory.available_stock;
                const prevRes = p.inventory.reserved_stock;
                const sz = item.selected_size || 'Small';
                p.inventory.size_stock[sz] = (p.inventory.size_stock[sz] || 0) + item.quantity;
                p.inventory.available_stock = Object.values(p.inventory.size_stock).reduce(
                  (s: number, n: any) => s + Number(n || 0),
                  0
                );
                p.inventory.sold_quantity = Math.max(0, p.inventory.sold_quantity - item.quantity);
                p.inventory.stock_status = computeStockStatus(
                  p.inventory.available_stock,
                  p.inventory.low_stock_threshold
                );
                memoryState.transactions.unshift({
                  id: Date.now() + p.id,
                  product_id: p.id,
                  product_name: p.name,
                  product_sku: p.sku,
                  order_id: order.id,
                  order_number: order.order_number,
                  change_type: 'order_deleted',
                  quantity_delta: item.quantity,
                  previous_available: prevAvail,
                  new_available: p.inventory.available_stock,
                  previous_reserved: prevRes,
                  new_reserved: prevRes,
                  note: `Order #${order.order_number} deleted (${order.status}, unshipped) — restored ${item.quantity} unit(s)`,
                  performed_by: authedAdmin.name,
                  created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                });
                restoredUnits += Number(item.quantity || 0);
              }
            }
            order.stock_deducted = false;
            order.stock_reserved = false;
            order.stock_restored = true;
            stockAction = 'restored_available';
          } else if (order.stock_reserved) {
            for (const item of order.items || []) {
              const p = memoryState.products.find((pr) => pr.id === item.product_id);
              if (p) {
                const prevAvail = p.inventory.available_stock;
                const prevRes = p.inventory.reserved_stock;
                p.inventory.reserved_stock = Math.max(
                  0,
                  p.inventory.reserved_stock - item.quantity
                );
                memoryState.transactions.unshift({
                  id: Date.now() + p.id,
                  product_id: p.id,
                  product_name: p.name,
                  product_sku: p.sku,
                  order_id: order.id,
                  order_number: order.order_number,
                  change_type: 'order_deleted',
                  quantity_delta: 0,
                  previous_available: prevAvail,
                  new_available: prevAvail,
                  previous_reserved: prevRes,
                  new_reserved: p.inventory.reserved_stock,
                  note: `Pending Order #${order.order_number} deleted — released ${item.quantity} reserved unit(s)`,
                  performed_by: authedAdmin.name,
                  created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                });
                restoredUnits += Number(item.quantity || 0);
              }
            }
            order.stock_reserved = false;
            order.stock_restored = true;
            stockAction = 'released_reserved';
          }

          const deletedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
          const deletedBy = authedAdmin.email || authedAdmin.name || 'Admin';

          if (env.DB) {
            await env.DB.prepare(
              `UPDATE orders
               SET deleted_at = ?, deleted_by = ?, stock_deducted = ?, stock_reserved = ?, stock_restored = ?, updated_at = datetime('now')
               WHERE id = ?`
            )
              .bind(
                deletedAt,
                deletedBy,
                order.stock_deducted ? 1 : 0,
                order.stock_reserved ? 1 : 0,
                order.stock_restored ? 1 : 0,
                id
              )
              .run();
          }

          memoryState.orders = memoryState.orders.filter((o) => o.id !== id);
          await saveAppStateToD1(env.DB, 'products', memoryState.products);
          await saveAppStateToD1(env.DB, 'transactions', memoryState.transactions);

          const actionDetail =
            stockAction === 'restored_available'
              ? `Restored ${restoredUnits} unit(s) to available stock.`
              : stockAction === 'released_reserved'
                ? `Released ${restoredUnits} reserved unit(s).`
                : stockAction === 'kept_shipped'
                  ? 'Stock was not restored because this order was already shipped/delivered.'
                  : 'Stock was already restored previously.';

          return jsonResponse({
            persisted: Boolean(env.DB),
            deleted: true,
            id,
            order_number: order.order_number,
            stock_action: stockAction,
            restored_units: restoredUnits,
            message: `Order #${order.order_number} deleted successfully. ${actionDetail}`,
          });
        }

        // 10.5 Admin Reviews Moderation
        if (pathname === '/api/admin/reviews' && method === 'GET') {
          const statusFilter = (urlObj.searchParams.get('status') || 'all').trim().toLowerCase();
          const productFilter = (urlObj.searchParams.get('product') || '').trim().toLowerCase();
          const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

          let allReviews: any[] = [];
          if (env.DB) {
            await ensureD1Schema(env.DB);
            const res = await env.DB.prepare(
              'SELECT * FROM product_reviews ORDER BY created_at DESC, rowid DESC'
            ).all();
            allReviews = (res?.results || []).map(formatReviewRow);
          } else {
            allReviews = Object.values(memoryState.reviews)
              .flat()
              .map(formatReviewRow)
              .sort((a, b) => b.created_at.localeCompare(a.created_at));
          }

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

          return jsonResponse({
            persisted: Boolean(env.DB),
            reviews: filtered,
            counts,
          });
        }

        const adminRevMatch = pathname.match(/^\/api\/admin\/reviews\/([^/]+)$/);
        if (adminRevMatch && method === 'PATCH') {
          const reviewId = decodeURIComponent(adminRevMatch[1]);
          const nextStatus = String(body?.status || '').trim().toLowerCase();
          if (!['approved', 'rejected', 'pending'].includes(nextStatus)) {
            return jsonResponse(
              { error: 'Status must be one of: approved, rejected, pending.' },
              400
            );
          }

          if (env.DB) {
            await ensureD1Schema(env.DB);
            const existing = await env.DB.prepare('SELECT * FROM product_reviews WHERE id = ?')
              .bind(reviewId)
              .first();
            if (!existing) {
              return jsonResponse({ error: 'Review not found.' }, 404);
            }
            await env.DB.prepare('UPDATE product_reviews SET status = ? WHERE id = ?')
              .bind(nextStatus, reviewId)
              .run();
            const updated = formatReviewRow({ ...existing, status: nextStatus });
            return jsonResponse({ persisted: true, review: updated });
          }

          let updatedMem: any = null;
          for (const slug of Object.keys(memoryState.reviews)) {
            const idx = (memoryState.reviews[slug] || []).findIndex((r: any) => r.id === reviewId);
            if (idx !== -1) {
              memoryState.reviews[slug][idx] = formatReviewRow({
                ...memoryState.reviews[slug][idx],
                status: nextStatus,
              });
              updatedMem = memoryState.reviews[slug][idx];
              break;
            }
          }
          if (!updatedMem) return jsonResponse({ error: 'Review not found.' }, 404);
          return jsonResponse({ persisted: false, review: updatedMem });
        }

        if (adminRevMatch && method === 'DELETE') {
          const reviewId = decodeURIComponent(adminRevMatch[1]);
          if (env.DB) {
            await ensureD1Schema(env.DB);
            const existing = await env.DB.prepare('SELECT id FROM product_reviews WHERE id = ?')
              .bind(reviewId)
              .first();
            if (!existing) {
              return jsonResponse({ error: 'Review not found.' }, 404);
            }
            await env.DB.prepare('DELETE FROM product_reviews WHERE id = ?').bind(reviewId).run();
            return jsonResponse({ persisted: true, deleted: true, id: reviewId });
          }

          let found = false;
          for (const slug of Object.keys(memoryState.reviews)) {
            const before = (memoryState.reviews[slug] || []).length;
            memoryState.reviews[slug] = (memoryState.reviews[slug] || []).filter(
              (r: any) => r.id !== reviewId
            );
            if (memoryState.reviews[slug].length < before) {
              found = true;
              break;
            }
          }
          if (!found) return jsonResponse({ error: 'Review not found.' }, 404);
          return jsonResponse({ persisted: false, deleted: true, id: reviewId });
        }

        // 11. Admin Settings
        if (pathname === '/api/admin/settings' && method === 'GET') {
          return jsonResponse({
            persisted: Boolean(env.DB),
            settings: memoryState.settings,
          });
        }

        if (pathname === '/api/admin/upload-media' && method === 'POST') {
          const incomingList: string[] = Array.isArray(body?.data_urls)
            ? body.data_urls
            : typeof body?.data_url === 'string'
              ? [body.data_url]
              : [];
          if (incomingList.length === 0) {
            return jsonResponse({ error: 'No image data provided.' }, 400);
          }
          const urls: string[] = [];
          for (const raw of incomingList) {
            const url = await persistMediaDataUrlInD1(env.DB, raw);
            if (url) urls.push(url);
          }
          if (urls.length === 0) {
            return jsonResponse({ error: 'Unable to store uploaded image.' }, 400);
          }
          return jsonResponse({ urls, persisted: Boolean(env.DB) });
        }

        if (pathname === '/api/admin/settings' && method === 'PUT') {
          const cleanWa = String(
            body.whatsapp_number || memoryState.settings.whatsapp_number || ''
          )
            .replace(/\D/g, '')
            .replace(/^0/, '92');
          const nextLogoUrl =
            typeof body.logo_url === 'string' && /^data:image\//i.test(body.logo_url)
              ? await persistMediaDataUrlInD1(env.DB, body.logo_url)
              : body.logo_url;
          memoryState.settings = {
            ...memoryState.settings,
            ...body,
            ...(nextLogoUrl !== undefined ? { logo_url: nextLogoUrl } : {}),
            whatsapp_clean: cleanWa || memoryState.settings.whatsapp_clean,
            updated_at: new Date().toISOString(),
          };
          await saveAppStateToD1(env.DB, 'settings', memoryState.settings);
          return jsonResponse({
            persisted: Boolean(env.DB),
            settings: memoryState.settings,
          });
        }

        // 12. PostEx Courier Integration (Admin-Only — Token never exposed to public storefront)
        if (pathname === '/api/admin/postex/config' && method === 'GET') {
          return jsonResponse({
            persisted: Boolean(env.DB),
            config: toSafePostExConfig(env),
          });
        }

        if (pathname === '/api/admin/postex/config' && method === 'PUT') {
          const incomingToken =
            typeof body?.api_token === 'string' ? body.api_token.trim() : undefined;
          const clearToken = body?.clear_token === true;
          const nextOrderType: PostExOrderType = ['Normal', 'Reverse', 'Replacement'].includes(
            String(body?.default_order_type || '')
          )
            ? (String(body.default_order_type) as PostExOrderType)
            : memoryState.postex_config.default_order_type || 'Normal';

          memoryState.postex_config = {
            api_token: clearToken
              ? ''
              : incomingToken
                ? incomingToken
                : memoryState.postex_config.api_token,
            pickup_address_code:
              body?.pickup_address_code !== undefined
                ? String(body.pickup_address_code || '').trim()
                : memoryState.postex_config.pickup_address_code,
            pickup_address:
              body?.pickup_address !== undefined
                ? String(body.pickup_address || '').trim()
                : memoryState.postex_config.pickup_address,
            store_address_code:
              body?.store_address_code !== undefined
                ? String(body.store_address_code || '').trim()
                : memoryState.postex_config.store_address_code,
            default_order_type: nextOrderType,
            updated_at: new Date().toISOString(),
          };
          await saveAppStateToD1(env.DB, 'postex_config', memoryState.postex_config);
          return jsonResponse({
            persisted: Boolean(env.DB),
            config: toSafePostExConfig(env),
          });
        }

        if (pathname === '/api/admin/postex/pickup-addresses' && method === 'GET') {
          try {
            const { token } = resolvePostExToken(env);
            const cityName = urlObj.searchParams.get('cityName') || undefined;
            const addresses = await getPostExPickupAddresses(token, cityName);
            return jsonResponse({ addresses });
          } catch (err: any) {
            const status = err instanceof PostExApiError ? err.status : 502;
            return jsonResponse({ error: err?.message || 'Failed to fetch PostEx pickup addresses.' }, status);
          }
        }

        if (pathname === '/api/admin/postex/cities' && method === 'GET') {
          try {
            const { token } = resolvePostExToken(env);
            const rawType = urlObj.searchParams.get('type');
            const cityType =
              rawType === 'Pickup' || rawType === 'Delivery' ? rawType : undefined;
            const cities = await getPostExOperationalCities(token, cityType);
            return jsonResponse({ cities });
          } catch (err: any) {
            const status = err instanceof PostExApiError ? err.status : 502;
            return jsonResponse({ error: err?.message || 'Failed to fetch PostEx cities.' }, status);
          }
        }

        const postExBookMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)\/postex\/book$/);
        if (postExBookMatch && method === 'POST') {
          await loadOrdersFromD1IfAvailable(env.DB);
          const id = Number(postExBookMatch[1]);
          const idx = memoryState.orders.findIndex((o) => o.id === id && !o.deleted_at);
          if (idx === -1) return jsonResponse({ error: 'Order not found.' }, 404);
          const order = memoryState.orders[idx];

          if (order.status === 'Cancelled') {
            return jsonResponse(
              { error: 'Cannot book a cancelled order on PostEx.' },
              400
            );
          }
          if (order.postex_tracking_number && order.postex_status !== 'Cancelled') {
            return jsonResponse(
              {
                error: `Order #${order.order_number} is already booked on PostEx (${order.postex_tracking_number}). Cancel it first if you need to re-book.`,
              },
              409
            );
          }

          try {
            const { token } = resolvePostExToken(env);
            const itemsList = order.items || [];
            const totalPieces = Math.max(
              1,
              itemsList.reduce((sum: number, it: any) => sum + Number(it.quantity || 1), 0)
            );
            const orderDetail =
              typeof body?.order_detail === 'string' && body.order_detail.trim()
                ? body.order_detail.trim()
                : itemsList
                    .map(
                      (it: any) =>
                        `${it.quantity || 1}x ${it.product_name}${it.selected_size ? ` (${it.selected_size})` : ''}${it.product_sku ? ` [${it.product_sku}]` : ''}`
                    )
                    .join(', ');

            const orderType: PostExOrderType = ['Normal', 'Reverse', 'Replacement'].includes(
              String(body?.order_type || '')
            )
              ? (String(body.order_type) as PostExOrderType)
              : memoryState.postex_config.default_order_type || 'Normal';

            const invoicePayment =
              body?.invoice_payment !== undefined && body?.invoice_payment !== ''
                ? Number(body.invoice_payment)
                : Number(order.total_amount || 0);

            const deliveryAddress =
              typeof body?.delivery_address === 'string' && body.delivery_address.trim()
                ? body.delivery_address.trim()
                : String(order.shipping_address || '').trim();

            const cityName =
              typeof body?.city_name === 'string' && body.city_name.trim()
                ? body.city_name.trim()
                : String(order.city || '').trim();

            const invoiceDivision = Math.max(
              1,
              Math.floor(Number(body?.invoice_division || 1))
            );
            const pickupAddressCode =
              typeof body?.pickup_address_code === 'string' && body.pickup_address_code.trim()
                ? body.pickup_address_code.trim()
                : memoryState.postex_config.pickup_address_code || undefined;
            const storeAddressCode =
              typeof body?.store_address_code === 'string' && body.store_address_code.trim()
                ? body.store_address_code.trim()
                : memoryState.postex_config.store_address_code || undefined;

            const booked = await createPostExOrder(token, {
              orderRefNumber: order.order_number,
              invoicePayment,
              orderDetail,
              customerName: order.customer_name,
              customerPhone: order.customer_phone,
              deliveryAddress,
              transactionNotes:
                typeof body?.transaction_notes === 'string'
                  ? body.transaction_notes.trim()
                  : order.order_notes || '',
              cityName,
              invoiceDivision,
              items: totalPieces,
              pickupAddressCode,
              storeAddressCode,
              orderType,
            });

            const postexFields = {
              postex_tracking_number: booked.trackingNumber,
              postex_status: booked.orderStatus || 'UnBooked',
              postex_booked_at: booked.orderDate || new Date().toISOString(),
              postex_order_type: orderType,
              postex_cancelled_at: null,
            };

            if (env.DB) {
              await saveOrderPostExFieldsInD1(env.DB, order.id, postexFields);
            }

            const updatedOrder = {
              ...order,
              ...postexFields,
              updated_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
            };
            memoryState.orders[idx] = {
              ...updatedOrder,
              ...buildOrderWhatsAppLinks(updatedOrder, updatedOrder.items || []),
            };

            return jsonResponse({
              persisted: Boolean(env.DB),
              postex: booked,
              order: memoryState.orders[idx],
            });
          } catch (err: any) {
            const status = err instanceof PostExApiError ? err.status : 502;
            return jsonResponse(
              { error: err?.message || 'Failed to book order on PostEx.' },
              status
            );
          }
        }

        const postExCancelMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)\/postex\/cancel$/);
        if (postExCancelMatch && method === 'POST') {
          await loadOrdersFromD1IfAvailable(env.DB);
          const id = Number(postExCancelMatch[1]);
          const idx = memoryState.orders.findIndex((o) => o.id === id && !o.deleted_at);
          if (idx === -1) return jsonResponse({ error: 'Order not found.' }, 404);
          const order = memoryState.orders[idx];

          if (!order.postex_tracking_number) {
            return jsonResponse(
              { error: 'This order does not have a PostEx tracking number.' },
              400
            );
          }

          try {
            const { token } = resolvePostExToken(env);
            const cancelled = await cancelPostExOrder(token, order.postex_tracking_number);
            const postexFields = {
              postex_tracking_number: order.postex_tracking_number,
              postex_status: 'Cancelled',
              postex_booked_at: order.postex_booked_at || null,
              postex_order_type: order.postex_order_type || null,
              postex_cancelled_at: new Date().toISOString(),
            };
            if (env.DB) {
              await saveOrderPostExFieldsInD1(env.DB, order.id, postexFields);
            }
            const updatedOrder = {
              ...order,
              ...postexFields,
              updated_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
            };
            memoryState.orders[idx] = {
              ...updatedOrder,
              ...buildOrderWhatsAppLinks(updatedOrder, updatedOrder.items || []),
            };
            return jsonResponse({
              persisted: Boolean(env.DB),
              cancelled: true,
              message: cancelled.statusMessage,
              order: memoryState.orders[idx],
            });
          } catch (err: any) {
            const status = err instanceof PostExApiError ? err.status : 502;
            return jsonResponse(
              { error: err?.message || 'Failed to cancel order on PostEx.' },
              status
            );
          }
        }

        const postExTrackMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)\/postex\/track$/);
        if (postExTrackMatch && method === 'GET') {
          await loadOrdersFromD1IfAvailable(env.DB);
          const id = Number(postExTrackMatch[1]);
          const idx = memoryState.orders.findIndex((o) => o.id === id && !o.deleted_at);
          if (idx === -1) return jsonResponse({ error: 'Order not found.' }, 404);
          const order = memoryState.orders[idx];

          if (!order.postex_tracking_number) {
            return jsonResponse(
              { error: 'This order has not been booked on PostEx yet.' },
              400
            );
          }

          try {
            const { token } = resolvePostExToken(env);
            const tracking = await trackPostExOrder(token, order.postex_tracking_number);
            if (tracking.transactionStatus && tracking.transactionStatus !== order.postex_status) {
              const postexFields = {
                postex_tracking_number: order.postex_tracking_number,
                postex_status: tracking.transactionStatus,
                postex_booked_at: order.postex_booked_at || null,
                postex_order_type: order.postex_order_type || null,
                postex_cancelled_at: order.postex_cancelled_at || null,
              };
              if (env.DB) {
                await saveOrderPostExFieldsInD1(env.DB, order.id, postexFields);
              }
              memoryState.orders[idx] = {
                ...order,
                ...postexFields,
              };
            }
            return jsonResponse({
              tracking,
              order: memoryState.orders[idx],
            });
          } catch (err: any) {
            const status = err instanceof PostExApiError ? err.status : 502;
            return jsonResponse(
              { error: err?.message || 'Failed to track PostEx order.' },
              status
            );
          }
        }

        if (pathname === '/api/admin/postex/airway-bill' && method === 'GET') {
          try {
            const { token } = resolvePostExToken(env);
            const raw = String(urlObj.searchParams.get('trackingNumbers') || '');
            const trackingNumbers = raw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const pdf = await getPostExAirwayBillPdf(token, trackingNumbers);
            const filename =
              trackingNumbers.length === 1
                ? `postex-awb-${trackingNumbers[0].replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`
                : `postex-awb-${trackingNumbers.length}-orders.pdf`;
            return new Response(pdf.bytes, {
              status: 200,
              headers: {
                ...buildCorsHeaders(request),
                'Content-Type': 'application/pdf',
                'Content-Disposition': `inline; filename="${filename}"`,
              },
            });
          } catch (err: any) {
            const status = err instanceof PostExApiError ? err.status : 502;
            return jsonResponse(
              { error: err?.message || 'Failed to generate PostEx Airway Bill PDF.' },
              status
            );
          }
        }

        if (pathname === '/api/admin/postex/load-sheet' && method === 'POST') {
          try {
            const { token } = resolvePostExToken(env);
            const trackingNumbers = Array.isArray(body?.trackingNumbers)
              ? body.trackingNumbers.map((s: any) => String(s || '').trim()).filter(Boolean)
              : [];
            const pickupAddress =
              typeof body?.pickupAddress === 'string' && body.pickupAddress.trim()
                ? body.pickupAddress.trim()
                : memoryState.postex_config.pickup_address || undefined;
            const pdf = await generatePostExLoadSheetPdf(token, trackingNumbers, pickupAddress);
            const dateTag = new Date().toISOString().slice(0, 10);
            return new Response(pdf.bytes, {
              status: 200,
              headers: {
                ...buildCorsHeaders(request),
                'Content-Type': 'application/pdf',
                'Content-Disposition': `inline; filename="postex-load-sheet-${dateTag}.pdf"`,
              },
            });
          } catch (err: any) {
            const status = err instanceof PostExApiError ? err.status : 502;
            return jsonResponse(
              { error: err?.message || 'Failed to generate PostEx Load Sheet PDF.' },
              status
            );
          }
        }
      }

      return jsonResponse({ error: `Endpoint not found: ${method} ${pathname}` }, 404);
    } catch (err: any) {
      console.error('[Cloudflare Worker Unhandled API Error]', {
        pathname,
        method,
        message: err?.message,
        stack: err?.stack,
      });
      return jsonResponse({ error: err?.message || 'Internal Worker Error' }, 500);
    }
  },
};
