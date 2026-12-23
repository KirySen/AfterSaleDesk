import { ErpProvider, OrderStatus } from '@prisma/client';

export interface NormalizedErpOrderItem {
  sku?: string | null;
  title: string;
  quantity: number;
  unitAmount: number;
}

export interface NormalizedErpOrder {
  externalId: string;
  orderNo: string;
  amount: number;
  currency: string;
  status: OrderStatus;
  customerName?: string | null;
  customerPhone?: string | null;
  logisticsSummary?: string | null;
  placedAt: Date;
  items: NormalizedErpOrderItem[];
}

export interface ErpConnectionContext {
  provider: ErpProvider;
  baseUrl?: string | null;
  credential?: string | null;
  config?: Record<string, unknown> | null;
  updatedSince?: Date | null;
}

export interface ErpFetchResult {
  orders: NormalizedErpOrder[];
}

const STATUS_MAP: Readonly<Record<string, OrderStatus>> = {
  PENDING: OrderStatus.PENDING_PAYMENT,
  PENDING_PAYMENT: OrderStatus.PENDING_PAYMENT,
  UNPAID: OrderStatus.PENDING_PAYMENT,
  PAID: OrderStatus.PAID,
  SHIPPED: OrderStatus.SHIPPED,
  IN_TRANSIT: OrderStatus.SHIPPED,
  FULFILLED: OrderStatus.FULFILLED,
  DELIVERED: OrderStatus.FULFILLED,
  COMPLETED: OrderStatus.COMPLETED,
  CANCELLED: OrderStatus.CANCELLED,
  CANCELED: OrderStatus.CANCELLED,
  REFUNDED: OrderStatus.REFUNDED,
};

export function mapErpOrderStatus(raw: unknown): OrderStatus {
  if (typeof raw !== 'string') {
    throw new Error('ERP order status must be a string');
  }
  const mapped = STATUS_MAP[raw.trim().toUpperCase()];
  if (!mapped) {
    throw new Error(`Unsupported ERP order status: ${raw}`);
  }
  return mapped;
}

function optionalString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new Error('Expected a string value from ERP');
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function requiredString(value: unknown, field: string): string {
  const result = optionalString(value);
  if (!result) throw new Error(`ERP order field "${field}" is required`);
  return result;
}

function nonNegativeNumber(value: unknown, field: string): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`ERP order field "${field}" must be a non-negative number`);
  }
  return parsed;
}

function parsePlacedAt(value: unknown): Date {
  if (value === undefined || value === null || value === '') {
    return new Date();
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error('ERP order placedAt must be an ISO date string');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error('ERP order placedAt is not a valid date');
  }
  return date;
}

export function parseHttpErpOrder(raw: unknown): NormalizedErpOrder {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('ERP order must be an object');
  }
  const record = raw as Record<string, unknown>;
  const rawItems = record.items;
  if (rawItems !== undefined && !Array.isArray(rawItems)) {
    throw new Error('ERP order items must be an array');
  }
  const items: NormalizedErpOrderItem[] = (rawItems ?? []).map((item) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error('ERP order item must be an object');
    }
    const entry = item as Record<string, unknown>;
    const quantity =
      entry.quantity === undefined ? 1 : Number(entry.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
      throw new Error('ERP order item quantity must be a positive integer');
    }
    return {
      sku: optionalString(entry.sku),
      title: requiredString(entry.title, 'items.title'),
      quantity,
      unitAmount: nonNegativeNumber(
        entry.unitAmount ?? 0,
        'items.unitAmount',
      ),
    };
  });
  return {
    externalId: requiredString(record.externalId, 'externalId'),
    orderNo: requiredString(record.orderNo, 'orderNo'),
    amount: nonNegativeNumber(record.amount, 'amount'),
    currency: optionalString(record.currency) ?? 'CNY',
    status: mapErpOrderStatus(record.status),
    customerName: optionalString(record.customerName),
    customerPhone: optionalString(record.customerPhone),
    logisticsSummary: optionalString(record.logisticsSummary),
    placedAt: parsePlacedAt(record.placedAt),
    items,
  };
}

export function parseHttpErpResponse(payload: unknown): {
  orders: NormalizedErpOrder[];
  nextCursor: string | null;
} {
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('ERP response must be a JSON object');
  }
  const record = payload as Record<string, unknown>;
  if (!Array.isArray(record.orders)) {
    throw new Error('ERP response must contain an "orders" array');
  }
  const nextCursor =
    typeof record.nextCursor === 'string' && record.nextCursor.length > 0
      ? record.nextCursor
      : null;
  return {
    orders: record.orders.map(parseHttpErpOrder),
    nextCursor,
  };
}

type FetchLike = typeof fetch;

/**
 * Generic HTTP ERP contract:
 * GET {baseUrl}/orders?updatedSince=...&cursor=...
 * Authorization: Bearer {apiKey}
 * Response: { orders: [...], nextCursor?: string | null }
 */
export async function fetchHttpErpOrders(
  context: ErpConnectionContext,
  fetchImpl: FetchLike = fetch,
): Promise<ErpFetchResult> {
  const baseUrl = context.baseUrl?.trim();
  if (!baseUrl) {
    throw new Error('HTTP ERP connection requires a baseUrl');
  }
  const orders: NormalizedErpOrder[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | null = null;

  for (let page = 0; page < 50; page += 1) {
    const url = new URL(`${baseUrl.replace(/\/+$/, '')}/orders`);
    if (context.updatedSince) {
      url.searchParams.set('updatedSince', context.updatedSince.toISOString());
    }
    if (cursor) url.searchParams.set('cursor', cursor);

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (context.credential) {
      headers.Authorization = `Bearer ${context.credential}`;
    }
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`ERP request failed with status ${response.status}`);
    }
    const parsed = parseHttpErpResponse(await response.json());
    orders.push(...parsed.orders);
    if (!parsed.nextCursor || seenCursors.has(parsed.nextCursor)) {
      return { orders };
    }
    seenCursors.add(parsed.nextCursor);
    cursor = parsed.nextCursor;
  }
  throw new Error('ERP pagination exceeded the 50 page limit');
}

export function createMockErpOrders(
  context: ErpConnectionContext,
): NormalizedErpOrder[] {
  const config = context.config ?? {};
  const prefix =
    typeof config.samplePrefix === 'string' && config.samplePrefix.trim()
      ? config.samplePrefix.trim()
      : 'DEMO';
  const customerPhone =
    typeof config.customerPhone === 'string' && config.customerPhone.trim()
      ? config.customerPhone.trim()
      : '+15555550100';
  const customerName =
    typeof config.customerName === 'string' && config.customerName.trim()
      ? config.customerName.trim()
      : '演示消费者';
  const now = Date.now();
  const daysAgo = (days: number) => new Date(now - days * 86_400_000);

  return [
    {
      externalId: `${prefix}-1001`,
      orderNo: `ERP-${prefix}-1001`,
      amount: 199,
      currency: 'CNY',
      status: OrderStatus.PAID,
      customerName,
      customerPhone,
      logisticsSummary: '待发货',
      placedAt: daysAgo(2),
      items: [
        {
          sku: 'SKU-001',
          title: '降噪蓝牙耳机',
          quantity: 1,
          unitAmount: 199,
        },
      ],
    },
    {
      externalId: `${prefix}-1002`,
      orderNo: `ERP-${prefix}-1002`,
      amount: 269.8,
      currency: 'CNY',
      status: OrderStatus.SHIPPED,
      customerName,
      customerPhone,
      logisticsSummary: '顺丰速运 SF100200300',
      placedAt: daysAgo(5),
      items: [
        {
          sku: 'SKU-014',
          title: '便携充电宝 20000mAh',
          quantity: 1,
          unitAmount: 179,
        },
        {
          sku: 'SKU-022',
          title: 'USB-C 快充线',
          quantity: 2,
          unitAmount: 45.4,
        },
      ],
    },
    {
      externalId: `${prefix}-1003`,
      orderNo: `ERP-${prefix}-1003`,
      amount: 59,
      currency: 'CNY',
      status: OrderStatus.COMPLETED,
      customerName: '其他订单客户',
      customerPhone: '+15555550199',
      logisticsSummary: '已签收',
      placedAt: daysAgo(9),
      items: [
        {
          sku: 'SKU-031',
          title: '硅胶保护壳',
          quantity: 1,
          unitAmount: 59,
        },
      ],
    },
  ];
}

export async function fetchErpOrders(
  context: ErpConnectionContext,
  fetchImpl: FetchLike = fetch,
): Promise<ErpFetchResult> {
  if (context.provider === ErpProvider.MOCK) {
    return { orders: createMockErpOrders(context) };
  }
  return fetchHttpErpOrders(context, fetchImpl);
}
