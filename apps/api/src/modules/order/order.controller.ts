import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { ListOrdersDto } from './dto/list-orders.dto';
import { OrderService } from './order.service';

@Controller('orders')
@ApiTags('Orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  @ApiOperation({ summary: '分页查询本租户订单（来自 ERP 同步）' })
  @ApiOkResponse({ description: '订单分页结果' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListOrdersDto,
  ) {
    return this.orderService.list(user, filters);
  }

  @Get(':id')
  @ApiOperation({ summary: '查询订单详情、商品项、工单与售后记录' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orderId: string,
  ) {
    return this.orderService.findOne(user, orderId);
  }
}
