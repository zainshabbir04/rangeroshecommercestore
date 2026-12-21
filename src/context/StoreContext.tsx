import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Product, StoreSettings } from '../types';
import { api } from '../services/api';
import { resolveMediaUrl } from '../services/mediaStorage';
import { CONTACT, HOMEPAGE_STORY } from '../constants/store';
import { META_PIXEL_ID } from '../config/metaPixel';

interface InitialStoreBootstrap {
  settings?: StoreSettings | null;
  products?: Product[];
  categories?: string[];
}

function readInitialStoreBootstrap(): InitialStoreBootstrap | null {
  if (typeof window === 'undefined') return null;
  const raw = (window as unknown as { __INITIAL_STORE__?: InitialStoreBootstrap }).__INITIAL_STORE__;
  if (!raw || !Array.isArray(raw.products) || raw.products.length === 0) return null;
  return raw;
}

interface StoreContextValue {
  settings: StoreSettings | null;
  products: Product[];
  categories: string[];
  loading: boolean;
  error: string | null;
  refreshStorefront: () => Promise<void>;
  quickViewProduct: Product | null;
  setQuickViewProduct: (product: Product | null) => void;
  isSizeChartOpen: boolean;
  setIsSizeChartOpen: (open: boolean) => void;
}

const DEFAULT_SETTINGS: StoreSettings = {
  id: 1,
  store_name: 'Rang e Rosh',
  store_tagline: 'Ladies Stitched Suits — Pret Collection',
  logo_url: '/assets/logo/rang-e-rosh-logo-v2.jpg',
  contact_email: CONTACT.email,
  contact_phone: CONTACT.callDisplay,
  whatsapp_number: CONTACT.whatsappDisplay,
  whatsapp_clean: CONTACT.whatsappDigits,
  shipping_charges: 250,
  free_shipping_threshold: 10000,
  low_stock_threshold: 5,
  currency: 'PKR',
  announcement_text: '',
  hero_badge: 'RANG E ROSH  •  LUXURY PRET COLLECTION',
  hero_title: 'Artisanal Embroidery & Timeless Stitched Elegance',
  hero_subtitle:
    'Discover our signature 2-piece stitched ensembles, meticulously tailored with intricate threadwork, Premium Cambric Fabric, and effortless modern silhouettes.',
  promo_banner_title: HOMEPAGE_STORY.title,
  promo_banner_subtitle: HOMEPAGE_STORY.subtitle,
  instagram_url: 'https://www.instagram.com/rangerosh/',
  youtube_url: 'https://www.youtube.com/@RangeRosh',
  tiktok_url: 'https://www.tiktok.com/@rangerosh',
  facebook_url: 'https://www.facebook.com/RangeRosh/',
  tiktok_pixel_id: 'DC4QQU3C77U0A5LSPG3G',
  meta_pixel_id: META_PIXEL_ID,
  coming_soon_mode: false,
  payment_methods: ['Cash on Delivery (COD)', 'Bank Transfer (Confirm via WhatsApp)'],
  updated_at: '',
};

const StoreContext = createContext<StoreContextValue>({
  settings: DEFAULT_SETTINGS,
  products: [],
  categories: [],
  loading: true,
  error: null,
  refreshStorefront: async () => {},
  quickViewProduct: null,
  setQuickViewProduct: () => {},
  isSizeChartOpen: false,
  setIsSizeChartOpen: () => {},
});

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialBootstrap = readInitialStoreBootstrap();
  const [settings, setSettings] = useState<StoreSettings | null>(
    initialBootstrap?.settings ? { ...DEFAULT_SETTINGS, ...initialBootstrap.settings } : DEFAULT_SETTINGS
  );
  const [products, setProducts] = useState<Product[]>(initialBootstrap?.products || []);
  const [categories, setCategories] = useState<string[]>(initialBootstrap?.categories || []);
  const [loading, setLoading] = useState<boolean>(!initialBootstrap);
  const [error, setError] = useState<string | null>(null);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [isSizeChartOpen, setIsSizeChartOpen] = useState<boolean>(false);

  const inFlightRef = useRef<Promise<void> | null>(null);

  const refreshStorefront = useCallback(async () => {
    if (inFlightRef.current) {
      return inFlightRef.current;
    }
    const run = (async () => {
      try {
        setError(null);
        const data = await api.getStorefrontInit();

        const rawLogoUrl =
          !data.settings?.logo_url ||
          data.settings.logo_url === '/assets/logo/website-logo.jpg' ||
          data.settings.logo_url === '/uploads/1794056903993-429854-rang-e-rosh-logo.jpg'
            ? '/assets/logo/rang-e-rosh-logo-v2.jpg'
            : data.settings.logo_url;
        const resolvedLogo = rawLogoUrl.startsWith('idb://media/')
          ? await resolveMediaUrl(rawLogoUrl)
          : rawLogoUrl;

        const resolvedSettings: StoreSettings = {
          ...data.settings,
          logo_url: resolvedLogo || '/assets/logo/rang-e-rosh-logo-v2.jpg',
        };

        const resolvedProducts = await Promise.all(
          (data.products || []).map(async (prod) => {
            const hasIdbMedia =
              prod.primary_image?.startsWith('idb://media/') ||
              prod.secondary_image?.startsWith('idb://media/') ||
              (prod.images || []).some((img) => img.image_url?.startsWith('idb://media/'));
            if (!hasIdbMedia) {
              return prod;
            }
            const resolvedImages = await Promise.all(
              (prod.images || []).map(async (img) => ({
                ...img,
                image_url: img.image_url?.startsWith('idb://media/')
                  ? (await resolveMediaUrl(img.image_url)) || img.image_url
                  : img.image_url,
              }))
            );
            const primaryImg = prod.primary_image?.startsWith('idb://media/')
              ? (await resolveMediaUrl(prod.primary_image)) ||
                resolvedImages[0]?.image_url ||
                prod.primary_image
              : prod.primary_image;
            const secondaryImg = prod.secondary_image?.startsWith('idb://media/')
              ? (await resolveMediaUrl(prod.secondary_image)) ||
                resolvedImages[1]?.image_url ||
                primaryImg
              : prod.secondary_image;
            return {
              ...prod,
              primary_image: primaryImg,
              secondary_image: secondaryImg,
              images: resolvedImages,
            };
          })
        );

        setSettings(resolvedSettings);
        setProducts(resolvedProducts);
        setCategories(data.categories);

        if (typeof document !== 'undefined' && resolvedSettings.logo_url) {
          const iconLinks = document.querySelectorAll<HTMLLinkElement>(
            "link[rel='icon'], link[rel='apple-touch-icon']"
          );
          iconLinks.forEach((link) => {
            link.href = resolvedSettings.logo_url;
          });
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load storefront data');
      } finally {
        setLoading(false);
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    refreshStorefront();
  }, [refreshStorefront]);

  // Real-time sync across Admin Dashboard and Storefront (deduplicated; no focus-storm reloads)
  useEffect(() => {
    const handleSync = () => {
      refreshStorefront();
    };
    window.addEventListener('rer-store-sync', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('rer-store-sync', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [refreshStorefront]);

  return (
    <StoreContext.Provider
      value={{
        settings,
        products,
        categories,
        loading,
        error,
        refreshStorefront,
        quickViewProduct,
        setQuickViewProduct,
        isSizeChartOpen,
        setIsSizeChartOpen,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => useContext(StoreContext);
