import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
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
import { AiService } from './ai.service';
import { AskFaqDto } from './dto/ask-faq.dto';

@ApiTags('AI Assistant')
@ApiBearerAuth()
@Controller('ai')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Post('tickets/:id/reply-draft')
  @ApiOperation({ summary: '为工单生成客服回复草稿（不会自动发送）' })
  @ApiOkResponse({ description: '返回草稿，requiresHumanConfirmation 始终为 true' })
  draftReply(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
  ) {
    return this.ai.draftReply(user, ticketId);
  }

  @Post('tickets/:id/summary')
  @ApiOperation({ summary: '生成工单结构化摘要' })
  summarize(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
  ) {
    return this.ai.summarizeTicket(user, ticketId);
  }

  @Post('tickets/:id/priority-suggestion')
  @ApiOperation({ summary: '给出优先级建议（LLM 输出，失败时规则兜底）' })
  prioritySuggestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') ticketId: string,
  ) {
    return this.ai.suggestPriority(user, ticketId);
  }

  @Post('faq')
  @ApiOperation({ summary: '基于本租户知识库回答售后问题并返回引用' })
  @ApiCreatedResponse({ description: '返回回答和知识库引用列表' })
  askFaq(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: AskFaqDto,
  ) {
    return this.ai.answerFaq(user.tenantId, input.question.trim());
  }
}
