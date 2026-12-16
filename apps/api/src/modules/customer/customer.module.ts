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

@Module({
  imports: [AuthModule, AttachmentModule, TicketModule],
  controllers: [
    CustomerAuthController,
    CustomerTicketController,
    CustomerAttachmentController,
  ],
  providers: [
    CustomerAuthService,
    CustomerTicketService,
    CustomerAuthGuard,
  ],
})
export class CustomerModule {}
