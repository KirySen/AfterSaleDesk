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
import { CurrentCustomer } from './decorators/current-customer.decorator';
import { CloseCustomerTicketDto } from './dto/close-customer-ticket.dto';
import { CreateCustomerTicketDto } from './dto/create-customer-ticket.dto';
import { CustomerListTicketsDto } from './dto/customer-list-tickets.dto';
import { CustomerMessageDto } from './dto/customer-message.dto';
import { AuthenticatedCustomer } from './customer.types';
import { CustomerAuthGuard } from './guards/customer-auth.guard';
import { CustomerTicketService } from './customer-ticket.service';

@Controller('customer/tickets')
@ApiTags('Customer Tickets')
@ApiBearerAuth()
@UseGuards(CustomerAuthGuard)
export class CustomerTicketController {
  constructor(private readonly ticketService: CustomerTicketService) {}

  @Get()
  @ApiOperation({ summary: '查询当前消费者本人的工单' })
  @ApiOkResponse({ description: '消费者工单分页结果，仅包含公开消息和公开附件' })
  list(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() pagination: CustomerListTicketsDto,
  ) {
    return this.ticketService.list(customer, pagination);
  }

  @Post()
  @ApiOperation({ summary: '提交售后申请并原子创建首条公开消息' })
  @ApiCreatedResponse({ description: '返回新工单和首条公开消息' })
  create(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: CreateCustomerTicketDto,
  ) {
    return this.ticketService.create(customer, input);
  }

  @Get(':id')
  @ApiOperation({ summary: '查询本人单张工单，内部备注不会返回' })
  findOne(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id') ticketId: string,
  ) {
    return this.ticketService.findOne(customer, ticketId);
  }

  @Post(':id/messages')
  @ApiOperation({ summary: '补充工单信息并按状态机重新打开工单' })
  @ApiCreatedResponse({ description: '消费者公开消息已保存' })
  addMessage(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id') ticketId: string,
    @Body() input: CustomerMessageDto,
  ) {
    return this.ticketService.addMessage(customer, ticketId, input);
  }

  @Patch(':id/close')
  @ApiOperation({ summary: '确认关闭已解决工单' })
  close(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id') ticketId: string,
    @Body() input: CloseCustomerTicketDto,
  ) {
    return this.ticketService.close(customer, ticketId, input);
  }
}
