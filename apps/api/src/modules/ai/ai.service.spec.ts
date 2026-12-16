import { ForbiddenException } from '@nestjs/common';
import { TicketPriority, TicketStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../../common/database/prisma.service';
import { TicketActor, TicketService } from '../ticket/ticket.service';
import { AiProviderService } from './ai-provider.service';
import { AiService } from './ai.service';

describe('AiService', () => {
  const chat = jest.fn();
  const findTicket = jest.fn();
  const findArticles = jest.fn();
  const createArticle = jest.fn();
  let service: AiService;
  const actor: TicketActor = {
    id: 'agent-1',
    tenantId: 'tenant-1',
    role: UserRole.AGENT,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AiService(
      { chat } as unknown as AiProviderService,
      { findOne: findTicket } as unknown as TicketService,
      {
        knowledgeArticle: {
          findMany: findArticles,
          create: createArticle,
        },
      } as unknown as PrismaService,
    );
    findTicket.mockResolvedValue({
      id: 'ticket-1',
      subject: '设备无法开机',
      status: TicketStatus.IN_PROGRESS,
      priority: TicketPriority.NORMAL,
      messages: [
        {
          senderType: 'CUSTOMER',
          isInternal: false,
          content: '设备无法开机',
        },
        {
          senderType: 'USER',
          isInternal: true,
          content: '内部：可能是电源适配器问题',
        },
      ],
    });
  });

  it('drafts a reply requiring human confirmation without mutating tickets', async () => {
    chat.mockResolvedValue({ content: '您好，已收到反馈。', model: 'test-model' });

    await expect(service.draftReply(actor, 'ticket-1')).resolves.toEqual({
      draft: '您好，已收到反馈。',
      model: 'test-model',
      source: 'AI',
      requiresHumanConfirmation: true,
    });
    expect(findTicket).toHaveBeenCalledWith(actor, 'ticket-1');
    expect(chat).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ role: 'system' }),
        expect.objectContaining({
          role: 'user',
          content: expect.stringContaining('内部：可能是电源适配器问题'),
        }),
      ]),
    );
  });

  it('uses a local template draft when AI is not configured', async () => {
    chat.mockRejectedValue(new Error('AI provider is not configured'));

    const result = await service.draftReply(actor, 'ticket-1');

    expect(result).toMatchObject({
      model: null,
      source: 'LOCAL_FALLBACK',
      requiresHumanConfirmation: true,
    });
    expect(result.draft).toContain('售后客服团队');
    expect(result.draft).toContain('设备无法开机');
  });

  it('uses a local template summary when AI is not configured', async () => {
    chat.mockRejectedValue(new Error('AI provider is not configured'));

    const result = await service.summarizeTicket(actor, 'ticket-1');

    expect(result).toMatchObject({
      model: null,
      source: 'LOCAL_FALLBACK',
    });
    expect(result.summary).toContain('问题概述');
    expect(result.summary).toContain('已采取措施');
  });

  it('returns the AI summary when the provider is available', async () => {
    chat.mockResolvedValue({
      content: '问题概述：设备无法开机\n已采取措施：内部排查',
      model: 'test-model',
    });

    await expect(
      service.summarizeTicket(actor, 'ticket-1'),
    ).resolves.toMatchObject({
      summary: expect.stringContaining('问题概述'),
      model: 'test-model',
      source: 'AI',
    });
  });

  it('falls back to rule-based priority when the model is unavailable', async () => {
    chat.mockRejectedValue(new Error('provider unavailable'));

    await expect(
      service.suggestPriority(actor, 'ticket-1'),
    ).resolves.toMatchObject({
      suggestedPriority: TicketPriority.HIGH,
      source: 'RULE_FALLBACK',
    });
  });

  it('parses a valid LLM priority suggestion', async () => {
    chat.mockResolvedValue({
      content: '{"priority":"URGENT","reason":"存在安全风险"}',
      model: 'test-model',
    });

    await expect(
      service.suggestPriority(actor, 'ticket-1'),
    ).resolves.toMatchObject({
      suggestedPriority: TicketPriority.URGENT,
      reason: '存在安全风险',
      source: 'AI',
    });
  });

  it('retrieves only relevant knowledge and returns citations', async () => {
    findArticles.mockResolvedValue([
      { id: 'kb-1', title: '退货政策', content: '签收七天内可申请退货' },
      { id: 'kb-2', title: '发票说明', content: '电子发票将在确认收货后开具' },
    ]);
    chat.mockResolvedValue({
      content: '签收七天内可申请退货 [1]。',
      model: 'test-model',
    });

    const result = await service.answerFaq('tenant-1', '怎么申请退货？');

    expect(result.answer).toContain('[1]');
    expect(result.citations).toEqual([
      { index: 1, id: 'kb-1', title: '退货政策' },
    ]);
    expect(chat).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'user',
          content: expect.stringContaining('签收七天内可申请退货'),
        }),
      ]),
    );
  });

  it('returns a safe fallback when no knowledge matches', async () => {
    findArticles.mockResolvedValue([]);

    await expect(service.answerFaq('tenant-1', '外星人退款')).resolves.toEqual({
      answer: '未找到相关的售后政策，请转人工客服确认。',
      citations: [],
      model: null,
    });
    expect(chat).not.toHaveBeenCalled();
  });

  it('prevents non-admin employees from creating knowledge articles', async () => {
    await expect(
      service.createArticle(actor, { title: 'FAQ', content: 'content' }),
    ).rejects.toThrow(ForbiddenException);
    expect(createArticle).not.toHaveBeenCalled();
  });
});
