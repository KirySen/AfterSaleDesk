import { buildCustomerPhoneIndex, normalizePhone } from './phone';

describe('normalizePhone', () => {
  it('strips formatting and mainland China prefixes', () => {
    expect(normalizePhone('+86 138-0013-8000')).toBe('13800138000');
    expect(normalizePhone('0086 13800138000')).toBe('13800138000');
    expect(normalizePhone('+15555550100')).toBe('15555550100');
    expect(normalizePhone('---')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
});

describe('buildCustomerPhoneIndex', () => {
  it('resolves unique phones and marks duplicates as ambiguous', () => {
    const index = buildCustomerPhoneIndex([
      { id: 'c1', phone: '+15555550100' },
      { id: 'c2', phone: '13800138000' },
      { id: 'c3', phone: '138 0013 8000' },
      { id: 'c4', phone: null },
    ]);
    expect(index.get('15555550100')).toBe('c1');
    expect(index.get('13800138000')).toBeNull();
    expect(index.size).toBe(2);
  });
});
