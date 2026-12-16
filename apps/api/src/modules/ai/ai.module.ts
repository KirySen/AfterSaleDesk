import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CustomerAuthGuard } from '../customer/guards/customer-auth.guard';
import { TicketModule } from '../ticket/ticket.module';
import { AiProviderService } from './ai-provider.service';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { CustomerAiController } from './customer-ai.controller';
import { KnowledgeController } from './knowledge.controller';

@Module({
  imports: [AuthModule, TicketModule],
  controllers: [AiController, CustomerAiController, KnowledgeController],
  providers: [AiProviderService, AiService, CustomerAuthGuard],
})
export class AiModule {}
