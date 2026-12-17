import {
  Product,
  StoreSettings,
  Order,
  DashboardData,
  InventoryTransaction,
  STANDARD_SIZES,
  StockStatus,
} from '../types';
import { matchesWholeWordProductSearch } from '../constants/store';

const STORAGE_KEYS = {
  PRODUCTS: 'rer_fallback_products_v6',
  SETTINGS: 'rer_fallback_settings_v6',
  ORDERS: 'rer_fallback_orders_v6',
  TRANSACTIONS: 'rer_fallback_transactions_v6',
  ADMIN_AUTH: 'rer_admin_auth_v1',
  DIRTY_META: 'rer_admin_dirty_meta_v1',
};

interface DirtyMetaState {
  settingsModified: boolean;
  productsModified: Record<string, boolean>;
  deletedProductIds: Record<string, boolean>;
}

const OFFICIAL_LOGO_URL = '/assets/logo/rang-e-rosh-logo-v2.jpg';

const DEFAULT_SETTINGS: StoreSettings = {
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
  meta_pixel_id: '2635132979997484',
  coming_soon_mode: false,
  payment_methods: ['Cash on Delivery (COD)', 'Bank Transfer (Confirm via WhatsApp)'],
  updated_at: new Date().toISOString(),
};

function computeStockStatus(available: number, threshold: number): StockStatus {
  if (available <= 0) return 'Out of Stock';
  if (available <= threshold) return 'Low Stock';
  return 'In Stock';
}

function distributeStock(total: number): Record<string, number> {
  const safe = Math.max(0, Math.floor(total));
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

const SEED_PRODUCTS: Product[] = [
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
      'Hazel is a beautifully crafted ensemble that brings together timeless elegance and contemporary charm. Featuring intricate embroidery on a Premium Cambric Fabric shirt, this sophisticated design is paired with a plain-dyed trouser for a graceful, effortlessly coordinated look. Thoughtful detailing and Premium Cambric Fabric add depth and character, making Hazel a perfect choice for women who appreciate understated luxury, everyday comfort, and refined style.',
    product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
    color_name: 'Cranberry Red with Floral Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Featuring intricate floral embroidery with delicate threadwork and traditional motifs along the neckline, front panel, sleeve cuffs, and matching border.',
    suit_stitching:
      'Precision Tailoring: High-density stitching ensures seamless drape, optimal durability, and pristine garment structural integrity.\nNeat Finishing: Fully finished inner seams prevent fraying and offer maximum skin comfort.\nFlawless Neck & Sleeve Facing: Structured yoke construction keeps the embroidery lying flat without wrinkling or bunching.',
    outfit_architecture:
      'Shirt (Kameez): A straight-cut longline shirt with a structured V-neckline, full relaxed bell sleeves, and side vents for fluid movement.\nTrouser: Straight-leg matching plain-dyed trousers designed with a comfortable elastic waistband and clean hemline.',
    wash_care:
      "Dry clean recommended to preserve the fabric's texture and intricate embroidery.\nIf washing at home, hand wash gently in cold water with a mild detergent.\nAvoid bleach and harsh chemicals to protect the fabric and embroidery.\nIron at a low temperature, preferably on the reverse side. Avoid direct ironing over embroidered areas.\nDo not wring or twist the fabric. Dry in the shade to help maintain its original colour.",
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
      'OLIVIA from the Rang e Rosh Pret collection is a sophisticated 2-piece stitched ensemble in a rich olive green tone. Adorned with delicate floral embroidery in vibrant shades of magenta, teal, blue, and gold threadwork, this suit pairs an intricately detailed shirt with matching embroidered straight trousers for an effortless, regal look.',
    product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
    color_name: 'Deep Olive Green with Multi-color (Magenta, Teal, Gold) Threadwork',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline: Delicate slit neck adorned with fine floral thread embroidery.\nFront & Side Panels: Swirling vine and floral motifs extending along the side panel and hemline.\nSleeves: Wide relaxed sleeves highlighted with rich floral embroidery along the cuffs.\nTrouser: Straight-leg trousers with an intricately embroidered border along the hem.',
    suit_stitching:
      'Precision Tailoring: High-density, fine thread seam construction ensures garment durability and structural integrity.\nNeat Finishing: Fully enclosed internal seams reduce fraying and offer smooth skin comfort.\nFlawless Neckline & Vents: Structured slit neck facing and clean side slits engineered for maximum movement and elegant drape.',
    outfit_architecture:
      'Shirt (Kameez): A straight-cut longline tunic featuring a split V-neckline, broad relaxed sleeves, panel embroidery, and side vents.\nTrouser: Structured straight-leg trousers designed with an elasticated waistband and an embroidered hemline border.',
    wash_care:
      'Dry clean recommended to preserve fabric richness and intricate threadwork.\nIf hand washing, wash gently in cold water using mild detergent.\nWash dark colors separately. Do not bleach, wring, or tumble dry.\nLine dry in shade away from direct sunlight.\nIron on low-to-medium heat on the reverse side of embroidery.',
    color_disclaimer:
      'Actual product colors may vary slightly from the images shown due to photographic lighting sources, professional shoot editing, or individual monitor/mobile screen settings.',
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
      'ORCHID from the Rang e Rosh Pret collection is a regal 2-piece stitched suit presented in a deep plum purple tone. Accented with delicate floral thread embroidery and refined schiffli cutwork detailing along the sleeves and scalloped trouser hem, this ensemble blends traditional elegance with fluid modern tailoring.',
    product_type_detail: '2-Piece Stitched Suit (Kameez / Long Shirt + Straight Trouser)',
    color_name: 'Deep Plum / Royal Purple with Peach, Lavender & Ochre Embroidery',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline: Delicate notch neck accented with fine floral branch embroidery.\nSide Panels & Hemline: Cascading floral vines extending along the lower side panels and front hem.\nSleeves: Wide relaxed bell sleeves embellished with floral threadwork and schiffli cutwork borders.\nTrouser: Straight-leg matching trousers finished with an intricate schiffli eyelet lace and scalloped embroidered cuff.',
    suit_stitching:
      'Precision Seams: High-density stitching ensures structural longevity and clean garment lines.\nOverlocked Edges: Interlocked internal seams prevent fraying and maintain a smooth feel against skin.\nNeat Finishing: Meticulously faced neckline and clean side slits engineered for effortless movement and fit.',
    outfit_architecture:
      'Shirt (Kameez): A straight, longline tunic featuring side slits, broad relaxed sleeves, notch neck, and panel embroidery.\nTrouser: An elasticated, straight-cut cropped bottom with structured leg width and embroidered eyelet hem borders.',
    wash_care:
      'Dry clean recommended to retain fabric richness and delicate cutwork embroidery.\nHand-wash gently in cold water using mild detergent if washing at home.\nWash dark colors separately; do not bleach, wring, or tumble dry.\nLine dry in shade away from direct sunlight. Iron on low-to-medium heat on the reverse side of embroidery.',
    color_disclaimer:
      'Actual product color may slightly vary from the pictures due to photographic lighting, shoot editing, or individual monitor and screen settings.',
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
      'SABZ from the Rang e Rosh Pret collection is a luxurious 2-piece stitched ensemble in a rich jewel-toned emerald green. Showcasing delicate antique gold tilla and tonal threadwork along the neckline, sleeves, and hem, this suit pairs an elongated straight-cut tunic with matching trousers for a regal, sophisticated statement.',
    product_type_detail: '2-Piece Stitched Suit (Long Shirt + Straight Trouser)',
    color_name: 'Deep Emerald Green with Antique Gold & Tonal Green Threadwork',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline & Placket: Intricate split V-neckline adorned with delicate antique gold hand-accented stitchwork and fine paisley embroidery.\nShirt Front & Side Panel: Scattered floral motifs across the chest, complemented by an elaborate embroidery trail extending down the side slits and hem.\nSleeves: Full-length structured sleeves highlighted with detailed paisley embroidery and tilla cuff borders.\nHemline (Daman): Delicate floral vine embroidery trimming the front hem border.',
    suit_stitching:
      'Master Tailoring: High-density, fine-thread seaming designed for a smooth drape and structural permanence.\nClean Edge Finishing: Overlocked internal seams prevent fraying while offering comfortable skin wear.\nStructured Neck & Vents: Reinforced placket construction ensures the intricate neck embroidery lies completely flat without bunching.',
    outfit_architecture:
      'Shirt (Kameez): An extended longline straight tunic with a V-split neckline, full-length fitted sleeves with embroidered cuffs, and deep side slits.\nTrouser: Plain-dyed emerald green straight-cut trousers featuring a comfortable elasticated waistband and clean finished cuffs.',
    wash_care:
      'Dry clean recommended to retain deep jewel tones and preserve delicate tilla embroidery.\nIf hand washing at home, wash gently in cold water using a mild detergent.\nWash dark colors separately; do not bleach, wring, or tumble dry.\nLine dry in shade away from direct sunlight.\nIron on low-to-medium heat on the reverse side of embroidered panels.',
    color_disclaimer:
      'Actual product colors may vary slightly from the images shown due to studio lighting, professional photo editing, or individual screen resolution settings.',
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
      available_stock: 11,
      reserved_stock: 0,
      sold_quantity: 0,
      low_stock_threshold: 5,
      stock_status: 'In Stock',
      size_stock: { Small: 3, Medium: 3, Large: 3, 'Extra Large': 2 },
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
      'ZAYNA from the Rang e Rosh collection is a vibrant 2-piece stitched suit crafted in a warm mustard-yellow shade. Featuring traditional embroidered motifs scattered across the shirt and intricate geometric-floral border artwork on wide statement sleeves and trousers, this ensemble strikes a perfect balance between timeless heritage and modern comfort.',
    product_type_detail: '2-Piece Stitched Suit (Shirt + Trouser)',
    color_name: 'Mustard Yellow with Maroon & Cream Accents',
    fabric: 'Premium Cambric Fabric',
    fit: 'Relaxed / Straight Fit',
    embroidered_details:
      'Neckline & Placket: Embroidered round neckline with an extended placket detailed with delicate contrast stitchwork and button accents.\nShirt Front & Back: Delicate embroidered cross-stitch motifs evenly dispersed across the front panel, edged with a decorative patterned hemline border.\nSleeves: Broad-cut sleeves featuring elaborate folk-inspired embroidered panels, floral swirls, and a distinctive split-cuff design.\nTrouser: Straight-cut plain trouser finished with an embroidered border hem matching the sleeve motif.',
    suit_stitching:
      'Precision Tailoring: High-density, fine thread seams crafted for structural durability and a smooth fit.\nNeat Edge Finishing: Fully enclosed internal seams reduce fraying and provide maximum comfort against the skin.\nRefined Placket & Cuffs: Reinforced stitching along the placket and sleeve slits keeps structural lines sharp and crisp.',
    outfit_architecture:
      'Shirt (Kameez): A straight longline tunic with a split keyhole neckline, broad statement sleeves with slit cuffs, and side vents.\nTrouser: Structured straight-leg trousers with an elasticated waistband and aligned embroidered hem borders.',
    wash_care:
      'Dry clean recommended to preserve fabric quality and detailed embroidery work.\nIf hand-washing at home, wash gently in cold water with mild liquid detergent.\nWash dark or vibrant colors separately.\nDo not bleach, wring, or tumble dry.\nDry in shade to maintain color brilliance.\nIron on low-to-medium heat on the reverse side of embroidered panels.',
    color_disclaimer:
      'Product colors may vary slightly from the images shown due to studio lighting, professional photo editing, and individual screen resolution settings.',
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

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      return JSON.parse(raw) as T;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function saveToStorage<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function getProducts(): Product[] {
  const list = loadFromStorage<Product[]>(STORAGE_KEYS.PRODUCTS, SEED_PRODUCTS);
  return list.map((p) => {
    const avail = Number(p.inventory.available_stock ?? 0);
    const threshold = Number(p.inventory.low_stock_threshold ?? 5);
    const sizeStock = p.inventory.size_stock || distributeStock(avail);
    const total = Object.values(sizeStock).reduce((s, n) => s + Number(n || 0), 0);
    return {
      ...p,
      sizes: [...STANDARD_SIZES],
      inventory: {
        ...p.inventory,
        available_stock: total,
        size_stock: sizeStock,
        low_stock_threshold: threshold,
        stock_status: computeStockStatus(total, threshold),
      },
    };
  });
}

function getSettings(): StoreSettings {
  const s = loadFromStorage<StoreSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
  if (
    !s.logo_url ||
    s.logo_url === '/assets/logo/website-logo.jpg' ||
    s.logo_url === '/uploads/1794056903993-429854-rang-e-rosh-logo.jpg'
  ) {
    s.logo_url = OFFICIAL_LOGO_URL;
  }
  return s;
}

const ALL_ORDER_STORAGE_KEYS = [
  'rer_fallback_orders_v6',
  'rer_fallback_orders_v5',
  'rer_fallback_orders_v4',
  'rer_fallback_orders_v3',
  'rer_fallback_orders_v2',
  'rer_fallback_orders_v1',
];

function getOrders(): Order[] {
  const seen = new Set<string>();
  const merged: Order[] = [];
  for (const key of ALL_ORDER_STORAGE_KEYS) {
    const list = loadFromStorage<Order[]>(key, []);
    if (Array.isArray(list)) {
      for (const ord of list) {
        if (ord && ord.order_number && !seen.has(ord.order_number)) {
          seen.add(ord.order_number);
          merged.push(ord);
        }
      }
    }
  }
  if (merged.length > 0) {
    saveToStorage(STORAGE_KEYS.ORDERS, merged);
  }
  return merged;
}

function getTransactions(): InventoryTransaction[] {
  return loadFromStorage<InventoryTransaction[]>(STORAGE_KEYS.TRANSACTIONS, []);
}

function getDirtyMeta(): DirtyMetaState {
  return loadFromStorage<DirtyMetaState>(STORAGE_KEYS.DIRTY_META, {
    settingsModified: false,
    productsModified: {},
    deletedProductIds: {},
  });
}

function saveDirtyMeta(meta: DirtyMetaState): void {
  saveToStorage(STORAGE_KEYS.DIRTY_META, meta);
}

function markProductModified(productId: number): void {
  const meta = getDirtyMeta();
  meta.productsModified[String(productId)] = true;
  delete meta.deletedProductIds[String(productId)];
  saveDirtyMeta(meta);
}

function markProductDeleted(productId: number): void {
  const meta = getDirtyMeta();
  meta.deletedProductIds[String(productId)] = true;
  delete meta.productsModified[String(productId)];
  saveDirtyMeta(meta);
}

function markSettingsModified(): void {
  const meta = getDirtyMeta();
  meta.settingsModified = true;
  saveDirtyMeta(meta);
}

function clearProductDirty(productId: number): void {
  const meta = getDirtyMeta();
  delete meta.productsModified[String(productId)];
  delete meta.deletedProductIds[String(productId)];
  saveDirtyMeta(meta);
}

function clearSettingsDirty(): void {
  const meta = getDirtyMeta();
  meta.settingsModified = false;
  saveDirtyMeta(meta);
}

export const fallbackStore = {
  getStorefrontInit() {
    const settings = getSettings();
    const products = getProducts().filter((p) => p.is_published);
    const categories = Array.from(new Set(products.map((p) => p.category)));
    return { settings, products, categories };
  },

  getProducts(params?: {
    category?: string;
    search?: string;
    sort?: string;
    availability?: string;
  }) {
    let list = getProducts().filter((p) => p.is_published);
    if (params?.category && params.category !== 'All') {
      list = list.filter((p) => p.category.toLowerCase() === params.category!.toLowerCase());
    }
    if (params?.availability === 'in_stock') {
      list = list.filter((p) => (p.inventory.available_stock ?? 0) > 0);
    } else if (params?.availability === 'out_of_stock') {
      list = list.filter((p) => (p.inventory.available_stock ?? 0) <= 0);
    }
    if (params?.search?.trim()) {
      list = list.filter((p) => matchesWholeWordProductSearch(p, params.search!));
    }
    if (params?.sort === 'price_asc') {
      list.sort((a, b) => a.effective_price - b.effective_price);
    } else if (params?.sort === 'price_desc') {
      list.sort((a, b) => b.effective_price - a.effective_price);
    } else if (params?.sort === 'best_selling') {
      list.sort((a, b) => (b.inventory.sold_quantity ?? 0) - (a.inventory.sold_quantity ?? 0));
    }
    return { products: list };
  },

  getProductDetail(slugOrId: string) {
    const all = getProducts().filter((p) => p.is_published);
    const product = all.find((p) => p.slug === slugOrId || String(p.id) === slugOrId);
    if (!product) throw new Error('Product not found');
    const relatedProducts = all.filter((p) => p.id !== product.id);
    return { product, relatedProducts };
  },

  createOrder(payload: any) {
    const products = getProducts();
    const settings = getSettings();
    const orders = getOrders();
    const txs = getTransactions();

    let subtotal = 0;
    const resolvedItems = payload.items.map((item: any) => {
      const prod = products.find((p) => p.id === Number(item.product_id));
      if (!prod) throw new Error('Product not found');
      const qty = Number(item.quantity) || 1;
      const selSize = (item.selected_size || 'Small').trim();
      const sizeAvail = Number(prod.inventory.size_stock?.[selSize] ?? prod.inventory.available_stock);
      if (qty > sizeAvail) {
        throw new Error(`Insufficient stock for "${prod.name}" (${selSize}). Only ${sizeAvail} available.`);
      }
      const lineTotal = prod.effective_price * qty;
      subtotal += lineTotal;

      const prevRes = prod.inventory.reserved_stock || 0;
      prod.inventory.reserved_stock = prevRes + qty;

      const prevAvail = Number(prod.inventory.available_stock ?? 0);
      txs.unshift({
        id: txs.length + 1,
        product_id: prod.id,
        product_name: prod.name,
        product_sku: prod.sku,
        order_id: orders.length + 1,
        order_number: `RER-${1001 + orders.length}`,
        change_type: 'order_reserved',
        quantity_delta: qty,
        previous_available: prevAvail,
        new_available: prevAvail,
        previous_reserved: prevRes,
        new_reserved: prod.inventory.reserved_stock,
        note: `Reserved ${qty} unit(s) (${selSize}) for Pending Order #RER-${1001 + orders.length}`,
        performed_by: payload.customer_name || 'Customer',
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      });

      return {
        product_id: prod.id,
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
      settings.free_shipping_threshold > 0 && subtotal >= settings.free_shipping_threshold
        ? 0
        : settings.shipping_charges;
    const totalAmount = subtotal + shipping;
    const orderNumber = `RER-${1001 + orders.length}`;

    const shortItems = resolvedItems
      .map((i: any) => `• ${i.quantity}x *${i.product_name}* (${i.selected_size})`)
      .join('\n');

    const shortStoreMsg = [
      `Assalam-o-Alaikum *${settings.store_name}*!`,
      `I placed Order *#${orderNumber}*`,
      shortItems,
      `Total: *Rs ${Math.round(totalAmount).toLocaleString('en-PK')}* (${payload.payment_method || 'Cash on Delivery (COD)'})`,
      `Name: ${payload.customer_name}`,
      `City: ${payload.city}`,
      `Please confirm my order.`,
    ].join('\n');

    const detailedItemsLines = resolvedItems
      .map(
        (i: any, idx: number) =>
          `${idx + 1}. *${i.product_name}* (${i.selected_size}${i.selected_color ? ` • ${i.selected_color}` : ''})\n   Qty: ${i.quantity} × Rs ${Math.round(i.unit_price).toLocaleString('en-PK')} = *Rs ${Math.round(i.line_total).toLocaleString('en-PK')}*`
      )
      .join('\n\n');

    const detailedClientMsg = [
      `Assalam-o-Alaikum *${payload.customer_name}*!`,
      ``,
      `Great news from *${settings.store_name}*! ✨`,
      `Your order *#${orderNumber}* has been *CONFIRMED* ✅ and is being prepared for dispatch.`,
      ``,
      `━━━━━━━━━━━━━━━━━━━━`,
      `🛍️ *ORDER CONFIRMATION: #${orderNumber}*`,
      `📌 *Status:* Confirmed ✅`,
      `💳 *Payment:* ${payload.payment_method || 'Cash on Delivery (COD)'}`,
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
      `• Name: ${payload.customer_name}`,
      `• Phone: ${payload.customer_phone}`,
      `• Address: ${payload.shipping_address}, ${payload.city}`,
      ...(payload.order_notes ? [`• Notes: ${payload.order_notes}`] : []),
      ``,
      `Thank you for shopping with *${settings.store_name}*!`,
      `📞 Official WhatsApp: 0313 0888048`,
    ].join('\n');

    let cleanCustomerPhone = String(payload.customer_phone || '').replace(/\D/g, '');
    if (cleanCustomerPhone.startsWith('00')) cleanCustomerPhone = cleanCustomerPhone.slice(2);
    else if (cleanCustomerPhone.startsWith('0') && cleanCustomerPhone.length === 11) {
      cleanCustomerPhone = '92' + cleanCustomerPhone.slice(1);
    } else if (cleanCustomerPhone.length === 10 && cleanCustomerPhone.startsWith('3')) {
      cleanCustomerPhone = '92' + cleanCustomerPhone;
    }

    const customerWhatsappUrl = `https://wa.me/${cleanCustomerPhone}?text=${encodeURIComponent(detailedClientMsg)}`;
    const storeWhatsappUrl = `https://wa.me/923130888048?text=${encodeURIComponent(shortStoreMsg)}`;

    const newOrder: Order = {
      id: orders.length + 1,
      order_number: orderNumber,
      customer_name: payload.customer_name,
      customer_phone: payload.customer_phone,
      customer_email: payload.customer_email || '',
      shipping_address: payload.shipping_address,
      city: payload.city,
      order_notes: payload.order_notes || '',
      payment_method: payload.payment_method || 'Cash on Delivery (COD)',
      subtotal,
      shipping_charges: shipping,
      total_amount: totalAmount,
      status: 'Pending',
      stock_deducted: false,
      stock_reserved: true,
      whatsapp_message: shortStoreMsg,
      whatsapp_url: storeWhatsappUrl,
      customer_whatsapp_message: detailedClientMsg,
      customer_whatsapp_url: customerWhatsappUrl,
      store_whatsapp_message: shortStoreMsg,
      store_whatsapp_url: storeWhatsappUrl,
      store_whatsapp: '0313 0888048',
      items: resolvedItems,
      created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      updated_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };

    orders.unshift(newOrder);
    saveToStorage(STORAGE_KEYS.PRODUCTS, products);
    saveToStorage(STORAGE_KEYS.ORDERS, orders);
    saveToStorage(STORAGE_KEYS.TRANSACTIONS, txs);
    return { order: newOrder };
  },

  syncOrder(order: Order) {
    if (!order || !order.order_number) return;
    const orders = getOrders();
    const existingIdx = orders.findIndex(
      (o) => o.order_number === order.order_number || o.id === order.id
    );
    if (existingIdx >= 0) {
      orders[existingIdx] = order;
    } else {
      orders.unshift(order);
    }
    saveToStorage(STORAGE_KEYS.ORDERS, orders);
  },

  lookupOrder(orderNumber: string) {
    const orders = getOrders().filter((o) => !o.deleted_at);
    const order = orders.find(
      (o) => o.order_number.toUpperCase() === orderNumber.trim().toUpperCase()
    );
    if (!order) throw new Error(`No order found with Order Number "${orderNumber}".`);
    return { order };
  },

  adminLogin(email: string, password: string) {
    const savedAuth = loadFromStorage<{ email: string; password: string }>(STORAGE_KEYS.ADMIN_AUTH, {
      email: 'rangerosh.official@gmail.com',
      password: 'RangeRosh@Admin2026',
    });
    const cleanEmail = email.trim().toLowerCase();
    const expectedEmail = (savedAuth.email || 'rangerosh.official@gmail.com').trim().toLowerCase();
    const isCustomPasswordSet =
      savedAuth.password &&
      savedAuth.password !== 'RangeRosh@Admin2026' &&
      savedAuth.password !== 'RangERosh@2026';

    const validPassword = isCustomPasswordSet
      ? password === savedAuth.password
      : password === savedAuth.password ||
        password === 'RangeRosh@Admin2026' ||
        password === 'RangERosh@2026';

    if (cleanEmail === expectedEmail && validPassword) {
      return {
        token: 'rer-static-admin-token-2026',
        admin: {
          id: 1,
          email: savedAuth.email || 'rangerosh.official@gmail.com',
          name: 'Rang e Rosh Admin',
          role: 'super_admin',
        },
      };
    }
    throw new Error('Invalid admin email or password.');
  },

  changeAdminPassword(payload: {
    email?: string;
    current_password: string;
    new_password: string;
  }) {
    const savedAuth = loadFromStorage<{ email: string; password: string }>(STORAGE_KEYS.ADMIN_AUTH, {
      email: 'rangerosh.official@gmail.com',
      password: 'RangeRosh@Admin2026',
    });
    const isCustomPasswordSet =
      savedAuth.password &&
      savedAuth.password !== 'RangeRosh@Admin2026' &&
      savedAuth.password !== 'RangERosh@2026';

    const validCurrent = isCustomPasswordSet
      ? payload.current_password === savedAuth.password
      : payload.current_password === savedAuth.password ||
        payload.current_password === 'RangeRosh@Admin2026' ||
        payload.current_password === 'RangERosh@2026';

    if (!validCurrent) {
      throw new Error('Current password is incorrect.');
    }
    if (!payload.new_password || payload.new_password.trim().length < 6) {
      throw new Error('New password must be at least 6 characters long.');
    }

    const nextEmail = payload.email?.trim() || savedAuth.email || 'rangerosh.official@gmail.com';
    saveToStorage(STORAGE_KEYS.ADMIN_AUTH, {
      email: nextEmail,
      password: payload.new_password.trim(),
    });
    return { message: 'Admin password updated successfully!' };
  },

  syncAdminPassword(newPassword: string, email?: string) {
    const savedAuth = loadFromStorage<{ email: string; password: string }>(STORAGE_KEYS.ADMIN_AUTH, {
      email: 'rangerosh.official@gmail.com',
      password: 'RangeRosh@Admin2026',
    });
    saveToStorage(STORAGE_KEYS.ADMIN_AUTH, {
      email: email?.trim() || savedAuth.email || 'rangerosh.official@gmail.com',
      password: newPassword.trim(),
    });
  },

  adminMe() {
    return {
      admin: {
        id: 1,
        email: 'rangerosh.official@gmail.com',
        name: 'Rang e Rosh Admin',
        role: 'super_admin',
      },
    };
  },

  getDashboard(range = 'all'): DashboardData {
    const products = getProducts();
    const allOrders = getOrders().filter((o) => !o.deleted_at);
    const daysLimit =
      range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : null;
    const cutoffMs = daysLimit ? Date.now() - daysLimit * 24 * 60 * 60 * 1000 : null;
    const orders = cutoffMs
      ? allOrders.filter((o) => {
          const t = new Date(String(o.created_at || '').replace(' ', 'T')).getTime();
          return !isNaN(t) && t >= cutoffMs;
        })
      : allOrders;

    const confirmedStatuses = ['Confirmed', 'Processing', 'Shipped', 'Delivered'];
    const confirmedOrders = orders.filter((o) => confirmedStatuses.includes(o.status));
    const pendingOrders = orders.filter((o) => o.status === 'Pending');
    const cancelledOrders = orders.filter((o) => o.status === 'Cancelled');
    const totalSales = confirmedOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const pendingSales = pendingOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const lowStock = products.filter((p) => p.inventory.stock_status === 'Low Stock');
    const outOfStock = products.filter((p) => p.inventory.stock_status === 'Out of Stock');

    const dailyMap = new Map<string, { date: string; order_count: number; revenue: number }>();
    for (const o of orders) {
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

    return {
      summary: {
        total_products: products.length,
        total_orders: orders.length,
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
      top_selling_products: [...products].sort(
        (a, b) => (b.inventory.sold_quantity ?? 0) - (a.inventory.sold_quantity ?? 0)
      ),
      daily_analytics: dailyAnalytics,
      recent_orders: orders.slice(0, 15),
    };
  },

  getAdminProducts() {
    return { products: getProducts() };
  },

  createProduct(payload: any) {
    const products = getProducts();
    const newId = products.reduce((max, p) => Math.max(max, p.id), 0) + 1;
    const slug =
      String(payload.name || `product-${newId}`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-') || `product-${newId}`;
    const sizeStock = payload.size_stock || distributeStock(Number(payload.available_stock) || 12);
    const totalStock = Object.values(sizeStock).reduce((s: number, n: any) => s + Number(n || 0), 0);
    const regPrice = Number(payload.regular_price) || 0;
    const discPrice = payload.discounted_price ? Number(payload.discounted_price) : null;
    const effPrice = discPrice && discPrice < regPrice ? discPrice : regPrice;
    const imgs = Array.isArray(payload.images) ? payload.images : [];

    const newProd: Product = {
      id: newId,
      slug,
      sku: String(payload.sku || `RER-PRET-0${newId}`).toUpperCase(),
      name: payload.name,
      collection_name: payload.collection_name || 'Rang e Rosh Pret Collection',
      category: payload.category || '2-Piece Stitched Suit',
      regular_price: regPrice,
      discounted_price: discPrice,
      effective_price: effPrice,
      overview: payload.overview || '',
      product_type_detail: payload.product_type_detail || '2-Piece Stitched Suit (Shirt + Trouser)',
      color_name: payload.color_name || '',
      fabric: payload.fabric || '',
      fit: payload.fit || 'Relaxed / Straight Fit',
      embroidered_details: payload.embroidered_details || '',
      suit_stitching: payload.suit_stitching || '',
      outfit_architecture: payload.outfit_architecture || '',
      wash_care: payload.wash_care || '',
      color_disclaimer: payload.color_disclaimer || '',
      video_url: payload.video_url || null,
      is_featured: Boolean(payload.is_featured),
      is_new_arrival: Boolean(payload.is_new_arrival),
      is_published: Boolean(payload.is_published),
      primary_image: imgs[0] || OFFICIAL_LOGO_URL,
      secondary_image: imgs[1] || imgs[0] || OFFICIAL_LOGO_URL,
      images: imgs.map((url: string, idx: number) => ({
        id: idx + 1,
        image_url: url,
        alt_text: `${payload.name} View ${idx + 1}`,
        sort_order: idx,
        is_primary: idx === 0 ? 1 : 0,
      })),
      variants: makeVariants(payload.color_name || ''),
      sizes: [...STANDARD_SIZES],
      colors: [payload.color_name || 'Standard'],
      inventory: {
        available_stock: totalStock,
        reserved_stock: 0,
        sold_quantity: 0,
        low_stock_threshold: Number(payload.low_stock_threshold) || 5,
        stock_status: computeStockStatus(totalStock, Number(payload.low_stock_threshold) || 5),
        size_stock: sizeStock,
        updated_at: new Date().toISOString(),
      },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    products.push({ ...newProd, sort_order: products.length + 1 });
    if (payload.sort_order !== undefined && payload.sort_order !== null && payload.sort_order !== '') {
      const reqPos = Math.floor(Number(payload.sort_order));
      if (!isNaN(reqPos) && reqPos >= 1) {
        const idx = products.findIndex((p) => p.id === newProd.id);
        const [moved] = products.splice(idx, 1);
        products.splice(Math.max(0, Math.min(products.length, reqPos - 1)), 0, moved);
      }
    }
    const normalized = products.map((p, i) => ({ ...p, sort_order: i + 1 }));
    saveToStorage(STORAGE_KEYS.PRODUCTS, normalized);
    markProductModified(newProd.id);
    const savedNew = normalized.find((p) => p.id === newProd.id) || newProd;
    return { product: savedNew };
  },

  updateProduct(id: number, payload: any) {
    const products = getProducts();
    const idx = products.findIndex((p) => p.id === Number(id));
    if (idx === -1) throw new Error('Product not found');
    const existing = products[idx];

    const regPrice =
      payload.regular_price !== undefined ? Number(payload.regular_price) : existing.regular_price;
    const discPrice =
      payload.discounted_price !== undefined
        ? payload.discounted_price
          ? Number(payload.discounted_price)
          : null
        : existing.discounted_price;
    const effPrice = discPrice && discPrice < regPrice ? discPrice : regPrice;

    const sizeStock = payload.size_stock
      ? { ...existing.inventory.size_stock, ...payload.size_stock }
      : existing.inventory.size_stock || distributeStock(Number(existing.inventory.available_stock ?? 0));
    const totalStock = Object.values(sizeStock).reduce((s: number, n: any) => s + Number(n || 0), 0);
    const nextThreshold =
      payload.low_stock_threshold !== undefined
        ? Number(payload.low_stock_threshold)
        : Number(existing.inventory.low_stock_threshold ?? 5);
    const imgs = Array.isArray(payload.images)
      ? payload.images.map((url: string, i: number) => ({
          id: i + 1,
          image_url: url,
          alt_text: `${payload.name || existing.name} View ${i + 1}`,
          sort_order: i,
          is_primary: i === 0 ? 1 : 0,
        }))
      : existing.images;

    const {
      available_stock: _dropAvail,
      size_stock: _dropSizeStock,
      low_stock_threshold: _dropThresh,
      ...cleanPayload
    } = payload || {};

    const updated: Product = {
      ...existing,
      ...cleanPayload,
      regular_price: regPrice,
      discounted_price: discPrice,
      effective_price: effPrice,
      primary_image: imgs[0]?.image_url || existing.primary_image,
      secondary_image: imgs[1]?.image_url || imgs[0]?.image_url || existing.secondary_image,
      images: imgs,
      sizes: [...STANDARD_SIZES],
      inventory: {
        ...existing.inventory,
        available_stock: totalStock,
        low_stock_threshold: nextThreshold,
        size_stock: sizeStock,
        stock_status: computeStockStatus(totalStock, nextThreshold),
        updated_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    };

    products[idx] = updated;
    if (payload.sort_order !== undefined && payload.sort_order !== null && payload.sort_order !== '') {
      const reqPos = Math.floor(Number(payload.sort_order));
      if (!isNaN(reqPos) && reqPos >= 1) {
        const [moved] = products.splice(idx, 1);
        products.splice(Math.max(0, Math.min(products.length, reqPos - 1)), 0, moved);
      }
    }
    const normalized = products.map((p, i) => ({ ...p, sort_order: i + 1 }));
    saveToStorage(STORAGE_KEYS.PRODUCTS, normalized);
    markProductModified(updated.id);
    const savedUpdated = normalized.find((p) => p.id === updated.id) || updated;
    return { product: savedUpdated };
  },

  reorderProducts(orderedIds: number[], markDirty = true) {
    const products = getProducts();
    const byId = new Map<number, Product>(products.map((p) => [Number(p.id), p]));
    const next: Product[] = [];
    const seen = new Set<number>();
    for (const rawId of orderedIds) {
      const pid = Number(rawId);
      const found = byId.get(pid);
      if (found && !seen.has(pid)) {
        seen.add(pid);
        next.push(found);
      }
    }
    for (const p of products) {
      if (!seen.has(Number(p.id))) {
        seen.add(Number(p.id));
        next.push(p);
      }
    }
    const normalized = next.map((p, i) => ({
      ...p,
      sort_order: i + 1,
      updated_at: new Date().toISOString(),
    }));
    saveToStorage(STORAGE_KEYS.PRODUCTS, normalized);
    for (const p of normalized) {
      if (markDirty) {
        markProductModified(p.id);
      } else {
        clearProductDirty(p.id);
      }
    }
    return { products: normalized };
  },

  syncProduct(prod: Product, isAdminEdit = true) {
    if (!prod || !prod.id) return;
    const products = getProducts();
    const idx = products.findIndex((p) => p.id === prod.id || p.slug === prod.slug);
    const syncedProd = {
      ...prod,
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) {
      products[idx] = syncedProd;
    } else {
      products.push(syncedProd);
    }
    saveToStorage(STORAGE_KEYS.PRODUCTS, products);
    if (isAdminEdit) {
      markProductModified(prod.id);
    } else {
      clearProductDirty(prod.id);
    }
  },

  deleteProduct(id: number, markDirty = true) {
    const products = getProducts().filter((p) => p.id !== Number(id));
    saveToStorage(STORAGE_KEYS.PRODUCTS, products);
    if (markDirty) {
      markProductDeleted(Number(id));
    } else {
      clearProductDirty(Number(id));
    }
    return { message: 'Product deleted successfully.' };
  },

  getInventory() {
    return {
      products: getProducts(),
      transactions: getTransactions(),
    };
  },

  adjustInventory(
    productId: number,
    payload: {
      mode: 'set' | 'increase' | 'decrease';
      quantity: number;
      size?: string;
      size_stock?: Record<string, number>;
      low_stock_threshold?: number;
      note?: string;
    }
  ) {
    const products = getProducts();
    const txs = getTransactions();
    const idx = products.findIndex((p) => p.id === Number(productId));
    if (idx === -1) throw new Error('Product not found');
    const prod = products[idx];
    const prevAvail = Number(prod.inventory.available_stock ?? 0);
    const prevRes = Number(prod.inventory.reserved_stock ?? 0);
    const sizeStock = {
      ...(prod.inventory.size_stock || distributeStock(prevAvail)),
    };
    const qty = Math.max(0, Math.floor(Number(payload.quantity) || 0));

    if (payload.size_stock && typeof payload.size_stock === 'object') {
      for (const s of STANDARD_SIZES) {
        if (payload.size_stock[s] !== undefined) {
          sizeStock[s] = Math.max(0, Math.floor(Number(payload.size_stock[s]) || 0));
        }
      }
    } else if (payload.size && STANDARD_SIZES.includes(payload.size as any)) {
      const cur = Number(sizeStock[payload.size] ?? 0);
      if (payload.mode === 'set') sizeStock[payload.size] = qty;
      else if (payload.mode === 'increase') sizeStock[payload.size] = cur + qty;
      else if (payload.mode === 'decrease') {
        if (cur - qty < 0) throw new Error(`Cannot decrease ${payload.size} stock below 0.`);
        sizeStock[payload.size] = cur - qty;
      }
    } else {
      let nextTotal = prevAvail;
      if (payload.mode === 'set') nextTotal = qty;
      else if (payload.mode === 'increase') nextTotal = prevAvail + qty;
      else if (payload.mode === 'decrease') {
        if (prevAvail - qty < 0) throw new Error('Cannot decrease available stock below 0.');
        nextTotal = prevAvail - qty;
      }
      Object.assign(sizeStock, distributeStock(nextTotal));
    }

    const newAvail = Object.values(sizeStock).reduce((s, n) => s + Number(n || 0), 0);
    const threshold =
      payload.low_stock_threshold !== undefined
        ? Number(payload.low_stock_threshold)
        : Number(prod.inventory.low_stock_threshold ?? 5);

    prod.inventory = {
      ...prod.inventory,
      available_stock: newAvail,
      low_stock_threshold: threshold,
      size_stock: sizeStock,
      stock_status: computeStockStatus(newAvail, threshold),
      updated_at: new Date().toISOString(),
    };

    txs.unshift({
      id: txs.length + 1,
      product_id: prod.id,
      product_name: prod.name,
      product_sku: prod.sku,
      order_id: null,
      order_number: null,
      change_type: newAvail >= prevAvail ? 'restock' : 'manual_adjustment',
      quantity_delta: newAvail - prevAvail,
      previous_available: prevAvail,
      new_available: newAvail,
      previous_reserved: prevRes,
      new_reserved: prevRes,
      note: payload.note || `Adjusted ${payload.size || 'stock'} (${payload.mode})`,
      performed_by: 'Admin',
      created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    });

    products[idx] = prod;
    saveToStorage(STORAGE_KEYS.PRODUCTS, products);
    saveToStorage(STORAGE_KEYS.TRANSACTIONS, txs);
    markProductModified(prod.id);
    return { product: prod };
  },

  getAdminOrders(params?: {
    status?: string;
    search?: string;
    date_from?: string;
    date_to?: string;
    page?: number;
    limit?: number;
  }) {
    let orders = getOrders().filter((o) => !o.deleted_at);
    if (params?.status && params.status !== 'All') {
      orders = orders.filter((o) => o.status === params.status);
    }
    if (params?.date_from) {
      orders = orders.filter((o) => String(o.created_at || '').slice(0, 10) >= params.date_from!);
    }
    if (params?.date_to) {
      orders = orders.filter((o) => String(o.created_at || '').slice(0, 10) <= params.date_to!);
    }
    if (params?.search?.trim()) {
      const q = params.search.trim().toLowerCase();
      orders = orders.filter(
        (o) =>
          String(o.order_number || '').toLowerCase().includes(q) ||
          String(o.customer_name || '').toLowerCase().includes(q) ||
          String(o.customer_phone || '').toLowerCase().includes(q) ||
          String(o.city || '').toLowerCase().includes(q)
      );
    }
    const total = orders.length;
    const hasPagination = Boolean(params?.page || params?.limit);
    const limit = hasPagination ? Math.max(1, Number(params?.limit) || 15) : Math.max(total, 1);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = hasPagination ? Math.min(Math.max(1, Number(params?.page) || 1), totalPages) : 1;
    const start = (page - 1) * limit;
    return {
      orders: hasPagination ? orders.slice(start, start + limit) : orders,
      pagination: { page, limit, total, total_pages: totalPages },
    };
  },

  deleteOrder(id: number) {
    const orders = getOrders();
    const products = getProducts();
    const txs = getTransactions();
    const idx = orders.findIndex((o) => o.id === Number(id) && !o.deleted_at);
    if (idx === -1) throw new Error('Order not found or already deleted.');
    const order = orders[idx];
    const isShipped = order.status === 'Shipped' || order.status === 'Delivered';
    const alreadyRestored = Boolean(order.stock_restored) || order.status === 'Cancelled';
    let stockAction:
      | 'restored_available'
      | 'released_reserved'
      | 'kept_shipped'
      | 'already_restored'
      | 'none' = 'none';
    let restoredUnits = 0;

    if (isShipped) {
      stockAction = 'kept_shipped';
    } else if (alreadyRestored) {
      stockAction = 'already_restored';
    } else if (order.stock_deducted) {
      for (const item of order.items || []) {
        const p = products.find((pr) => pr.id === item.product_id);
        if (p && p.inventory.size_stock) {
          const prevAvail = Number(p.inventory.available_stock ?? 0);
          const prevRes = Number(p.inventory.reserved_stock ?? 0);
          const sz = item.selected_size || 'Small';
          p.inventory.size_stock[sz] = (p.inventory.size_stock[sz] || 0) + item.quantity;
          const nextAvail = Object.values(p.inventory.size_stock).reduce(
            (s, n) => s + n,
            0
          );
          p.inventory.available_stock = nextAvail;
          p.inventory.sold_quantity = Math.max(0, Number(p.inventory.sold_quantity ?? 0) - item.quantity);
          p.inventory.stock_status = computeStockStatus(
            nextAvail,
            Number(p.inventory.low_stock_threshold ?? 5)
          );
          txs.unshift({
            id: Date.now() + p.id,
            product_id: p.id,
            product_name: p.name,
            product_sku: p.sku,
            order_id: order.id,
            order_number: order.order_number,
            change_type: 'order_deleted',
            quantity_delta: item.quantity,
            previous_available: prevAvail,
            new_available: nextAvail,
            previous_reserved: prevRes,
            new_reserved: prevRes,
            note: `Order #${order.order_number} deleted (${order.status}, unshipped) — restored ${item.quantity} unit(s)`,
            performed_by: 'Admin',
            created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
          });
          markProductModified(p.id);
          restoredUnits += Number(item.quantity || 0);
        }
      }
      order.stock_deducted = false;
      order.stock_reserved = false;
      order.stock_restored = true;
      stockAction = 'restored_available';
    } else if (order.stock_reserved) {
      for (const item of order.items || []) {
        const p = products.find((pr) => pr.id === item.product_id);
        if (p) {
          const prevAvail = Number(p.inventory.available_stock ?? 0);
          const prevRes = Number(p.inventory.reserved_stock ?? 0);
          const nextRes = Math.max(0, prevRes - item.quantity);
          p.inventory.reserved_stock = nextRes;
          txs.unshift({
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
            new_reserved: nextRes,
            note: `Pending Order #${order.order_number} deleted — released ${item.quantity} reserved unit(s)`,
            performed_by: 'Admin',
            created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
          });
          markProductModified(p.id);
          restoredUnits += Number(item.quantity || 0);
        }
      }
      order.stock_reserved = false;
      order.stock_restored = true;
      stockAction = 'released_reserved';
    }

    order.deleted_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
    order.deleted_by = 'Admin';
    orders[idx] = order;
    saveToStorage(STORAGE_KEYS.ORDERS, orders);
    saveToStorage(STORAGE_KEYS.PRODUCTS, products);
    saveToStorage(STORAGE_KEYS.TRANSACTIONS, txs);

    const actionDetail =
      stockAction === 'restored_available'
        ? `Restored ${restoredUnits} unit(s) to available stock.`
        : stockAction === 'released_reserved'
          ? `Released ${restoredUnits} reserved unit(s).`
          : stockAction === 'kept_shipped'
            ? 'Stock was not restored because this order was already shipped/delivered.'
            : 'Stock was already restored previously.';

    return {
      deleted: true,
      id: order.id,
      order_number: order.order_number,
      stock_action: stockAction,
      restored_units: restoredUnits,
      message: `Order #${order.order_number} deleted successfully. ${actionDetail}`,
    };
  },

  markOrderDeletedLocal(id: number) {
    const orders = getOrders();
    const idx = orders.findIndex((o) => o.id === Number(id));
    if (idx >= 0) {
      orders[idx] = {
        ...orders[idx],
        deleted_at: new Date().toISOString(),
      };
      saveToStorage(STORAGE_KEYS.ORDERS, orders);
    }
  },

  updateOrderStatus(id: number, status: any) {
    const orders = getOrders();
    const products = getProducts();
    const idx = orders.findIndex((o) => o.id === Number(id));
    if (idx === -1) throw new Error('Order not found');
    const order = orders[idx];
    const isConfirming = ['Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(status);
    const isCancelling = status === 'Cancelled';

    if (isConfirming && !order.stock_deducted) {
      for (const item of order.items) {
        const p = products.find((pr) => pr.id === item.product_id);
        if (p && p.inventory.size_stock) {
          const sz = item.selected_size || 'Small';
          p.inventory.size_stock[sz] = Math.max(0, (p.inventory.size_stock[sz] || 0) - item.quantity);
          p.inventory.available_stock = Object.values(p.inventory.size_stock).reduce(
            (s, n) => s + n,
            0
          );
          p.inventory.sold_quantity = Number(p.inventory.sold_quantity ?? 0) + item.quantity;
          p.inventory.reserved_stock = Math.max(0, Number(p.inventory.reserved_stock ?? 0) - item.quantity);
          markProductModified(p.id);
        }
      }
      order.stock_deducted = true;
      order.stock_reserved = false;
    } else if (isCancelling) {
      for (const item of order.items) {
        const p = products.find((pr) => pr.id === item.product_id);
        if (p && p.inventory.size_stock) {
          const sz = item.selected_size || 'Small';
          if (order.stock_deducted) {
            p.inventory.size_stock[sz] = (p.inventory.size_stock[sz] || 0) + item.quantity;
            p.inventory.available_stock = Object.values(p.inventory.size_stock).reduce(
              (s, n) => s + n,
              0
            );
            p.inventory.sold_quantity = Math.max(0, Number(p.inventory.sold_quantity ?? 0) - item.quantity);
          } else if (order.stock_reserved) {
            p.inventory.reserved_stock = Math.max(0, Number(p.inventory.reserved_stock ?? 0) - item.quantity);
          }
          markProductModified(p.id);
        }
      }
      order.stock_deducted = false;
      order.stock_reserved = false;
    }

    order.status = status;
    orders[idx] = order;
    saveToStorage(STORAGE_KEYS.ORDERS, orders);
    saveToStorage(STORAGE_KEYS.PRODUCTS, products);
    return { order };
  },

  getSettings() {
    return { settings: getSettings() };
  },

  updateSettings(payload: Partial<StoreSettings>, markDirty = true) {
    const cleanWa = String(payload.whatsapp_number || getSettings().whatsapp_number || '')
      .replace(/\D/g, '')
      .replace(/^0/, '92');
    const updated = {
      ...getSettings(),
      ...payload,
      whatsapp_clean: cleanWa || getSettings().whatsapp_clean,
      updated_at: new Date().toISOString(),
    };
    saveToStorage(STORAGE_KEYS.SETTINGS, updated);
    if (markDirty) {
      markSettingsModified();
    } else {
      clearSettingsDirty();
    }
    return { settings: updated };
  },

  getDirtyMeta,
  clearProductDirty,
  clearSettingsDirty,
  clearAllDirty() {
    saveDirtyMeta({
      settingsModified: false,
      productsModified: {},
      deletedProductIds: {},
    });
  },
};
