export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0086') && digits.length === 15) {
    digits = digits.slice(4);
  } else if (digits.startsWith('86') && digits.length === 13) {
    digits = digits.slice(2);
  }
  return digits.length > 0 ? digits : null;
}

/**
 * Builds a deterministic index from normalized phone to customer id.
 * If two customer records normalize to the same phone, the phone is marked
 * ambiguous (null) so orders are not linked to the wrong consumer.
 */
export function buildCustomerPhoneIndex(
  customers: Array<{ id: string; phone: string | null }>,
): Map<string, string | null> {
  const index = new Map<string, string | null>();
  for (const customer of customers) {
    const phone = normalizePhone(customer.phone);
    if (!phone) continue;
    const existing = index.get(phone);
    if (existing === undefined) {
      index.set(phone, customer.id);
    } else if (existing !== customer.id) {
      index.set(phone, null);
    }
  }
  return index;
}
