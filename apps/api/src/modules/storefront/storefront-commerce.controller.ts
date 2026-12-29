import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentCustomer } from '../customer/decorators/current-customer.decorator';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { CustomerAuthGuard } from '../customer/guards/customer-auth.guard';
import {
  AddCartItemDto,
  ConfirmPaymentDto,
  CreateStorefrontOrderDto,
  FavoriteProductDto,
  UpdateCartItemDto,
} from './dto/commerce.dto';
import { StorefrontCommerceService } from './storefront-commerce.service';
import { StorefrontService } from './storefront.service';
import { StorefrontTrackingService } from './storefront-tracking.service';

@Controller('storefront/:tenantRef/customer')
@ApiTags('Storefront Commerce')
@ApiBearerAuth()
@UseGuards(CustomerAuthGuard)
export class StorefrontCommerceController {
  constructor(
    private readonly commerceService: StorefrontCommerceService,
    private readonly trackingService: StorefrontTrackingService,
    private readonly storefrontService: StorefrontService,
  ) {}


  @Get('favorites')
  @ApiOperation({ summary: '读取当前消费者账号的收藏商品' })
  @ApiOkResponse({ description: '返回当前账号收藏的已上架商品' })
  listFavorites(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
  ) {
    return this.storefrontService.listCustomerFavorites(tenantRef, customer);
  }

  @Post('favorites')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '将商品加入当前消费者账号收藏' })
  @ApiOkResponse({ description: '返回收藏结果' })
  addFavorite(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: FavoriteProductDto,
  ) {
    return this.storefrontService.addCustomerFavorite(
      tenantRef,
      customer,
      input.slug,
    );
  }

  @Delete('favorites/:slug')
  @ApiOperation({ summary: '从当前消费者账号收藏中移除商品' })
  @ApiOkResponse({ description: '返回取消收藏结果' })
  removeFavorite(
    @Param('tenantRef') tenantRef: string,
    @Param('slug') slug: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
  ) {
    return this.storefrontService.removeCustomerFavorite(
      tenantRef,
      customer,
      slug,
    );
  }

  @Get('cart')
  @ApiOperation({ summary: '读取当前消费者在该品牌商城的购物车' })
  @ApiOkResponse({ description: '返回商品项、商品小计、运费与应付总额' })
  getCart(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
  ) {
    return this.commerceService.getCart(tenantRef, customer);
  }

  @Post('cart/items')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '加入购物车；同商品累加数量' })
  @ApiOkResponse({ description: '返回更新后的购物车' })
  addCartItem(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: AddCartItemDto,
  ) {
    return this.commerceService.addCartItem(tenantRef, customer, input);
  }

  @Patch('cart/items/:productId')
  @ApiOperation({ summary: '修改购物车商品数量' })
  @ApiOkResponse({ description: '返回更新后的购物车' })
  updateCartItem(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('productId') productId: string,
    @Body() input: UpdateCartItemDto,
  ) {
    return this.commerceService.updateCartItem(
      tenantRef,
      customer,
      productId,
      input,
    );
  }

  @Delete('cart/items/:productId')
  @ApiOperation({ summary: '移除购物车商品' })
  @ApiOkResponse({ description: '返回更新后的购物车' })
  removeCartItem(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('productId') productId: string,
  ) {
    return this.commerceService.removeCartItem(
      tenantRef,
      customer,
      productId,
    );
  }

  @Delete('cart')
  @ApiOperation({ summary: '清空购物车' })
  @ApiOkResponse({ description: '返回空购物车' })
  clearCart(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
  ) {
    return this.commerceService.clearCart(tenantRef, customer);
  }

  @Post('orders')
  @ApiOperation({
    summary: '使用购物车和收货地址创建待付款订单，并原子预占库存 15 分钟',
  })
  @ApiCreatedResponse({ description: '返回待付款订单；库存不足时整单失败' })
  createOrder(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: CreateStorefrontOrderDto,
  ) {
    return this.commerceService.createOrder(tenantRef, customer, input);
  }

  @Post('orders/:orderId/payments')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '为待付款订单创建或复用付款单' })
  @ApiOkResponse({ description: '返回支付单与订单详情' })
  createPayment(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('orderId') orderId: string,
  ) {
    return this.commerceService.createPayment(tenantRef, customer, orderId);
  }

  @Post('orders/:orderId/payments/:paymentId/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '确认模拟支付结果；真实支付宝付款仅由已验签通知确认',
  })
  @ApiOkResponse({ description: '返回支付结果与订单详情' })
  confirmPayment(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('orderId') orderId: string,
    @Param('paymentId') paymentId: string,
    @Body() input: ConfirmPaymentDto,
  ) {
    return this.commerceService.confirmPayment(
      tenantRef,
      customer,
      orderId,
      paymentId,
      input,
    );
  }

  @Post('orders/:orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '取消本人待付款订单并释放预占库存' })
  @ApiOkResponse({ description: '返回已取消订单' })
  cancelOrder(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('orderId') orderId: string,
  ) {
    return this.commerceService.cancelOrder(tenantRef, customer, orderId);
  }

  @Post('orders/:orderId/confirm-receipt')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '消费者确认收货，将已发货订单标记为已完成' })
  @ApiOkResponse({ description: '返回已完成订单' })
  confirmReceipt(
    @Param('tenantRef') tenantRef: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('orderId') orderId: string,
  ) {
    return this.commerceService.confirmReceipt(tenantRef, customer, orderId);
  }

  @Get('orders/:orderId/tracking')
  @ApiOperation({ summary: '查询当前消费者本人已发货订单的物流轨迹' })
  @ApiOkResponse({ description: '返回物流公司、运单号、状态及轨迹节点' })
  getOrderTracking(
    @Param('tenantRef') tenantRef: string,
    @Param('orderId') orderId: string,
    @CurrentCustomer() customer: AuthenticatedCustomer,
  ) {
    return this.trackingService.getOrderTracking(
      tenantRef,
      customer,
      orderId,
    );
  }
}
