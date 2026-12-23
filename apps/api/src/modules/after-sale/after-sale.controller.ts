import {
  Body,
  Controller,
  Get,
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
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { AfterSaleService } from './after-sale.service';
import { CreateAfterSaleDto } from './dto/create-after-sale.dto';
import { UpdateAfterSaleDto } from './dto/update-after-sale.dto';

@Controller()
@ApiTags('After-sale Workflow')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
export class AfterSaleController {
  constructor(private readonly afterSaleService: AfterSaleService) {}

  @Get('tickets/:ticketId/after-sales')
  @ApiOperation({ summary: '查询工单下的售后处理记录和沟通事件' })
  @ApiOkResponse({ description: '售后处理记录列表' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
  ) {
    return this.afterSaleService.listByTicket(user, ticketId);
  }

  @Post('tickets/:ticketId/after-sales')
  @ApiOperation({ summary: '为工单创建退货/退款/换货等售后处理记录' })
  @ApiCreatedResponse({ description: '售后处理记录已创建并写入审计' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
    @Body() input: CreateAfterSaleDto,
  ) {
    return this.afterSaleService.create(user, ticketId, input);
  }

  @Get('after-sales/:id')
  @ApiOperation({ summary: '查询单条售后处理记录' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') afterSaleId: string,
  ) {
    return this.afterSaleService.findOne(user, afterSaleId);
  }

  @Patch('after-sales/:id')
  @ApiOperation({ summary: '推进售后状态、更新负责人/外部单号并添加处理备注' })
  @ApiOkResponse({ description: '售后处理记录已更新' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') afterSaleId: string,
    @Body() input: UpdateAfterSaleDto,
  ) {
    return this.afterSaleService.update(user, afterSaleId, input);
  }
}
