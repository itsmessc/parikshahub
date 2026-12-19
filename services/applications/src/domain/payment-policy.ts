import type { Clock } from '@parikshahub/platform';
export type PaymentStatus = 'pending' | 'confirmed' | 'reconciliation_required';
export function observeStatus(current: PaymentStatus, observed: 'pending' | 'success' | 'failed') {
  if (observed === 'success') return { status: 'confirmed' as const, conflict: false };
  if (current === 'confirmed') return { status: current, conflict: observed === 'failed' };
  return { status: observed === 'failed' ? 'reconciliation_required' as const : current, conflict: observed === 'failed' };
}
export function applicationOpen(deadline: Date, clock: Clock): boolean { return clock.now().getTime() < deadline.getTime(); }
