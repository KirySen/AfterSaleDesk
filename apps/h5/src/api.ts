const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const TOKEN_KEY = 'aftersale.customer.access-token';

export interface CustomerProfile {
  id: string;
  tenantId: string;
  name: string;
  phone: string;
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
  createdAt: string;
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
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => undefined);
    const message = Array.isArray(body?.message)
      ? body.message.join(', ')
      : body?.message;
    if (response.status === 401) setToken(null);
    throw new Error(message || `请求失败 (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const customerApi = {
  async login(input: { tenantId: string; phone: string; password: string }) {
    return request<{
      accessToken: string;
      customer: CustomerProfile;
    }>('/customer/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  profile() {
    return request<CustomerProfile>('/customer/auth/me');
  },

  tickets(page = 1) {
    return request<Page<CustomerTicket>>(`/customer/tickets?page=${page}`);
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
    const headers = new Headers();
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(
      `${API_BASE}/customer/tickets/${encodeURIComponent(ticketId)}/attachments`,
      { method: 'POST', headers, body: formData },
    );
    if (!response.ok) {
      const body = await response.json().catch(() => undefined);
      throw new Error(body?.message || `上传失败 (${response.status})`);
    }
    return response.json() as Promise<TicketAttachment>;
  },

  async attachmentUrl(ticketId: string, attachmentId: string) {
    const headers = new Headers();
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(
      `${API_BASE}/customer/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
      { headers },
    );
    if (!response.ok) throw new Error(`图片读取失败 (${response.status})`);
    return URL.createObjectURL(await response.blob());
  },
};

export const ticketStatusLabels: Record<CustomerTicket['status'], string> = {
  OPEN: '待分配',
  ASSIGNED: '已分配',
  IN_PROGRESS: '处理中',
  WAITING_CUSTOMER: '待补充',
  RESOLVED: '已解决',
  CLOSED: '已关闭',
};
