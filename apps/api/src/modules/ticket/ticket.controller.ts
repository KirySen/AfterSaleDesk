import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { AssignTicketDto } from './dto/assign-ticket.dto';
import { ChangeTicketStatusDto } from './dto/change-ticket-status.dto';
import { ClaimTicketDto } from './dto/claim-ticket.dto';
import { CreateEmployeeTicketDto } from './dto/create-employee-ticket.dto';
import { CreateTicketMessageDto } from './dto/create-ticket-message.dto';
import { ListTicketsDto } from './dto/list-tickets.dto';
import { SetTicketOrderDto } from './dto/set-ticket-order.dto';
import { TicketService } from './ticket.service';

@Controller('tickets')
@ApiTags('Employee Tickets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
export class TicketController {
  constructor(private readonly ticketService: TicketService) {}

  @Get()
  @ApiOperation({ summary: '按租户和角色范围分页查询工单' })
  @ApiOkResponse({ description: '工单分页结果' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListTicketsDto,
  ) {
    return this.ticketService.list(user, filters);
  }

  @Post()
  @ApiOperation({ summary: '员工代客户创建工单并可关联订单' })
  @ApiCreatedResponse({ description: '工单、首条公开消息和审计记录已写入' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateEmployeeTicketDto,
  ) {
    return this.ticketService.create(user, input);
  }

  @Patch(':id/order')
  @ApiOperation({ summary: '为工单关联或解除关联同客户订单' })
  @ApiOkResponse({ description: '工单订单关联已更新并写入审计' })
  setOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: SetTicketOrderDto,
  ) {
    return this.ticketService.setOrder(user, ticketId, input);
  }

  @Get(':id')
  @ApiOperation({ summary: '查询工单详情、客户、订单、消息和附件' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
  ) {
    return this.ticketService.findOne(user, ticketId);
  }

  @Get(':id/timeline')
  @ApiOperation({ summary: '查询员工可见的消息和审计时间线' })
  timeline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
  ) {
    return this.ticketService.timeline(user, ticketId);
  }

  @Post(':id/assign')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: '管理员分配工单给同租户客服' })
  @ApiCreatedResponse({ description: '工单已分配并写入审计记录' })
  assign(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: AssignTicketDto,
  ) {
    return this.ticketService.assign(user, ticketId, input);
  }

  @Post(':id/claim')
  @Roles(UserRole.AGENT)
  @ApiOperation({ summary: '客服接单' })
  @ApiCreatedResponse({ description: '客服已接单' })
  claim(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: ClaimTicketDto,
  ) {
    return this.ticketService.claim(user, ticketId, input.expectedVersion);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: '依状态机更新工单状态' })
  @ApiOkResponse({ description: '成功更新；expectedVersion 用于并发控制' })
  changeStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: ChangeTicketStatusDto,
  ) {
    return this.ticketService.changeStatus(user, ticketId, input);
  }

  @Post(':id/messages')
  @ApiOperation({ summary: '发送公开回复或员工内部备注' })
  @ApiCreatedResponse({ description: '消息与审计记录已写入' })
  addMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: CreateTicketMessageDto,
  ) {
    return this.ticketService.addMessage(user, ticketId, input);
  }
}
