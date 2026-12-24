import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from './common/database/prisma.module';
import { MailModule } from './common/mail/mail.module';
import { TenantContextInterceptor } from './common/interceptors/tenant-context.interceptor';
import { AuthModule } from './modules/auth/auth.module';
import { HealthController } from './modules/health/health.controller';
import { TicketModule } from './modules/ticket/ticket.module';
import { CustomerModule } from './modules/customer/customer.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { AuditModule } from './modules/audit/audit.module';
import { AttachmentModule } from './modules/attachment/attachment.module';
import { UserModule } from './modules/user/user.module';
import { AiModule } from './modules/ai/ai.module';
import { OrderModule } from './modules/order/order.module';
import { ErpModule } from './modules/erp/erp.module';
import { AfterSaleModule } from './modules/after-sale/after-sale.module';
import { FollowUpModule } from './modules/follow-up/follow-up.module';
import { StorefrontModule } from './modules/storefront/storefront.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    MailModule,
    AuthModule,
    TicketModule,
    CustomerModule,
    DashboardModule,
    AuditModule,
    AttachmentModule,
    UserModule,
    AiModule,
    OrderModule,
    ErpModule,
    AfterSaleModule,
    FollowUpModule,
    StorefrontModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantContextInterceptor,
    },
  ],
})
export class AppModule {}
