import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlipaySdk } from 'alipay-sdk';
import { randomBytes } from 'node:crypto';

export type PaymentOutcome = 'SUCCESS' | 'FAIL';

export interface PaymentCreateInput {
  tenantId: string;
  orderId: string;
  orderNo: string;
  paymentId: string;
  customerId: string;
  amount: string;
  currency: string;
}

export interface PaymentConfirmInput {
  providerPaymentId: string | null;
  outcome: PaymentOutcome;
}

export interface PaymentRefundInput {
  providerPaymentId: string | null;
  orderNo: string;
  amount: string;
  currency: string;
}

export interface PaymentConfirmResult {
  status: 'PAID' | 'FAILED';
  failureReason?: string;
}

export interface PaymentRefundResult {
  status: 'REFUNDED';
  refundedAt: Date;
}

export interface AlipayNotification {
  orderNo: string;
  tradeNo: string;
  amount: string;
  tradeStatus: string;
}

export interface PaymentGateway {
  readonly driver: string;
  createPayment(
    input: PaymentCreateInput,
  ): Promise<{ providerPaymentId: string; checkoutUrl?: string }>;
  confirmPayment(input: PaymentConfirmInput): Promise<PaymentConfirmResult>;
  refundPayment(input: PaymentRefundInput): Promise<PaymentRefundResult>;
  parseNotification?(params: Record<string, string>): AlipayNotification | null;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

@Injectable()
export class MockPaymentGateway implements PaymentGateway {
  readonly driver = 'mock';

  constructor(config: ConfigService) {
    const configured = (config.get<string>('PAYMENT_DRIVER') ?? 'mock')
      .trim()
      .toLowerCase();
    if (configured !== '' && configured !== 'mock') {
      throw new Error(
        `Unsupported PAYMENT_DRIVER "${configured}"; select "mock" or configure the Alipay adapter`,
      );
    }
  }

  async createPayment(
    input: PaymentCreateInput,
  ): Promise<{ providerPaymentId: string }> {
    return {
      providerPaymentId: `mock_${input.orderId}_${randomBytes(6).toString('hex')}`,
    };
  }

  async confirmPayment(
    input: PaymentConfirmInput,
  ): Promise<PaymentConfirmResult> {
    if (input.outcome === 'SUCCESS') return { status: 'PAID' };
    return { status: 'FAILED', failureReason: '模拟支付被拒绝' };
  }

  async refundPayment(
    _input: PaymentRefundInput,
  ): Promise<PaymentRefundResult> {
    return { status: 'REFUNDED', refundedAt: new Date() };
  }
}

@Injectable()
export class AlipayPaymentGateway implements PaymentGateway {
  readonly driver = 'alipay';
  private readonly sdk: AlipaySdk;
  private readonly notifyUrl: string;
  private readonly returnUrl: string;

  constructor(config: ConfigService) {
    const required = (name: string) => {
      const value = config.get<string>(name)?.trim();
      if (!value) throw new Error(`${name} is required when PAYMENT_DRIVER=alipay`);
      return value;
    };
    const privateKey = required('ALIPAY_PRIVATE_KEY').replace(/\\n/g, '\n');
    const publicKey = required('ALIPAY_PUBLIC_KEY').replace(/\\n/g, '\n');
    this.notifyUrl = this.requirePublicUrl(required('ALIPAY_NOTIFY_URL'));
    this.returnUrl = this.requirePublicUrl(required('ALIPAY_RETURN_URL'));
    this.sdk = new AlipaySdk({
      appId: required('ALIPAY_APP_ID'),
      privateKey,
      alipayPublicKey: publicKey,
      signType: 'RSA2',
      keyType: config.get<'PKCS1' | 'PKCS8'>('ALIPAY_KEY_TYPE') ?? 'PKCS8',
      gateway:
        config.get<string>('ALIPAY_GATEWAY')?.trim() ||
        'https://openapi.alipay.com/gateway.do',
    });
  }

  async createPayment(
    input: PaymentCreateInput,
  ): Promise<{ providerPaymentId: string; checkoutUrl: string }> {
    if (input.currency !== 'CNY') {
      throw new Error('支付宝手机网站支付仅允许人民币订单');
    }
    const returnUrl = new URL(this.returnUrl);
    returnUrl.searchParams.set('tenant', input.tenantId);
    returnUrl.searchParams.set('orderId', input.orderId);
    returnUrl.searchParams.set('paymentReturn', '1');
    const alipayTradeNo = `${input.orderNo}-${input.paymentId}`;
    const checkoutUrl = this.sdk.pageExecute('alipay.trade.wap.pay', 'GET', {
      returnUrl: returnUrl.toString(),
      notifyUrl: this.notifyUrl,
      bizContent: {
        out_trade_no: alipayTradeNo,
        product_code: 'QUICK_WAP_WAY',
        subject: `商城订单 ${input.orderNo}`,
        total_amount: input.amount,
      },
    });
    return { providerPaymentId: alipayTradeNo, checkoutUrl };
  }

  async confirmPayment(
    _input: PaymentConfirmInput,
  ): Promise<PaymentConfirmResult> {
    throw new Error('真实支付宝付款必须通过已验签的异步通知确认');
  }

  async refundPayment(
    input: PaymentRefundInput,
  ): Promise<PaymentRefundResult> {
    if (input.currency !== 'CNY') throw new Error('支付宝退款仅支持人民币订单');
    const result = await this.sdk.curl<{
      code: string;
      refund_fee?: string;
    }>('POST', '/v3/alipay/trade/refund', {
      body: {
        out_trade_no: input.providerPaymentId ?? input.orderNo,
        refund_amount: input.amount,
        out_request_no: `RF${input.providerPaymentId ?? input.orderNo}`,
      },
    });
    if (result.data.code !== '10000') {
      throw new Error('支付宝未确认退款，请在支付宝商家平台核实后重试');
    }
    return { status: 'REFUNDED', refundedAt: new Date() };
  }

  parseNotification(params: Record<string, string>): AlipayNotification | null {
    if (
      !params ||
      typeof params !== 'object' ||
      Array.isArray(params) ||
      params.app_id !== this.sdk.config.appId ||
      !this.sdk.checkNotifySignV2(params)
    ) {
      return null;
    }
    const { out_trade_no, trade_no, total_amount, trade_status } = params;
    if (!out_trade_no || !trade_no || !total_amount || !trade_status) {
      return null;
    }
    return {
      orderNo: out_trade_no,
      tradeNo: trade_no,
      amount: total_amount,
      tradeStatus: trade_status,
    };
  }

  private requirePublicUrl(value: string) {
    const url = new URL(value);
    if (url.protocol !== 'https:') {
      throw new Error('支付宝异步通知和同步返回地址必须使用 HTTPS');
    }
    return url.toString();
  }
}
