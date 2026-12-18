export type StockStatus = 'In Stock' | 'Low Stock' | 'Out of Stock';
export type PublicStockStatus = 'in_stock' | 'low_stock' | 'sold_out';

export type OrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export interface ProductImage {
  id: number;
  image_url: string;
  alt_text: string;
  sort_order: number;
  is_primary: number;
}

export interface ProductVariant {
  id: number;
  product_id?: number;
  size_label: string;
  color_label: string;
  sku_suffix: string;
  variant_sku?: string;
  additional_price: number;
  is_available: number;
  stock_status?: PublicStockStatus;
  /** Exact stock count is returned on /api/admin/* endpoints only */
  stock?: number;
}

export type StandardSize = 'Small' | 'Medium' | 'Large' | 'Extra Large';

export const STANDARD_SIZES: StandardSize[] = ['Small', 'Medium', 'Large', 'Extra Large'];

export interface ProductInventory {
  stock_status: PublicStockStatus | StockStatus;
  size_status?: Record<string, PublicStockStatus>;
  updated_at: string;
  /** Exact business numbers below are populated on /api/admin/* endpoints only */
  available_stock?: number;
  reserved_stock?: number;
  sold_quantity?: number;
  low_stock_threshold?: number;
  size_stock?: Record<string, number>;
}

export interface Product {
  id: number;
  slug: string;
  sku: string;
  name: string;
  collection_name: string;
  category: string;
  regular_price: number;
  discounted_price: number | null;
  effective_price: number;
  overview: string;
  product_type_detail: string;
  color_name: string;
  fabric: string;
  fit: string;
  embroidered_details: string;
  suit_stitching: string;
  outfit_architecture: string;
  wash_care: string;
  color_disclaimer: string;
  video_url: string | null;
  is_featured: boolean;
  is_new_arrival: boolean;
  is_published: boolean;
  sort_order?: number;
  average_rating?: number;
  review_count?: number;
  primary_image: string;
  secondary_image: string;
  images: ProductImage[];
  variants: ProductVariant[];
  sizes: string[];
  colors: string[];
  size_shirt_lengths?: Record<string, string>;
  inventory: ProductInventory;
  created_at: string;
  updated_at: string;
}

export interface StoreSettings {
  id: number;
  store_name: string;
  store_tagline: string;
  logo_url: string;
  contact_email: string;
  contact_phone: string;
  whatsapp_number: string;
  whatsapp_clean: string;
  shipping_charges: number;
  free_shipping_threshold: number;
  low_stock_threshold: number;
  currency: string;
  announcement_text: string;
  hero_badge: string;
  hero_title: string;
  hero_subtitle: string;
  promo_banner_title: string;
  promo_banner_subtitle: string;
  instagram_url: string;
  youtube_url: string;
  tiktok_url: string;
  facebook_url: string;
  tiktok_pixel_id?: string;
  meta_pixel_id?: string;
  coming_soon_mode?: boolean;
  payment_methods: string[];
  updated_at: string;
}

export interface CartItem {
  key: string; // `${product.id}-${selectedSize}-${selectedColor}`
  product_id: number;
  variant_id?: number;
  variant_sku?: string;
  slug: string;
  sku: string;
  name: string;
  collection_name: string;
  image: string;
  unit_price: number;
  regular_price: number;
  selected_size: string;
  selected_color: string;
  shirt_length?: string;
  quantity: number;
  max_available: number;
}

export interface OrderItem {
  id?: number;
  order_id?: number;
  product_id: number;
  variant_id?: number | null;
  variant_sku?: string;
  product_name: string;
  product_sku: string;
  product_image: string;
  selected_size: string;
  selected_color: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface Order {
  id: number;
  order_number: string;
  customer_id?: number;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  shipping_address: string;
  city: string;
  order_notes: string;
  payment_method: string;
  subtotal: number;
  shipping_charges: number;
  total_amount: number;
  status: OrderStatus;
  stock_deducted: boolean;
  stock_reserved: boolean;
  stock_restored?: boolean;
  deleted_at?: string | null;
  deleted_by?: string | null;
  postex_tracking_number?: string | null;
  postex_status?: string | null;
  postex_booked_at?: string | null;
  postex_order_type?: string | null;
  postex_cancelled_at?: string | null;
  whatsapp_message: string;
  whatsapp_url?: string;
  store_whatsapp?: string;
  customer_whatsapp_message?: string;
  customer_whatsapp_url?: string;
  store_whatsapp_message?: string;
  store_whatsapp_url?: string;
  items: OrderItem[];
  created_at: string;
  updated_at: string;
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export interface ProductReview {
  id: string;
  productSlug: string;
  product_slug: string;
  name: string;
  customer_name: string;
  city: string;
  rating: number;
  text: string;
  comment: string;
  photoUrl: string | null;
  photo_url: string | null;
  status: ReviewStatus;
  createdAt: string;
  created_at: string;
}

export interface ReviewSummary {
  average_rating: number;
  review_count: number;
  rating_counts: Record<number, number>;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface InventoryTransaction {
  id: number;
  product_id: number;
  product_name: string;
  product_sku: string;
  order_id: number | null;
  order_number: string | null;
  change_type: string;
  quantity_delta: number;
  previous_available: number;
  new_available: number;
  previous_reserved: number;
  new_reserved: number;
  note: string;
  performed_by: string;
  created_at: string;
}

export interface DashboardData {
  summary: {
    total_products: number;
    total_orders: number;
    pending_orders: number;
    confirmed_orders: number;
    cancelled_orders: number;
    total_sales: number;
    pending_sales: number;
    low_stock_count: number;
    out_of_stock_count: number;
  };
  low_stock_products: Product[];
  out_of_stock_products: Product[];
  top_selling_products: Product[];
  daily_analytics: Array<{
    date: string;
    order_count: number;
    revenue: number;
  }>;
  recent_orders: Order[];
}

export type PostExOrderType = 'Normal' | 'Reverse' | 'Replacement';

export interface PostExConfig {
  has_token: boolean;
  token_preview: string;
  token_source: 'env' | 'db' | 'none';
  pickup_address_code: string;
  pickup_address: string;
  store_address_code: string;
  default_order_type: PostExOrderType;
  updated_at: string;
}

export interface PostExPickupAddress {
  phone1: string;
  phone2: string;
  contactPersonName: string;
  cityName: string;
  address: string;
  addressCode: string;
}

export interface PostExOperationalCity {
  operationalCityName: string;
  countryName: string;
  isPickupCity: boolean;
  isDeliveryCity: boolean;
}

export interface PostExTrackingHistoryItem {
  transactionStatusMessage: string;
  transactionStatusMessageCode: string;
}

export interface PostExTrackingResult {
  trackingNumber: string;
  orderRefNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  cityName: string;
  invoicePayment: number;
  transactionStatus: string;
  transactionDate: string;
  orderPickupDate?: string;
  orderDeliveryDate?: string;
  transactionNotes?: string;
  transactionStatusHistory: PostExTrackingHistoryItem[];
}

export interface SafeAdminUser {
  id: number;
  email: string;
  name: string;
  role: string;
  is_active: boolean;
  token_version: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}
