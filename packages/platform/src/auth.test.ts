import { expect, test } from 'vitest';
import { passwordHash, passwordMatches } from './auth.js';
test('password hashes are salted and reject wrong passwords without throwing on malformed records', async () => {
  const first = await passwordHash('synthetic-password');
  const second = await passwordHash('synthetic-password');
  expect(first).not.toBe(second);
  expect(await passwordMatches('synthetic-password', first)).toBe(true);
  expect(await passwordMatches('wrong', first)).toBe(false);
  expect(await passwordMatches('wrong', 'invalid')).toBe(false);
});
