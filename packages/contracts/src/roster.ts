import { z } from 'zod';
export const rosterMemberSchema=z.object({id:z.uuid(),candidateId:z.uuid(),appliedAt:z.iso.datetime(),preferences:z.array(z.number().int().min(1).max(30)).length(3).refine(x=>new Set(x).size===3),groundFloor:z.boolean(),scribe:z.boolean()});
export type RosterMember=z.infer<typeof rosterMemberSchema>;
const base=z.object({eventId:z.uuid(),schemaVersion:z.literal(1),aggregateType:z.literal('roster'),aggregateId:z.uuid(),aggregateVersion:z.literal(1),occurredAt:z.iso.datetime(),traceId:z.uuid(),correlationId:z.uuid(),causationId:z.uuid(),producer:z.literal('applications')});
export const rosterPageSchema=base.extend({type:z.literal('application.roster-page'),payload:z.object({rosterId:z.uuid(),examId:z.uuid(),pageIndex:z.number().int().nonnegative(),members:z.array(rosterMemberSchema).min(1).max(1000),digest:z.string().regex(/^[a-f0-9]{64}$/)})});
export const rosterSealedSchema=base.extend({type:z.literal('application.roster-sealed'),payload:z.object({rosterId:z.uuid(),examId:z.uuid(),count:z.number().int().nonnegative(),pageCount:z.number().int().nonnegative(),digest:z.string().regex(/^[a-f0-9]{64}$/)})});
export const rosterEventSchema=z.discriminatedUnion('type',[rosterPageSchema,rosterSealedSchema]);
