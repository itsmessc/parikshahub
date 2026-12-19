import { z } from 'zod';
const envelope = z.object({
  eventId: z.uuid(), schemaVersion: z.literal(1), aggregateType: z.enum(['application', 'payment','photo']),
  aggregateId: z.uuid(), aggregateVersion: z.number().int().positive(), occurredAt: z.iso.datetime(),
  traceId: z.uuid(), correlationId: z.uuid(), causationId: z.uuid(), producer: z.literal('applications'),
});
export const paymentRequestedEventSchema = envelope.extend({
  type: z.literal('payment.requested'), aggregateType: z.literal('payment'),
  payload: z.object({ paymentId: z.uuid(), applicationId: z.uuid(), amountPaise: z.literal(50000), currency: z.literal('INR') }),
});
const paymentConfirmedEventSchema = envelope.extend({
  type: z.literal('payment.confirmed'), aggregateType: z.literal('payment'),
  payload: z.object({ paymentId: z.uuid(), purpose: z.literal('exam-fee'), referenceId: z.uuid(), amountPaise: z.literal(50000), currency: z.literal('INR') }),
});
const applicationSubmittedEventSchema = envelope.extend({
  type: z.literal('application.submitted'), aggregateType: z.literal('application'),
  payload: z.object({ applicationId: z.uuid(), examId: z.uuid(), candidateId: z.uuid(), appliedAt: z.iso.datetime(),
    preferences: z.array(z.number().int().min(1).max(30)).length(3), needs: z.object({ groundFloor: z.boolean(), scribe: z.boolean() }), eligible: z.boolean(), eligibilityVersion: z.number().int().positive() }),
});
const eligibilityChangedEventSchema = envelope.extend({
  type: z.literal('application.eligibility-changed'), aggregateType: z.literal('application'),
  payload: z.object({ applicationId: z.uuid(), examId: z.uuid(), candidateId: z.uuid(), eligible: z.boolean(), reason: z.literal('fee-confirmed'), version: z.number().int().positive() }),
});
const photoReadyEventSchema=envelope.extend({type:z.literal('application.photo-ready'),aggregateType:z.literal('photo'),payload:z.object({applicationId:z.uuid(),examId:z.uuid(),candidateId:z.uuid(),version:z.literal(1),digest:z.string().regex(/^[a-f0-9]{64}$/),storageKey:z.string()})});
export const applicationEventSchema = z.discriminatedUnion('type', [paymentRequestedEventSchema, paymentConfirmedEventSchema, applicationSubmittedEventSchema, eligibilityChangedEventSchema, photoReadyEventSchema]);
