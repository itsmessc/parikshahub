import { z } from 'zod';
export const option=z.enum(['A','B','C','D']);
export const question=z.union([z.object({dropped:z.literal(true)}).strict(),z.object({accepted:z.array(option).min(1).max(4)}).strict().refine(q=>new Set(q.accepted).size===q.accepted.length)]);
export const answerOptions=z.array(option.nullable()).min(1).max(150);
export const scoreRecord=z.object({
 candidateId:z.uuid(),sessionId:z.string().min(1).max(80),sheetRevision:z.number().int().positive(),
 digest:z.string().regex(/^[a-f0-9]{64}$/),rawQuarterUnits:z.number().int(),normalisedCents:z.number().int(),rank:z.number().int().positive(),wrong:z.number().int().nonnegative(),
 contributions:z.array(z.number().int()).min(1).max(150)
}).strict();
const statistics=z.object({count:z.number().int().positive(),mean:z.number(),sd:z.number().positive()}).strict();
export const scoredCohort=z.object({
 eventId:z.uuid(),type:z.literal('scoring.run-completed'),schemaVersion:z.literal(1),aggregateType:z.literal('scoring-run'),aggregateId:z.uuid(),aggregateVersion:z.literal(1),
 occurredAt:z.iso.datetime(),traceId:z.uuid(),correlationId:z.uuid(),causationId:z.uuid(),producer:z.literal('assessment'),
 payload:z.object({examId:z.uuid(),version:z.number().int().positive(),reason:z.string().min(3).max(160),
  manifestDigest:z.string().regex(/^[a-f0-9]{64}$/),expectedCount:z.number().int().min(2).max(500),
  policyVersion:z.literal(1),cohortId:z.uuid(),rules:z.array(z.object({sessionId:z.string(),questions:z.array(question).length(150)}).strict()).min(1).max(10),
  overall:statistics,shifts:z.record(z.string(),statistics),results:z.array(scoreRecord).min(2).max(500)
 }).strict()
}).strict();
export type ScoreRecord=z.infer<typeof scoreRecord>;


export function scoreManifestRows(rows:ScoreRecord[]){
 return JSON.stringify(rows.map(r=>[r.candidateId,r.sessionId,r.sheetRevision,r.digest,r.rawQuarterUnits,r.normalisedCents,r.rank,r.wrong,r.contributions]));
}
