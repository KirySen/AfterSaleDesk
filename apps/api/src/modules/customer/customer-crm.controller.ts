import { Controller, Get, Param, Post, Body, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { CreateCustomerNoteDto } from './dto/create-customer-note.dto';
import { ListCustomersDto } from './dto/list-customers.dto';
import { CustomerCrmService } from './customer-crm.service';

@Controller('customers')
@ApiTags('Customer CRM')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
export class CustomerCrmController {
  constructor(private readonly customerCrmService: CustomerCrmService) {}

  @Get()
  @ApiOperation({ summary: '分页查询本租户客户及订单/工单计数' })
  @ApiOkResponse({ description: '客户分页结果' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListCustomersDto,
  ) {
    return this.customerCrmService.list(user, filters);
  }

  @Get(':id')
  @ApiOperation({ summary: '查询客户 360：订单、工单、售后、备注与回访' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') customerId: string,
  ) {
    return this.customerCrmService.detail(user, customerId);
  }

  @Post(':id/notes')
  @ApiOperation({ summary: '为员工添加仅内部可见的客户服务备注' })
  @ApiCreatedResponse({ description: '客户备注已保存并写入审计' })
  addNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') customerId: string,
    @Body() input: CreateCustomerNoteDto,
  ) {
    return this.customerCrmService.addNote(user, customerId, input);
  }
}
