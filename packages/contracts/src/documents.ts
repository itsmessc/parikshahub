import { z } from 'zod';
export const photoSchema = z.discriminatedUnion('kind',[
 z.object({kind:z.literal('synthetic'),seed:z.uuid(),version:z.literal(1),algorithm:z.literal('portrait-v1')}),
 z.object({kind:z.literal('object'),key:z.string().min(1).max(300),digest:z.string().regex(/^[a-f0-9]{64}$/),version:z.literal(1),contentType:z.enum(['image/png','image/jpeg'])}),
]);
export const cardProfileSchema=z.object({applicationId:z.uuid(),candidateId:z.uuid(),fullName:z.string().min(2).max(100),dateOfBirth:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),photo:photoSchema});
export type CardProfile=z.infer<typeof cardProfileSchema>;
export const profilePageSchema=z.object({rosterId:z.uuid(),expectedCount:z.number().int().positive(),profiles:z.array(cardProfileSchema).max(500)});
export const documentSettingsSchema=z.object({examName:z.string().trim().min(2).max(100),
 centres:z.array(z.object({id:z.string().min(1).max(80),name:z.string().trim().min(2).max(100),address:z.string().trim().min(5).max(250)}).strict()).min(1).max(1000),
 sessions:z.array(z.object({id:z.string().min(1).max(80),label:z.string().trim().min(2).max(80),startsAt:z.iso.datetime(),endsAt:z.iso.datetime()}).strict()).min(1).max(10),
}).strict().refine(x=>new Set(x.centres.map(c=>c.id)).size===x.centres.length&&new Set(x.sessions.map(s=>s.id)).size===x.sessions.length&&x.sessions.every(s=>s.endsAt>s.startsAt),'Unique venues/sessions and positive session durations required');
export type DocumentSettings=z.infer<typeof documentSettingsSchema>;
const base=z.object({eventId:z.uuid(),schemaVersion:z.literal(1),aggregateType:z.enum(['card-run','card-batch','credential']),aggregateId:z.uuid(),aggregateVersion:z.literal(1),occurredAt:z.iso.datetime(),traceId:z.uuid(),correlationId:z.uuid(),causationId:z.uuid(),producer:z.literal('exam-operations')});
export const cardsBatchSchema=base.extend({type:z.literal('cards.batch-requested'),aggregateType:z.literal('card-batch'),payload:z.object({runId:z.uuid(),batchId:z.uuid()})});
export const cardsReadySchema=base.extend({type:z.literal('cards.run-ready'),aggregateType:z.literal('card-run'),payload:z.object({runId:z.uuid(),examId:z.uuid(),allocationRunId:z.uuid(),count:z.number().int().positive(),digest:z.string().regex(/^[a-f0-9]{64}$/)})});
export const credentialRevokedSchema=base.extend({type:z.literal('credential.revoked'),aggregateType:z.literal('credential'),payload:z.object({credentialId:z.uuid(),reason:z.string().min(3).max(200)})});
export const documentEventSchema=z.discriminatedUnion('type',[cardsBatchSchema,cardsReadySchema,credentialRevokedSchema]);
