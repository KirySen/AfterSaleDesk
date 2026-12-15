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
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { AssignTicketDto } from './dto/assign-ticket.dto';
import { ChangeTicketStatusDto } from './dto/change-ticket-status.dto';
import { ClaimTicketDto } from './dto/claim-ticket.dto';
import { CreateTicketMessageDto } from './dto/create-ticket-message.dto';
import { ListTicketsDto } from './dto/list-tickets.dto';
import { TicketService } from './ticket.service';

@Controller('tickets')
@ApiTags('Employee Tickets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
export class TicketController {
  constructor(private readonly ticketService: TicketService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListTicketsDto,
  ) {
    return this.ticketService.list(user, filters);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
  ) {
    return this.ticketService.findOne(user, ticketId);
  }

  @Post(':id/assign')
  @Roles(UserRole.ADMIN)
  assign(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: AssignTicketDto,
  ) {
    return this.ticketService.assign(user, ticketId, input);
  }

  @Post(':id/claim')
  @Roles(UserRole.AGENT)
  claim(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: ClaimTicketDto,
  ) {
    return this.ticketService.claim(user, ticketId, input.expectedVersion);
  }

  @Patch(':id/status')
  changeStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: ChangeTicketStatusDto,
  ) {
    return this.ticketService.changeStatus(user, ticketId, input);
  }

  @Post(':id/messages')
  addMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
    @Body() input: CreateTicketMessageDto,
  ) {
    return this.ticketService.addMessage(user, ticketId, input);
  }
}
