import { randomInt } from 'node:crypto';

const NUMERIC_SUFFIX_RANGE = 100_000_000;

export function generateStorefrontOrderNo(now = new Date()) {
  const timestamp = now.toISOString().replace(/\D/g, '').slice(0, 14);
  const randomSuffix = randomInt(NUMERIC_SUFFIX_RANGE)
    .toString()
    .padStart(8, '0');
  return `${timestamp}${randomSuffix}`;
}
