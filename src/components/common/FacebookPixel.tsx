import React, { Suspense, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  META_PIXEL_ID,
  trackEvent,
  trackPageView,
  resetViewContentGuard,
  resetInitiateCheckoutGuard,
} from '../../lib/metaPixel';

const FacebookPixelRouteTracker: React.FC = () => {
  const location = useLocation();
  const lastTrackedPathRef = useRef<string | null>(null);

  // Initial PageView is fired by the base code in index.html <head>.
  // Track subsequent client-side SPA route transitions without double-firing on first load.
  useEffect(() => {
    if (!META_PIXEL_ID) return;

    if (!location.pathname.startsWith('/product/')) {
      resetViewContentGuard();
    }
    if (location.pathname !== '/checkout') {
      resetInitiateCheckoutGuard();
    }

    const currentPath = `${location.pathname}${location.search}`;
    if (lastTrackedPathRef.current === null) {
      lastTrackedPathRef.current = currentPath;
      return;
    }
    if (lastTrackedPathRef.current === currentPath) {
      return;
    }
    lastTrackedPathRef.current = currentPath;
    trackPageView();
  }, [location.pathname, location.search]);

  // Delegated Contact event listener for all storefront WhatsApp and Call (tel:) links
  useEffect(() => {
    if (!META_PIXEL_ID || typeof document === 'undefined') return;

    const handleContactClick = (e: MouseEvent) => {
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;

      const href = (anchor.getAttribute('href') || '').trim().toLowerCase();
      if (!href) return;

      const isWhatsApp =
        href.startsWith('https://wa.me/') ||
        href.startsWith('http://wa.me/') ||
        href.includes('api.whatsapp.com');
      const isCall = href.startsWith('tel:');

      if (isWhatsApp || isCall) {
        trackEvent('Contact', {
          content_name: isWhatsApp ? 'WhatsApp' : 'Phone Call',
          content_category: 'Contact',
        });
      }
    };

    document.addEventListener('click', handleContactClick, true);
    return () => {
      document.removeEventListener('click', handleContactClick, true);
    };
  }, []);

  return null;
};

export const FacebookPixel: React.FC = () => {
  return (
    <Suspense fallback={null}>
      <FacebookPixelRouteTracker />
    </Suspense>
  );
};

export default FacebookPixel;
