import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { StoreProvider, useStore } from './context/StoreContext';
import { CartProvider } from './context/CartContext';
import { AuthProvider } from './context/AuthContext';

import { StorefrontLayout } from './components/storefront/StorefrontLayout';
import { HomePage } from './pages/storefront/HomePage';
import { ShopPage } from './pages/storefront/ShopPage';
import { AboutPage } from './pages/storefront/AboutPage';
import { ProductDetailPage } from './pages/storefront/ProductDetailPage';
import { CartPage } from './pages/storefront/CartPage';
import { CheckoutPage } from './pages/storefront/CheckoutPage';
import { OrderConfirmationPage } from './pages/storefront/OrderConfirmationPage';
import { NotFoundPage } from './pages/storefront/NotFoundPage';
import { PolicyPage } from './pages/storefront/PolicyPage';

import { AdminLayout } from './components/admin/AdminLayout';
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminOrdersPage } from './pages/admin/AdminOrdersPage';
import { AdminProductsPage } from './pages/admin/AdminProductsPage';
import { AdminInventoryPage } from './pages/admin/AdminInventoryPage';
import { AdminReviewsPage } from './pages/admin/AdminReviewsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { FacebookPixel } from './components/common/FacebookPixel';
import { TikTokPixel } from './components/common/TikTokPixel';
import { RouteSeo } from './components/common/RouteSeo';
import { ComingSoonBannerOnly } from './components/storefront/ComingSoonBannerOnly';

const AppRoutes: React.FC = () => {
  const { settings } = useStore();
  const isComingSoon = Boolean(settings?.coming_soon_mode);

  // Keep welcome splash logo & browser favicon synced with Admin Dashboard Store Settings
  React.useEffect(() => {
    const logo = settings?.logo_url?.trim();
    if (!logo) return;
    const splashLogo = document.getElementById('rer-welcome-splash-logo') as HTMLImageElement | null;
    if (splashLogo && splashLogo.getAttribute('src') !== logo) {
      splashLogo.src = logo;
    }
    const favicon = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
    if (favicon && favicon.getAttribute('href') !== logo) {
      favicon.href = logo;
    }
  }, [settings?.logo_url]);

  return (
    <Routes>
      {/* Admin Authentication */}
      <Route path="/admin/login" element={<AdminLoginPage />} />

      {/* Protected Admin Dashboard Routes */}
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<AdminDashboardPage />} />
        <Route path="orders" element={<AdminOrdersPage />} />
        <Route path="products" element={<AdminProductsPage />} />
        <Route path="inventory" element={<AdminInventoryPage />} />
        <Route path="reviews" element={<AdminReviewsPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
      </Route>

      {isComingSoon ? (
        /* Storefront Pre-Launch Coming Soon Banner (controllable in Admin -> Store Settings) */
        <Route path="/*" element={<ComingSoonBannerOnly />} />
      ) : (
        /* Full Storefront Routes */
        <Route element={<StorefrontLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/shop" element={<ShopPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/product/:slug" element={<ProductDetailPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route
            path="/order-confirmation/:orderNumber"
            element={<OrderConfirmationPage />}
          />
          <Route path="/privacy-policy" element={<PolicyPage slug="privacy-policy" />} />
          <Route path="/terms" element={<PolicyPage slug="terms" />} />
          <Route path="/exchange-policy" element={<PolicyPage slug="exchange-policy" />} />
          <Route path="/shipping-policy" element={<PolicyPage slug="shipping-policy" />} />
          <Route path="/refund-policy" element={<PolicyPage slug="refund-policy" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      )}
    </Routes>
  );
};

export const App: React.FC = () => {
  React.useEffect(() => {
    const dismiss = (window as unknown as { __dismissWelcomeSplash?: () => void })
      .__dismissWelcomeSplash;
    if (typeof dismiss !== 'function') return;
    const timer = window.setTimeout(() => {
      dismiss();
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AuthProvider>
      <StoreProvider>
        <CartProvider>
          <BrowserRouter>
            <RouteSeo />
            <FacebookPixel />
            <TikTokPixel />
            <AppRoutes />
          </BrowserRouter>
        </CartProvider>
      </StoreProvider>
    </AuthProvider>
  );
};

export default App;
