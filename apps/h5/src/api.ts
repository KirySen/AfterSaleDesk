import { ref } from 'vue';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const TOKEN_KEY = 'aftersale.customer.access-token';
const REFRESH_KEY = 'aftersale.customer.refresh-token';
const MIN_REQUEST_LOADING_MS = 300;

export const requestLoading = ref(false);
let activeRequests = 0;

function wait(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

async function withMinimumLoading<T>(operation: () => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  activeRequests += 1;
  requestLoading.value = true;
  try {
    return await operation();
  } finally {
    const remaining = MIN_REQUEST_LOADING_MS - (Date.now() - startedAt);
    if (remaining > 0) await wait(remaining);
    activeRequests -= 1;
    if (activeRequests === 0) requestLoading.value = false;
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string;
}

export type ProductAvailability =
  | 'IN_STOCK'
  | 'SOLD_OUT'
  | 'PREORDER'
  | 'INQUIRY';

export interface StorefrontTenant {
  name: string;
  slug: string;
}

export interface StorefrontSettings {
  brandName: string;
  brandMark: string;
  tagline: string;
  heroBadge: string;
  heroTitle: string;
  heroSubtitle: string;
  serviceNotice: string;
  serviceHours: string;
  shippingFee?: string | number;
  freeShippingThreshold?: string | number | null;
  shippingNotice?: string;
}

export interface StorefrontOnlineSales {
  enabled: boolean;
  checkoutAvailable: boolean;
  learningMode?: boolean;
  message: string;
}

export interface StorefrontAnnouncement {
  id: string;
  title: string;
  content: string;
  sortOrder: number;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StorefrontCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  sortOrder: number;
  productCount: number;
}

export interface StorefrontProduct {
  id?: string;
  name: string;
  slug: string;
  subtitle: string | null;
  description: string;
  brand: string | null;
  origin: string | null;
  spec: string | null;
  referencePrice: string | number | null;
  currency: string;
  availability: ProductAvailability;
  onlineSaleEligible?: boolean;
  stock?: number;
  imageUrl: string | null;
  gallery: string[];
  tags: string[];
  isFeatured: boolean;
  sortOrder: number;
  category: {
    id: string;
    name: string;
    slug: string;
    icon?: string | null;
  };
}

export interface StorefrontProductDetail extends StorefrontProduct {
  related: StorefrontProduct[];
}

export interface StorefrontHome {
  tenant: StorefrontTenant;
  settings: StorefrontSettings;
  paymentDriver?: 'mock' | 'alipay';
  learningMode?: boolean;
  onlineSales: StorefrontOnlineSales;
  announcements: StorefrontAnnouncement[];
  categories: StorefrontCategory[];
  featuredProducts: StorefrontProduct[];
  hotProducts: StorefrontProduct[];
  heroProduct: StorefrontProduct | null;
  productCount: number;
}

export interface TicketMessage {
  id: string;
  content: string;
  senderType: 'CUSTOMER' | 'USER';
  senderId: string;
  createdAt: string;
}

export interface TicketAttachment {
  id: string;
  ticketId: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploaderType?: 'CUSTOMER' | 'USER';
  createdAt: string;
}

export interface CustomerOrderItem {
  id: string;
  sku: string | null;
  title: string;
  quantity: number;
  unitAmount: string | number;
}

export interface CustomerPayment {
  id: string;
  orderId: string;
  provider: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  amount: string | number;
  currency: string;
  failureReason?: string | null;
  paidAt?: string | null;
  refundedAt?: string | null;
  createdAt: string;
}

export interface CustomerOrder {
  id: string;
  orderNo: string;
  status:
    | 'PENDING_CONFIRMATION'
    | 'PENDING_PAYMENT'
    | 'PAID'
    | 'SHIPPED'
    | 'FULFILLED'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'REFUNDED';
  amount: string | number;
  subtotalAmount?: string | number;
  shippingFee?: string | number;
  currency: string;
  source?: string;
  placedAt: string;
  stockReservationExpiresAt?: string | null;
  logisticsSummary: string | null;
  shippingName?: string | null;
  shippingPhone?: string | null;
  shippingAddress?: string | null;
  shippingCarrier?: string | null;
  shippingTrackingNo?: string | null;
  shippedAt?: string | null;
  completedAt?: string | null;
  payments?: CustomerPayment[];
  items: CustomerOrderItem[];
  tickets?: Array<{
    id: string;
    ticketNo: string;
    subject: string;
    status: string;
    createdAt: string;
  }>;
}

export interface CustomerOrderTracking {
  carrier: string;
  trackingNo: string;
  state: string | null;
  events: Array<{
    time: string;
    context: string;
    location: string | null;
    status: string | null;
  }>;
}

export interface CustomerFaqAnswer {
  answer: string;
  citations: Array<{
    index: number;
    id: string;
    title: string;
  }>;
  model: string | null;
}

export interface CustomerAfterSaleEvent {
  id: string;
  actorType: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  createdAt: string;
}

export interface CustomerAfterSale {
  id: string;
  type: string;
  status: string;
  reason: string;
  createdAt: string;
  updatedAt: string;
  events: CustomerAfterSaleEvent[];
}

export interface CustomerTicket {
  id: string;
  ticketNo: string;
  subject: string;
  status:
    | 'OPEN'
    | 'ASSIGNED'
    | 'IN_PROGRESS'
    | 'WAITING_CUSTOMER'
    | 'RESOLVED'
    | 'CLOSED';
  version: number;
  createdAt: string;
  updatedAt?: string;
  messages: TicketMessage[];
  attachments?: TicketAttachment[];
  order?: CustomerOrder | null;
  afterSales?: CustomerAfterSale[];
}

interface Page<T> {
  items: T[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface StorefrontCartItem {
  productId: string;
  quantity: number;
  unitAmount: string | number | null;
  lineTotal: string | number;
  available: boolean;
  unavailableReason: string | null;
  product: {
    id: string;
    name: string;
    slug: string;
    subtitle: string | null;
    spec: string | null;
    brand: string | null;
    imageUrl: string | null;
    referencePrice: string | number | null;
    currency: string;
    availability: ProductAvailability;
    onlineSaleEligible?: boolean;
    stock?: number;
    category: {
      id: string;
      name: string;
      slug: string;
      icon: string | null;
    };
  };
}

export interface StorefrontCart {
  items: StorefrontCartItem[];
  itemCount: number;
  currency: string;
  subtotal: string | number;
  shippingFee: string | number;
  total: string | number;
  freeShippingThreshold: string | number | null;
  freeShippingRemaining: string | number | null;
  shippingNotice: string;
  checkoutAvailable: boolean;
}

export interface PaymentIntentResponse {
  payment: CustomerPayment;
  order: CustomerOrder;
  gateway: {
    driver: string;
    mode: string;
    message: string;
    checkoutUrl?: string;
  };
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken() {
  return sessionStorage.getItem(REFRESH_KEY);
}

export function setSession(accessToken: string, refreshToken: string) {
  sessionStorage.setItem(TOKEN_KEY, accessToken);
  sessionStorage.setItem(REFRESH_KEY, refreshToken);
  localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event('aftersale:customer-session'));
}

export function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event('aftersale:customer-session'));
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE}/customer/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) return false;
      const session = (await response.json()) as {
        accessToken: string;
        refreshToken: string;
      };
      setSession(session.accessToken, session.refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

function request<T>(
  path: string,
  init: RequestInit = {},
  allowRefresh = true,
  responseType: 'json' | 'blob' = 'json',
): Promise<T> {
  return withMinimumLoading(() =>
    performRequest<T>(path, init, allowRefresh, responseType),
  );
}

async function performRequest<T>(
  path: string,
  init: RequestInit = {},
  allowRefresh = true,
  responseType: 'json' | 'blob' = 'json',
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });
  const isCredentialEndpoint =
    path.startsWith('/customer/auth/login') ||
    path.startsWith('/customer/auth/refresh') ||
    path.startsWith('/customer/auth/logout') ||
    path.includes('/customer/auth/email-code') ||
    path.includes('/customer/auth/register');
  if (response.status === 401 && allowRefresh && !isCredentialEndpoint) {
    if (await refreshAccessToken()) {
      return request<T>(path, init, false, responseType);
    }
    clearSession();
    window.dispatchEvent(new Event('aftersale:session-expired'));
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as
      | { message?: string | string[]; code?: string }
      | undefined;
    const message = Array.isArray(body?.message)
      ? body.message.join('，')
      : body?.message;
    throw new ApiError(
      message || `请求失败 (${response.status})`,
      response.status,
      body?.code,
    );
  }
  if (response.status === 204) return undefined as T;
  if (responseType === 'blob') return (await response.blob()) as T;
  return response.json() as Promise<T>;
}

export const customerApi = {
  async login(input: { phone: string; password: string }) {
    return request<{
      accessToken: string;
      refreshToken: string;
      customer: CustomerProfile;
    }>('/customer/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  profile() {
    return request<CustomerProfile>('/customer/auth/me');
  },

  askFaq(question: string) {
    return request<CustomerFaqAnswer>('/customer/ai/faq', {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  },

  favorites(tenantRef: string) {
    return request<StorefrontProduct[]>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/favorites`,
    );
  },

  addFavorite(tenantRef: string, slug: string) {
    return request<StorefrontProduct>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/favorites`,
      {
        method: 'POST',
        body: JSON.stringify({ slug }),
      },
    );
  },

  removeFavorite(tenantRef: string, slug: string) {
    return request<{ slug: string; favorited: boolean }>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/favorites/${encodeURIComponent(slug)}`,
      { method: 'DELETE' },
    );
  },

  cart(tenantRef: string) {
    return request<StorefrontCart>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/cart`,
    );
  },

  addCartItem(tenantRef: string, productId: string, quantity = 1) {
    return request<StorefrontCart>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/cart/items`,
      {
        method: 'POST',
        body: JSON.stringify({ productId, quantity }),
      },
    );
  },

  updateCartItem(tenantRef: string, productId: string, quantity: number) {
    return request<StorefrontCart>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/cart/items/${encodeURIComponent(productId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      },
    );
  },

  removeCartItem(tenantRef: string, productId: string) {
    return request<StorefrontCart>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/cart/items/${encodeURIComponent(productId)}`,
      { method: 'DELETE' },
    );
  },

  clearCart(tenantRef: string) {
    return request<StorefrontCart>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/cart`,
      { method: 'DELETE' },
    );
  },

  createOrder(
    tenantRef: string,
    input: {
      shippingName: string;
      shippingPhone: string;
      shippingAddress: string;
    },
  ) {
    return request<CustomerOrder>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/orders`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  },

  createPayment(tenantRef: string, orderId: string) {
    return request<PaymentIntentResponse>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/orders/${encodeURIComponent(orderId)}/payments`,
      { method: 'POST' },
    );
  },

  confirmPayment(
    tenantRef: string,
    orderId: string,
    paymentId: string,
    outcome: 'SUCCESS' | 'FAIL' = 'SUCCESS',
  ) {
    return request<{
      success: boolean;
      code?: string;
      message?: string;
      payment: CustomerPayment;
      order: CustomerOrder;
    }>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/orders/${encodeURIComponent(orderId)}/payments/${encodeURIComponent(paymentId)}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      },
    );
  },

  cancelOrder(tenantRef: string, orderId: string) {
    return request<CustomerOrder>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST' },
    );
  },

  confirmReceipt(tenantRef: string, orderId: string) {
    return request<CustomerOrder>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/orders/${encodeURIComponent(orderId)}/confirm-receipt`,
      { method: 'POST' },
    );
  },

  sendRegistrationCode(tenantRef: string, email: string) {
    return request<{
      success: boolean;
      expiresInSeconds: number;
      resendAfterSeconds: number;
    }>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/auth/email-code`,
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
      false,
    );
  },

  register(
    tenantRef: string,
    input: {
      email: string;
      code: string;
      phone: string;
      password: string;
    },
  ) {
    return request<{
      accessToken: string;
      refreshToken: string;
      customer: CustomerProfile;
    }>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/auth/register`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      false,
    );
  },

  logout(refreshToken: string) {
    return request(
      '/customer/auth/logout',
      {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      },
      false,
    );
  },

  tickets(page = 1) {
    return request<Page<CustomerTicket>>(`/customer/tickets?page=${page}`);
  },

  orders(page = 1) {
    return request<Page<CustomerOrder>>(
      `/customer/orders?page=${page}&pageSize=50`,
    );
  },

  order(id: string) {
    return request<CustomerOrder>(
      `/customer/orders/${encodeURIComponent(id)}`,
    );
  },

  orderTracking(tenantRef: string, orderId: string) {
    return request<CustomerOrderTracking>(
      `/storefront/${encodeURIComponent(tenantRef)}/customer/orders/${encodeURIComponent(orderId)}/tracking`,
    );
  },

  ticket(id: string) {
    return request<CustomerTicket>(`/customer/tickets/${encodeURIComponent(id)}`);
  },

  createTicket(input: {
    subject: string;
    description: string;
    orderId?: string;
  }) {
    return request<CustomerTicket>('/customer/tickets', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  sendMessage(id: string, content: string) {
    return request<TicketMessage>(
      `/customer/tickets/${encodeURIComponent(id)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ content }),
      },
    );
  },

  closeTicket(id: string, expectedVersion: number) {
    return request<CustomerTicket>(
      `/customer/tickets/${encodeURIComponent(id)}/close`,
      {
        method: 'PATCH',
        body: JSON.stringify({ expectedVersion }),
      },
    );
  },

  async uploadAttachment(ticketId: string, file: File) {
    const formData = new FormData();
    formData.set('file', file);
    return request<TicketAttachment>(
      `/customer/tickets/${encodeURIComponent(ticketId)}/attachments`,
      { method: 'POST', body: formData },
    );
  },

  deleteAttachment(ticketId: string, attachmentId: string) {
    return request<{ success: boolean }>(
      `/customer/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
      { method: 'DELETE' },
    );
  },

  async attachmentUrl(ticketId: string, attachmentId: string) {
    const blob = await request<Blob>(
      `/customer/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {},
      true,
      'blob',
    );
    return URL.createObjectURL(blob);
  },
};

export const storefrontApi = {
  home(tenantRef: string) {
    return request<StorefrontHome>(
      `/storefront/${encodeURIComponent(tenantRef)}/home`,
    );
  },

  categories(tenantRef: string) {
    return request<StorefrontCategory[]>(
      `/storefront/${encodeURIComponent(tenantRef)}/categories`,
    );
  },

  products(
    tenantRef: string,
    query: {
      category?: string;
      keyword?: string;
      brand?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const search = new URLSearchParams();
    if (query.category) search.set('category', query.category);
    if (query.keyword) search.set('keyword', query.keyword);
    if (query.brand) search.set('brand', query.brand);
    search.set('page', String(query.page ?? 1));
    search.set('pageSize', String(query.pageSize ?? 12));
    return request<Page<StorefrontProduct>>(
      `/storefront/${encodeURIComponent(tenantRef)}/products?${search}`,
    );
  },

  categoryBrands(tenantRef: string, categorySlug: string) {
    return request<string[]>(
      `/storefront/${encodeURIComponent(tenantRef)}/categories/${encodeURIComponent(categorySlug)}/brands`,
    );
  },

  product(tenantRef: string, slugOrId: string) {
    return request<StorefrontProductDetail>(
      `/storefront/${encodeURIComponent(tenantRef)}/products/${encodeURIComponent(slugOrId)}`,
    );
  },
};

export const availabilityLabels: Record<ProductAvailability, string> = {
  IN_STOCK: '现货展示',
  SOLD_OUT: '暂时售罄',
  PREORDER: '预售说明',
  INQUIRY: '咨询可选',
};

export const ticketStatusLabels: Record<CustomerTicket['status'], string> = {
  OPEN: '待分配',
  ASSIGNED: '已分配',
  IN_PROGRESS: '处理中',
  WAITING_CUSTOMER: '待补充',
  RESOLVED: '已解决',
  CLOSED: '已关闭',
};

export const orderStatusLabels: Record<CustomerOrder['status'], string> = {
  PENDING_CONFIRMATION: '待处理',
  PENDING_PAYMENT: '待付款',
  PAID: '已付款',
  SHIPPED: '已发货',
  FULFILLED: '已履约',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDED: '已退款',
};

export const afterSaleTypeLabels: Record<string, string> = {
  RETURN: '退货',
  REFUND: '退款',
  EXCHANGE: '换货',
  RESEND: '补发',
  OTHER: '其他',
};

export const afterSaleStatusLabels: Record<string, string> = {
  PENDING_REVIEW: '待审核',
  PROCESSING: '处理中',
  WAITING_EXTERNAL: '等待外部处理',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
};
