import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentCustomer } from '../customer/decorators/current-customer.decorator';
import { CustomerListOrdersDto } from './dto/customer-list-orders.dto';
import { CustomerAuthGuard } from '../customer/guards/customer-auth.guard';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { OrderService } from './order.service';

@Controller('customer/orders')
@ApiTags('Customer Orders')
@ApiBearerAuth()
@UseGuards(CustomerAuthGuard)
export class CustomerOrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  @ApiOperation({ summary: '查询当前消费者本人名下的订单' })
  @ApiOkResponse({ description: '仅返回匹配到当前消费者的订单' })
  list(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() pagination: CustomerListOrdersDto,
  ) {
    return this.orderService.listForCustomer(customer, pagination);
  }

  @Get(':id')
  @ApiOperation({ summary: '查询当前消费者本人的订单详情' })
  findOne(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id') orderId: string,
  ) {
    return this.orderService.findOneForCustomer(customer, orderId);
  }
}
