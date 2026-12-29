import {
  SITE_ORIGIN,
  CONTACT,
  RETURN_POLICY,
  STANDARD_FIT,
  HOMEPAGE_STORY,
  POLICY_ROUTES,
  buildStoreWhatsAppUrl,
  getCanonicalProductName,
  getDescriptiveGalleryAlt,
  matchesWholeWordProductSearch,
} from '../src/constants/store';
import { POLICY_DOCUMENTS, PolicySlug } from '../src/constants/policies';
import { getProductPricing } from '../src/utils/pricing';
import { isProductInStock } from '../src/utils/inventory';

const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/assets/logo/rang-e-rosh-logo-v2.jpg`;
const FIRST_HERO_IMAGE = '/assets/banners/banner-1-anna.jpg';

function sanitizeImageUrl(rawUrl?: unknown): string {
  const val = String(rawUrl || '').trim();
  if (!val || /^data:/i.test(val)) return '';
  return val;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRs(amount: number): string {
  return `Rs ${Math.round(Number(amount || 0)).toLocaleString('en-PK')}`;
}

function toAbsoluteUrl(rawUrl?: string): string {
  const val = sanitizeImageUrl(rawUrl);
  if (!val) return DEFAULT_OG_IMAGE;
  if (val.startsWith('http://') || val.startsWith('https://')) return val;
  return `${SITE_ORIGIN}${val.startsWith('/') ? '' : '/'}${encodeURI(val)}`;
}

/**
 * Produces a lightweight product snapshot for `window.__INITIAL_STORE__` containing
 * strictly the fields needed for first-screen rendering (never base64 data URIs or
 * heavy prose blobs on list routes), keeping bootstrap HTML tiny (< 30 KB).
 */
function toBootstrapProduct(p: any, includeFullDetail = false): Record<string, any> {
  const primaryImage = sanitizeImageUrl(p?.primary_image);
  const secondaryImage = sanitizeImageUrl(p?.secondary_image);
  const cleanImages = (Array.isArray(p?.images) ? p.images : [])
    .map((img: any) => ({
      id: img?.id,
      image_url: sanitizeImageUrl(typeof img === 'string' ? img : img?.image_url),
      alt_text: img?.alt_text || '',
      sort_order: img?.sort_order ?? 0,
      is_primary: img?.is_primary ?? 0,
    }))
    .filter((img: any) => Boolean(img.image_url));

  const base: Record<string, any> = {
    id: p.id,
    slug: p.slug,
    sku: p.sku,
    name: p.name,
    collection_name: p.collection_name,
    category: p.category,
    regular_price: p.regular_price,
    discounted_price: p.discounted_price,
    effective_price: p.effective_price,
    color_name: p.color_name,
    fabric: p.fabric,
    fit: p.fit,
    is_featured: p.is_featured,
    is_new_arrival: p.is_new_arrival,
    is_published: p.is_published,
    sort_order: p.sort_order,
    average_rating: p.average_rating ?? 0,
    review_count: p.review_count ?? 0,
    primary_image: primaryImage,
    secondary_image: secondaryImage,
    images: includeFullDetail ? cleanImages : cleanImages.slice(0, 2),
    variants: Array.isArray(p.variants) ? p.variants : [],
    sizes: Array.isArray(p.sizes) ? p.sizes : [],
    colors: Array.isArray(p.colors) ? p.colors : [],
    size_shirt_lengths: p.size_shirt_lengths,
    inventory: p.inventory,
  };

  if (includeFullDetail) {
    base.overview = p.overview || '';
    base.product_type_detail = p.product_type_detail || '';
    base.embroidered_details = p.embroidered_details || '';
    base.suit_stitching = p.suit_stitching || '';
    base.outfit_architecture = p.outfit_architecture || '';
    base.wash_care = p.wash_care || '';
    base.color_disclaimer = p.color_disclaimer || '';
    base.video_url = p.video_url || null;
  }

  return base;
}

function safeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function buildSitemapXml(publishedProducts: any[]): string {
  const staticEntries = [
    { loc: `${SITE_ORIGIN}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${SITE_ORIGIN}/shop`, changefreq: 'daily', priority: '0.9' },
    { loc: `${SITE_ORIGIN}/about`, changefreq: 'monthly', priority: '0.7' },
  ];

  const productEntries = (publishedProducts || [])
    .filter((p) => p && p.slug)
    .map((p) => ({
      loc: `${SITE_ORIGIN}/product/${encodeURIComponent(String(p.slug))}`,
      changefreq: 'weekly',
      priority: '0.8',
    }));

  const policyEntries = POLICY_ROUTES.map((p) => ({
    loc: `${SITE_ORIGIN}${p.path}`,
    changefreq: 'yearly',
    priority: '0.4',
  }));

  const allUrls = [...staticEntries, ...productEntries, ...policyEntries];
  const urlNodes = allUrls
    .map(
      (u) => `  <url>
    <loc>${escapeHtml(u.loc)}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlNodes}\n</urlset>\n`;
}

function renderSsrShell(
  seoMainHtml: string,
  options: { isHome: boolean; logoUrl: string }
): string {
  const safeLogo = sanitizeImageUrl(options.logoUrl) || '/assets/logo/rang-e-rosh-logo-v2.jpg';
  const policyLinksHtml = POLICY_ROUTES.map(
    (p) => `<li><a href="${escapeHtml(p.path)}">${escapeHtml(p.label)}</a></li>`
  ).join('');

  const heroPreviewHtml = options.isHome
    ? `<section class="relative w-full overflow-hidden bg-[#FAF6F0] select-none">
      <div class="relative w-full max-w-[1600px] mx-auto aspect-[1024/571] overflow-hidden border-b border-[#D8B572]/55 shadow-[0_6px_24px_-12px_rgba(58,16,66,0.18)]">
        <img
          src="${FIRST_HERO_IMAGE}"
          alt="Rang e Rosh — Anna Black 2-piece stitched suit"
          width="1024"
          height="571"
          loading="eager"
          decoding="async"
          fetchpriority="high"
          class="w-full h-full object-cover object-center"
        />
      </div>
      <div class="bg-[#FAF6F0] pt-2.5 pb-0.5 sm:pt-3 sm:pb-1 flex items-center justify-center">
        <div class="px-3 py-1 rounded-full bg-white/90 border border-[#D8B572]/55 shadow-xs flex items-center gap-1.5 sm:gap-2">
          <span class="w-5 sm:w-7 h-1.5 sm:h-2 rounded-full bg-gradient-to-r from-[#3A1042] via-[#8C2D56] to-[#B8862D]"></span>
          <span class="w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full bg-[#3A1042]/25"></span>
          <span class="w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full bg-[#3A1042]/25"></span>
          <span class="w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full bg-[#3A1042]/25"></span>
        </div>
      </div>
    </section>`
    : '';

  return `<div class="min-h-screen flex flex-col bg-[#FAF6F0] text-[#161F33]">
  <div class="couture-announcement-bar text-[#FAF6F0] px-3 sm:px-6 py-2 text-center relative overflow-hidden">
    <div class="max-w-5xl mx-auto flex items-center justify-center gap-3">
      <div class="announcement-pill-glow relative w-full max-w-2xl h-7 sm:h-8 rounded-full border border-[#D8B572]/45 overflow-hidden flex items-center justify-center px-2.5 sm:px-4">
        <span class="text-[10px] sm:text-xs md:text-[13px] tracking-[0.03em] sm:tracking-[0.1em] truncate font-bold text-[#F7E3B5]">Welcome to Rang e Rosh — Luxury Stitched Pret Collection</span>
      </div>
    </div>
  </div>
  <header class="sticky top-0 z-40 couture-navbar backdrop-blur-md">
    <div class="h-[2px] w-full bg-gradient-to-r from-transparent via-[#B8862D] to-transparent opacity-75"></div>
    <div class="max-w-7xl mx-auto px-2.5 sm:px-4 lg:px-5 xl:px-8">
      <div class="flex items-center justify-between h-20 sm:h-24 xl:h-28 gap-1.5 sm:gap-2.5 lg:gap-2 xl:gap-4 min-w-0">
        <div class="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <nav aria-label="Primary Navigation" class="hidden lg:flex items-center gap-1 xl:gap-1.5 p-1 xl:p-1.5 rounded-full bg-white/90 border border-[#B8862D]/50 shadow-[0_6px_20px_rgba(58,16,66,0.08)]">
            <a href="/" class="px-2.5 xl:px-4 py-1.5 xl:py-2 rounded-full text-[10px] xl:text-[11px] font-bold tracking-[0.08em] xl:tracking-[0.15em] uppercase whitespace-nowrap bg-gradient-to-r from-[#3A1042] to-[#561961] text-[#FAF6F0] border border-[#D8B572]/50">Home</a>
            <a href="/shop" class="px-2.5 xl:px-4 py-1.5 xl:py-2 rounded-full text-[10px] xl:text-[11px] font-bold tracking-[0.08em] xl:tracking-[0.15em] uppercase whitespace-nowrap text-[#161F33]">Pret Collection</a>
            <a href="/about" class="px-2.5 xl:px-4 py-1.5 xl:py-2 rounded-full text-[10px] xl:text-[11px] font-bold tracking-[0.08em] xl:tracking-[0.15em] uppercase whitespace-nowrap text-[#3A1042] bg-[#FAF6F0] border border-[#B8862D]/40">About Us</a>
          </nav>
        </div>
        <a href="/" class="flex items-center justify-center gap-1.5 sm:gap-3 lg:gap-2.5 xl:gap-4 py-1 min-w-0 shrink">
          <div class="relative w-10 h-10 sm:w-14 sm:h-14 xl:w-20 xl:h-20 rounded-full logo-3d-medallion flex items-center justify-center shrink-0">
            <div class="relative z-10 w-full h-full rounded-full overflow-hidden border-2 border-[#FAF6F0] bg-[#FAF6F0] flex items-center justify-center p-0.5">
              <img src="${escapeHtml(safeLogo)}" alt="Rang e Rosh" width="80" height="80" decoding="async" class="w-full h-full object-contain object-center" />
            </div>
          </div>
          <div class="flex flex-col text-left min-w-0">
            <div style="font-family:'Cormorant Garamond','Times New Roman',Georgia,serif" class="flex items-baseline text-[17px] sm:text-[28px] lg:text-[28px] xl:text-[40px] font-bold tracking-[0.03em] xl:tracking-[0.04em] text-[#0E1A38] leading-none whitespace-nowrap">
              <span>RANG</span><svg viewBox="0 0 92 100" class="w-[19px] h-[20px] sm:w-[30px] sm:h-[31px] xl:w-[43px] xl:h-[44px] -ml-[2px] mr-[2px] sm:-ml-[3px] sm:mr-[4px] xl:mr-[5px] self-center translate-y-[1px] sm:translate-y-[2px] shrink-0 overflow-visible" aria-label="e"><path d="M 0 57 C 14 61, 30 58, 49 46 C 63 37, 70 23, 64 14 C 58 6, 42 12, 33 30 C 24 48, 22 72, 29 85 C 35 95, 50 93, 64 81 C 75 71, 83 58, 90 45" fill="none" stroke="#C7386B" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M 56 12 C 44 14, 33 28, 27 48 C 21 67, 23 84, 32 90 C 37 93, 44 92, 50 89 C 39 89, 33 78, 36 58 C 39 38, 48 20, 59 14 Z" fill="#C7386B"/></svg><span>ROSH</span>
            </div>
            <span class="text-[8px] sm:text-[10px] tracking-[0.16em] sm:tracking-[0.24em] uppercase text-[#8C2D56] font-bold mt-0.5 whitespace-nowrap">Ladies Stitched Suits</span>
          </div>
        </a>
        <div class="w-16 sm:w-24 lg:w-32 shrink-0" aria-hidden="true"></div>
      </div>
    </div>
  </header>
  <main class="flex-1">
    ${heroPreviewHtml}
    <div class="sr-only">
      ${seoMainHtml}
      <nav aria-label="Footer Policies"><ul>${policyLinksHtml}<li><a href="/about">About Rang e Rosh</a></li></ul></nav>
      <p>General Inquiries: <a href="${CONTACT.callTelHref}">${escapeHtml(CONTACT.callDisplay)}</a> | WhatsApp: <a href="${CONTACT.whatsappHref}">${escapeHtml(CONTACT.whatsappDisplay)}</a> | Shipping &amp; Tracking: <a href="${CONTACT.shippingTelHref}">${escapeHtml(CONTACT.shippingDisplay)}</a> | Email: <a href="${CONTACT.emailHref}">${escapeHtml(CONTACT.email)}</a></p>
    </div>
  </main>
</div>`;
}

function renderProductCardHtml(p: any): string {
  const canonicalName = getCanonicalProductName(p);
  const pricing = getProductPricing(p);
  const inStock = isProductInStock(p);
  const href = `/product/${encodeURIComponent(String(p.slug || p.id))}`;

  return `<article>
    <a href="${escapeHtml(href)}">
      <h3>${escapeHtml(canonicalName)}</h3>
    </a>
    <p>${escapeHtml(p.color_name || '')} • ${escapeHtml(p.fabric || 'Premium Cambric Fabric')} • ${escapeHtml(STANDARD_FIT)}</p>
    <p><strong>${escapeHtml(formatRs(pricing.salePrice))}</strong> <s>${escapeHtml(formatRs(pricing.originalPrice))}</s> <span>SAVE ${pricing.savePercent}%</span></p>
    <p>${inStock ? 'In Stock' : 'Sold Out'}</p>
  </article>`;
}

interface SsrPageResult {
  status: number;
  html: string;
}

export function renderStorefrontSsrPage(
  pathname: string,
  searchParams: URLSearchParams,
  baseIndexHtml: string,
  publishedProducts: any[],
  storeSettings?: Record<string, any>
): SsrPageResult {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  let status = 200;
  let title = 'Rang e Rosh | Ladies Stitched Suits — Official Store';
  let description =
    'Shop Rang e Rosh 2-piece ladies stitched suits in Premium Cambric Fabric — all 9 signature embroidered ensembles at Rs 3,499 (Save 30%) with Cash on Delivery across Pakistan.';
  let ogType = 'website';
  let ogImage = DEFAULT_OG_IMAGE;
  let robots = 'index, follow';
  let canonical = `${SITE_ORIGIN}${cleanPath === '/' ? '/' : cleanPath}`;
  let jsonLd: Record<string, unknown> | null = null;
  let mainHtml = '';

  const policyKey = cleanPath.slice(1) as PolicySlug;

  if (cleanPath === '/') {
    const cardsHtml = publishedProducts.map(renderProductCardHtml).join('\n');
    mainHtml = `<section class="max-w-7xl mx-auto px-4 py-10 space-y-6">
      <h1 class="text-4xl font-bold text-[#161F33]">Rang e Rosh — Ladies Stitched Suits</h1>
      <p>Discover our Pret Collection of ${publishedProducts.length} embroidered 2-piece stitched suits crafted in Premium Cambric Fabric with ${escapeHtml(STANDARD_FIT)} tailoring. ${escapeHtml(RETURN_POLICY.summary)}</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">${cardsHtml}</div>
    </section>
    <section id="brand-story" class="max-w-7xl mx-auto px-4 py-10 space-y-4">
      <h2 class="text-3xl font-bold text-[#161F33]">${escapeHtml(HOMEPAGE_STORY.title)}</h2>
      <p>${escapeHtml(HOMEPAGE_STORY.subtitle)}</p>
    </section>`;
  } else if (cleanPath === '/shop') {
    title = 'Ladies Stitched Pret Collection | Rang e Rosh';
    description =
      'Browse all 9 ladies 2-piece stitched suits in the Rang e Rosh Pret Collection. Premium Cambric Fabric, Relaxed / Straight Fit, Rs 3,499 each (Save 30%).';
    const searchQuery = String(searchParams.get('search') || '').trim();
    const filtered = searchQuery
      ? publishedProducts.filter((p) => matchesWholeWordProductSearch(p, searchQuery))
      : publishedProducts;
    const cardsHtml = filtered.length
      ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">${filtered.map(renderProductCardHtml).join('\n')}</div>`
      : `<p>No suits found matching &ldquo;${escapeHtml(searchQuery)}&rdquo;.</p>`;

    mainHtml = `<section class="max-w-7xl mx-auto px-4 py-10 space-y-6">
      <h1 class="text-4xl font-bold text-[#161F33]">Ladies Stitched Pret Collection</h1>
      ${searchQuery ? `<p>Results for &ldquo;${escapeHtml(searchQuery)}&rdquo; (${filtered.length})</p>` : `<p>Explore all ${publishedProducts.length} embroidered 2-piece stitched suits in Premium Cambric Fabric.</p>`}
      ${cardsHtml}
    </section>`;
  } else if (cleanPath === '/about') {
    title = 'About Us | Rang e Rosh';
    description = `Learn about Rang e Rosh — Pakistani luxury pret house crafting 2-piece embroidered ladies stitched suits in Premium Cambric Fabric. Call or WhatsApp ${CONTACT.callDisplay}.`;
    const listHtml = publishedProducts
      .map((p) => {
        const canonicalName = getCanonicalProductName(p);
        return `<li><a href="/product/${encodeURIComponent(String(p.slug))}">${escapeHtml(canonicalName)}</a></li>`;
      })
      .join('');

    mainHtml = `<section class="max-w-4xl mx-auto px-4 py-10 space-y-6">
      <h1 class="text-4xl font-bold text-[#161F33]">About Rang e Rosh</h1>
      <p>Rang e Rosh is a Pakistani ladies pret brand specializing in 2-piece stitched embroidered suits crafted from breathable Premium Cambric Fabric with ${escapeHtml(STANDARD_FIT)} silhouettes.</p>
      <h2>Our Signature Collection</h2>
      <ul>${listHtml}</ul>
      <h2>Exchange &amp; Return Policy</h2>
      <p>${escapeHtml(RETURN_POLICY.summary)}</p>
      <h2>Direct Styling Line, Shipping &amp; Official WhatsApp</h2>
      <p>Call: <a href="${CONTACT.callTelHref}">${escapeHtml(CONTACT.callDisplay)}</a> | WhatsApp: <a href="${CONTACT.whatsappHref}">${escapeHtml(CONTACT.whatsappDisplay)}</a> | Shipping &amp; Order Tracking: <a href="${CONTACT.shippingTelHref}">${escapeHtml(CONTACT.shippingDisplay)}</a> (<a href="${CONTACT.shippingWhatsappHref}">WhatsApp</a>) | Email: <a href="${CONTACT.emailHref}">${escapeHtml(CONTACT.email)}</a></p>
    </section>`;
  } else if (cleanPath === '/checkout') {
    title = 'Checkout | Rang e Rosh';
    description = `Complete your Rang e Rosh Cash on Delivery order and confirm via official WhatsApp (${CONTACT.whatsappDisplay}).`;
    robots = 'noindex, nofollow';
    mainHtml = `<section class="max-w-4xl mx-auto px-4 py-10 space-y-4">
      <h1 class="text-4xl font-bold text-[#161F33]">Checkout</h1>
      <p>Complete your Cash on Delivery (COD) order. After placing your order, confirm via our official Rang e Rosh WhatsApp (<a href="${CONTACT.whatsappHref}">${escapeHtml(CONTACT.whatsappDisplay)}</a>).</p>
    </section>`;
  } else if (cleanPath === '/cart') {
    title = 'Shopping Bag | Rang e Rosh';
    description = 'Review the stitched suits in your Rang e Rosh shopping bag before checkout.';
    robots = 'noindex, nofollow';
    mainHtml = `<section class="max-w-4xl mx-auto px-4 py-10 space-y-4">
      <h1 class="text-4xl font-bold text-[#161F33]">Shopping Bag</h1>
      <p>Review your selected Rang e Rosh 2-piece stitched suits or <a href="/shop">explore the Pret Collection</a>.</p>
    </section>`;
  } else if (cleanPath.startsWith('/order-confirmation/')) {
    title = 'Order Confirmation | Rang e Rosh';
    description = 'Your Rang e Rosh order confirmation and WhatsApp summary.';
    robots = 'noindex, nofollow';
    mainHtml = `<section class="max-w-4xl mx-auto px-4 py-10 space-y-4">
      <h1 class="text-4xl font-bold text-[#161F33]">Order Confirmation</h1>
      <p>Thank you for ordering from Rang e Rosh. For order confirmation support, message us on WhatsApp at <a href="${CONTACT.whatsappHref}">${escapeHtml(CONTACT.whatsappDisplay)}</a>. For shipping inquiries or order tracking, call or WhatsApp <a href="${CONTACT.shippingTelHref}">${escapeHtml(CONTACT.shippingDisplay)}</a>.</p>
    </section>`;
  } else if (POLICY_DOCUMENTS[policyKey]) {
    const policy = POLICY_DOCUMENTS[policyKey];
    title = `${policy.title} | Rang e Rosh`;
    description = policy.metaDescription;
    const pointsHtml = policy.points.map((pt) => `<li>${escapeHtml(pt)}</li>`).join('\n');
    mainHtml = `<article class="max-w-4xl mx-auto px-4 py-10 space-y-5">
      <h1 class="text-4xl font-bold text-[#161F33]">${escapeHtml(policy.title)}</h1>
      <p>${escapeHtml(policy.summary)}</p>
      <ol class="list-decimal pl-6 space-y-2">${pointsHtml}</ol>
      <p>Need assistance? Call or WhatsApp <a href="${CONTACT.callTelHref}">${escapeHtml(CONTACT.callDisplay)}</a>. For shipping &amp; order tracking inquiries, contact <a href="${CONTACT.shippingTelHref}">${escapeHtml(CONTACT.shippingDisplay)}</a>.</p>
    </article>`;
  } else if (cleanPath.startsWith('/product/')) {
    const slug = decodeURIComponent(cleanPath.slice('/product/'.length)).toLowerCase();
    const product = publishedProducts.find((p) => String(p.slug || '').toLowerCase() === slug);

    if (!product) {
      status = 404;
      title = 'Page Not Found | Rang e Rosh';
      description = 'The requested stitched suit could not be found on Rang e Rosh.';
      robots = 'noindex, nofollow';
      mainHtml = `<section class="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 class="text-4xl font-bold text-[#161F33]">Ensemble Not Found</h1>
        <p>The requested stitched suit could not be found in our Pret Collection.</p>
        <p><a href="/shop">Back to collection</a></p>
      </section>`;
    } else {
      const canonicalName = getCanonicalProductName(product);
      const pricing = getProductPricing(product);
      const inStock = isProductInStock(product);
      const galleryUrls = (
        Array.isArray(product.images) && product.images.length > 0
          ? product.images.map((img: any) => (typeof img === 'string' ? img : img?.image_url))
          : [product.primary_image]
      )
        .filter(Boolean)
        .map(toAbsoluteUrl);

      title = `${canonicalName} | Rang e Rosh`;
      description = `${canonicalName} — 2-piece embroidered ladies stitched suit in ${product.fabric || 'Premium Cambric Fabric'} (${STANDARD_FIT}). ${formatRs(pricing.salePrice)} (was ${formatRs(pricing.originalPrice)}, Save ${pricing.savePercent}%). Order online from Rang e Rosh.`;
      ogType = 'product';
      ogImage = toAbsoluteUrl(product.primary_image);
      canonical = `${SITE_ORIGIN}/product/${encodeURIComponent(String(product.slug))}`;

      const productLd: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: canonicalName,
        image: galleryUrls.length > 0 ? galleryUrls : [ogImage],
        description: product.overview || description,
        sku: product.sku,
        brand: {
          '@type': 'Brand',
          name: 'Rang e Rosh',
        },
        offers: {
          '@type': 'Offer',
          url: canonical,
          priceCurrency: 'PKR',
          price: String(pricing.salePrice),
          availability: inStock
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
          itemCondition: 'https://schema.org/NewCondition',
        },
      };

      const reviewCount = Number(product.review_count || 0);
      const avgRating = Number(product.average_rating || 0);
      if (reviewCount > 0 && avgRating > 0) {
        productLd.aggregateRating = {
          '@type': 'AggregateRating',
          ratingValue: Number(avgRating.toFixed(1)),
          reviewCount,
        };
      }
      jsonLd = productLd;

      const whatsappInquiryHref = buildStoreWhatsAppUrl(
        `Assalam-o-Alaikum Rang e Rosh! I am interested in ${canonicalName} (${product.sku}), Size: not selected, Price: ${formatRs(pricing.salePrice)}.`
      );
      const primaryAlt = getDescriptiveGalleryAlt(product, 0);
      const galleryImgsHtml = (
        Array.isArray(product.images) && product.images.length > 0
          ? product.images.map((img: any) => sanitizeImageUrl(typeof img === 'string' ? img : img?.image_url))
          : [sanitizeImageUrl(product.primary_image)]
      )
        .filter(Boolean)
        .map(
          (src: string, idx: number) =>
            `<img src="${escapeHtml(src)}" alt="${escapeHtml(getDescriptiveGalleryAlt(product, idx))}" loading="lazy" decoding="async" width="900" height="1200" />`
        )
        .join('\n');

      mainHtml = `<article class="max-w-7xl mx-auto px-4 py-10 space-y-6">
        <nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/shop">Pret Collection</a> / <span>${escapeHtml(canonicalName)}</span></nav>
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div class="lg:col-span-6 space-y-3">
            ${galleryImgsHtml || `<img src="${escapeHtml(product.primary_image || '')}" alt="${escapeHtml(primaryAlt)}" />`}
          </div>
          <div class="lg:col-span-6 space-y-4">
            <h1 class="text-4xl font-bold text-[#161F33]">${escapeHtml(canonicalName)} — 2-Piece Stitched Suit</h1>
            <p>${escapeHtml(product.color_name || '')} • SKU: ${escapeHtml(product.sku || '')}</p>
            <p><strong>${escapeHtml(formatRs(pricing.salePrice))}</strong> <s>${escapeHtml(formatRs(pricing.originalPrice))}</s> <span>SAVE ${pricing.savePercent}%</span></p>
            <p>Fabric: ${escapeHtml(product.fabric || 'Premium Cambric Fabric')} • Fit: ${escapeHtml(STANDARD_FIT)}</p>
            ${
              inStock
                ? `<p>Select a size: Small, Medium, Large, XL</p><p>Availability: In Stock</p>`
                : `<p>Availability: Sold Out</p>`
            }
            <p>${escapeHtml(product.overview || '')}</p>
            <p>${escapeHtml(RETURN_POLICY.shortBadge)} — ${escapeHtml(RETURN_POLICY.summary)}</p>
            <p><a href="${escapeHtml(whatsappInquiryHref)}">WhatsApp Inquiry (${escapeHtml(CONTACT.whatsappDisplay)})</a></p>
          </div>
        </div>
      </article>`;
    }
  } else {
    status = 404;
    title = 'Page Not Found | Rang e Rosh';
    description = 'The requested page could not be found on Rang e Rosh.';
    robots = 'noindex, nofollow';
    mainHtml = `<section class="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
      <h1 class="text-4xl font-bold text-[#161F33]">Page Not Found</h1>
      <p>We couldn't find the page you were looking for.</p>
      <p><a href="/shop">Back to collection</a></p>
    </section>`;
  }

  const activeProductSlug = cleanPath.startsWith('/product/')
    ? decodeURIComponent(cleanPath.slice('/product/'.length)).toLowerCase()
    : '';
  const activeProduct = activeProductSlug
    ? (publishedProducts || []).find(
        (p) => String(p?.slug || '').toLowerCase() === activeProductSlug
      )
    : null;

  const categories = Array.from(
    new Set((publishedProducts || []).map((p) => String(p?.category || '2-Piece Stitched Suit')))
  );
  const safeLogoUrl = sanitizeImageUrl(storeSettings?.logo_url) || '/assets/logo/rang-e-rosh-logo-v2.jpg';
  const initialStorePayload = {
    settings: storeSettings
      ? {
          ...storeSettings,
          logo_url: safeLogoUrl,
          promo_banner_title: HOMEPAGE_STORY.title,
          promo_banner_subtitle: HOMEPAGE_STORY.subtitle,
        }
      : null,
    products: (publishedProducts || []).map((p) =>
      toBootstrapProduct(
        p,
        Boolean(activeProductSlug && String(p?.slug || '').toLowerCase() === activeProductSlug)
      )
    ),
    categories,
  };

  // Preload ONLY the primary above-the-fold hero / product image with fetchpriority="high"
  let preloadTag: string | null = null;
  if (cleanPath === '/') {
    preloadTag = `<link rel="preload" as="image" href="${FIRST_HERO_IMAGE}" fetchpriority="high" />`;
  } else if (activeProduct) {
    const activePrimaryImg = sanitizeImageUrl(activeProduct.primary_image);
    if (activePrimaryImg) {
      preloadTag = `<link rel="preload" as="image" href="${escapeHtml(activePrimaryImg)}" fetchpriority="high" />`;
    }
  }

  const headTags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta name="robots" content="${escapeHtml(robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    ...(preloadTag ? [preloadTag] : []),
    `<meta property="og:site_name" content="Rang e Rosh" />`,
    `<meta property="og:type" content="${escapeHtml(ogType)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />`,
    `<script id="rer-initial-store">window.__INITIAL_STORE__=${safeJsonLd(initialStorePayload)};</script>`,
    ...(jsonLd
      ? [`<script id="product-json-ld" type="application/ld+json">${safeJsonLd(jsonLd)}</script>`]
      : []),
  ].join('\n    ');

  // Strip existing SEO meta/title/canonical tags from base index.html and insert route-specific ones
  let html = baseIndexHtml
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name="(?:description|robots|twitter:[^"]+)"[^>]*\/?>/gi, '')
    .replace(/<meta\s+property="og:[^"]+"[^>]*\/?>/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*\/?>/gi, '')
    .replace(
      /(<link\s+rel="icon"[^>]*href=")[^"]+("[^>]*\/?>)/i,
      `$1${escapeHtml(safeLogoUrl)}$2`
    )
    .replace(
      /(<img\s+id="rer-welcome-splash-logo"[^>]*src=")[^"]+("[^>]*\/?>)/i,
      `$1${escapeHtml(safeLogoUrl)}$2`
    )
    .replace(/<head[^>]*>/i, (match) => `${match}\n    ${headTags}`);

  const ssrBody = renderSsrShell(mainHtml, {
    isHome: cleanPath === '/',
    logoUrl: safeLogoUrl,
  });
  html = html.replace(/<div id="root"><\/div>/i, `<div id="root">${ssrBody}</div>`);

  return { status, html };
}
