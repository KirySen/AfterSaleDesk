export enum TicketStatus {
  OPEN = 'OPEN',
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_CUSTOMER = 'WAITING_CUSTOMER',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
}

const transitions: Readonly<Record<TicketStatus, readonly TicketStatus[]>> = {
  [TicketStatus.OPEN]: [TicketStatus.ASSIGNED, TicketStatus.CLOSED],
  [TicketStatus.ASSIGNED]: [TicketStatus.IN_PROGRESS, TicketStatus.OPEN],
  [TicketStatus.IN_PROGRESS]: [
    TicketStatus.WAITING_CUSTOMER,
    TicketStatus.RESOLVED,
  ],
  [TicketStatus.WAITING_CUSTOMER]: [TicketStatus.IN_PROGRESS],
  [TicketStatus.RESOLVED]: [TicketStatus.CLOSED, TicketStatus.IN_PROGRESS],
  [TicketStatus.CLOSED]: [TicketStatus.OPEN],
};

export class InvalidTicketTransitionError extends Error {
  readonly code = 'INVALID_TICKET_TRANSITION';

  constructor(
    readonly from: TicketStatus,
    readonly to: TicketStatus,
  ) {
    super(`Ticket cannot transition from ${from} to ${to}`);
    this.name = 'InvalidTicketTransitionError';
  }
}

export function canTransitionTicket(
  from: TicketStatus,
  to: TicketStatus,
): boolean {
  return transitions[from]?.includes(to) ?? false;
}

export function assertTicketTransition(
  from: TicketStatus,
  to: TicketStatus,
): void {
  if (!canTransitionTicket(from, to)) {
    throw new InvalidTicketTransitionError(from, to);
  }
}
