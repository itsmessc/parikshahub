import { z } from 'zod';
export * from './payments.js';
export * from './application-events.js';
export * from './allocation-events.js';
export * from './roster.js';

export const serviceNames = ['applications', 'exam-operations', 'assessment', 'results', 'delivery'] as const;
export type ServiceName = typeof serviceNames[number];
export const roles = ['candidate', 'board-admin', 'finance', 'reviewer', 'department'] as const;
export type Role = typeof roles[number];
export const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) }).strict();
export const probeRequestSchema = z.object({ probeId: z.uuid() }).strict();

// A diagnostic transport contract, not an exam-domain event.
export const probeEventSchema = z.object({
  eventId: z.uuid(), type: z.literal('foundation.probe-requested'), schemaVersion: z.literal(1),
  aggregateType: z.literal('foundation-probe'), aggregateId: z.uuid(), aggregateVersion: z.literal(1),
  occurredAt: z.iso.datetime(), traceId: z.uuid(), correlationId: z.uuid(),
  causationId: z.uuid(), producer: z.literal('applications'),
  payload: z.object({ probeId: z.uuid() }).strict(),
}).strict();
export type ProbeEvent = z.infer<typeof probeEventSchema>;

export * from './documents.js';
export * from './scoring.js';
