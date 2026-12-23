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
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { CreateFollowUpDto } from './dto/create-follow-up.dto';
import { ListFollowUpsDto } from './dto/list-follow-ups.dto';
import { UpdateFollowUpDto } from './dto/update-follow-up.dto';
import { FollowUpService } from './follow-up.service';

@Controller('follow-ups')
@ApiTags('Follow-up Tasks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
export class FollowUpController {
  constructor(private readonly followUpService: FollowUpService) {}

  @Get()
  @ApiOperation({ summary: '分页查询人工回访任务（客服仅看本人任务）' })
  @ApiOkResponse({ description: '回访任务分页结果' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListFollowUpsDto,
  ) {
    return this.followUpService.list(user, filters);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') followUpId: string,
  ) {
    return this.followUpService.findOne(user, followUpId);
  }

  @Post()
  @ApiOperation({ summary: '创建人工回访任务（第一版不会自动触达消费者）' })
  @ApiCreatedResponse({ description: '回访任务已创建并写入审计' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateFollowUpDto,
  ) {
    return this.followUpService.create(user, input);
  }

  @Patch(':id')
  @ApiOperation({ summary: '完成或取消待处理回访任务' })
  @ApiOkResponse({ description: '回访任务状态已更新' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') followUpId: string,
    @Body() input: UpdateFollowUpDto,
  ) {
    return this.followUpService.update(user, followUpId, input);
  }
}
