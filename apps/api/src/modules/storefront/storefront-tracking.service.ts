import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderStatus, TenantStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthenticatedCustomer } from '../customer/customer.types';

const KUAIDI100_QUERY_URL = 'https://poll.kuaidi100.com/poll/query.do';
const CARRIER_CODES: Record<string, string> = {
  顺丰: 'shunfeng',
  顺丰速运: 'shunfeng',
  顺丰快递: 'shunfeng',
  中通: 'zhongtong',
  中通快递: 'zhongtong',
  圆通: 'yuantong',
  圆通速递: 'yuantong',
  圆通快递: 'yuantong',
  申通: 'shentong',
  申通快递: 'shentong',
  韵达: 'yunda',
  韵达快递: 'yunda',
  极兔: 'jitu',
  极兔速递: 'jitu',
  京东: 'jd',
  京东物流: 'jd',
  邮政: 'youzhengguonei',
  中国邮政: 'youzhengguonei',
  邮政快递包裹: 'youzhengguonei',
  ems: 'ems',
  德邦: 'debangwuliu',
  德邦快递: 'debangwuliu',
  百世: 'huitongkuaidi',
  百世快递: 'huitongkuaidi',
  跨越速运: 'kuayue',
};

interface Kuaidi100Event {
  context?: unknown;
  ftime?: unknown;
  time?: unknown;
  location?: unknown;
  status?: unknown;
}

interface Kuaidi100Response {
  result?: unknown;
  message?: unknown;
  state?: unknown;
  data?: Kuaidi100Event[];
}

export interface CustomerShippingTracking {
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

@Injectable()
export class StorefrontTrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async getOrderTracking(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    orderId: string,
  ): Promise<CustomerShippingTracking> {
    const ref = tenantRef.trim();
    const tenant = await this.prisma.tenant.findFirst({
      where: {
        status: TenantStatus.ACTIVE,
        OR: [{ id: ref }, { slug: ref }],
      },
      select: { id: true },
    });
    if (!tenant) throw new NotFoundException('Storefront not found');
    if (tenant.id !== customer.tenantId) {
      throw new ForbiddenException({
        code: 'STORE_ACCESS_DENIED',
        message: '当前登录账户不属于该品牌商城',
      });
    }

    const order = await this.prisma.withTenant(tenant.id, () =>
      this.prisma.order.findFirst({
        where: {
          id: orderId,
          tenantId: tenant.id,
          customerId: customer.id,
          source: 'STOREFRONT',
        },
        select: {
          status: true,
          shippingCarrier: true,
          shippingTrackingNo: true,
          shippingPhone: true,
        },
      }),
    );
    if (!order) throw new NotFoundException('Order not found');
    if (
      order.status !== OrderStatus.SHIPPED &&
      order.status !== OrderStatus.COMPLETED
    ) {
      throw new ConflictException({
        code: 'ORDER_NOT_SHIPPED',
        message: '订单发货后才能查询物流轨迹',
      });
    }
    if (!order.shippingCarrier || !order.shippingTrackingNo) {
      throw new ConflictException({
        code: 'SHIPPING_INFO_MISSING',
        message: '订单暂缺物流公司或物流单号',
      });
    }

    return this.queryKuaidi100({
      carrier: order.shippingCarrier,
      trackingNo: order.shippingTrackingNo,
      recipientPhone: order.shippingPhone,
    });
  }

  private async queryKuaidi100(input: {
    carrier: string;
    trackingNo: string;
    recipientPhone: string | null;
  }): Promise<CustomerShippingTracking> {
    const customer = (this.config.get<string>('KUAIDI100_CUSTOMER') ?? '').trim();
    const key = (this.config.get<string>('KUAIDI100_KEY') ?? '').trim();
    if (!customer || !key) {
      throw new ServiceUnavailableException({
        code: 'LOGISTICS_NOT_CONFIGURED',
        message: '物流轨迹服务尚未配置',
      });
    }

    const carrierName = input.carrier.trim();
    const normalizedCarrier = carrierName.toLowerCase().replace(/\s+/g, '');
    const carrierCode =
      CARRIER_CODES[normalizedCarrier] ??
      (/^[a-z][a-z0-9]*$/.test(normalizedCarrier)
        ? normalizedCarrier
        : undefined);
    if (!carrierCode) {
      throw new BadRequestException({
        code: 'LOGISTICS_CARRIER_UNSUPPORTED',
        message: '暂不支持查询该物流公司，请联系商家核对物流公司名称',
      });
    }

    const param: Record<string, string> = {
      com: carrierCode,
      num: input.trackingNo,
      resultv2: '1',
      show: '0',
      order: 'desc',
      lang: 'zh',
    };
    if (carrierCode === 'shunfeng' || carrierCode === 'zhongtong') {
      const phoneSuffix = input.recipientPhone?.replace(/\D/g, '').slice(-4);
      if (phoneSuffix) param.phone = phoneSuffix;
    }
    const paramJson = JSON.stringify(param);
    const sign = createHash('md5')
      .update(`${paramJson}${key}${customer}`)
      .digest('hex')
      .toUpperCase();
    const body = new URLSearchParams({
      customer,
      sign,
      param: paramJson,
    });

    let response: Response;
    try {
      response = await fetch(KUAIDI100_QUERY_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new BadGatewayException({
        code: 'LOGISTICS_QUERY_FAILED',
        message: '物流轨迹查询失败，请稍后重试',
      });
    }
    if (!response.ok) {
      throw new BadGatewayException({
        code: 'LOGISTICS_QUERY_FAILED',
        message: '物流轨迹查询失败，请稍后重试',
      });
    }

    let result: Kuaidi100Response;
    try {
      result = (await response.json()) as Kuaidi100Response;
    } catch {
      throw new BadGatewayException({
        code: 'LOGISTICS_QUERY_FAILED',
        message: '物流轨迹查询失败，请稍后重试',
      });
    }
    if (result.result !== true) {
      throw new BadGatewayException({
        code: 'LOGISTICS_QUERY_FAILED',
        message: '暂时无法获取物流轨迹，请稍后重试',
      });
    }

    const events = Array.isArray(result.data)
      ? result.data.flatMap((event) => {
          const context =
            typeof event.context === 'string' ? event.context.trim() : '';
          const time =
            typeof event.ftime === 'string' && event.ftime.trim()
              ? event.ftime.trim()
              : typeof event.time === 'string'
                ? event.time.trim()
                : '';
          if (!context) return [];
          return [
            {
              time,
              context,
              location:
                typeof event.location === 'string' && event.location.trim()
                  ? event.location.trim()
                  : null,
              status:
                typeof event.status === 'string' && event.status.trim()
                  ? event.status.trim()
                  : null,
            },
          ];
        })
      : [];

    return {
      carrier: carrierName,
      trackingNo: input.trackingNo,
      state:
        typeof result.state === 'string' || typeof result.state === 'number'
          ? String(result.state)
          : null,
      events,
    };
  }
}
