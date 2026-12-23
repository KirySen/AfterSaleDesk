import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AfterSaleController } from './after-sale.controller';
import { AfterSaleService } from './after-sale.service';

@Module({
  imports: [AuthModule],
  controllers: [AfterSaleController],
  providers: [AfterSaleService],
  exports: [AfterSaleService],
})
export class AfterSaleModule {}
