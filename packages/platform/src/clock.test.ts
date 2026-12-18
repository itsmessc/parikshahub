import { expect, test } from 'vitest';
import { FixedClock } from './clock.js';
test('clock can cross a release boundary without waiting or exposing mutable internal time', () => {
  const clock = new FixedClock(new Date('2026-12-05T04:30:00Z'));
  const release = Date.parse('2026-12-05T04:31:00Z');
  clock.now().setFullYear(2000);
  expect(clock.now().getTime()).toBeLessThan(release);
  clock.advance(60000);
  expect(clock.now().getTime()).toBe(release);
});
