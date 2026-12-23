import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CustomerAuthGuard } from '../customer/guards/customer-auth.guard';
import { CustomerOrderController } from './customer-order.controller';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';
import { OrderSyncService } from './order-sync.service';

@Module({
  imports: [AuthModule],
  controllers: [OrderController, CustomerOrderController],
  providers: [OrderService, OrderSyncService, CustomerAuthGuard],
  exports: [OrderService, OrderSyncService],
})
export class OrderModule {}
