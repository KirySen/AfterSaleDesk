import { ConfigService } from '@nestjs/config';
import { OrderStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { StorefrontTrackingService } from './storefront-tracking.service';

const customer: AuthenticatedCustomer = {
  id: 'customer-1',
  tenantId: 'tenant-1',
  name: 'Member',
  phone: '+8613800001234',
};

function setup(options?: {
  config?: Record<string, string>;
  tenantId?: string | null;
  order?: Record<string, unknown> | null;
}) {
  const orderFindFirst = jest.fn().mockResolvedValue(
    options?.order === undefined
      ? {
          status: OrderStatus.SHIPPED,
          shippingCarrier: '顺丰速运',
          shippingTrackingNo: 'SF123456',
          shippingPhone: '+8613800001234',
        }
      : options.order,
  );
  const prisma = {
    tenant: {
      findFirst: jest.fn().mockResolvedValue(
        options?.tenantId === null
          ? null
          : { id: options?.tenantId ?? 'tenant-1' },
      ),
    },
    withTenant: jest.fn(
      (_tenantId: string, callback: () => Promise<unknown>) => callback(),
    ),
    order: { findFirst: orderFindFirst },
  };
  const values = options?.config ?? {
    KUAIDI100_CUSTOMER: 'customer-key',
    KUAIDI100_KEY: 'secret-key',
  };
  const config = {
    get: (name: string) => values[name],
  };
  return {
    service: new StorefrontTrackingService(
      prisma as unknown as PrismaService,
      config as unknown as ConfigService,
    ),
    prisma,
    orderFindFirst,
  };
}

describe('StorefrontTrackingService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('requires Kuaidi100 credentials without making a provider request', async () => {
    const { service } = setup({ config: {} });
    const fetch = jest.spyOn(global, 'fetch');

    await expect(
      service.getOrderTracking('demo-store', customer, 'order-1'),
    ).rejects.toMatchObject({
      response: { code: 'LOGISTICS_NOT_CONFIGURED' },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('queries Kuaidi100 with a signed request and returns normalized events', async () => {
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          result: true,
          state: '0',
          data: [
            {
              ftime: '2026-12-24 10:00:00',
              context: '快件已到达派送网点',
              location: '上海市',
              status: '在途',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const { service } = setup();

    const result = await service.getOrderTracking(
      'demo-store',
      customer,
      'order-1',
    );

    expect(result).toEqual({
      carrier: '顺丰速运',
      trackingNo: 'SF123456',
      state: '0',
      events: [
        {
          time: '2026-12-24 10:00:00',
          context: '快件已到达派送网点',
          location: '上海市',
          status: '在途',
        },
      ],
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://poll.kuaidi100.com/poll/query.do');
    const form = new URLSearchParams(String(init?.body));
    const param = form.get('param')!;
    expect(JSON.parse(param)).toMatchObject({
      com: 'shunfeng',
      num: 'SF123456',
      phone: '1234',
      resultv2: '1',
      order: 'desc',
    });
    expect(form.get('sign')).toBe(
      createHash('md5')
        .update(`${param}secret-keycustomer-key`)
        .digest('hex')
        .toUpperCase(),
    );
  });

  it('does not allow a customer to query another tenant order', async () => {
    const { service, orderFindFirst } = setup({ tenantId: 'another-tenant' });

    await expect(
      service.getOrderTracking('demo-store', customer, 'order-1'),
    ).rejects.toMatchObject({
      response: { code: 'STORE_ACCESS_DENIED' },
    });
    expect(orderFindFirst).not.toHaveBeenCalled();
  });

  it('only queries shipped or completed orders', async () => {
    const { service } = setup({
      order: {
        status: OrderStatus.PAID,
        shippingCarrier: '顺丰速运',
        shippingTrackingNo: 'SF123456',
        shippingPhone: null,
      },
    });

    await expect(
      service.getOrderTracking('demo-store', customer, 'order-1'),
    ).rejects.toMatchObject({
      response: { code: 'ORDER_NOT_SHIPPED' },
    });
  });

  it('rejects provider failure without exposing provider response details', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          result: false,
          message: 'private provider diagnostic',
        }),
        { status: 200 },
      ),
    );
    const { service } = setup();

    await expect(
      service.getOrderTracking('demo-store', customer, 'order-1'),
    ).rejects.toMatchObject({
      response: {
        code: 'LOGISTICS_QUERY_FAILED',
        message: '暂时无法获取物流轨迹，请稍后重试',
      },
    });
  });
});
