import React, { useState, useEffect, useRef } from 'react';
import { Check, Upload, Save, AlertCircle, KeyRound, Lock, Globe, Truck, RefreshCw, ShieldCheck, LogOut } from 'lucide-react';
import { StoreSettings, PostExConfig, PostExOrderType, PostExPickupAddress, SafeAdminUser } from '../../types';
import { api } from '../../services/api';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { META_PIXEL_ID } from '../../config/metaPixel';

function normalizeSocialUrl(val?: string): string {
  const trimmed = String(val || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const AdminSettingsPage: React.FC = () => {
  const { settings } = useStore();
  const { admin } = useAuth();
  const [form, setForm] = useState<Partial<StoreSettings>>({});
  const [paymentMethodsText, setPaymentMethodsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [restoringLogo, setRestoringLogo] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const hasLoadedInitialRef = useRef(false);

  // Admin Password Change State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // PostEx Courier Integration State
  const [postExConfig, setPostExConfig] = useState<PostExConfig | null>(null);
  const [postExTokenInput, setPostExTokenInput] = useState('');
  const [postExPickupCode, setPostExPickupCode] = useState('');
  const [postExPickupAddress, setPostExPickupAddress] = useState('');
  const [postExStoreCode, setPostExStoreCode] = useState('');
  const [postExOrderType, setPostExOrderType] = useState<PostExOrderType>('Normal');
  const [postExAddresses, setPostExAddresses] = useState<PostExPickupAddress[]>([]);
  const [savingPostEx, setSavingPostEx] = useState(false);
  const [loadingPostExAddresses, setLoadingPostExAddresses] = useState(false);
  const [postExFeedback, setPostExFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Authorized Admin Accounts State
  const [adminUsers, setAdminUsers] = useState<SafeAdminUser[]>([]);
  const [revokingUserId, setRevokingUserId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getAdminUsers()
      .then((res) => {
        if (active && Array.isArray(res?.users)) {
          setAdminUsers(res.users);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getPostExConfig()
      .then((res) => {
        if (!active || !res?.config) return;
        setPostExConfig(res.config);
        setPostExPickupCode(res.config.pickup_address_code || '');
        setPostExPickupAddress(res.config.pickup_address || '');
        setPostExStoreCode(res.config.store_address_code || '');
        setPostExOrderType(res.config.default_order_type || 'Normal');
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getSettings()
      .then((res) => {
        if (!active || !res?.settings) return;
        hasLoadedInitialRef.current = true;
        setForm(res.settings);
        setPaymentMethodsText((res.settings.payment_methods || []).join(', '));
      })
      .catch(() => {
        if (active && settings && !hasLoadedInitialRef.current) {
          hasLoadedInitialRef.current = true;
          setForm(settings);
          setPaymentMethodsText((settings.payment_methods || []).join(', '));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (settings && !hasLoadedInitialRef.current) {
      hasLoadedInitialRef.current = true;
      setForm(settings);
      setPaymentMethodsText((settings.payment_methods || []).join(', '));
    }
  }, [settings]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || uploadingLogo) return;
    setUploadingLogo(true);
    setFeedback(null);
    try {
      const res = await api.uploadFiles(files);
      const uploadedLogoUrl = res.urls?.[0];
      if (uploadedLogoUrl) {
        const updatedForm = { ...form, logo_url: uploadedLogoUrl };
        setForm(updatedForm);
        await api.updateSettings(updatedForm);
        setFeedback({
          type: 'success',
          text: 'New logo uploaded and immediately applied to the Storefront & Admin Dashboard!',
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Logo upload failed' });
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleRestoreOriginalLogo = async () => {
    if (restoringLogo || uploadingLogo) return;
    setRestoringLogo(true);
    setFeedback(null);
    const defaultLogo = '/assets/logo/rang-e-rosh-logo-v2.jpg';
    const updatedForm = { ...form, logo_url: defaultLogo };
    setForm(updatedForm);
    try {
      await api.updateSettings(updatedForm);
      setFeedback({
        type: 'success',
        text: 'Original Rang e Rosh logo restored across Storefront & Admin Dashboard!',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to restore logo' });
    } finally {
      setRestoringLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFeedback(null);

    const whatsappDigits = String(form.whatsapp_number || '').replace(/\D/g, '');
    if (whatsappDigits.length < 10) {
      setFeedback({
        type: 'error',
        text: 'Please enter a valid WhatsApp order confirmation number (at least 10 digits).',
      });
      return;
    }

    setSaving(true);
    try {
      const methods = paymentMethodsText
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);

      if (form.tiktok_pixel_id !== undefined) {
        try {
          if (form.tiktok_pixel_id.trim()) {
            localStorage.setItem('rer_tiktok_pixel_id', form.tiktok_pixel_id.trim());
          } else {
            localStorage.removeItem('rer_tiktok_pixel_id');
          }
        } catch {
          // ignore
        }
      }

      const res = await api.updateSettings({
        ...form,
        instagram_url: normalizeSocialUrl(form.instagram_url),
        facebook_url: normalizeSocialUrl(form.facebook_url),
        youtube_url: normalizeSocialUrl(form.youtube_url),
        tiktok_url: normalizeSocialUrl(form.tiktok_url),
        payment_methods: methods,
      });
      if (res?.settings) {
        setForm(res.settings);
        setPaymentMethodsText((res.settings.payment_methods || []).join(', '));
      }
      setFeedback({
        type: 'success',
        text: 'Store settings and homepage promotional content updated successfully!',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to save settings' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div className="bg-white border border-[#E5D9C5] p-5 rounded-xs">
        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#8C2D56]">
          Storefront & Dispatch Configuration
        </span>
        <h2 className="font-serif-editorial text-3xl font-bold text-[#161F33]">
          Store Settings & Promotional Content
        </h2>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xs text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#2E6F73]/15 text-[#2E6F73] border border-[#2E6F73]/30'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <Check className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6 text-xs">
        {/* 1. Brand Identity & Contact Info */}
        <div className="bg-white border border-[#E5D9C5] rounded-xs p-6 space-y-4">
          <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33] border-b border-[#E5D9C5] pb-2">
            1. Store Identity, Logo & WhatsApp Numbers
          </h3>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pb-2">
            <img
              src={form.logo_url || settings?.logo_url || '/assets/logo/rang-e-rosh-logo-v2.jpg'}
              alt="Store Logo"
              className="w-20 h-20 rounded-full object-contain bg-[#FAF6F0] p-1 border-2 border-[#B8862D]"
            />
            <div className="space-y-2">
              <label
                className={`px-4 py-2 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 ${
                  uploadingLogo ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingLogo ? 'Uploading...' : 'Upload New Logo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingLogo}
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                disabled={restoringLogo || uploadingLogo}
                onClick={handleRestoreOriginalLogo}
                className="ml-3 text-[#8C2D56] hover:underline font-medium cursor-pointer disabled:opacity-50"
              >
                {restoringLogo ? 'Restoring Logo...' : 'Restore Original Rang e Rosh Logo'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Store Name
              </label>
              <input
                type="text"
                value={form.store_name || ''}
                onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Store Tagline
              </label>
              <input
                type="text"
                value={form.store_tagline || ''}
                onChange={(e) => setForm({ ...form, store_tagline: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1 text-[#2E6F73]">
                WhatsApp Order Confirmation Number *
              </label>
              <input
                type="text"
                required
                value={form.whatsapp_number || ''}
                onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
                placeholder="03130888048"
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#2E6F73] rounded-xs font-semibold"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                General Contact Phone
              </label>
              <input
                type="text"
                value={form.contact_phone || ''}
                onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                placeholder="03130888048"
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Official Contact Email
              </label>
              <input
                type="email"
                value={form.contact_email || ''}
                onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
                placeholder="rangerosh.official@gmail.com"
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div className="sm:col-span-2 p-4 bg-[#FAF6F0] border border-[#D8B572]/70 rounded-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#3A1042]">
                  <Globe className="w-4 h-4 text-[#B8862D]" />
                  <span>Storefront Pre-Launch &ldquo;Coming Soon&rdquo; Mode</span>
                </div>
                <p className="text-[11px] text-[#161F33]/70">
                  When enabled, public visitors on <strong>rangerosh.com</strong> see only the
                  &ldquo;Coming Soon&rdquo; banner. Disable this when you are ready to launch the
                  full live e-commerce store.
                </p>
              </div>
              <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(form.coming_soon_mode)}
                  onChange={(e) => setForm({ ...form, coming_soon_mode: e.target.checked })}
                  className="w-4 h-4 accent-[#3A1042]"
                />
                <span className="font-bold text-[#3A1042]">
                  {Boolean(form.coming_soon_mode) ? 'Coming Soon Only' : 'Full Storefront Live'}
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* 2. Shipping, Thresholds & Payment Methods */}
        <div className="bg-white border border-[#E5D9C5] rounded-xs p-6 space-y-4">
          <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33] border-b border-[#E5D9C5] pb-2">
            2. Shipping Charges, Inventory Thresholds & Payment Methods
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Standard Shipping Charges (Rs)
              </label>
              <input
                type="number"
                min="0"
                value={form.shipping_charges ?? 250}
                onChange={(e) =>
                  setForm({ ...form, shipping_charges: Number(e.target.value) })
                }
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Free Shipping Threshold (Rs)
              </label>
              <input
                type="number"
                min="0"
                value={form.free_shipping_threshold ?? 10000}
                onChange={(e) =>
                  setForm({ ...form, free_shipping_threshold: Number(e.target.value) })
                }
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Default Low-Stock Threshold
              </label>
              <input
                type="number"
                min="1"
                value={form.low_stock_threshold ?? 5}
                onChange={(e) =>
                  setForm({ ...form, low_stock_threshold: Number(e.target.value) })
                }
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Available Checkout Payment Methods (comma-separated)
              </label>
              <input
                type="text"
                value={paymentMethodsText}
                onChange={(e) => setPaymentMethodsText(e.target.value)}
                placeholder="Cash on Delivery (COD), Bank Transfer (Confirm via WhatsApp)"
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>
          </div>
        </div>

        {/* 3. Homepage Promotional Content */}
        <div className="bg-white border border-[#E5D9C5] rounded-xs p-6 space-y-4">
          <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33] border-b border-[#E5D9C5] pb-2">
            3. Homepage Promotional Content
          </h3>

          <div className="space-y-4">
            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Top Announcement Bar Text
              </label>
              <input
                type="text"
                value={form.announcement_text || ''}
                onChange={(e) => setForm({ ...form, announcement_text: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Hero Badge Text
                </label>
                <input
                  type="text"
                  value={form.hero_badge || ''}
                  onChange={(e) => setForm({ ...form, hero_badge: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                />
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Hero Main Headline
                </label>
                <input
                  type="text"
                  value={form.hero_title || ''}
                  onChange={(e) => setForm({ ...form, hero_title: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Hero Subtitle
              </label>
              <textarea
                rows={2}
                value={form.hero_subtitle || ''}
                onChange={(e) => setForm({ ...form, hero_subtitle: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Promotional Banner Title
                </label>
                <input
                  type="text"
                  value={form.promo_banner_title || ''}
                  onChange={(e) => setForm({ ...form, promo_banner_title: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                />
              </div>

              <div>
                <label className="block font-semibold uppercase tracking-wider mb-1">
                  Promotional Banner Description
                </label>
                <input
                  type="text"
                  value={form.promo_banner_subtitle || ''}
                  onChange={(e) => setForm({ ...form, promo_banner_subtitle: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 4. Official Social Media Links */}
        <div className="bg-white border border-[#E5D9C5] rounded-xs p-6 space-y-4">
          <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33] border-b border-[#E5D9C5] pb-2">
            4. Social Media Links
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Instagram URL
              </label>
              <input
                type="text"
                value={form.instagram_url || ''}
                onChange={(e) => setForm({ ...form, instagram_url: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Facebook URL
              </label>
              <input
                type="text"
                value={form.facebook_url || ''}
                onChange={(e) => setForm({ ...form, facebook_url: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                YouTube URL
              </label>
              <input
                type="text"
                value={form.youtube_url || ''}
                onChange={(e) => setForm({ ...form, youtube_url: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                TikTok URL
              </label>
              <input
                type="text"
                value={form.tiktok_url || ''}
                onChange={(e) => setForm({ ...form, tiktok_url: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1 text-[#3A1042]">
                TikTok Ads Pixel ID (ttq.load)
              </label>
              <input
                type="text"
                placeholder="e.g. DC4QQU3C77U0A5LSPG3G"
                value={form.tiktok_pixel_id ?? 'DC4QQU3C77U0A5LSPG3G'}
                onChange={(e) => setForm({ ...form, tiktok_pixel_id: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#3A1042]/40 rounded-xs font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1 text-[#2E6F73]">
                Meta (Facebook) Pixel ID
              </label>
              <input
                type="text"
                placeholder={`e.g. ${META_PIXEL_ID}`}
                value={form.meta_pixel_id ?? META_PIXEL_ID}
                onChange={(e) => setForm({ ...form, meta_pixel_id: e.target.value })}
                className="w-full p-2.5 bg-[#FAF6F0] border border-[#2E6F73]/40 rounded-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || uploadingLogo || restoringLogo}
            className="px-8 py-3.5 bg-[#3A1042] hover:bg-[#8C2D56] text-white text-xs font-semibold uppercase tracking-[0.16em] rounded-xs flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
          >
            <Save className="w-4 h-4 text-[#D8B572]" />
            <span>{saving ? 'Saving Configuration...' : 'Save All Store Settings'}</span>
          </button>
        </div>
      </form>

      {/* 5. PostEx Courier API Integration (Admin-Only — Token Never Exposed Publicly) */}
      <div className="bg-white border border-[#E5D9C5] rounded-xs p-6 space-y-5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[#E5D9C5] pb-3">
          <div>
            <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33] flex items-center gap-2">
              <Truck className="w-5 h-5 text-[#B8862D]" />
              <span>5. PostEx Courier API Integration</span>
            </h3>
            <p className="text-[11px] text-[#161F33]/70 mt-0.5">
              Connect your PostEx Merchant API token to book COD orders, cancel parcels, and download
              Airway Bill &amp; Load Sheet PDFs directly from Admin Orders. Your token is stored
              privately on the server and never exposed to customers.
            </p>
          </div>
          {postExConfig?.has_token ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xs bg-[#2E6F73]/15 text-[#2E6F73] font-bold uppercase tracking-wider text-[10px] self-start sm:self-center">
              <Check className="w-3.5 h-3.5" />
              <span>
                Connected ({postExConfig.token_preview}
                {postExConfig.token_source === 'env' ? ' • Env Secret' : ''})
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xs bg-[#B8862D]/15 text-[#B8862D] font-bold uppercase tracking-wider text-[10px] self-start sm:self-center">
              <span>Not Connected</span>
            </span>
          )}
        </div>

        {postExFeedback && (
          <div
            className={`p-3.5 rounded-xs font-semibold flex items-center gap-2 ${
              postExFeedback.type === 'success'
                ? 'bg-[#2E6F73]/15 text-[#2E6F73] border border-[#2E6F73]/30'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {postExFeedback.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{postExFeedback.text}</span>
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPostExFeedback(null);
            setSavingPostEx(true);
            try {
              const res = await api.updatePostExConfig({
                ...(postExTokenInput.trim() ? { api_token: postExTokenInput.trim() } : {}),
                pickup_address_code: postExPickupCode.trim(),
                pickup_address: postExPickupAddress.trim(),
                store_address_code: postExStoreCode.trim(),
                default_order_type: postExOrderType,
              });
              setPostExConfig(res.config);
              setPostExTokenInput('');
              setPostExFeedback({
                type: 'success',
                text: 'PostEx courier settings saved successfully!',
              });
            } catch (err: any) {
              setPostExFeedback({
                type: 'error',
                text: err?.message || 'Failed to save PostEx settings.',
              });
            } finally {
              setSavingPostEx(false);
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                PostEx Merchant API Token
              </label>
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={postExTokenInput}
                  onChange={(e) => setPostExTokenInput(e.target.value)}
                  placeholder={
                    postExConfig?.has_token
                      ? `Saved (${postExConfig.token_preview}) — enter new token to replace`
                      : 'Paste your PostEx Merchant API token'
                  }
                  autoComplete="off"
                  className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
                />
              </div>
              <p className="text-[11px] text-[#161F33]/60 mt-1">
                Leave blank to keep the currently saved token.
              </p>
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Default PostEx Order Type
              </label>
              <select
                value={postExOrderType}
                onChange={(e) => setPostExOrderType(e.target.value as PostExOrderType)}
                className="w-full px-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              >
                <option value="Normal">Normal (Standard COD Delivery)</option>
                <option value="Replacement">Replacement</option>
                <option value="Reverse">Reverse</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Pickup Address Code (Optional)
              </label>
              <input
                type="text"
                value={postExPickupCode}
                onChange={(e) => setPostExPickupCode(e.target.value)}
                placeholder="e.g., 001 (or load from PostEx below)"
                className="w-full px-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Store Address Code (Optional)
              </label>
              <input
                type="text"
                value={postExStoreCode}
                onChange={(e) => setPostExStoreCode(e.target.value)}
                placeholder="Optional store-wise pickup address code"
                className="w-full px-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold uppercase tracking-wider mb-1">
                Pickup Address (For Load Sheets)
              </label>
              <input
                type="text"
                value={postExPickupAddress}
                onChange={(e) => setPostExPickupAddress(e.target.value)}
                placeholder="Warehouse / pickup street address & city"
                className="w-full px-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>
          </div>

          {postExAddresses.length > 0 && (
            <div className="p-3.5 bg-[#FAF6F0] border border-[#D8B572]/60 rounded-xs space-y-2">
              <p className="font-bold uppercase tracking-wider text-[10px] text-[#3A1042]">
                Select a PostEx Pickup Address ({postExAddresses.length} found)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {postExAddresses.map((addr, idx) => (
                  <button
                    key={`${addr.addressCode}-${idx}`}
                    type="button"
                    onClick={() => {
                      setPostExPickupCode(addr.addressCode);
                      setPostExPickupAddress(`${addr.address}${addr.cityName ? `, ${addr.cityName}` : ''}`);
                      setPostExFeedback({
                        type: 'success',
                        text: `Selected pickup address "${addr.addressCode}" (${addr.cityName}). Click Save PostEx Settings to apply.`,
                      });
                    }}
                    className={`text-left p-2.5 rounded-xs border transition-colors cursor-pointer ${
                      postExPickupCode === addr.addressCode
                        ? 'bg-[#3A1042]/10 border-[#3A1042]'
                        : 'bg-white border-[#E5D9C5] hover:border-[#3A1042]'
                    }`}
                  >
                    <div className="font-bold text-[#3A1042]">
                      Code: {addr.addressCode} • {addr.cityName}
                    </div>
                    <div className="text-[11px] text-[#161F33]/80 mt-0.5">{addr.address}</div>
                    {addr.contactPersonName && (
                      <div className="text-[10px] text-[#161F33]/60 mt-0.5">
                        {addr.contactPersonName} {addr.phone1 ? `• ${addr.phone1}` : ''}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={loadingPostExAddresses || savingPostEx}
              onClick={async () => {
                setPostExFeedback(null);
                setLoadingPostExAddresses(true);
                try {
                  if (postExTokenInput.trim()) {
                    const saved = await api.updatePostExConfig({
                      api_token: postExTokenInput.trim(),
                      pickup_address_code: postExPickupCode.trim(),
                      pickup_address: postExPickupAddress.trim(),
                      store_address_code: postExStoreCode.trim(),
                      default_order_type: postExOrderType,
                    });
                    setPostExConfig(saved.config);
                    setPostExTokenInput('');
                  }
                  const res = await api.getPostExPickupAddresses();
                  setPostExAddresses(res.addresses || []);
                  setPostExFeedback({
                    type: 'success',
                    text:
                      res.addresses?.length > 0
                        ? `PostEx connection verified! Loaded ${res.addresses.length} pickup address(es).`
                        : 'PostEx connection verified! No pickup addresses returned (PostEx will use your default account address).',
                  });
                } catch (err: any) {
                  setPostExFeedback({
                    type: 'error',
                    text: err?.message || 'Failed to connect to PostEx API.',
                  });
                } finally {
                  setLoadingPostExAddresses(false);
                }
              }}
              className="px-4 py-2.5 bg-white hover:bg-[#FAF6F0] text-[#3A1042] border border-[#3A1042]/40 rounded-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingPostExAddresses ? 'animate-spin' : ''}`}
              />
              <span>
                {loadingPostExAddresses
                  ? 'Testing Connection...'
                  : 'Test Connection & Load Pickup Addresses'}
              </span>
            </button>

            <button
              type="submit"
              disabled={savingPostEx}
              className="px-6 py-2.5 bg-[#3A1042] hover:bg-[#8C2D56] text-white text-xs font-semibold uppercase tracking-[0.14em] rounded-xs inline-flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{savingPostEx ? 'Saving...' : 'Save PostEx Settings'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* 6. Admin Security & Change Password Section */}
      <div className="bg-white border border-[#E5D9C5] rounded-xs p-6 space-y-5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[#E5D9C5] pb-2">
          <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#B8862D]" />
            <span>6. Admin Accounts &amp; Security</span>
          </h3>
          {admin && (
            <span className="text-[11px] text-[#161F33]/70">
              Signed in as <strong className="text-[#3A1042]">{admin.email}</strong>
            </span>
          )}
        </div>

        {adminUsers.length > 0 && (
          <div className="p-4 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs space-y-2.5">
            <p className="font-bold uppercase tracking-wider text-[10px] text-[#3A1042]">
              Authorized Admin Accounts ({adminUsers.length}) — Salted PBKDF2-SHA256 Protected
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {adminUsers.map((u) => (
                <div
                  key={u.id}
                  className="p-3 bg-white border border-[#E5D9C5] rounded-xs flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#161F33] flex items-center gap-1.5 flex-wrap">
                      <span>{u.name}</span>
                      <span className="px-1.5 py-0.5 rounded-xs bg-[#3A1042]/10 text-[#3A1042] text-[10px] uppercase font-bold">
                        {u.role.replace('_', ' ')}
                      </span>
                      {admin?.id === u.id && (
                        <span className="px-1.5 py-0.5 rounded-xs bg-[#2E6F73]/15 text-[#2E6F73] text-[10px] uppercase font-bold">
                          You
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#161F33]/75 break-all mt-0.5">{u.email}</div>
                    <div className="text-[10px] text-[#161F33]/55 mt-0.5">
                      Last login:{' '}
                      {u.last_login_at ? u.last_login_at.replace('T', ' ').slice(0, 19) + ' UTC' : 'Never'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={revokingUserId === u.id}
                    onClick={async () => {
                      setPasswordFeedback(null);
                      setRevokingUserId(u.id);
                      try {
                        const res = await api.revokeAdminSessions(u.id);
                        setPasswordFeedback({
                          type: 'success',
                          text: res.message,
                        });
                        if (res.revoked_self) {
                          window.location.href = '/admin/login';
                        }
                      } catch (err: any) {
                        setPasswordFeedback({
                          type: 'error',
                          text: err?.message || 'Failed to revoke sessions.',
                        });
                      } finally {
                        setRevokingUserId(null);
                      }
                    }}
                    className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xs text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                    title="Immediately revoke all active login sessions for this admin"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>{revokingUserId === u.id ? 'Revoking...' : 'Revoke Sessions'}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {passwordFeedback && (
          <div
            className={`p-3.5 rounded-xs font-semibold flex items-center gap-2 ${
              passwordFeedback.type === 'success'
                ? 'bg-[#2E6F73]/15 text-[#2E6F73] border border-[#2E6F73]/30'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {passwordFeedback.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{passwordFeedback.text}</span>
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPasswordFeedback(null);
            if (newPassword.trim().length < 10) {
              setPasswordFeedback({
                type: 'error',
                text: 'New password must be at least 10 characters long.',
              });
              return;
            }
            if (newPassword !== confirmNewPassword) {
              setPasswordFeedback({
                type: 'error',
                text: 'New password and confirm password do not match.',
              });
              return;
            }
            setChangingPassword(true);
            try {
              const res = await api.changeAdminPassword({
                email: admin?.email,
                current_password: currentPassword,
                new_password: newPassword.trim(),
              });
              setPasswordFeedback({
                type: 'success',
                text: res.message || 'Admin password updated successfully!',
              });
              setCurrentPassword('');
              setNewPassword('');
              setConfirmNewPassword('');
            } catch (err: any) {
              setPasswordFeedback({
                type: 'error',
                text: err.message || 'Failed to update admin password.',
              });
            } finally {
              setChangingPassword(false);
            }
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
        >
          <div>
            <label className="block font-semibold uppercase tracking-wider mb-1">
              Current Password *
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold uppercase tracking-wider mb-1">
              New Password *
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 10 characters"
                minLength={10}
                className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold uppercase tracking-wider mb-1">
              Confirm New Password *
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full pl-9 pr-3 py-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs"
              />
            </div>
          </div>

          <div className="sm:col-span-3 flex justify-end pt-1">
            <button
              type="submit"
              disabled={changingPassword}
              className="px-6 py-3 bg-[#2E6F73] hover:bg-[#23585B] text-white text-xs font-semibold uppercase tracking-[0.14em] rounded-xs flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>{changingPassword ? 'Updating Password...' : 'Change Admin Password'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
