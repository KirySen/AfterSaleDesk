import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorefrontAdminController } from './storefront-admin.controller';
import { StorefrontController } from './storefront.controller';
import { StorefrontService } from './storefront.service';

@Module({
  imports: [AuthModule],
  controllers: [StorefrontController, StorefrontAdminController],
  providers: [StorefrontService],
})
export class StorefrontModule {}
