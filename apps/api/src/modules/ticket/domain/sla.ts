import { TicketPriority, TicketStatus } from '@prisma/client';

export const SLA_TARGET_MINUTES: Readonly<Record<TicketPriority, number>> = {
  [TicketPriority.LOW]: 1440,
  [TicketPriority.NORMAL]: 480,
  [TicketPriority.HIGH]: 120,
  [TicketPriority.URGENT]: 30,
};

export interface SlaTicketRecord {
  status: TicketStatus;
  priority: TicketPriority;
  createdAt: Date;
  slaDueAt: Date;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
}

export function calculateSlaDueAt(
  priority: TicketPriority,
  createdAt: Date,
): Date {
  return new Date(
    createdAt.getTime() + SLA_TARGET_MINUTES[priority] * 60_000,
  );
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function summarizeSla(tickets: SlaTicketRecord[], now = new Date()) {
  const firstResponseMinutes = tickets
    .filter((ticket) => ticket.firstResponseAt !== null)
    .map(
      (ticket) =>
        (ticket.firstResponseAt!.getTime() - ticket.createdAt.getTime()) /
        60_000,
    );
  const resolutionMinutes = tickets
    .filter((ticket) => ticket.resolvedAt !== null)
    .map(
      (ticket) =>
        (ticket.resolvedAt!.getTime() - ticket.createdAt.getTime()) / 60_000,
    );
  const resolved = tickets.filter((ticket) => ticket.resolvedAt !== null);
  const onTimeResolved = resolved.filter(
    (ticket) => ticket.resolvedAt! <= ticket.slaDueAt,
  ).length;

  return {
    averageFirstResponseMinutes: average(firstResponseMinutes),
    averageResolutionMinutes: average(resolutionMinutes),
    overdueOpenCount: tickets.filter(
      (ticket) =>
        ticket.status !== TicketStatus.RESOLVED &&
        ticket.status !== TicketStatus.CLOSED &&
        ticket.slaDueAt < now,
    ).length,
    resolvedWithinSlaPercent:
      resolved.length === 0
        ? null
        : Math.round((onTimeResolved / resolved.length) * 100),
  };
}
