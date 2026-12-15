import {
  assertTicketTransition,
  canTransitionTicket,
  InvalidTicketTransitionError,
  TicketStatus,
} from './ticket-status';

describe('ticket status machine', () => {
  const validTransitions: Array<[TicketStatus, TicketStatus]> = [
    [TicketStatus.OPEN, TicketStatus.ASSIGNED],
    [TicketStatus.OPEN, TicketStatus.CLOSED],
    [TicketStatus.ASSIGNED, TicketStatus.IN_PROGRESS],
    [TicketStatus.ASSIGNED, TicketStatus.OPEN],
    [TicketStatus.IN_PROGRESS, TicketStatus.WAITING_CUSTOMER],
    [TicketStatus.WAITING_CUSTOMER, TicketStatus.IN_PROGRESS],
    [TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED],
    [TicketStatus.RESOLVED, TicketStatus.CLOSED],
    [TicketStatus.RESOLVED, TicketStatus.IN_PROGRESS],
    [TicketStatus.CLOSED, TicketStatus.OPEN],
  ];

  const allStatuses = Object.values(TicketStatus);
  const invalidTransitions = allStatuses.flatMap((from) =>
    allStatuses
      .filter(
        (to) =>
          !validTransitions.some(
            ([validFrom, validTo]) => validFrom === from && validTo === to,
          ),
      )
      .map((to) => [from, to] as [TicketStatus, TicketStatus]),
  );

  it.each(validTransitions)('allows %s -> %s', (from, to) => {
    expect(canTransitionTicket(from, to)).toBe(true);
    expect(() => assertTicketTransition(from, to)).not.toThrow();
  });

  it.each(invalidTransitions)('rejects %s -> %s', (from, to) => {
    expect(canTransitionTicket(from, to)).toBe(false);
    expect(() =>
      assertTicketTransition(from, to),
    ).toThrow(InvalidTicketTransitionError);
  });
});
