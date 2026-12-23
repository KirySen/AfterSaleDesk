import { ErpProvider, OrderStatus } from '@prisma/client';
import {
  createMockErpOrders,
  fetchHttpErpOrders,
  mapErpOrderStatus,
  parseHttpErpOrder,
  parseHttpErpResponse,
} from './erp-connector';

describe('erp-connector', () => {
  it('maps common ERP statuses', () => {
    expect(mapErpOrderStatus('pending_payment')).toBe(
      OrderStatus.PENDING_PAYMENT,
    );
    expect(mapErpOrderStatus('in_transit')).toBe(OrderStatus.SHIPPED);
    expect(mapErpOrderStatus('delivered')).toBe(OrderStatus.FULFILLED);
    expect(() => mapErpOrderStatus('mystery')).toThrow('Unsupported');
  });

  it('parses and validates HTTP orders with numeric strings', () => {
    const parsed = parseHttpErpOrder({
      externalId: 'ext-1',
      orderNo: 'SO-1',
      amount: '128.50',
      status: 'shipped',
      customerPhone: '13800138000',
      placedAt: '2026-12-01T08:00:00.000Z',
      items: [
        { sku: 'A', title: '商品 A', quantity: '2', unitAmount: '64.25' },
      ],
    });
    expect(parsed).toMatchObject({
      externalId: 'ext-1',
      orderNo: 'SO-1',
      amount: 128.5,
      status: OrderStatus.SHIPPED,
      currency: 'CNY',
    });
    expect(parsed.placedAt.toISOString()).toBe('2026-12-01T08:00:00.000Z');
    expect(parsed.items).toEqual([
      { sku: 'A', title: '商品 A', quantity: 2, unitAmount: 64.25 },
    ]);
  });

  it('rejects malformed HTTP responses', () => {
    expect(() => parseHttpErpResponse({} as unknown)).toThrow(
      'orders',
    );
    expect(() =>
      parseHttpErpOrder({
        externalId: 'ext-1',
        orderNo: 'SO-1',
        amount: -1,
        status: 'paid',
      }),
    ).toThrow('amount');
    expect(() =>
      parseHttpErpOrder({
        externalId: 'ext-1',
        orderNo: 'SO-1',
        amount: 1,
        status: 'paid',
        items: [{ title: 'x', quantity: 0, unitAmount: 1 }],
      }),
    ).toThrow('quantity');
  });

  it('paginates HTTP orders with bearer credentials and updatedSince', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchMock = jest.fn(
      async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
        });
        const page = url.includes('cursor=next-1')
          ? {
              orders: [
                {
                  externalId: 'ext-2',
                  orderNo: 'SO-2',
                  amount: 20,
                  status: 'PAID',
                },
              ],
            }
          : {
              orders: [
                {
                  externalId: 'ext-1',
                  orderNo: 'SO-1',
                  amount: 10,
                  status: 'PAID',
                },
              ],
              nextCursor: 'next-1',
            };
        return {
          ok: true,
          status: 200,
          json: async () => page,
        } as Response;
      },
    );

    const result = await fetchHttpErpOrders(
      {
        provider: ErpProvider.HTTP,
        baseUrl: 'https://erp.example.test/api/',
        credential: 'erp-token',
        updatedSince: new Date('2026-12-01T00:00:00.000Z'),
      },
      fetchMock as unknown as typeof fetch,
    );

    expect(result.orders.map((order) => order.externalId)).toEqual([
      'ext-1',
      'ext-2',
    ]);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain('https://erp.example.test/api/orders');
    expect(calls[0].url).toContain(
      'updatedSince=2026-12-01T00%3A00%3A00.000Z',
    );
    expect(calls[1].url).toContain('cursor=next-1');
    expect(calls[0].headers.Authorization).toBe('Bearer erp-token');
  });

  it('returns deterministic sample orders for the mock ERP', () => {
    const first = createMockErpOrders({
      provider: ErpProvider.MOCK,
      config: { samplePrefix: 'T1' },
    });
    const second = createMockErpOrders({
      provider: ErpProvider.MOCK,
      config: { samplePrefix: 'T1' },
    });
    expect(first.map((order) => order.externalId)).toEqual([
      'T1-1001',
      'T1-1002',
      'T1-1003',
    ]);
    expect(second.map((order) => order.externalId)).toEqual(
      first.map((order) => order.externalId),
    );
  });
});
