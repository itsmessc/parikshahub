import { z } from 'zod';
export const demoExamId = '20260000-0000-4000-a000-000000000001';
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Use a real calendar date');
export const applicationSchema = z.object({
  examId: z.uuid(), fullName: z.string().trim().min(2).max(100), dateOfBirth: dateOnly,
  districtPreferences: z.array(z.number().int().min(1).max(30)).length(3).refine(values => new Set(values).size === 3, 'Choose three different districts'),
  groundFloor: z.boolean(), scribe: z.boolean(),
}).strict();
export const paymentRequestSchema = z.object({ examId: z.uuid() }).strict();
export const paymentObservationSchema = z.object({
  observationId: z.uuid(), paymentId: z.uuid(), gatewayTransactionId: z.uuid(),
  status: z.enum(['pending', 'success', 'failed']), amountPaise: z.literal(50000),
  currency: z.literal('INR'), observedAt: z.iso.datetime(),
}).strict();
export type PaymentObservation = z.infer<typeof paymentObservationSchema>;
export const gatewayChargeSchema = z.object({ paymentId: z.uuid(), amountPaise: z.literal(50000), currency: z.literal('INR') }).strict();
export const gatewayCaseSchema = z.object({ caseId: z.uuid(), paymentId: z.uuid(), mode: z.enum(['normal', 'timeout-duplicate-late', 'pending', 'conflict']) }).strict();
