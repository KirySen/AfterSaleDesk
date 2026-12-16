import { ForbiddenException, Injectable } from '@nestjs/common';
import { TicketPriority, UserRole } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor, TicketService } from '../ticket/ticket.service';
import { AiProviderService } from './ai-provider.service';

interface KnowledgeCandidate {
  id: string;
  title: string;
  content: string;
}

function extractTerms(text: string): string[] {
  const normalized = text.toLowerCase();
  const latin = normalized.match(/[a-z0-9]{2,}/g) ?? [];
  const cjkRuns = normalized.match(/[\u4e00-\u9fff]+/g) ?? [];
  const bigrams = cjkRuns.flatMap((run) =>
    run.length === 1
      ? [run]
      : Array.from({ length: run.length - 1 }, (_, index) =>
          run.slice(index, index + 2),
        ),
  );
  return [...new Set([...latin, ...bigrams])];
}

@Injectable()
export class AiService {
  constructor(
    private readonly provider: AiProviderService,
    private readonly ticketService: TicketService,
    private readonly prisma: PrismaService,
  ) {}

  async draftReply(actor: TicketActor, ticketId: string) {
    const ticket = await this.ticketService.findOne(actor, ticketId);
    const transcript = ticket.messages
      .map(
        (message) =>
          `${message.senderType === 'CUSTOMER' ? '消费者' : '员工'}${message.isInternal ? '（内部备注）' : ''}: ${message.content}`,
      )
      .join('\n');
    const result = await this.provider.chat([
      {
        role: 'system',
        content:
          '你是售后客服助手。回复草稿会由客服确认后才发送。只基于工单事实，不要承诺未确认的退款、赔偿或时限。使用中文，语气礼貌简洁。只输出回复正文。',
      },
      {
        role: 'user',
        content: `工单主题：${ticket.subject}\n状态：${ticket.status}\n优先级：${ticket.priority}\n对话记录：\n${transcript}`,
      },
    ]);
    return {
      draft: result.content,
      model: result.model,
      requiresHumanConfirmation: true,
    };
  }

  async summarizeTicket(actor: TicketActor, ticketId: string) {
    const ticket = await this.ticketService.findOne(actor, ticketId);
    const transcript = ticket.messages
      .map(
        (message) =>
          `${message.senderType === 'CUSTOMER' ? '消费者' : '员工'}${message.isInternal ? '（内部备注）' : ''}: ${message.content}`,
      )
      .join('\n');
    const result = await this.provider.chat([
      {
        role: 'system',
        content:
          '你是售后工单摘要助手。请用中文输出四个部分：问题概述、已采取措施、待确认事项、建议下一步。只依据提供的对话，不要编造事实。',
      },
      {
        role: 'user',
        content: `工单主题：${ticket.subject}\n状态：${ticket.status}\n优先级：${ticket.priority}\n对话记录：\n${transcript}`,
      },
    ]);
    return { summary: result.content, model: result.model };
  }

  async suggestPriority(actor: TicketActor, ticketId: string) {
    const ticket = await this.ticketService.findOne(actor, ticketId);
    const transcript = ticket.messages
      .map(
        (message) =>
          `${message.senderType === 'CUSTOMER' ? '消费者' : '员工'}${message.isInternal ? '（内部备注）' : ''}: ${message.content}`,
      )
      .join('\n');
    try {
      const result = await this.provider.chat([
        {
          role: 'system',
          content:
            '你是售后工单分级助手。根据工单内容输出 JSON：{"priority":"LOW|NORMAL|HIGH|URGENT","reason":"简短中文理由"}。只输出 JSON。',
        },
        {
          role: 'user',
          content: `主题：${ticket.subject}\n当前优先级：${ticket.priority}\n对话记录：\n${transcript}`,
        },
      ]);
      const parsed = this.parsePrioritySuggestion(result.content);
      return {
        suggestedPriority: parsed.priority,
        reason: parsed.reason,
        source: 'AI' as const,
        model: result.model,
      };
    } catch {
      return this.ruleBasedPriority(ticket.subject, transcript);
    }
  }

  async answerFaq(tenantId: string, question: string) {
    const articles = await this.prisma.knowledgeArticle.findMany({
      where: { tenantId },
      select: { id: true, title: true, content: true },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
    const selected = this.retrieveArticles(articles, question);
    if (selected.length === 0) {
      return {
        answer: '未找到相关的售后政策，请转人工客服确认。',
        citations: [],
        model: null,
      };
    }

    const context = selected
      .map(
        (article, index) =>
          `[${index + 1}] ${article.title}\n${article.content}`,
      )
      .join('\n\n');
    const result = await this.provider.chat([
      {
        role: 'system',
        content:
          '你是售后 FAQ 助手。只能依据给出的知识库资料回答；使用中文，引用资料时标注 [编号]；资料不足以回答时明确说明并建议转人工客服。',
      },
      {
        role: 'user',
        content: `知识库资料：\n${context}\n\n用户问题：${question}`,
      },
    ]);
    return {
      answer: result.content,
      citations: selected.map((article, index) => ({
        index: index + 1,
        id: article.id,
        title: article.title,
      })),
      model: result.model,
    };
  }

  async createArticle(
    actor: TicketActor,
    input: { title: string; content: string },
  ) {
    if (actor.role !== UserRole.ADMIN) {
      // Controller RolesGuard enforces this as well; keep service safe in depth.
      throw new ForbiddenException('Only administrators can manage knowledge articles');
    }
    return this.prisma.knowledgeArticle.create({
      data: {
        tenantId: actor.tenantId,
        title: input.title.trim(),
        content: input.content.trim(),
      },
      select: { id: true, title: true, content: true, createdAt: true },
    });
  }

  async listArticles(tenantId: string) {
    return this.prisma.knowledgeArticle.findMany({
      where: { tenantId },
      select: { id: true, title: true, content: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
  }

  private retrieveArticles(
    articles: KnowledgeCandidate[],
    question: string,
  ): KnowledgeCandidate[] {
    const terms = extractTerms(question);
    if (terms.length === 0) return [];
    return articles
      .map((article) => {
        const title = article.title.toLowerCase();
        const content = article.content.toLowerCase();
        const score = terms.reduce(
          (total, term) =>
            total +
            (title.includes(term) ? 3 : 0) +
            (content.includes(term) ? 1 : 0),
          0,
        );
        return { article, score };
      })
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, 3)
      .map(({ article }) => article);
  }

  private parsePrioritySuggestion(content: string): {
    priority: TicketPriority;
    reason: string;
  } {
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Invalid JSON');
    const parsed = JSON.parse(match[0]) as {
      priority?: unknown;
      reason?: unknown;
    };
    if (
      typeof parsed.priority !== 'string' ||
      !Object.values(TicketPriority).includes(
        parsed.priority as TicketPriority,
      )
    ) {
      throw new Error('Invalid priority');
    }
    return {
      priority: parsed.priority as TicketPriority,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 300)
          : 'AI 建议，请客服确认',
    };
  }

  private ruleBasedPriority(subject: string, transcript: string) {
    const text = `${subject}\n${transcript}`.toLowerCase();
    const urgentTerms = [
      '起火',
      '着火',
      '爆炸',
      '漏电',
      '受伤',
      '人身安全',
      '紧急',
      'emergency',
    ];
    const highTerms = [
      '无法使用',
      '无法开机',
      '坏了',
      '损坏',
      '投诉',
      '退款',
      '退货',
      '欺诈',
      '12315',
    ];
    if (urgentTerms.some((term) => text.includes(term))) {
      return {
        suggestedPriority: TicketPriority.URGENT,
        reason: '命中安全或紧急关键词规则，请优先人工确认',
        source: 'RULE_FALLBACK' as const,
      };
    }
    if (highTerms.some((term) => text.includes(term))) {
      return {
        suggestedPriority: TicketPriority.HIGH,
        reason: '命中无法使用、投诉或退款相关关键词规则',
        source: 'RULE_FALLBACK' as const,
      };
    }
    return {
      suggestedPriority: TicketPriority.NORMAL,
      reason: '未命中高优先级关键词，采用普通优先级兜底',
      source: 'RULE_FALLBACK' as const,
    };
  }
}
