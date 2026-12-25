import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { CustomerAuthGuard } from '../customer/guards/customer-auth.guard';
import {
  AlipayPaymentGateway,
  MockPaymentGateway,
} from './domain/payment-gateway';
import { PAYMENT_GATEWAY } from './domain/payment-gateway';
import { StorefrontAlipayNotificationController } from './storefront-alipay-notification.controller';
import { StorefrontAdminOrderController } from './storefront-admin-order.controller';
import { StorefrontAdminController } from './storefront-admin.controller';
import { StorefrontCommerceController } from './storefront-commerce.controller';
import { StorefrontCommerceService } from './storefront-commerce.service';
import { StorefrontController } from './storefront.controller';
import { StorefrontMediaController } from './storefront-media.controller';
import { StorefrontService } from './storefront.service';
import { StorefrontTrackingService } from './storefront-tracking.service';

@Module({
  imports: [AuthModule],
  controllers: [
    StorefrontController,
    StorefrontAdminController,
    StorefrontAdminOrderController,
    StorefrontCommerceController,
    StorefrontAlipayNotificationController,
    StorefrontMediaController,
  ],
  providers: [
    StorefrontService,
    StorefrontCommerceService,
    StorefrontTrackingService,
    CustomerAuthGuard,
    {
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const driver = (config.get<string>('PAYMENT_DRIVER') ?? 'mock')
          .trim()
          .toLowerCase();
        if (driver === 'mock') return new MockPaymentGateway(config);
        if (driver === 'alipay') return new AlipayPaymentGateway(config);
        throw new Error(`Unsupported PAYMENT_DRIVER "${driver}"`);
      },
    },
  ],
})
export class StorefrontModule {}
