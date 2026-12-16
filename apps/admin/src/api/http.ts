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
  order: {
    id: string;
    orderNo: string;
    amount: string | number;
    status: string;
  } | null;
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
