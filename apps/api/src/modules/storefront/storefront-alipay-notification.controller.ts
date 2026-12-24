import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { StorefrontCommerceService } from './storefront-commerce.service';

@Controller('storefront/payments/alipay')
@ApiExcludeController()
export class StorefrontAlipayNotificationController {
  constructor(
    private readonly commerceService: StorefrontCommerceService,
  ) {}

  @Post('notify')
  @HttpCode(200)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  async notify(@Body() params: Record<string, string>) {
    const accepted =
      await this.commerceService.processAlipayNotification(params);
    return accepted ? 'success' : 'failure';
  }
}
