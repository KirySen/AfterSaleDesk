import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AiService } from './ai.service';
import { CreateKnowledgeArticleDto } from './dto/create-knowledge-article.dto';

@ApiTags('Knowledge Base')
@ApiBearerAuth()
@Controller('knowledge-articles')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class KnowledgeController {
  constructor(private readonly ai: AiService) {}

  @Get()
  @ApiOperation({ summary: '管理员列出本租户知识库文章' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.ai.listArticles(user.tenantId);
  }

  @Post()
  @ApiOperation({ summary: '管理员新增租户知识库文章' })
  @ApiCreatedResponse({ description: '知识库条目已创建' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateKnowledgeArticleDto,
  ) {
    return this.ai.createArticle(user, input);
  }
}
