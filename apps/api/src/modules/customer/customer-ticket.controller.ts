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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
  list(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() pagination: CustomerListTicketsDto,
  ) {
    return this.ticketService.list(customer, pagination);
  }

  @Post()
  create(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: CreateCustomerTicketDto,
  ) {
    return this.ticketService.create(customer, input);
  }

  @Get(':id')
  findOne(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id') ticketId: string,
  ) {
    return this.ticketService.findOne(customer, ticketId);
  }

  @Post(':id/messages')
  addMessage(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id') ticketId: string,
    @Body() input: CustomerMessageDto,
  ) {
    return this.ticketService.addMessage(customer, ticketId, input);
  }

  @Patch(':id/close')
  close(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id') ticketId: string,
    @Body() input: CloseCustomerTicketDto,
  ) {
    return this.ticketService.close(customer, ticketId, input);
  }
}
