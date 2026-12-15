import { TicketPriority, TicketStatus } from '@prisma/client';
import { calculateSlaDueAt, summarizeSla } from './sla';

describe('SLA calculations', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');

  it('calculates priority-specific due times', () => {
    expect(
      calculateSlaDueAt(TicketPriority.URGENT, createdAt).toISOString(),
    ).toBe('2026-01-01T00:30:00.000Z');
    expect(
      calculateSlaDueAt(TicketPriority.NORMAL, createdAt).toISOString(),
    ).toBe('2026-01-01T08:00:00.000Z');
    expect(
      calculateSlaDueAt(TicketPriority.LOW, createdAt).toISOString(),
    ).toBe('2026-01-02T00:00:00.000Z');
  });

  it('excludes unresolved first responses and closed tickets from overdue count', () => {
    const tickets = [
      {
        status: TicketStatus.IN_PROGRESS,
        priority: TicketPriority.NORMAL,
        createdAt,
        slaDueAt: new Date('2026-01-01T01:00:00.000Z'),
        firstResponseAt: new Date('2026-01-01T00:30:00.000Z'),
        resolvedAt: null,
      },
      {
        status: TicketStatus.CLOSED,
        priority: TicketPriority.URGENT,
        createdAt,
        slaDueAt: new Date('2026-01-01T00:30:00.000Z'),
        firstResponseAt: null,
        resolvedAt: new Date('2026-01-01T00:20:00.000Z'),
      },
    ];

    expect(
      summarizeSla(tickets, new Date('2026-01-02T00:00:00.000Z')),
    ).toEqual({
      averageFirstResponseMinutes: 30,
      averageResolutionMinutes: 20,
      overdueOpenCount: 1,
      resolvedWithinSlaPercent: 100,
    });
  });
});
