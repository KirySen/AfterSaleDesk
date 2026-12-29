const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const ACCESS_KEY = 'aftersale.employee.access-token';
const REFRESH_KEY = 'aftersale.employee.refresh-token';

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

export function getAccessToken() {
  return sessionStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken() {
  return sessionStorage.getItem(REFRESH_KEY);
}

export function saveSession(accessToken: string, refreshToken: string) {
  sessionStorage.setItem(ACCESS_KEY, accessToken);
  sessionStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearSession() {
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) return false;
      const result = (await response.json()) as {
        accessToken: string;
        refreshToken: string;
      };
      saveSession(result.accessToken, result.refreshToken);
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
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const accessToken = getAccessToken();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError('无法连接 API，请确认后端服务正在运行', 0);
  }

  if (
    response.status === 401 &&
    allowRefresh &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/refresh') &&
    !path.startsWith('/auth/logout')
  ) {
    if (await refreshAccessToken()) {
      return request<T>(path, init, false);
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
  return response.json() as Promise<T>;
}

export const api = {
  get<T>(path: string) {
    return request<T>(path);
  },
  post<T>(path: string, body?: unknown) {
    return request<T>(path, {
      method: 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  },
  patch<T>(path: string, body?: unknown) {
    return request<T>(path, {
      method: 'PATCH',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  },
  delete<T>(path: string) {
    return request<T>(path, { method: 'DELETE' });
  },
  upload<T>(path: string, form: FormData) {
    return request<T>(path, { method: 'POST', body: form });
  },
  async download(path: string) {
    const headers = new Headers();
    const token = getAccessToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`${API_BASE}${path}`, { headers });
    if (!response.ok) {
      throw new ApiError('附件下载失败', response.status);
    }
    return response.blob();
  },
};

export interface Employee {
  id: string;
  tenantId: string;
  email: string;
  role: 'ADMIN' | 'AGENT';
}

export interface SessionResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: Employee;
}

export interface Page<T> {
  items: T[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface Ticket {
  id: string;
  tenantId: string;
  ticketNo: string;
  subject: string;
  customerId: string;
  orderId: string | null;
  assigneeId: string | null;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  status:
    | 'OPEN'
    | 'ASSIGNED'
    | 'IN_PROGRESS'
    | 'WAITING_CUSTOMER'
    | 'RESOLVED'
    | 'CLOSED';
  version: number;
  createdAt: string;
  updatedAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  slaDueAt: string;
  customer: { id: string; name: string; phone: string | null };
  assignee: { id: string; email: string; role?: string } | null;
  attachments?: {
    id: string;
    originalName: string;
    mimeType: string;
    size: number;
    isInternal: boolean;
    createdAt: string;
  }[];
  order: Order | null;
  afterSales?: AfterSale[];
  messages?: TicketMessage[];
}

export interface TicketMessage {
  id: string;
  content: string;
  senderId: string;
  senderType: 'USER' | 'CUSTOMER';
  isInternal: boolean;
  createdAt: string;
}

export type TimelineEvent =
  | {
      id: string;
      type: 'MESSAGE';
      actorType: string;
      actorName: string;
      content: string;
      isInternal: boolean;
      createdAt: string;
    }
  | {
      id: string;
      type: 'AUDIT';
      actorType: string;
      actorRole: string | null;
      actorName: string;
      action: string;
      metadata: Record<string, unknown> | null;
      createdAt: string;
    };


export type OrderStatus =
  | 'PENDING_CONFIRMATION'
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'SHIPPED'
  | 'FULFILLED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REFUNDED';

export interface OrderItem {
  id: string;
  sku: string | null;
  title: string;
  quantity: number;
  unitAmount: string | number;
}

export interface OrderPayment {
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
  updatedAt?: string;
}

export interface Order {
  id: string;
  tenantId: string;
  orderNo: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amount: string | number;
  subtotalAmount?: string | number;
  shippingFee?: string | number;
  currency: string;
  status: OrderStatus;
  source: string;
  externalOrderId: string | null;
  logisticsSummary: string | null;
  shippingName?: string | null;
  shippingPhone?: string | null;
  shippingAddress?: string | null;
  shippingCarrier?: string | null;
  shippingTrackingNo?: string | null;
  shippingPhotoKeys?: string[];
  shippedAt?: string | null;
  completedAt?: string | null;
  payments?: OrderPayment[];
  placedAt: string;
  stockReservationExpiresAt?: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt?: string;
  customer?: { id: string; name: string; phone: string | null } | null;
  items?: OrderItem[];
  tickets?: {
    id: string;
    ticketNo: string;
    subject: string;
    status: string;
    priority?: string;
    createdAt: string;
    assignee?: { id: string; email: string } | null;
  }[];
  afterSales?: {
    id: string;
    ticketId: string;
    type: string;
    status: string;
    reason?: string;
    externalRef?: string | null;
    createdAt: string;
    updatedAt?: string;
    assignee?: { id: string; email: string } | null;
  }[];
  _count?: { tickets: number; afterSales: number };
  pagination?: Page<Order>['pagination'];
}

export type AfterSaleType = 'RETURN' | 'REFUND' | 'EXCHANGE' | 'RESEND' | 'OTHER';
export type AfterSaleStatus =
  | 'PENDING_REVIEW'
  | 'PROCESSING'
  | 'WAITING_EXTERNAL'
  | 'COMPLETED'
  | 'REJECTED';

export interface AfterSaleEvent {
  id: string;
  actorId: string;
  actorType: string;
  actorRole: string | null;
  fromStatus: AfterSaleStatus | null;
  toStatus: AfterSaleStatus | null;
  note: string | null;
  isInternal: boolean;
  createdAt: string;
}

export interface AfterSale {
  id: string;
  tenantId: string;
  ticketId: string;
  orderId: string | null;
  type: AfterSaleType;
  status: AfterSaleStatus;
  reason: string;
  assigneeId: string | null;
  externalRef: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  order?: { id: string; orderNo: string; status: string } | null;
  ticket?: { id: string; ticketNo: string; subject: string } | null;
  assignee?: { id: string; email: string } | null;
  events?: AfterSaleEvent[];
}

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string | null;
  status: string;
  createdAt: string;
  _count: { orders: number; tickets: number; followUps: number };
}

export interface CustomerNote {
  id: string;
  customerId: string;
  authorId: string;
  content: string;
  createdAt: string;
}

export interface CustomerDetail {
  id: string;
  name: string;
  phone: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  stats: {
    orderCount: number;
    ticketCount: number;
    afterSaleCount: number;
    totalOrderAmount: string | number | null;
    lastOrderAt: string | null;
  };
  orders: Array<
    Pick<
      Order,
      | 'id'
      | 'orderNo'
      | 'status'
      | 'amount'
      | 'currency'
      | 'placedAt'
      | 'source'
      | 'logisticsSummary'
    > & { items: OrderItem[] }
  >;
  tickets: Array<{
    id: string;
    ticketNo: string;
    subject: string;
    status: string;
    priority: string;
    createdAt: string;
    resolvedAt: string | null;
    assignee: { id: string; email: string } | null;
    order: { id: string; orderNo: string } | null;
  }>;
  afterSales: Array<{
    id: string;
    ticketId: string;
    type: string;
    status: string;
    reason: string;
    externalRef: string | null;
    createdAt: string;
    updatedAt: string;
    order: { id: string; orderNo: string } | null;
    assignee: { id: string; email: string } | null;
    ticket: { id: string; ticketNo: string };
  }>;
  notes: CustomerNote[];
  followUps: FollowUpTask[];
}

export interface FollowUpTask {
  id: string;
  tenantId: string;
  customerId: string;
  ticketId: string | null;
  orderId: string | null;
  title: string;
  note: string | null;
  assigneeId: string;
  dueAt: string;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  result: string | null;
  completedAt: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  customer?: { id: string; name: string; phone: string | null };
  ticket?: { id: string; ticketNo: string; subject: string } | null;
  order?: { id: string; orderNo: string; status: string } | null;
  assignee?: { id: string; email: string; role?: string };
}

export interface ErpConnection {
  id: string;
  tenantId: string;
  name: string;
  provider: 'MOCK' | 'HTTP';
  baseUrl: string | null;
  config: Record<string, unknown> | null;
  enabled: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  createdAt: string;
  updatedAt: string;
  hasCredential: boolean;
}

export interface ErpSyncRun {
  id: string;
  tenantId: string;
  connectionId: string;
  trigger: string;
  status: 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED';
  fetchedCount: number;
  createdCount: number;
  updatedCount: number;
  failedCount: number;
  errorSummary: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export type ProductAvailability =
  | 'IN_STOCK'
  | 'SOLD_OUT'
  | 'PREORDER'
  | 'INQUIRY';

export interface StorefrontOnlineSalesState {
  enabled: boolean;
  checkoutAvailable: boolean;
  reason: string;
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
  onlineSalesEnabled: boolean;
  onlineSalesApprovalRef: string | null;
  onlineSalesMarket: string | null;
  learningMode?: boolean;
  shippingFee: string | number;
  freeShippingThreshold: string | number | null;
  shippingNotice: string;
  onlineSales: StorefrontOnlineSalesState;
  updatedAt: string;
}

export interface StorefrontCategory {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StorefrontProductRecord {
  id: string;
  tenantId: string;
  categoryId: string;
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
  onlineSaleEligible: boolean;
  stock: number;
  imageUrl: string | null;
  gallery: string[];
  tags: string[];
  isFeatured: boolean;
  isActive: boolean;
  sortOrder: number;
  category: { id: string; name: string; slug: string; icon: string | null };
  createdAt: string;
  updatedAt: string;
}

export interface StorefrontAnnouncement {
  id: string;
  title: string;
  content: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
