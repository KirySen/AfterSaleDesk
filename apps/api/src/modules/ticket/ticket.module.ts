import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TicketController } from './ticket.controller';
import { TicketGateway } from './ticket.gateway';
import { TicketSlaQueueService } from './ticket-sla-queue.service';
import { TicketService } from './ticket.service';

@Module({
  imports: [AuthModule],
  controllers: [TicketController],
  providers: [TicketService, TicketGateway, TicketSlaQueueService],
  exports: [TicketService, TicketGateway, TicketSlaQueueService],
})
export class TicketModule {}
