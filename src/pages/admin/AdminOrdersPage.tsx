import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  MessageCircle,
  CheckCircle2,
  XCircle,
  Printer,
  Eye,
  X,
  Phone,
  MapPin,
  Calendar,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Truck,
  FileText,
  FileDown,
  Ban,
  Edit3,
  Save,
} from 'lucide-react';
import {
  Order,
  OrderStatus,
  PaginationMeta,
  PostExOrderType,
  PostExTrackingResult,
  STANDARD_SIZES,
} from '../../types';
import { api, formatPrice } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const ORDER_STATUSES: OrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

function buildDetailedClientMessage(ord: Order): string {
  if (ord.customer_whatsapp_message && ord.customer_whatsapp_message.includes('ORDER CONFIRMATION')) {
    return ord.customer_whatsapp_message;
  }
  const itemLines = (ord.items || [])
    .map(
      (it, idx) =>
        `${idx + 1}. *${it.product_name}* (${it.selected_size || 'Small'}${it.selected_color ? ` • ${it.selected_color}` : ''})\n   Qty: ${it.quantity} × Rs ${Math.round(Number(it.unit_price || 0)).toLocaleString('en-PK')} = *Rs ${Math.round(Number(it.line_total || 0)).toLocaleString('en-PK')}*`
    )
    .join('\n\n');

  return [
    `Assalam-o-Alaikum *${ord.customer_name}*!`,
    ``,
    `Great news from *Rang e Rosh*!`,
    `Your order *#${ord.order_number}* has been *CONFIRMED* ✅ and is being prepared for dispatch.`,
    ``,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🛍️ *ORDER CONFIRMATION: #${ord.order_number}*`,
    `📌 *Status:* Confirmed ✅`,
    ...(ord.postex_tracking_number && ord.postex_status !== 'Cancelled'
      ? [`🚚 *PostEx Tracking:* ${ord.postex_tracking_number}`]
      : []),
    `💳 *Payment:* ${ord.payment_method || 'Cash on Delivery (COD)'}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    ``,
    `👗 *PRODUCT & ORDER DETAILS*`,
    itemLines,
    ``,
    `• Subtotal: Rs ${Math.round(Number(ord.subtotal || ord.total_amount || 0)).toLocaleString('en-PK')}`,
    `• Delivery: ${Number(ord.shipping_charges || 0) === 0 ? 'FREE' : `Rs ${Math.round(Number(ord.shipping_charges || 0)).toLocaleString('en-PK')}`}`,
    `💰 *Total Payable: Rs ${Math.round(Number(ord.total_amount || 0)).toLocaleString('en-PK')}*`,
    ``,
    `📍 *DELIVERY DETAILS*`,
    `• Name: ${ord.customer_name}`,
    `• Phone: ${ord.customer_phone}`,
    `• Address: ${ord.shipping_address}, ${ord.city}`,
    ...(ord.order_notes ? [`• Notes: ${ord.order_notes}`] : []),
    ``,
    `Thank you for shopping with *Rang e Rosh*!`,
    `📞 Official WhatsApp: 03130888048`,
  ].join('\n');
}

function getCustomerWhatsAppLink(phone: string, msg: string): string {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = '92' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('3')) digits = '92' + digits;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

export const AdminOrdersPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { admin } = useAuth();
  const canDeleteOrder = Boolean(
    admin && (admin.role === 'super_admin' || admin.role === 'admin')
  );

  const [orders, setOrders] = useState<Order[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    total_pages: 1,
  });
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [statusFilter, setStatusFilter] = useState<string>(searchParams.get('status') || 'All');
  const [searchTerm, setSearchTerm] = useState<string>(searchParams.get('highlight') || '');
  const [debouncedSearch, setDebouncedSearch] = useState<string>(
    searchParams.get('highlight') || ''
  );
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<number | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [customWhatsappMsg, setCustomWhatsappMsg] = useState<string>('');
  const [copiedMsg, setCopiedMsg] = useState(false);

  // Order Details Edit State
  const [editingDetails, setEditingDetails] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    customer_name: string;
    customer_phone: string;
    customer_email: string;
    city: string;
    shipping_address: string;
    payment_method: string;
    shipping_charges: string;
    order_notes: string;
    item_sizes: Record<number, string>;
  }>({
    customer_name: '',
    customer_phone: '',
    customer_email: '',
    city: '',
    shipping_address: '',
    payment_method: 'Cash on Delivery (COD)',
    shipping_charges: '0',
    order_notes: '',
    item_sizes: {},
  });

  // Soft-Delete Confirmation Modal State
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // PostEx Courier State
  const [selectedPostExTracking, setSelectedPostExTracking] = useState<string[]>([]);
  const [postExBusyOrderId, setPostExBusyOrderId] = useState<number | null>(null);
  const [postExBulkLoading, setPostExBulkLoading] = useState<'awb' | 'loadsheet' | null>(null);
  const [postExTrackingInfo, setPostExTrackingInfo] = useState<PostExTrackingResult | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [bookCity, setBookCity] = useState('');
  const [bookOrderType, setBookOrderType] = useState<PostExOrderType>('Normal');
  const [bookInvoicePayment, setBookInvoicePayment] = useState('');
  const [bookInvoiceDivision, setBookInvoiceDivision] = useState('1');

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setFeedback(null), 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    const paramStatus = searchParams.get('status');
    const paramHighlight = searchParams.get('highlight');
    if (paramStatus !== null) {
      setStatusFilter(paramStatus || 'All');
      setPage(1);
    }
    if (paramHighlight !== null) {
      setSearchTerm(paramHighlight);
      setDebouncedSearch(paramHighlight);
      setPage(1);
    }
  }, [searchParams]);

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.getAdminOrders({
          status: statusFilter,
          search: debouncedSearch,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          page,
          limit: 15,
        });
        const fetchedOrders = res.orders || [];
        setOrders(fetchedOrders);
        if (res.pagination) {
          setPagination(res.pagination);
        } else {
          setPagination({
            page,
            limit: 15,
            total: fetchedOrders.length,
            total_pages: 1,
          });
        }
        setLoadError(null);
        setSelectedOrder((prevSelected) => {
          if (!prevSelected) return null;
          const refreshed = fetchedOrders.find((o) => o.id === prevSelected.id);
          return refreshed || prevSelected;
        });
      } catch (err: any) {
        if (!silent) {
          setLoadError(err?.message || 'Failed to load orders.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [statusFilter, debouncedSearch, dateFrom, dateTo, page]
  );

  useEffect(() => {
    loadOrders(false);
  }, [loadOrders]);

  useEffect(() => {
    const handleStorage = () => {
      loadOrders(true);
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, [loadOrders]);

  const handleOpenOrder = (order: Order) => {
    setSelectedOrder(order);
    setStatusError(null);
    setEditingDetails(false);
    setEditError(null);
    setCustomWhatsappMsg(buildDetailedClientMessage(order));
    setPostExTrackingInfo(null);
    setBookCity(order.city || '');
    setBookOrderType((order.postex_order_type as PostExOrderType) || 'Normal');
    setBookInvoicePayment(String(Math.round(Number(order.total_amount || 0))));
    setBookInvoiceDivision('1');
  };

  const startEditingOrder = (order: Order) => {
    const sizeMap: Record<number, string> = {};
    (order.items || []).forEach((it, idx) => {
      sizeMap[idx] = it.selected_size || 'Small';
    });
    setEditForm({
      customer_name: order.customer_name || '',
      customer_phone: order.customer_phone || '',
      customer_email: order.customer_email || '',
      city: order.city || '',
      shipping_address: order.shipping_address || '',
      payment_method: order.payment_method || 'Cash on Delivery (COD)',
      shipping_charges: String(Math.round(Number(order.shipping_charges || 0))),
      order_notes: order.order_notes || '',
      item_sizes: sizeMap,
    });
    setEditError(null);
    setEditingDetails(true);
  };

  const handleSaveOrderDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || savingDetails) return;

    if (!editForm.customer_name.trim()) {
      setEditError('Customer name is required.');
      return;
    }
    if (editForm.customer_phone.replace(/\D/g, '').length < 10) {
      setEditError('Please enter a valid phone / WhatsApp number.');
      return;
    }
    if (!editForm.city.trim()) {
      setEditError('Delivery city is required.');
      return;
    }
    if (!editForm.shipping_address.trim()) {
      setEditError('Shipping address is required.');
      return;
    }

    const parsedShipping = Number(editForm.shipping_charges || 0);
    if (!Number.isFinite(parsedShipping) || parsedShipping < 0) {
      setEditError('Shipping charges must be 0 or greater.');
      return;
    }

    setSavingDetails(true);
    setEditError(null);
    try {
      const itemsPatch = (selectedOrder.items || []).map((it, idx) => ({
        id: it.id,
        index: idx,
        selected_size: editForm.item_sizes[idx] || it.selected_size || 'Small',
      }));
      const res = await api.updateOrderDetails(selectedOrder.id, {
        customer_name: editForm.customer_name.trim(),
        customer_phone: editForm.customer_phone.trim(),
        customer_email: editForm.customer_email.trim(),
        city: editForm.city.trim(),
        shipping_address: editForm.shipping_address.trim(),
        payment_method: editForm.payment_method.trim() || 'Cash on Delivery (COD)',
        shipping_charges: Math.round(parsedShipping),
        order_notes: editForm.order_notes.trim(),
        items: itemsPatch,
      });

      if (res?.order) {
        setSelectedOrder(res.order);
        setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
        setCustomWhatsappMsg(buildDetailedClientMessage(res.order));
        setBookCity(res.order.city || '');
        setBookInvoicePayment(String(Math.round(Number(res.order.total_amount || 0))));
        setEditingDetails(false);
        showToast(`Order #${res.order.order_number} details updated successfully.`, 'success');
      }
    } catch (err: any) {
      setEditError(err?.message || 'Failed to save order changes.');
    } finally {
      setSavingDetails(false);
    }
  };

  const isOrderBookedOnPostEx = (ord: Order): boolean =>
    Boolean(ord.postex_tracking_number && ord.postex_status !== 'Cancelled');

  const togglePostExTrackingSelection = (trackingNumber: string) => {
    setSelectedPostExTracking((prev) =>
      prev.includes(trackingNumber)
        ? prev.filter((t) => t !== trackingNumber)
        : [...prev, trackingNumber]
    );
  };

  const bookedTrackingOnPage = orders
    .filter(isOrderBookedOnPostEx)
    .map((o) => String(o.postex_tracking_number));

  const handleBookPostEx = async (
    order: Order,
    overrides?: {
      city_name?: string;
      order_type?: PostExOrderType;
      invoice_payment?: number;
      invoice_division?: number;
    }
  ) => {
    if (postExBusyOrderId !== null) return;
    setPostExBusyOrderId(order.id);
    setStatusError(null);
    try {
      const res = await api.bookOrderOnPostEx(order.id, overrides);
      const updated = res.order;
      setOrders((prev) => prev.map((o) => (o.id === order.id ? updated : o)));
      setSelectedOrder((prev) => (prev && prev.id === order.id ? updated : prev));
      if (selectedOrder?.id === order.id) {
        setCustomWhatsappMsg(buildDetailedClientMessage(updated));
      }
      showToast(
        `Order #${updated.order_number} booked on PostEx! Tracking: ${res.postex.trackingNumber}`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || 'Failed to book order on PostEx.';
      setStatusError(msg);
      showToast(msg, 'error');
    } finally {
      setPostExBusyOrderId(null);
    }
  };

  const handleCancelPostEx = async (order: Order) => {
    if (!order.postex_tracking_number || postExBusyOrderId !== null) return;
    const confirmed = window.confirm(
      `Cancel PostEx parcel ${order.postex_tracking_number} for Order #${order.order_number}?`
    );
    if (!confirmed) return;
    setPostExBusyOrderId(order.id);
    setStatusError(null);
    try {
      const res = await api.cancelOrderOnPostEx(order.id);
      const updated = res.order;
      setOrders((prev) => prev.map((o) => (o.id === order.id ? updated : o)));
      setSelectedOrder((prev) => (prev && prev.id === order.id ? updated : prev));
      setSelectedPostExTracking((prev) =>
        prev.filter((t) => t !== order.postex_tracking_number)
      );
      setPostExTrackingInfo(null);
      showToast(
        `PostEx booking ${order.postex_tracking_number} cancelled.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || 'Failed to cancel PostEx booking.';
      setStatusError(msg);
      showToast(msg, 'error');
    } finally {
      setPostExBusyOrderId(null);
    }
  };

  const handleTrackPostEx = async (order: Order) => {
    if (!order.postex_tracking_number || trackingLoading) return;
    setTrackingLoading(true);
    setStatusError(null);
    try {
      const res = await api.trackOrderOnPostEx(order.id);
      setPostExTrackingInfo(res.tracking);
      if (res.order) {
        setOrders((prev) => prev.map((o) => (o.id === order.id ? res.order : o)));
        setSelectedOrder((prev) => (prev && prev.id === order.id ? res.order : prev));
      }
      showToast(
        `PostEx status: ${res.tracking.transactionStatus || 'Updated'}`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || 'Failed to fetch PostEx tracking status.';
      setStatusError(msg);
      showToast(msg, 'error');
    } finally {
      setTrackingLoading(false);
    }
  };

  const handleDownloadAwb = async (trackingNumbers: string[]) => {
    if (postExBulkLoading) return;
    setPostExBulkLoading('awb');
    try {
      await api.downloadPostExAirwayBillPdf(trackingNumbers);
      showToast(
        `Downloaded Airway Bill PDF for ${trackingNumbers.length} parcel(s).`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to download PostEx Airway Bill PDF.', 'error');
    } finally {
      setPostExBulkLoading(null);
    }
  };

  const handleDownloadLoadSheet = async (trackingNumbers: string[]) => {
    if (postExBulkLoading) return;
    setPostExBulkLoading('loadsheet');
    try {
      await api.downloadPostExLoadSheetPdf(trackingNumbers);
      showToast(
        `Generated PostEx Load Sheet PDF for ${trackingNumbers.length} parcel(s).`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to generate PostEx Load Sheet PDF.', 'error');
    } finally {
      setPostExBulkLoading(null);
    }
  };

  const handleStatusUpdate = async (
    orderId: number,
    newStatus: OrderStatus,
    openWhatsApp = false
  ) => {
    if (updatingOrderId !== null) return;
    setUpdatingOrderId(orderId);
    setStatusError(null);
    setLoadError(null);
    try {
      const res = await api.updateOrderStatus(orderId, newStatus);
      const updated = res.order;
      setOrders((prev) => {
        if (statusFilter !== 'All' && updated.status !== statusFilter) {
          return prev.filter((o) => o.id !== orderId);
        }
        return prev.map((o) => (o.id === orderId ? updated : o));
      });
      setSelectedOrder((prev) => (prev && prev.id === orderId ? updated : prev));
      setCustomWhatsappMsg(buildDetailedClientMessage(updated));
      showToast(`Order #${updated.order_number} updated to ${updated.status}.`, 'success');
      if (openWhatsApp) {
        const msg = buildDetailedClientMessage(updated);
        const url = getCustomerWhatsAppLink(updated.customer_phone, msg);
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to update order status';
      setStatusError(msg);
      setLoadError(msg);
      showToast(msg, 'error');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const openDeleteOrderModal = (order: Order) => {
    if (!canDeleteOrder) {
      showToast('Only administrators can delete orders.', 'error');
      return;
    }
    setDeleteError(null);
    setOrderToDelete(order);
  };

  const confirmDeleteOrder = async () => {
    if (!orderToDelete || deletingOrder) return;
    if (!canDeleteOrder) {
      setDeleteError('Only administrators can delete orders.');
      return;
    }
    setDeletingOrder(true);
    setDeleteError(null);
    try {
      const targetId = orderToDelete.id;
      const res = await api.deleteOrder(targetId);
      setOrders((prev) => prev.filter((o) => o.id !== targetId));
      setPagination((prev) => {
        const nextTotal = Math.max(0, prev.total - 1);
        const nextTotalPages = Math.max(1, Math.ceil(nextTotal / prev.limit));
        return {
          ...prev,
          total: nextTotal,
          total_pages: nextTotalPages,
        };
      });
      if (selectedOrder?.id === targetId) {
        setSelectedOrder(null);
      }
      setOrderToDelete(null);
      showToast(res.message || `Order #${orderToDelete.order_number} deleted.`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to delete order.';
      setDeleteError(msg);
      showToast(msg, 'error');
    } finally {
      setDeletingOrder(false);
    }
  };

  const handleCopyWhatsApp = () => {
    if (!customWhatsappMsg) return;
    navigator.clipboard.writeText(customWhatsappMsg);
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-[#E5D9C5] p-5 rounded-xs no-print">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#8C2D56]">
            Store Owner Order Desk
          </span>
          <h2 className="font-serif-editorial text-3xl font-bold text-[#161F33]">
            Orders & WhatsApp Confirmation
          </h2>
        </div>
        <button
          type="button"
          onClick={() => loadOrders(false)}
          className="px-4 py-2 bg-[#FAF6F0] border border-[#E5D9C5] hover:border-[#3A1042] rounded-xs text-xs font-semibold flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Orders</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xs text-xs font-semibold flex items-center justify-between gap-2 no-print ${
            feedback.type === 'success'
              ? 'bg-[#2E6F73]/15 text-[#2E6F73] border border-[#2E6F73]/30'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError && !feedback && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-xs flex items-center justify-between gap-2 no-print">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="bg-white border border-[#E5D9C5] p-4 rounded-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center no-print">
        <div className="lg:col-span-4 relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search Order ID, Customer Name, Phone, City..."
            className="w-full pl-9 pr-3 py-2 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
          />
        </div>

        <div className="lg:col-span-3">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by order status"
            className="w-full py-2 px-3 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs font-semibold text-[#161F33]"
          >
            <option value="All">All Order Statuses</option>
            {ORDER_STATUSES.map((st) => (
              <option key={st} value={st}>
                Status: {st}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="w-full py-2 px-2 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs"
            title="From Date"
          />
        </div>

        <div className="lg:col-span-2 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="w-full py-2 px-2 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs"
            title="To Date"
          />
        </div>

        <div className="lg:col-span-1 text-right">
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setDebouncedSearch('');
              setStatusFilter('All');
              setDateFrom('');
              setDateTo('');
              setPage(1);
            }}
            className="text-xs text-[#8C2D56] hover:underline font-medium cursor-pointer"
          >
            Reset
          </button>
        </div>
      </div>

      {/* PostEx Bulk Dispatch Toolbar (Airway Bills PDF & Load Sheet PDF) */}
      {(bookedTrackingOnPage.length > 0 || selectedPostExTracking.length > 0) && (
        <div className="bg-[#FAF6F0] border border-[#D8B572]/70 rounded-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs no-print">
          <div className="flex items-center gap-2.5 text-[#161F33]">
            <Truck className="w-4 h-4 text-[#3A1042] shrink-0" />
            <span>
              <strong>PostEx Dispatch:</strong>{' '}
              {selectedPostExTracking.length > 0 ? (
                <>
                  <strong>{selectedPostExTracking.length}</strong> booked parcel(s) selected
                </>
              ) : (
                <>Select booked orders below to download Airway Bills or Generate a Load Sheet</>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedPostExTracking.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedPostExTracking([])}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-[#8C2D56] hover:underline cursor-pointer"
              >
                Clear ({selectedPostExTracking.length})
              </button>
            )}
            <button
              type="button"
              disabled={selectedPostExTracking.length === 0 || postExBulkLoading !== null}
              onClick={() => handleDownloadAwb(selectedPostExTracking)}
              className="px-3 py-1.5 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="Download Airway Bill PDF for selected orders (max 10 per PDF)"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>
                {postExBulkLoading === 'awb'
                  ? 'Downloading AWB...'
                  : `Airway Bills PDF${selectedPostExTracking.length > 0 ? ` (${selectedPostExTracking.length})` : ''}`}
              </span>
            </button>
            <button
              type="button"
              disabled={selectedPostExTracking.length === 0 || postExBulkLoading !== null}
              onClick={() => handleDownloadLoadSheet(selectedPostExTracking)}
              className="px-3 py-1.5 bg-[#2E6F73] hover:bg-[#23585B] text-white rounded-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="Generate PostEx Load Sheet PDF for selected parcels"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                {postExBulkLoading === 'loadsheet'
                  ? 'Generating Sheet...'
                  : `Load Sheet PDF${selectedPostExTracking.length > 0 ? ` (${selectedPostExTracking.length})` : ''}`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Orders Table */}
      <div className="bg-white border border-[#E5D9C5] rounded-xs overflow-hidden no-print">
        {loading ? (
          <div className="p-12 text-center text-xs text-[#161F33]/60">Loading orders...</div>
        ) : orders.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <h3 className="font-serif-editorial text-2xl font-bold text-[#161F33]">
              No Orders Found
            </h3>
            <p className="text-xs text-[#161F33]/60">
              No incoming orders match your current search or filter criteria.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F3ECE0] border-b border-[#E5D9C5] text-[#161F33]/75 uppercase tracking-wider">
                  <th className="py-3.5 pl-3 pr-1 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all booked PostEx orders on page"
                      disabled={bookedTrackingOnPage.length === 0}
                      checked={
                        bookedTrackingOnPage.length > 0 &&
                        bookedTrackingOnPage.every((t) => selectedPostExTracking.includes(t))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedPostExTracking((prev) =>
                            Array.from(new Set([...prev, ...bookedTrackingOnPage]))
                          );
                        } else {
                          setSelectedPostExTracking((prev) =>
                            prev.filter((t) => !bookedTrackingOnPage.includes(t))
                          );
                        }
                      }}
                      className="accent-[#3A1042] cursor-pointer disabled:opacity-30"
                    />
                  </th>
                  <th className="py-3.5 px-3">Order ID</th>
                  <th className="py-3.5 px-3">Date</th>
                  <th className="py-3.5 px-3">Customer</th>
                  <th className="py-3.5 px-3">Products Ordered</th>
                  <th className="py-3.5 px-3">Amount</th>
                  <th className="py-3.5 px-3">PostEx Courier</th>
                  <th className="py-3.5 px-3">Status</th>
                  <th className="py-3.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5D9C5]">
                {orders.map((ord) => {
                  const isBooked = isOrderBookedOnPostEx(ord);
                  const trackingNo = ord.postex_tracking_number || '';
                  return (
                    <tr key={ord.id || ord.order_number} className="hover:bg-[#FAF6F0]/80 transition-colors">
                      <td className="py-3.5 pl-3 pr-1">
                        {isBooked ? (
                          <input
                            type="checkbox"
                            aria-label={`Select PostEx parcel ${trackingNo}`}
                            checked={selectedPostExTracking.includes(trackingNo)}
                            onChange={() => togglePostExTrackingSelection(trackingNo)}
                            className="accent-[#3A1042] cursor-pointer"
                          />
                        ) : (
                          <span className="text-[#161F33]/25">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 font-mono font-bold text-[#3A1042] whitespace-nowrap">
                        #{ord.order_number}
                      </td>
                      <td className="py-3.5 px-3 text-[#161F33]/70 whitespace-nowrap">
                        {String(ord.created_at || '').slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-semibold text-[#161F33]">{ord.customer_name}</div>
                        <div className="text-[11px] text-[#161F33]/65">
                          {ord.customer_phone} • {ord.city}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 max-w-xs">
                        {(ord.items || []).map((it, idx) => (
                          <div key={idx} className="truncate text-[#161F33]/85">
                            <strong>{it.quantity}×</strong> {it.product_name}{' '}
                            {it.selected_size ? `(${it.selected_size})` : ''}
                          </div>
                        ))}
                      </td>
                      <td className="py-3.5 px-3 font-bold text-[#3A1042] whitespace-nowrap">
                        <div>{formatPrice(ord.total_amount)}</div>
                        <div className="text-[10px] font-normal text-[#161F33]/60">
                          {ord.payment_method}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {isBooked ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-[11px] text-[#2E6F73]">
                                {trackingNo}
                              </span>
                              <button
                                type="button"
                                disabled={postExBulkLoading !== null}
                                onClick={() => handleDownloadAwb([trackingNo])}
                                className="p-1 text-[#3A1042] hover:bg-[#3A1042]/10 rounded-xs cursor-pointer disabled:opacity-40"
                                title={`Download Airway Bill PDF (${trackingNo})`}
                                aria-label={`Download Airway Bill PDF for ${trackingNo}`}
                              >
                                <FileDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <span className="inline-block px-1.5 py-0.5 rounded-xs bg-[#2E6F73]/10 text-[#2E6F73] text-[10px] font-semibold">
                              {ord.postex_status || 'UnBooked'}
                            </span>
                          </div>
                        ) : ord.status !== 'Cancelled' ? (
                          <button
                            type="button"
                            disabled={postExBusyOrderId === ord.id}
                            onClick={() => handleBookPostEx(ord)}
                            className="px-2.5 py-1.5 bg-[#B8862D] hover:bg-[#996D22] text-white rounded-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title={`Book Order #${ord.order_number} on PostEx`}
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>
                              {postExBusyOrderId === ord.id ? 'Booking...' : 'Book PostEx'}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#161F33]/40">
                            {ord.postex_status === 'Cancelled' ? 'PostEx Cancelled' : '—'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`px-2.5 py-1 rounded-xs text-[10px] font-semibold uppercase tracking-wider ${
                            ord.status === 'Pending'
                              ? 'bg-[#B8862D]/20 text-[#B8862D]'
                              : ord.status === 'Cancelled'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-[#2E6F73]/15 text-[#2E6F73]'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right whitespace-nowrap space-x-1.5">
                        {ord.status === 'Pending' ? (
                          <button
                            type="button"
                            disabled={updatingOrderId === ord.id}
                            onClick={() => handleStatusUpdate(ord.id, 'Confirmed', true)}
                            className="px-2.5 py-1.5 bg-[#2E6F73] hover:bg-[#23585B] text-white rounded-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title="Confirm Order & Send Detailed Product Message to Client WhatsApp"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {updatingOrderId === ord.id ? 'Confirming...' : 'Confirm & WhatsApp'}
                            </span>
                          </button>
                        ) : ord.status !== 'Cancelled' ? (
                          <a
                            href={getCustomerWhatsAppLink(
                              ord.customer_phone,
                              buildDetailedClientMessage(ord)
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-xs font-semibold inline-flex items-center gap-1"
                            title={`Send Detailed WhatsApp Confirmation to ${ord.customer_phone}`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => handleOpenOrder(ord)}
                          className="px-2.5 py-1.5 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Details</span>
                        </button>
                        {canDeleteOrder && (
                          <button
                            type="button"
                            disabled={deletingOrder && orderToDelete?.id === ord.id}
                            onClick={() => openDeleteOrderModal(ord)}
                            className="p-1.5 text-red-600 hover:bg-red-50 border border-red-200 rounded-xs inline-flex items-center justify-center cursor-pointer align-middle disabled:opacity-50"
                            title={`Delete Order #${ord.order_number}`}
                            aria-label={`Delete Order ${ord.order_number}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {!loading && pagination.total > 0 && (
          <div className="px-4 py-3 bg-[#FAF6F0] border-t border-[#E5D9C5] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#161F33]/75">
            <span>
              Showing{' '}
              <strong>{(pagination.page - 1) * pagination.limit + 1}</strong>–
              <strong>
                {Math.min(pagination.page * pagination.limit, pagination.total)}
              </strong>{' '}
              of <strong>{pagination.total}</strong> orders
            </span>
            {pagination.total_pages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 bg-white border border-[#E5D9C5] rounded-xs font-semibold inline-flex items-center gap-1 hover:border-[#3A1042] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="font-mono font-bold text-[#3A1042]">
                  Page {pagination.page} / {pagination.total_pages}
                </span>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.total_pages}
                  onClick={() => setPage((p) => Math.min(pagination.total_pages, p + 1))}
                  className="px-2.5 py-1 bg-white border border-[#E5D9C5] rounded-xs font-semibold inline-flex items-center gap-1 hover:border-[#3A1042] disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Order Detail & WhatsApp Confirmation Modal (Also serves as Printable Invoice!) */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div
            onClick={() => setSelectedOrder(null)}
            className="fixed inset-0 bg-[#161F33]/65 backdrop-blur-xs no-print"
          />

          <div className="relative z-10 w-full max-w-4xl bg-white border-2 border-[#B8862D] rounded-xs shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="p-5 bg-[#3A1042] text-white flex items-center justify-between no-print">
              <div>
                <span className="text-[10px] uppercase tracking-[0.2em] text-[#D8B572] font-semibold">
                  Order Management & Customer WhatsApp Confirmation
                </span>
                <h3 className="font-serif-editorial text-2xl font-bold">
                  Order #{selectedOrder.order_number} — {selectedOrder.customer_name}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!editingDetails ? (
                  <button
                    type="button"
                    onClick={() => startEditingOrder(selectedOrder)}
                    className="px-3 py-1.5 bg-[#B8862D] hover:bg-[#996D22] text-white rounded-xs text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Order</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDetails(false);
                      setEditError(null);
                    }}
                    className="px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-xs text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel Edit</span>
                  </button>
                )}
                {canDeleteOrder && (
                  <button
                    type="button"
                    disabled={deletingOrder}
                    onClick={() => openDeleteOrderModal(selectedOrder)}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xs text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Order</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-xs text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Invoice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="p-1.5 hover:bg-white/15 rounded-full cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6">
              {/* Printable Invoice Header (visible when printing) */}
              <div className="border-b border-[#E5D9C5] pb-4 flex items-center justify-between">
                <div>
                  <h2 className="font-serif-editorial text-3xl font-bold text-[#161F33]">
                    RANG e ROSH — Official Order Invoice
                  </h2>
                  <p className="text-xs text-[#161F33]/70">
                    Order #{selectedOrder.order_number} • Placed on{' '}
                    {String(selectedOrder.created_at || '').slice(0, 16).replace('T', ' ')}
                  </p>
                </div>
                <span
                  className={`px-3 py-1 rounded-xs text-xs font-bold uppercase tracking-wider ${
                    selectedOrder.status === 'Pending'
                      ? 'bg-[#B8862D]/20 text-[#B8862D]'
                      : selectedOrder.status === 'Cancelled'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-[#2E6F73]/15 text-[#2E6F73]'
                  }`}
                >
                  {selectedOrder.status}
                </span>
              </div>

              {statusError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xs no-print">
                  {statusError}
                </div>
              )}

              {/* Quick Confirm / Reject / Status Controls */}
              <div className="p-4 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs flex flex-wrap items-center justify-between gap-4 no-print">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#161F33]">
                    Update Status:
                  </span>
                  {ORDER_STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={updatingOrderId === selectedOrder.id || selectedOrder.status === st}
                      onClick={() => handleStatusUpdate(selectedOrder.id, st)}
                      className={`px-3 py-1.5 rounded-xs text-xs font-semibold transition-all cursor-pointer disabled:opacity-55 ${
                        selectedOrder.status === st
                          ? 'bg-[#3A1042] text-white shadow-xs'
                          : 'bg-white border border-[#E5D9C5] text-[#161F33] hover:border-[#3A1042]'
                      }`}
                    >
                      {updatingOrderId === selectedOrder.id && selectedOrder.status !== st
                        ? '...'
                        : st}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {selectedOrder.status === 'Pending' && (
                    <>
                      <button
                        type="button"
                        disabled={updatingOrderId === selectedOrder.id}
                        onClick={() => handleStatusUpdate(selectedOrder.id, 'Confirmed', true)}
                        className="px-4 py-2 bg-[#2E6F73] hover:bg-[#23585B] text-white text-xs font-semibold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {updatingOrderId === selectedOrder.id
                            ? 'Confirming...'
                            : 'Confirm & Send WhatsApp to Client'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingOrderId === selectedOrder.id}
                        onClick={() => handleStatusUpdate(selectedOrder.id, 'Cancelled')}
                        className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold uppercase tracking-wider rounded-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>
                          {updatingOrderId === selectedOrder.id ? 'Updating...' : 'Reject / Cancel'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Customer Info & Items (7 cols) */}
                <div className="lg:col-span-7 space-y-5">
                  <div className="p-4 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-serif-editorial text-xl font-bold text-[#161F33]">
                        Customer & Delivery Details
                      </h4>
                      {!editingDetails && (
                        <button
                          type="button"
                          onClick={() => startEditingOrder(selectedOrder)}
                          className="px-2.5 py-1 bg-white border border-[#D8B572] text-[#3A1042] hover:bg-[#3A1042] hover:text-white rounded-xs text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors no-print"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit Details</span>
                        </button>
                      )}
                    </div>

                    {editingDetails ? (
                      <form onSubmit={handleSaveOrderDetails} className="space-y-3 no-print">
                        {editError && (
                          <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xs">
                            {editError}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Customer Name *
                            </label>
                            <input
                              type="text"
                              required
                              value={editForm.customer_name}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, customer_name: e.target.value }))
                              }
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Phone / WhatsApp *
                            </label>
                            <input
                              type="text"
                              required
                              value={editForm.customer_phone}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, customer_phone: e.target.value }))
                              }
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Email (Optional)
                            </label>
                            <input
                              type="email"
                              value={editForm.customer_email}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, customer_email: e.target.value }))
                              }
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Delivery City *
                            </label>
                            <input
                              type="text"
                              required
                              value={editForm.city}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, city: e.target.value }))
                              }
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Complete Shipping Address *
                            </label>
                            <textarea
                              rows={2}
                              required
                              value={editForm.shipping_address}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  shipping_address: e.target.value,
                                }))
                              }
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Payment Method
                            </label>
                            <select
                              value={editForm.payment_method}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, payment_method: e.target.value }))
                              }
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            >
                              <option value="Cash on Delivery (COD)">Cash on Delivery (COD)</option>
                              <option value="Bank Transfer (Confirm via WhatsApp)">
                                Bank Transfer (Confirm via WhatsApp)
                              </option>
                              {editForm.payment_method &&
                                editForm.payment_method !== 'Cash on Delivery (COD)' &&
                                editForm.payment_method !==
                                  'Bank Transfer (Confirm via WhatsApp)' && (
                                  <option value={editForm.payment_method}>
                                    {editForm.payment_method}
                                  </option>
                                )}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Shipping Charges (PKR)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={editForm.shipping_charges}
                              onChange={(e) =>
                                setEditForm((prev) => ({
                                  ...prev,
                                  shipping_charges: e.target.value,
                                }))
                              }
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#161F33]/75 mb-1">
                              Customer / Order Notes
                            </label>
                            <textarea
                              rows={2}
                              value={editForm.order_notes}
                              onChange={(e) =>
                                setEditForm((prev) => ({ ...prev, order_notes: e.target.value }))
                              }
                              placeholder="Delivery instructions or internal order note..."
                              className="w-full px-2.5 py-2 bg-white border border-[#E5D9C5] rounded-xs text-xs focus:outline-none focus:border-[#3A1042]"
                            />
                          </div>
                        </div>

                        {(selectedOrder.items || []).length > 0 && (
                          <div className="pt-2 border-t border-[#E5D9C5] space-y-2">
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-[#3A1042]">
                              Ordered Item Size(s)
                            </span>
                            {(selectedOrder.items || []).map((item, idx) => (
                              <div
                                key={idx}
                                className="flex flex-wrap items-center justify-between gap-2 p-2 bg-white border border-[#E5D9C5] rounded-xs"
                              >
                                <span className="font-semibold text-[#161F33] truncate">
                                  {item.quantity}× {item.product_name}
                                </span>
                                <select
                                  aria-label={`Size for ${item.product_name}`}
                                  value={editForm.item_sizes[idx] || item.selected_size || 'Small'}
                                  onChange={(e) =>
                                    setEditForm((prev) => ({
                                      ...prev,
                                      item_sizes: {
                                        ...prev.item_sizes,
                                        [idx]: e.target.value,
                                      },
                                    }))
                                  }
                                  className="px-2 py-1 bg-[#FAF6F0] border border-[#D8B572] rounded-xs text-xs font-semibold text-[#3A1042]"
                                >
                                  {STANDARD_SIZES.map((sz) => (
                                    <option key={sz} value={sz}>
                                      {sz}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5D9C5]">
                          <span className="text-[11px] font-bold text-[#3A1042]">
                            Updated Grand Total:{' '}
                            {formatPrice(
                              Number(selectedOrder.subtotal || 0) +
                                Math.max(0, Math.round(Number(editForm.shipping_charges || 0)))
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingDetails}
                              onClick={() => {
                                setEditingDetails(false);
                                setEditError(null);
                              }}
                              className="px-3 py-1.5 bg-white border border-[#E5D9C5] text-[#161F33] rounded-xs text-xs font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={savingDetails}
                              className="px-4 py-1.5 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Save className="w-3.5 h-3.5 text-[#D8B572]" />
                              <span>{savingDetails ? 'Saving...' : 'Save Order Changes'}</span>
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <div className="space-y-2">
                        <p>
                          <strong>Customer Name:</strong> {selectedOrder.customer_name}
                        </p>
                        <p className="flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-[#3A1042]" />
                          <strong>Phone / WhatsApp:</strong> {selectedOrder.customer_phone}
                        </p>
                        {selectedOrder.customer_email && (
                          <p>
                            <strong>Email:</strong> {selectedOrder.customer_email}
                          </p>
                        )}
                        <p className="flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#8C2D56] shrink-0 mt-0.5" />
                          <span>
                            <strong>Shipping Address:</strong> {selectedOrder.shipping_address},{' '}
                            {selectedOrder.city}
                          </span>
                        </p>
                        <p>
                          <strong>Payment Method:</strong> {selectedOrder.payment_method}
                        </p>
                        {selectedOrder.order_notes && (
                          <p>
                            <strong>Customer Notes:</strong> {selectedOrder.order_notes}
                          </p>
                        )}
                        <p className="pt-1 text-[11px] text-[#2E6F73] font-semibold">
                          Inventory Status:{' '}
                          {selectedOrder.stock_deducted
                            ? 'Confirmed & Deducted from Available Stock'
                            : selectedOrder.stock_reserved
                              ? 'Reserved (Pending Order Confirmation)'
                              : 'Released (Cancelled)'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* PostEx Courier Dispatch Box */}
                  <div className="p-4 bg-white border-2 border-[#D8B572]/70 rounded-xs space-y-3 text-xs no-print">
                    <div className="flex items-center justify-between gap-2 border-b border-[#E5D9C5] pb-2">
                      <h4 className="font-bold uppercase tracking-wider text-[#3A1042] flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-[#B8862D]" />
                        <span>PostEx Courier Dispatch</span>
                      </h4>
                      {isOrderBookedOnPostEx(selectedOrder) ? (
                        <span className="px-2 py-0.5 rounded-xs bg-[#2E6F73]/15 text-[#2E6F73] text-[10px] font-bold uppercase">
                          {selectedOrder.postex_status || 'UnBooked'}
                        </span>
                      ) : selectedOrder.postex_status === 'Cancelled' ? (
                        <span className="px-2 py-0.5 rounded-xs bg-red-100 text-red-700 text-[10px] font-bold uppercase">
                          PostEx Cancelled
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-xs bg-[#B8862D]/15 text-[#B8862D] text-[10px] font-bold uppercase">
                          Not Booked
                        </span>
                      )}
                    </div>

                    {isOrderBookedOnPostEx(selectedOrder) ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs">
                          <div>
                            <span className="block text-[10px] uppercase tracking-wider text-[#161F33]/60">
                              PostEx Tracking Number
                            </span>
                            <span className="font-mono text-sm font-bold text-[#3A1042]">
                              {selectedOrder.postex_tracking_number}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(
                                String(selectedOrder.postex_tracking_number || '')
                              );
                              setCopiedTracking(true);
                              setTimeout(() => setCopiedTracking(false), 2000);
                            }}
                            className="px-2.5 py-1 bg-white border border-[#E5D9C5] rounded-xs text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedTracking ? (
                              <>
                                <Check className="w-3 h-3 text-[#2E6F73]" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={postExBulkLoading !== null}
                            onClick={() =>
                              handleDownloadAwb([String(selectedOrder.postex_tracking_number)])
                            }
                            className="px-3 py-2 bg-[#3A1042] hover:bg-[#8C2D56] text-white rounded-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            <span>Airway Bill PDF</span>
                          </button>

                          <button
                            type="button"
                            disabled={postExBulkLoading !== null}
                            onClick={() =>
                              handleDownloadLoadSheet([
                                String(selectedOrder.postex_tracking_number),
                              ])
                            }
                            className="px-3 py-2 bg-[#2E6F73] hover:bg-[#23585B] text-white rounded-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Load Sheet PDF</span>
                          </button>

                          <button
                            type="button"
                            disabled={trackingLoading}
                            onClick={() => handleTrackPostEx(selectedOrder)}
                            className="px-3 py-2 bg-white hover:bg-[#FAF6F0] text-[#161F33] border border-[#E5D9C5] rounded-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${trackingLoading ? 'animate-spin' : ''}`}
                            />
                            <span>{trackingLoading ? 'Tracking...' : 'Refresh Tracking'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={postExBusyOrderId === selectedOrder.id}
                            onClick={() => handleCancelPostEx(selectedOrder)}
                            className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>
                              {postExBusyOrderId === selectedOrder.id
                                ? 'Cancelling...'
                                : 'Cancel on PostEx'}
                            </span>
                          </button>
                        </div>

                        {postExTrackingInfo &&
                          postExTrackingInfo.trackingNumber ===
                            selectedOrder.postex_tracking_number && (
                            <div className="p-3 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs space-y-1.5 text-[11px]">
                              <div className="font-bold text-[#3A1042]">
                                Live PostEx Status: {postExTrackingInfo.transactionStatus || '—'}
                              </div>
                              {postExTrackingInfo.transactionStatusHistory.length > 0 && (
                                <ul className="space-y-1 pt-1 border-t border-[#E5D9C5]">
                                  {postExTrackingInfo.transactionStatusHistory.map((h, idx) => (
                                    <li key={idx} className="flex items-center gap-2 text-[#161F33]/80">
                                      <span className="font-mono text-[10px] px-1.5 py-0.5 bg-white border border-[#E5D9C5] rounded-xs">
                                        {h.transactionStatusMessageCode}
                                      </span>
                                      <span>{h.transactionStatusMessage}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                      </div>
                    ) : selectedOrder.status === 'Cancelled' ? (
                      <p className="text-[11px] text-[#161F33]/65">
                        This order is cancelled and cannot be booked on PostEx.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#161F33]/70 mb-1">
                              Delivery City (PostEx Operational City)
                            </label>
                            <input
                              type="text"
                              value={bookCity}
                              onChange={(e) => setBookCity(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#161F33]/70 mb-1">
                              Order Type
                            </label>
                            <select
                              value={bookOrderType}
                              onChange={(e) => setBookOrderType(e.target.value as PostExOrderType)}
                              className="w-full px-2.5 py-1.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs"
                            >
                              <option value="Normal">Normal</option>
                              <option value="Replacement">Replacement</option>
                              <option value="Reverse">Reverse</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#161F33]/70 mb-1">
                              COD Amount (PKR)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={bookInvoicePayment}
                              onChange={(e) => setBookInvoicePayment(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#161F33]/70 mb-1">
                              Packages (Invoice Division)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={10}
                              value={bookInvoiceDivision}
                              onChange={(e) => setBookInvoiceDivision(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-xs"
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={postExBusyOrderId === selectedOrder.id}
                          onClick={() =>
                            handleBookPostEx(selectedOrder, {
                              city_name: bookCity.trim() || selectedOrder.city,
                              order_type: bookOrderType,
                              invoice_payment: Number(bookInvoicePayment || selectedOrder.total_amount),
                              invoice_division: Math.max(1, Number(bookInvoiceDivision || 1)),
                            })
                          }
                          className="w-full py-2.5 px-4 bg-[#B8862D] hover:bg-[#996D22] text-white text-xs font-bold uppercase tracking-wider rounded-xs flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                        >
                          <Truck className="w-4 h-4" />
                          <span>
                            {postExBusyOrderId === selectedOrder.id
                              ? 'Booking on PostEx...'
                              : 'Book Order on PostEx'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Ordered Items */}
                  <div className="border border-[#E5D9C5] rounded-xs overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#F3ECE0] border-b border-[#E5D9C5]">
                          <th className="py-2.5 px-3">Item</th>
                          <th className="py-2.5 px-3">Price</th>
                          <th className="py-2.5 px-3">Qty</th>
                          <th className="py-2.5 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5D9C5]">
                        {(selectedOrder.items || []).map((item, idx) => (
                          <tr key={idx}>
                            <td className="py-3 px-3">
                              <div className="font-bold text-[#161F33]">{item.product_name}</div>
                              <div className="text-[11px] text-[#161F33]/65">
                                SKU: {item.product_sku}
                                {item.selected_size ? ` • ${item.selected_size}` : ''}
                                {item.selected_color ? ` • ${item.selected_color}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-3">{formatPrice(item.unit_price)}</td>
                            <td className="py-3 px-3 font-semibold">{item.quantity}</td>
                            <td className="py-3 px-3 text-right font-bold text-[#3A1042]">
                              {formatPrice(item.line_total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="p-4 bg-[#FAF6F0] border-t border-[#E5D9C5] space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span>Subtotal</span>
                        <span className="font-semibold">{formatPrice(selectedOrder.subtotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Shipping Charges</span>
                        <span className="font-semibold">
                          {selectedOrder.shipping_charges === 0
                            ? 'FREE'
                            : formatPrice(selectedOrder.shipping_charges)}
                        </span>
                      </div>
                      <div className="pt-2 border-t border-[#E5D9C5] flex justify-between text-sm font-bold text-[#3A1042]">
                        <span>Grand Total</span>
                        <span>{formatPrice(selectedOrder.total_amount)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right: Store Owner -> Customer WhatsApp Confirmation Generator (5 cols) */}
                <div className="lg:col-span-5 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs p-4 space-y-3 no-print">
                  <div className="flex items-center justify-between">
                    <h4 className="font-serif-editorial text-xl font-bold text-[#161F33] flex items-center gap-1.5">
                      <MessageCircle className="w-4 h-4 text-[#2E6F73]" />
                      <span>WhatsApp to Customer</span>
                    </h4>
                    <button
                      type="button"
                      onClick={handleCopyWhatsApp}
                      className="px-2.5 py-1 bg-white border border-[#E5D9C5] rounded-xs text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      {copiedMsg ? (
                        <>
                          <Check className="w-3 h-3 text-[#2E6F73]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-[11px] text-[#161F33]/75 leading-relaxed">
                    Review or customize the confirmation message below, then click{' '}
                    <strong>Open WhatsApp to Send to Customer</strong> (addressed to{' '}
                    <strong>{selectedOrder.customer_phone}</strong>). You will manually press Send
                    inside WhatsApp.
                  </p>

                  <textarea
                    rows={12}
                    value={customWhatsappMsg}
                    onChange={(e) => setCustomWhatsappMsg(e.target.value)}
                    className="w-full p-3 bg-white border border-[#E5D9C5] rounded-xs text-xs font-sans leading-relaxed focus:outline-none focus:border-[#3A1042]"
                  />

                  <a
                    href={getCustomerWhatsAppLink(
                      selectedOrder.customer_phone,
                      customWhatsappMsg
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (
                        selectedOrder.status === 'Pending' &&
                        updatingOrderId !== selectedOrder.id
                      ) {
                        handleStatusUpdate(selectedOrder.id, 'Confirmed', false);
                      }
                    }}
                    className="w-full py-3.5 px-4 bg-[#2E6F73] hover:bg-[#23585B] text-white text-xs font-semibold uppercase tracking-wider rounded-xs flex items-center justify-center gap-2 shadow-sm"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Send Confirmation to Client ({selectedOrder.customer_phone})</span>
                  </a>

                  <a
                    href={getCustomerWhatsAppLink('03130888048', customWhatsappMsg)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (
                        selectedOrder.status === 'Pending' &&
                        updatingOrderId !== selectedOrder.id
                      ) {
                        handleStatusUpdate(selectedOrder.id, 'Confirmed', false);
                      }
                    }}
                    className="w-full py-3 px-4 bg-[#3A1042] hover:bg-[#8C2D56] text-white text-xs font-semibold uppercase tracking-wider rounded-xs flex items-center justify-center gap-2 shadow-sm"
                  >
                    <MessageCircle className="w-4 h-4 text-[#D8B572]" />
                    <span>Send Order Message to My WhatsApp (03130888048)</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Soft-Delete Order Confirmation Modal */}
      {orderToDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 no-print">
          <div
            onClick={() => {
              if (!deletingOrder) setOrderToDelete(null);
            }}
            className="fixed inset-0 bg-[#161F33]/65 backdrop-blur-xs"
          />
          <div className="relative z-10 w-full max-w-md bg-white border-2 border-red-500 rounded-xs p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="font-serif-editorial text-2xl font-bold">
                Delete Order #{orderToDelete.order_number}?
              </h3>
            </div>

            <div className="text-xs text-[#161F33]/85 space-y-2 leading-relaxed">
              <p>
                Are you sure you want to delete Order{' '}
                <strong className="font-mono text-[#3A1042]">#{orderToDelete.order_number}</strong>{' '}
                for <strong>{orderToDelete.customer_name}</strong> (
                <strong>{formatPrice(orderToDelete.total_amount)}</strong>)?
              </p>
              <div className="p-3 bg-[#FAF6F0] border border-[#E5D9C5] rounded-xs text-[11px] space-y-1">
                <p>
                  <strong>Current Status:</strong> {orderToDelete.status}
                </p>
                <p>
                  <strong>Stock Handling:</strong>{' '}
                  {orderToDelete.status === 'Shipped' || orderToDelete.status === 'Delivered'
                    ? 'Items were already shipped/delivered — inventory stock will NOT be restored.'
                    : orderToDelete.status === 'Cancelled' || orderToDelete.stock_restored
                      ? 'Stock was already restored/released when cancelled — no duplicate stock change.'
                      : orderToDelete.stock_deducted
                        ? 'Order is unshipped — deducted units will be restored to available stock.'
                        : 'Pending reservation will be released.'}
                </p>
                <p className="text-[#161F33]/65">
                  This order will be soft-deleted (hidden from lists, totals, and sales reports, while
                  remaining recoverable in the database).
                </p>
              </div>
            </div>

            {deleteError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-medium rounded-xs">
                {deleteError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deletingOrder}
                onClick={() => setOrderToDelete(null)}
                className="px-4 py-2 border border-[#E5D9C5] rounded-xs text-xs font-semibold hover:bg-[#FAF6F0] cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingOrder}
                onClick={confirmDeleteOrder}
                className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xs text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deletingOrder
                    ? 'Deleting...'
                    : `Yes, Delete #${orderToDelete.order_number}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
