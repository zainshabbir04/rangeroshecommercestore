/**
 * PostEx Merchant API Integration Client (M- v4.1.9)
 * Base URL: https://api.postex.pk/services/integration/api/order
 */

const POSTEX_BASE_URL = 'https://api.postex.pk/services/integration/api/order';

export type PostExOrderType = 'Normal' | 'Reverse' | 'Replacement';

export interface PostExOperationalCity {
  operationalCityName: string;
  countryName: string;
  isPickupCity: boolean;
  isDeliveryCity: boolean;
}

export interface PostExPickupAddress {
  phone1: string;
  phone2: string;
  contactPersonName: string;
  cityName: string;
  address: string;
  addressCode: string;
}

export interface PostExCreateOrderInput {
  orderRefNumber: string;
  invoicePayment: number | string;
  orderDetail?: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  transactionNotes?: string;
  cityName: string;
  invoiceDivision: number;
  items: number;
  pickupAddressCode?: string;
  storeAddressCode?: string;
  orderType: PostExOrderType;
}

export interface PostExCreateOrderResult {
  trackingNumber: string;
  orderStatus: string;
  orderDate: string;
  statusMessage: string;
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

export class PostExApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status = 400, code?: string, details?: unknown) {
    super(message);
    this.name = 'PostExApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Normalizes Pakistani mobile numbers to PostEx's required `03xxxxxxxxx` format.
 */
export function normalizePostExPhone(rawPhone: string): string {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('0092')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('92') && digits.length >= 12) digits = '0' + digits.slice(2);
  else if (digits.length === 10 && digits.startsWith('3')) digits = '0' + digits;
  return digits;
}

function assertToken(token: string): string {
  const clean = String(token || '').trim();
  if (!clean) {
    throw new PostExApiError(
      'PostEx API token is not configured. Add it in Admin → Settings → PostEx Courier Integration.',
      400
    );
  }
  return clean;
}

async function postExJsonRequest<T = any>(
  token: string,
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  body?: unknown
): Promise<T> {
  const cleanToken = assertToken(token);
  const headers: Record<string, string> = {
    token: cleanToken,
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(`${POSTEX_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err: any) {
    throw new PostExApiError(
      `Unable to reach PostEx API (${err?.message || 'network error'}).`,
      502
    );
  }

  const rawText = await res.text();
  let parsed: any = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const msg =
      parsed?.statusMessage ||
      parsed?.message ||
      parsed?.error ||
      rawText.slice(0, 200) ||
      `PostEx API returned HTTP ${res.status}`;
    throw new PostExApiError(msg, res.status >= 400 && res.status < 600 ? res.status : 502, String(parsed?.statusCode || res.status), parsed);
  }

  if (parsed && parsed.statusCode && String(parsed.statusCode) !== '200') {
    throw new PostExApiError(
      parsed.statusMessage || `PostEx API error (statusCode ${parsed.statusCode})`,
      400,
      String(parsed.statusCode),
      parsed
    );
  }

  return parsed as T;
}

async function postExPdfRequest(
  token: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  const cleanToken = assertToken(token);
  const headers: Record<string, string> = {
    token: cleanToken,
    Accept: 'application/pdf, application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(`${POSTEX_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err: any) {
    throw new PostExApiError(
      `Unable to reach PostEx API (${err?.message || 'network error'}).`,
      502
    );
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || contentType.includes('application/json') || contentType.includes('text/')) {
    const rawText = await res.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }
    const msg =
      parsed?.statusMessage ||
      parsed?.message ||
      parsed?.error ||
      rawText.slice(0, 200) ||
      `PostEx PDF generation failed (HTTP ${res.status})`;
    throw new PostExApiError(msg, res.status >= 400 && res.status < 600 ? res.status : 400, String(parsed?.statusCode || res.status), parsed);
  }

  const bytes = await res.arrayBuffer();
  if (!bytes || bytes.byteLength === 0) {
    throw new PostExApiError('PostEx returned an empty PDF document.', 502);
  }
  return {
    bytes,
    contentType: contentType || 'application/pdf',
  };
}

/** 3.1 Operational Cities API */
export async function getPostExOperationalCities(
  token: string,
  operationalCityType?: 'Pickup' | 'Delivery'
): Promise<PostExOperationalCity[]> {
  const qs = operationalCityType
    ? `?operationalCityType=${encodeURIComponent(operationalCityType)}`
    : '';
  const data = await postExJsonRequest<any>(token, 'GET', `/v2/get-operational-city${qs}`);
  const list = Array.isArray(data?.dist) ? data.dist : [];
  return list.map((c: any) => ({
    operationalCityName: String(c.operationalCityName || '').trim(),
    countryName: String(c.countryName || 'Pakistan').trim(),
    isPickupCity: c.isPickupCity === true || String(c.isPickupCity).toLowerCase() === 'true',
    isDeliveryCity: c.isDeliveryCity === true || String(c.isDeliveryCity).toLowerCase() === 'true',
  }));
}

/** 3.2 Pickup Address API */
export async function getPostExPickupAddresses(
  token: string,
  cityName?: string
): Promise<PostExPickupAddress[]> {
  const qs = cityName ? `?cityName=${encodeURIComponent(cityName.trim())}` : '';
  const data = await postExJsonRequest<any>(token, 'GET', `/v1/get-merchant-address${qs}`);
  const list = Array.isArray(data?.dist) ? data.dist : [];
  return list.map((a: any) => ({
    phone1: String(a.phone1 || ''),
    phone2: String(a.phone2 || ''),
    contactPersonName: String(a.contactPersonName || ''),
    cityName: String(a.cityName || ''),
    address: String(a.address || ''),
    addressCode: String(a.addressCode || ''),
  }));
}

/** 3.5 Order Creation API */
export async function createPostExOrder(
  token: string,
  input: PostExCreateOrderInput
): Promise<PostExCreateOrderResult> {
  const phone = normalizePostExPhone(input.customerPhone);
  if (!/^03\d{9}$/.test(phone)) {
    throw new PostExApiError(
      `Invalid Pakistani phone number for PostEx ("${input.customerPhone}"). Expected format: 03xxxxxxxxx (11 digits).`,
      400
    );
  }

  const cityName = String(input.cityName || '').trim();
  if (!cityName) {
    throw new PostExApiError('Delivery city name is required for PostEx booking.', 400);
  }

  const deliveryAddress = String(input.deliveryAddress || '').trim();
  if (!deliveryAddress) {
    throw new PostExApiError('Delivery address is required for PostEx booking.', 400);
  }

  const orderType: PostExOrderType = ['Normal', 'Reverse', 'Replacement'].includes(input.orderType)
    ? input.orderType
    : 'Normal';

  const payload: Record<string, unknown> = {
    orderRefNumber: String(input.orderRefNumber).trim(),
    invoicePayment: String(Math.max(0, Math.round(Number(input.invoicePayment) || 0))),
    orderDetail: String(input.orderDetail || '').slice(0, 500),
    customerName: String(input.customerName || '').trim(),
    customerPhone: phone,
    deliveryAddress,
    transactionNotes: String(input.transactionNotes || '').slice(0, 300),
    cityName,
    invoiceDivision: Math.max(1, Math.floor(Number(input.invoiceDivision) || 1)),
    items: Math.max(1, Math.floor(Number(input.items) || 1)),
    orderType,
  };

  if (input.pickupAddressCode && String(input.pickupAddressCode).trim()) {
    payload.pickupAddressCode = String(input.pickupAddressCode).trim();
  }
  if (input.storeAddressCode && String(input.storeAddressCode).trim()) {
    payload.storeAddressCode = String(input.storeAddressCode).trim();
  }

  const data = await postExJsonRequest<any>(token, 'POST', '/v3/create-order', payload);
  const trackingNumber = String(data?.dist?.trackingNumber || '').trim();
  if (!trackingNumber) {
    throw new PostExApiError(
      data?.statusMessage || 'PostEx did not return a tracking number.',
      502,
      String(data?.statusCode || ''),
      data
    );
  }

  return {
    trackingNumber,
    orderStatus: String(data?.dist?.orderStatus || 'UnBooked'),
    orderDate: String(data?.dist?.orderDate || new Date().toISOString()),
    statusMessage: String(data?.statusMessage || 'ORDER HAS BEEN CREATED'),
  };
}

/** 3.7 Generate Load Sheet PDF */
export async function generatePostExLoadSheetPdf(
  token: string,
  trackingNumbers: string[],
  pickupAddress?: string
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  const cleanNumbers = trackingNumbers
    .map((n) => String(n || '').trim())
    .filter(Boolean);
  if (cleanNumbers.length === 0) {
    throw new PostExApiError('Select at least one booked PostEx order to generate a load sheet.', 400);
  }

  const payload: Record<string, unknown> = {
    trackingNumbers: cleanNumbers,
  };
  if (pickupAddress && String(pickupAddress).trim()) {
    payload.pickupAddress = String(pickupAddress).trim();
  }

  return postExPdfRequest(token, 'POST', '/v2/generate-load-sheet', payload);
}

/** 3.8 Order Tracking API */
export async function trackPostExOrder(
  token: string,
  trackingNumber: string
): Promise<PostExTrackingResult> {
  const clean = String(trackingNumber || '').trim();
  if (!clean) {
    throw new PostExApiError('Tracking number is required.', 400);
  }
  const data = await postExJsonRequest<any>(
    token,
    'GET',
    `/v1/track-order/${encodeURIComponent(clean)}`
  );
  const d = data?.dist || {};
  return {
    trackingNumber: String(d.trackingNumber || clean),
    orderRefNumber: String(d.orderRefNumber || ''),
    customerName: String(d.customerName || ''),
    customerPhone: String(d.customerPhone || ''),
    deliveryAddress: String(d.deliveryAddress || ''),
    cityName: String(d.cityName || ''),
    invoicePayment: Number(d.invoicePayment || 0),
    transactionStatus: String(d.transactionStatus || ''),
    transactionDate: String(d.transactionDate || ''),
    orderPickupDate: d.orderPickupDate ? String(d.orderPickupDate) : undefined,
    orderDeliveryDate: d.orderDeliveryDate ? String(d.orderDeliveryDate) : undefined,
    transactionNotes: d.transactionNotes ? String(d.transactionNotes) : undefined,
    transactionStatusHistory: Array.isArray(d.transactionStatusHistory)
      ? d.transactionStatusHistory.map((h: any) => ({
          transactionStatusMessage: String(h.transactionStatusMessage || ''),
          transactionStatusMessageCode: String(h.transactionStatusMessageCode || ''),
        }))
      : [],
  };
}

/** 3.10 Airway Bill PDF (max 10 tracking numbers per PostEx spec) */
export async function getPostExAirwayBillPdf(
  token: string,
  trackingNumbers: string[]
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  const cleanNumbers = trackingNumbers
    .map((n) => String(n || '').trim())
    .filter(Boolean);
  if (cleanNumbers.length === 0) {
    throw new PostExApiError('Provide at least one PostEx tracking number.', 400);
  }
  if (cleanNumbers.length > 10) {
    throw new PostExApiError(
      'PostEx Airway Bill PDF supports a maximum of 10 tracking numbers per request. Please select 10 or fewer orders.',
      400
    );
  }
  const joined = cleanNumbers.map((n) => encodeURIComponent(n)).join(',');
  return postExPdfRequest(token, 'GET', `/v1/get-invoice?trackingNumbers=${joined}`);
}

/** 3.13 Order Cancel API */
export async function cancelPostExOrder(
  token: string,
  trackingNumber: string
): Promise<{ cancelled: boolean; statusMessage: string }> {
  const clean = String(trackingNumber || '').trim();
  if (!clean) {
    throw new PostExApiError('Tracking number is required to cancel on PostEx.', 400);
  }
  const data = await postExJsonRequest<any>(token, 'PUT', '/v1/cancel-order', {
    trackingNumber: clean,
  });
  return {
    cancelled: true,
    statusMessage: String(data?.statusMessage || 'Order cancelled on PostEx.'),
  };
}
