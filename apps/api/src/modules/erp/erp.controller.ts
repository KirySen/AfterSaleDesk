import {
  Body,
  Controller,
  Delete,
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
import { CreateErpConnectionDto } from './dto/create-erp-connection.dto';
import { ListErpSyncRunsDto } from './dto/list-erp-sync-runs.dto';
import { UpdateErpConnectionDto } from './dto/update-erp-connection.dto';
import { ErpService } from './erp.service';

@Controller('erp')
@ApiTags('ERP Connections')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class ErpController {
  constructor(private readonly erpService: ErpService) {}

  @Get('connections')
  @ApiOperation({ summary: '列出本租户 ERP 连接（不含凭证）' })
  listConnections(@CurrentUser() user: AuthenticatedUser) {
    return this.erpService.listConnections(user);
  }

  @Post('connections')
  @ApiOperation({ summary: '创建 ERP 连接' })
  @ApiCreatedResponse({ description: '连接已创建，凭证加密保存' })
  createConnection(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateErpConnectionDto,
  ) {
    return this.erpService.createConnection(user, input);
  }

  @Patch('connections/:id')
  @ApiOperation({ summary: '更新 ERP 连接配置' })
  updateConnection(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') connectionId: string,
    @Body() input: UpdateErpConnectionDto,
  ) {
    return this.erpService.updateConnection(user, connectionId, input);
  }

  @Delete('connections/:id')
  @ApiOperation({ summary: '删除 ERP 连接（保留已同步订单）' })
  deleteConnection(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') connectionId: string,
  ) {
    return this.erpService.deleteConnection(user, connectionId);
  }

  @Post('connections/:id/sync')
  @ApiOperation({ summary: '立即同步订单并返回本次同步记录' })
  @ApiCreatedResponse({ description: '同步完成、部分成功或失败的运行记录' })
  syncConnection(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') connectionId: string,
  ) {
    return this.erpService.syncConnection(user, connectionId);
  }

  @Get('sync-runs')
  @ApiOperation({ summary: '分页查询订单同步记录' })
  @ApiOkResponse({ description: '同步记录分页结果' })
  listSyncRuns(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListErpSyncRunsDto,
  ) {
    return this.erpService.listSyncRuns(user, filters);
  }
}
