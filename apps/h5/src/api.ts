const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const TOKEN_KEY = 'aftersale.customer.access-token';
const REFRESH_KEY = 'aftersale.customer.refresh-token';

export interface CustomerProfile {
  id: string;
  tenantId: string;
  name: string;
  phone: string;
}

export type ProductAvailability =
  | 'IN_STOCK'
  | 'SOLD_OUT'
  | 'PREORDER'
  | 'INQUIRY';

export interface StorefrontTenant {
  id: string;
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
}

export interface StorefrontOnlineSales {
  enabled: boolean;
  checkoutAvailable: boolean;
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

export interface CustomerOrder {
  id: string;
  orderNo: string;
  status:
    | 'PENDING_PAYMENT'
    | 'PAID'
    | 'SHIPPED'
    | 'FULFILLED'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'REFUNDED';
  amount: string | number;
  currency: string;
  placedAt: string;
  logisticsSummary: string | null;
  items: CustomerOrderItem[];
  tickets?: Array<{
    id: string;
    ticketNo: string;
    subject: string;
    status: string;
    createdAt: string;
  }>;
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
}

export function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(TOKEN_KEY);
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

async function request<T>(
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
  if (
    response.status === 401 &&
    allowRefresh &&
    !path.startsWith('/customer/auth/login') &&
    !path.startsWith('/customer/auth/refresh') &&
    !path.startsWith('/customer/auth/logout')
  ) {
    if (await refreshAccessToken()) {
      return request<T>(path, init, false, responseType);
    }
    clearSession();
    window.dispatchEvent(new Event('aftersale:session-expired'));
  }
  if (!response.ok) {
    const body = await response.json().catch(() => undefined);
    const message = Array.isArray(body?.message)
      ? body.message.join(', ')
      : body?.message;
    throw new Error(message || `请求失败 (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  if (responseType === 'blob') return (await response.blob()) as T;
  return response.json() as Promise<T>;
}

export const customerApi = {
  async login(input: { tenantId: string; phone: string; password: string }) {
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
    query: { category?: string; keyword?: string; page?: number; pageSize?: number } = {},
  ) {
    const search = new URLSearchParams();
    if (query.category) search.set('category', query.category);
    if (query.keyword) search.set('keyword', query.keyword);
    search.set('page', String(query.page ?? 1));
    search.set('pageSize', String(query.pageSize ?? 12));
    return request<Page<StorefrontProduct>>(
      `/storefront/${encodeURIComponent(tenantRef)}/products?${search}`,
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
