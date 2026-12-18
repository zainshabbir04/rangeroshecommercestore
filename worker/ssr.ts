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
  const val = String(rawUrl || '').trim();
  if (!val) return DEFAULT_OG_IMAGE;
  if (val.startsWith('http://') || val.startsWith('https://')) return val;
  return `${SITE_ORIGIN}${val.startsWith('/') ? '' : '/'}${encodeURI(val)}`;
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

function renderSsrShell(mainHtml: string): string {
  const policyLinksHtml = POLICY_ROUTES.map(
    (p) => `<li><a href="${escapeHtml(p.path)}">${escapeHtml(p.label)}</a></li>`
  ).join('');

  return `<div class="min-h-screen flex flex-col bg-[#FAF6F0] text-[#161F33]">
  <header class="border-b border-[#E5D9C5] bg-[#FAF6F0]">
    <div class="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between gap-4">
      <a href="/" class="font-bold text-xl text-[#0E1A38]">Rang e Rosh — Ladies Stitched Suits</a>
      <nav aria-label="Primary Navigation" class="flex items-center gap-4 text-xs uppercase font-bold">
        <a href="/">Home</a>
        <a href="/shop">Pret Collection</a>
        <a href="/about">About Us</a>
        <a href="/cart">Bag</a>
      </nav>
    </div>
  </header>
  <main class="flex-1">${mainHtml}</main>
  <footer class="bg-[#1A051E] text-[#FAF6F0] py-10 px-4 mt-12">
    <div class="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8 text-sm">
      <div>
        <p class="font-bold text-lg">Rang e Rosh</p>
        <p>2-piece ladies stitched suits crafted in Premium Cambric Fabric.</p>
        <p>${escapeHtml(RETURN_POLICY.footerBadge)}</p>
      </div>
      <div>
        <p class="font-bold uppercase text-xs mb-2">Company Policies</p>
        <ul>${policyLinksHtml}<li><a href="/about">About Rang e Rosh</a></li></ul>
      </div>
      <div>
        <p class="font-bold uppercase text-xs mb-2">Contact &amp; Concierge</p>
        <p>General Inquiries: <a href="${CONTACT.callTelHref}">${escapeHtml(CONTACT.callDisplay)}</a></p>
        <p>WhatsApp Orders &amp; Support: <a href="${CONTACT.whatsappHref}">${escapeHtml(CONTACT.whatsappDisplay)}</a></p>
        <p>Shipping, Order Tracking &amp; Inquiries: <a href="${CONTACT.shippingTelHref}">${escapeHtml(CONTACT.shippingDisplay)}</a> (<a href="${CONTACT.shippingWhatsappHref}">WhatsApp</a>)</p>
        <p>Email: <a href="${CONTACT.emailHref}">${escapeHtml(CONTACT.email)}</a></p>
      </div>
    </div>
  </footer>
</div>`;
}

function renderProductCardHtml(p: any): string {
  const canonicalName = getCanonicalProductName(p);
  const pricing = getProductPricing(p);
  const inStock = isProductInStock(p);
  const href = `/product/${encodeURIComponent(String(p.slug || p.id))}`;
  const imgAlt = getDescriptiveGalleryAlt(p, 0);

  return `<article class="bg-white border border-[#E5D9C5] rounded-2xl overflow-hidden p-4">
    <a href="${escapeHtml(href)}">
      <img src="${escapeHtml(p.primary_image || '')}" alt="${escapeHtml(imgAlt)}" loading="lazy" />
      <h3 class="font-bold text-lg mt-2">${escapeHtml(canonicalName)}</h3>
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
          ? product.images.map((img: any) => (typeof img === 'string' ? img : img?.image_url))
          : [product.primary_image]
      )
        .filter(Boolean)
        .map(
          (src: string, idx: number) =>
            `<img src="${escapeHtml(src)}" alt="${escapeHtml(getDescriptiveGalleryAlt(product, idx))}" loading="${idx === 0 ? 'eager' : 'lazy'}" />`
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

  const categories = Array.from(
    new Set((publishedProducts || []).map((p) => String(p?.category || '2-Piece Stitched Suit')))
  );
  const initialStorePayload = {
    settings: storeSettings
      ? {
          ...storeSettings,
          promo_banner_title: HOMEPAGE_STORY.title,
          promo_banner_subtitle: HOMEPAGE_STORY.subtitle,
        }
      : null,
    products: publishedProducts || [],
    categories,
  };

  const headTags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta name="robots" content="${escapeHtml(robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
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
    .replace(/<head[^>]*>/i, (match) => `${match}\n    ${headTags}`);

  const ssrBody = renderSsrShell(mainHtml);
  html = html.replace(/<div id="root"><\/div>/i, `<div id="root">${ssrBody}</div>`);

  return { status, html };
}
