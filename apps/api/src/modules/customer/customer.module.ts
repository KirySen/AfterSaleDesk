import { Module } from '@nestjs/common';
import { AttachmentModule } from '../attachment/attachment.module';
import { AuthModule } from '../auth/auth.module';
import { TicketModule } from '../ticket/ticket.module';
import { CustomerAttachmentController } from '../attachment/customer-attachment.controller';
import { CustomerAuthController } from './customer-auth.controller';
import { CustomerAuthService } from './customer-auth.service';
import { CustomerTicketController } from './customer-ticket.controller';
import { CustomerTicketService } from './customer-ticket.service';
import { CustomerAuthGuard } from './guards/customer-auth.guard';
import { CustomerCrmController } from './customer-crm.controller';
import { CustomerCrmService } from './customer-crm.service';

@Module({
  imports: [AuthModule, AttachmentModule, TicketModule],
  controllers: [
    CustomerAuthController,
    CustomerTicketController,
    CustomerAttachmentController,
    CustomerCrmController,
  ],
  providers: [
    CustomerAuthService,
    CustomerTicketService,
    CustomerAuthGuard,
    CustomerCrmService,
  ],
})
export class CustomerModule {}
