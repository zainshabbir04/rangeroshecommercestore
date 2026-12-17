import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';
import {
  SITE_ORIGIN,
  CONTACT,
  STANDARD_FIT,
  getCanonicalProductName,
} from '../../constants/store';
import { POLICY_DOCUMENTS, PolicySlug } from '../../constants/policies';
import { getProductPricing } from '../../utils/pricing';
import { isProductInStock } from '../../utils/inventory';

const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/assets/logo/rang-e-rosh-logo-v2.jpg`;

function toAbsoluteUrl(rawUrl?: string): string {
  const val = String(rawUrl || '').trim();
  if (!val) return DEFAULT_OG_IMAGE;
  if (val.startsWith('http://') || val.startsWith('https://')) return val;
  return `${SITE_ORIGIN}${val.startsWith('/') ? '' : '/'}${encodeURI(val)}`;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function setProductJsonLd(data: Record<string, unknown> | null): void {
  const existing = document.getElementById('product-json-ld');
  if (!data) {
    if (existing) existing.remove();
    return;
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'product-json-ld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

export const RouteSeo: React.FC = () => {
  const location = useLocation();
  const { products, loading } = useStore();

  useEffect(() => {
    const rawPath = location.pathname.replace(/\/+$/, '') || '/';

    // Do not touch admin routes
    if (rawPath === '/admin' || rawPath.startsWith('/admin/')) {
      return;
    }

    let title = 'Rang e Rosh | Ladies Stitched Suits — Official Store';
    let description =
      'Shop Rang e Rosh 2-piece ladies stitched suits in Premium Cambric Fabric — all 9 signature embroidered ensembles at Rs 3,499 (Save 30%) with Cash on Delivery across Pakistan.';
    let ogType = 'website';
    let ogImage = DEFAULT_OG_IMAGE;
    let robots = 'index, follow';
    let canonical = `${SITE_ORIGIN}${rawPath === '/' ? '/' : rawPath}`;
    let jsonLd: Record<string, unknown> | null = null;

    const policyKey = rawPath.slice(1) as PolicySlug;

    if (rawPath === '/') {
      title = 'Rang e Rosh | Ladies Stitched Suits — Official Store';
      description =
        'Shop Rang e Rosh 2-piece ladies stitched suits in Premium Cambric Fabric — all 9 signature embroidered ensembles at Rs 3,499 (Save 30%) with Cash on Delivery across Pakistan.';
    } else if (rawPath === '/shop') {
      title = 'Ladies Stitched Pret Collection | Rang e Rosh';
      description =
        'Browse all 9 ladies 2-piece stitched suits in the Rang e Rosh Pret Collection. Premium Cambric Fabric, Relaxed / Straight Fit, Rs 3,499 each (Save 30%).';
    } else if (rawPath === '/about') {
      title = 'About Us | Rang e Rosh';
      description = `Learn about Rang e Rosh — Pakistani luxury pret house crafting 2-piece embroidered ladies stitched suits in Premium Cambric Fabric. Call or WhatsApp ${CONTACT.callDisplay}.`;
    } else if (rawPath === '/checkout') {
      title = 'Checkout | Rang e Rosh';
      description = `Complete your Rang e Rosh Cash on Delivery order and confirm via official WhatsApp (${CONTACT.whatsappDisplay}).`;
      robots = 'noindex, nofollow';
    } else if (rawPath === '/cart') {
      title = 'Shopping Bag | Rang e Rosh';
      description = 'Review the stitched suits in your Rang e Rosh shopping bag before checkout.';
      robots = 'noindex, nofollow';
    } else if (rawPath.startsWith('/order-confirmation/')) {
      title = 'Order Confirmation | Rang e Rosh';
      description = 'Your Rang e Rosh order confirmation and WhatsApp summary.';
      robots = 'noindex, nofollow';
    } else if (POLICY_DOCUMENTS[policyKey]) {
      const policy = POLICY_DOCUMENTS[policyKey];
      title = `${policy.title} | Rang e Rosh`;
      description = policy.metaDescription;
    } else if (rawPath.startsWith('/product/')) {
      const slug = decodeURIComponent(rawPath.slice('/product/'.length)).toLowerCase();
      const matched = products.find((p) => p.slug.toLowerCase() === slug);

      if (matched) {
        const canonicalName = getCanonicalProductName(matched);
        const pricing = getProductPricing(matched);
        const inStock = isProductInStock(matched);
        const galleryUrls = (
          matched.images?.length
            ? matched.images.map((img) => img.image_url)
            : [matched.primary_image]
        )
          .filter(Boolean)
          .map(toAbsoluteUrl);

        title = `${canonicalName} | Rang e Rosh`;
        description = `${canonicalName} — 2-piece embroidered ladies stitched suit in ${matched.fabric || 'Premium Cambric Fabric'} (${STANDARD_FIT}). Rs ${pricing.salePrice.toLocaleString('en-PK')} (was Rs ${pricing.originalPrice.toLocaleString('en-PK')}, Save ${pricing.savePercent}%). Order online from Rang e Rosh.`;
        ogType = 'product';
        ogImage = toAbsoluteUrl(matched.primary_image);
        canonical = `${SITE_ORIGIN}/product/${encodeURIComponent(matched.slug)}`;

        const productLd: Record<string, unknown> = {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: canonicalName,
          image: galleryUrls.length ? galleryUrls : [ogImage],
          description: matched.overview || description,
          sku: matched.sku,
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

        const reviewCount = Number(matched.review_count || 0);
        const avgRating = Number(matched.average_rating || 0);
        if (reviewCount > 0 && avgRating > 0) {
          productLd.aggregateRating = {
            '@type': 'AggregateRating',
            ratingValue: Number(avgRating.toFixed(1)),
            reviewCount,
          };
        }

        jsonLd = productLd;
      } else if (!loading) {
        title = 'Page Not Found | Rang e Rosh';
        description = 'The requested stitched suit could not be found on Rang e Rosh.';
        robots = 'noindex, nofollow';
      }
    } else {
      title = 'Page Not Found | Rang e Rosh';
      description = 'The requested page could not be found on Rang e Rosh.';
      robots = 'noindex, nofollow';
    }

    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('name', 'robots', robots);
    upsertCanonical(canonical);

    upsertMeta('property', 'og:site_name', 'Rang e Rosh');
    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:url', canonical);
    upsertMeta('property', 'og:image', ogImage);

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);
    upsertMeta('name', 'twitter:image', ogImage);

    setProductJsonLd(jsonLd);
  }, [location.pathname, products, loading]);

  return null;
};
