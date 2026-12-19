import { z } from 'zod';
const base=z.object({eventId:z.uuid(),schemaVersion:z.literal(1),aggregateType:z.literal('allocation'),aggregateId:z.uuid(),aggregateVersion:z.literal(1),occurredAt:z.iso.datetime(),traceId:z.uuid(),correlationId:z.uuid(),causationId:z.uuid(),producer:z.literal('exam-operations')});
export const allocationRequestedSchema=base.extend({type:z.literal('allocation.requested'),payload:z.object({runId:z.uuid()})});
export const allocationCommittedSchema=base.extend({type:z.literal('allocation.committed'),payload:z.object({examId:z.uuid(),runId:z.uuid(),inputDigest:z.string().regex(/^[a-f0-9]{64}$/),assignmentDigest:z.string().regex(/^[a-f0-9]{64}$/),count:z.number().int().nonnegative()})});
