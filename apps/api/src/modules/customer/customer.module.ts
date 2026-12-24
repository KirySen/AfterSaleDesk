import { Module } from '@nestjs/common';
import { AttachmentModule } from '../attachment/attachment.module';
import { AuthModule } from '../auth/auth.module';
import { TicketModule } from '../ticket/ticket.module';
import { CustomerAttachmentController } from '../attachment/customer-attachment.controller';
import { MailModule } from '../../common/mail/mail.module';
import { CustomerAuthController } from './customer-auth.controller';
import { StorefrontCustomerAuthController } from './storefront-customer-auth.controller';
import { CustomerAuthService } from './customer-auth.service';
import { CustomerTicketController } from './customer-ticket.controller';
import { CustomerTicketService } from './customer-ticket.service';
import { CustomerAuthGuard } from './guards/customer-auth.guard';
import { CustomerCrmController } from './customer-crm.controller';
import { CustomerCrmService } from './customer-crm.service';
import { EmailVerificationRateLimitService } from './email-verification-rate-limit.service';

@Module({
  imports: [AuthModule, AttachmentModule, TicketModule, MailModule],
  controllers: [
    CustomerAuthController,
    StorefrontCustomerAuthController,
    CustomerTicketController,
    CustomerAttachmentController,
    CustomerCrmController,
  ],
  providers: [
    CustomerAuthService,
    EmailVerificationRateLimitService,
    CustomerTicketService,
    CustomerAuthGuard,
    CustomerCrmService,
  ],
})
export class CustomerModule {}
