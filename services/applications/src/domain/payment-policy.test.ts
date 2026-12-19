import { expect, test } from 'vitest';
import { FixedClock } from '@parikshahub/platform';
import { applicationOpen, observeStatus, type PaymentStatus } from './payment-policy.js';
test('success evidence survives stale pending/failed observations and contradictory failure is visible', () => {
  expect(observeStatus('confirmed', 'pending')).toEqual({ status: 'confirmed', conflict: false });
  expect(observeStatus('confirmed', 'failed')).toEqual({ status: 'confirmed', conflict: true });
  expect(observeStatus('reconciliation_required', 'success').status).toBe('confirmed');
});
test('generated observation sequences never undo known successful payment evidence', () => {
  let seed = 42;
  for (let run = 0; run < 300; run++) {
    let status: PaymentStatus = 'pending'; let successSeen = false;
    for (let step = 0; step < 50; step++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const action = (['pending', 'success', 'failed'] as const)[seed % 3]!;
      successSeen ||= action === 'success'; status = observeStatus(status, action).status;
      if (successSeen) expect(status).toBe('confirmed');
    }
  }
});
test('deadline is exclusive and can be tested without waiting', () => {
  const clock = new FixedClock(new Date('2026-12-05T09:59:59Z'));
  const deadline = new Date('2026-12-05T10:00:00Z');
  expect(applicationOpen(deadline, clock)).toBe(true); clock.advance(1000);
  expect(applicationOpen(deadline, clock)).toBe(false);
});
