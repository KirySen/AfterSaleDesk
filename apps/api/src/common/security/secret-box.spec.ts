import { decryptSecret, encryptSecret } from './secret-box';

describe('secret-box', () => {
  const key = 'unit-test-encryption-key';

  it('round-trips a secret without storing plaintext', () => {
    const encrypted = encryptSecret('erp-api-key', key);
    expect(encrypted).not.toContain('erp-api-key');
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSecret(encrypted, key)).toBe('erp-api-key');
  });

  it('uses a random IV for every encryption', () => {
    expect(encryptSecret('same', key)).not.toBe(encryptSecret('same', key));
  });

  it('rejects the wrong key and tampered payloads', () => {
    const encrypted = encryptSecret('secret', key);
    expect(() => decryptSecret(encrypted, 'another-key')).toThrow();
    expect(() => decryptSecret(`${encrypted}x`, key)).toThrow();
  });
});
