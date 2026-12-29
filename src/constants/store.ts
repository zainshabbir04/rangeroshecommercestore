export const SITE_ORIGIN = 'https://rangerosh.com';
export const STORE_NAME = 'Rang e Rosh';
export const STORE_TAGLINE = 'Ladies Stitched Suits — Pret Collection';

/**
 * Single source of truth for store contact details (from confirmed BUSINESS DECISIONS).
 * Used identically across server HTML, client React, footer, About page, checkout,
 * policy pages, WhatsApp links, and structured data.
 */
export const CONTACT = {
  callDisplay: '0313 0888048',
  callTelHref: 'tel:+923130888048',
  whatsappDisplay: '0313 0888048',
  whatsappDigits: '923130888048',
  whatsappHref: 'https://wa.me/923130888048',
  shippingDisplay: '+92 320 0300552',
  shippingTelHref: 'tel:+923200300552',
  shippingWhatsappDigits: '923200300552',
  shippingWhatsappHref: 'https://wa.me/923200300552',
  email: 'rangerosh.official@gmail.com',
  emailHref: 'mailto:rangerosh.official@gmail.com',
} as const;

export function buildStoreWhatsAppUrl(message?: string): string {
  if (!message) return CONTACT.whatsappHref;
  return `${CONTACT.whatsappHref}?text=${encodeURIComponent(message)}`;
}

export function buildShippingWhatsAppUrl(message?: string): string {
  if (!message) return CONTACT.shippingWhatsappHref;
  return `${CONTACT.shippingWhatsappHref}?text=${encodeURIComponent(message)}`;
}

/**
 * Confirmed Return / Exchange / Refund policy wording (from BUSINESS DECISIONS).
 */
export const RETURN_POLICY = {
  shortBadge: '7-Day Exchange Policy',
  bannerSlide:
    '🔄 7-Day Exchange for Size Issues & Defects | Refund for Damaged, Defective, or Wrong Items',
  footerBadge: '7-Day Size & Defect Exchange Policy',
  summary:
    '7-day exchange for size issues or defects; refund only for damaged, defective, or wrong items; customer pays return shipping for size exchanges.',
} as const;

export const STANDARD_FIT = 'Relaxed / Straight Fit';

/**
 * Official Shirt Lengths (in inches) matching SizeChartModal.tsx.
 * Shown directly on Small, Medium, Large, and XL size buttons and order summaries.
 */
export const SIZE_SHIRT_LENGTHS: Record<string, string> = {
  Small: '40"',
  Medium: '41"',
  Large: '42"',
  'Extra Large': '42.5"',
};

export function normalizeShirtLengthValue(raw: unknown, fallback = ''): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return fallback;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return `${trimmed}"`;
  }
  return trimmed.slice(0, 20);
}

export function normalizeSizeShirtLengths(
  raw?: Record<string, unknown> | null
): Record<string, string> {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    Small: normalizeShirtLengthValue(src.Small, SIZE_SHIRT_LENGTHS.Small),
    Medium: normalizeShirtLengthValue(src.Medium, SIZE_SHIRT_LENGTHS.Medium),
    Large: normalizeShirtLengthValue(src.Large, SIZE_SHIRT_LENGTHS.Large),
    'Extra Large': normalizeShirtLengthValue(
      src['Extra Large'],
      SIZE_SHIRT_LENGTHS['Extra Large']
    ),
  };
}

export function getSizeShirtLength(
  size?: string,
  customLengths?: Record<string, string> | null
): string {
  if (!size) return '';
  const custom = customLengths && typeof customLengths === 'object' ? customLengths[size] : '';
  if (custom && String(custom).trim()) {
    return normalizeShirtLengthValue(custom, SIZE_SHIRT_LENGTHS[size] || '');
  }
  return SIZE_SHIRT_LENGTHS[size] || '';
}

export function getProductShirtLength(
  customLengths?: Record<string, string> | null,
  selectedSize?: string
): string {
  if (selectedSize) {
    const selectedLen = getSizeShirtLength(selectedSize, customLengths);
    if (selectedLen) return selectedLen;
  }
  const normalized = normalizeSizeShirtLengths(customLengths);
  return (
    normalized.Small ||
    normalized.Medium ||
    normalized.Large ||
    normalized['Extra Large'] ||
    SIZE_SHIRT_LENGTHS.Small
  );
}

/**
 * Single canonical homepage brand-story heading and paragraph rendered identically
 * in Edge SSR HTML, initial client render, and hydrated client render (no mismatch/swap).
 */
export const HOMEPAGE_STORY = {
  title: 'Where Heritage Threadwork Meets Modern Silhouette',
  subtitle:
    'Rang e Rosh is dedicated to the art of the 2-piece ladies stitched suit. From the emerald tilla work of Sabz Emerald, plum schiffli cutwork of Orchid Purple, and olive lacework of Green Glaze Olive, to the midnight-navy florals of Arabic Midnight Navy & Ciel Midnight Navy, vibrant borders of Zayna Mustard, and timeless contrasts of Anna Black, Hazel Red, and Olivia Green—each garment is crafted from Premium Cambric Fabric with high-density seam construction, structured necklines, and fluid silhouettes designed for effortless grace.',
} as const;

/**
 * Single canonical display name per product slug used everywhere:
 * hero slider, shop grid, filter chips, bag, checkout, product page, WhatsApp messages, About page.
 */
export const CANONICAL_PRODUCT_NAMES: Record<string, string> = {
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

export function getCanonicalProductName(product: { slug?: string; name?: string }): string {
  const slug = String(product.slug || '').trim().toLowerCase();
  if (slug && CANONICAL_PRODUCT_NAMES[slug]) {
    return CANONICAL_PRODUCT_NAMES[slug];
  }
  return String(product.name || '').trim();
}

export function getProductCardTitle(product: { slug?: string; name?: string }): string {
  const canonical = getCanonicalProductName(product);
  return `${canonical} — 2-Piece Stitched Suit`;
}

export const GALLERY_VIEW_DESCRIPTIONS = [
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

export function getDescriptiveGalleryAlt(
  product: { slug?: string; name?: string },
  index: number
): string {
  const canonical = getCanonicalProductName(product);
  const viewLabel = GALLERY_VIEW_DESCRIPTIONS[index] || `view ${index + 1}`;
  return `${canonical} 2-piece suit — ${viewLabel}`;
}

export const POLICY_ROUTES = [
  { path: '/privacy-policy', label: 'Privacy Policy' },
  { path: '/terms', label: 'Terms & Conditions' },
  { path: '/exchange-policy', label: 'Exchange Policy' },
  { path: '/shipping-policy', label: 'Shipping Policy' },
  { path: '/refund-policy', label: 'Return & Refund Policy' },
] as const;

/**
 * Validates Pakistani mobile numbers: accepts 03XXXXXXXXX or +923XXXXXXXXX
 * (with optional spaces or hyphens).
 */
export function isValidPakistaniMobile(rawPhone: string): boolean {
  const cleaned = String(rawPhone || '').replace(/[\s\-()]/g, '');
  return /^(?:03\d{9}|\+923\d{9})$/.test(cleaned);
}

/**
 * Matches whole words or word starts against name, colour, and fabric fields only (case-insensitive).
 * Prevents substring false positives like "red" matching "embroidered".
 */
export function matchesWholeWordProductSearch(
  product: { name?: string; slug?: string; color_name?: string; fabric?: string },
  rawQuery: string
): boolean {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return true;

  const canonical = getCanonicalProductName(product);
  const searchableFields = [
    canonical,
    String(product.name || ''),
    String(product.color_name || ''),
    String(product.fabric || ''),
  ]
    .join(' ')
    .toLowerCase();

  const tokens = trimmed
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return tokens.every((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}`, 'i');
    return regex.test(searchableFields);
  });
}
