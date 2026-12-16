import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserService } from './user.service';

@ApiTags('Employees')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UserController {
  constructor(private readonly users: UserService) {}

  @Get('agents')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: '列出租户内可分配工单的有效客服' })
  @ApiOkResponse({ description: '同租户有效客服账号列表' })
  listAgents(@CurrentUser() actor: AuthenticatedUser) {
    return this.users.listAgents(actor);
  }
}
