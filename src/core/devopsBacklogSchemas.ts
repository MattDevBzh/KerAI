import { z } from 'zod';
const id = z.number().int().positive();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const backlogChildSchema = z
  .object({
    type: z.string().trim().min(1).max(200),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10000),
    acceptanceCriteria: z.string().max(10000),
    after: z.number().int().min(1).max(9).optional(),
  })
  .strict();
export const backlogPlanSchema = z
  .object({
    id: z.string().uuid(),
    parentId: id,
    revision: id,
    children: z.array(backlogChildSchema).min(1).max(10),
    at: z.string().max(40),
    status: z.enum(['prepared', 'applying', 'complete', 'partial']),
    created: z
      .array(
        z
          .object({ index: z.number().int().min(0).max(9), id, url: z.string().url().max(1000) })
          .strict(),
      )
      .max(10),
    error: z.string().max(3000).optional(),
  })
  .strict();
const evidenceRef = z
  .object({ featureId: z.string().min(1).max(150), proofId: z.string().min(1).max(500) })
  .strict();
const verdict = z.enum(['accepted', 'rejected', 'pending']);
const criterionReviewSchema = z
  .object({
    criterionId: digest,
    text: z.string().max(20000),
    criteriaDigest: digest,
    verdict,
    note: z.string().max(5000),
    at: z.string().max(40),
    evidence: z
      .array(evidenceRef.extend({ fingerprint: digest, title: z.string().max(1000) }).strict())
      .max(20),
  })
  .strict();
export const backlogPreferencesSchema = z
  .object({
    plans: z.array(backlogPlanSchema).max(100),
    reviews: z.record(z.string().regex(/^\d+$/), z.array(criterionReviewSchema).max(200)),
  })
  .strict();
export const devOpsBacklogVariants = [
  z.object({ type: z.literal('devopsBacklogLoad'), rootId: id.optional() }).strict(),
  z
    .object({
      type: z.literal('devopsBacklogPreview'),
      parentId: id,
      revision: id,
      children: z.array(backlogChildSchema).min(1).max(10),
    })
    .strict(),
  z.object({ type: z.literal('devopsBacklogApply'), planId: z.string().uuid() }).strict(),
  z.object({ type: z.literal('devopsBacklogCriteria'), ticketId: id }).strict(),
  z
    .object({
      type: z.literal('devopsBacklogReview'),
      ticketId: id,
      digest,
      criterionId: digest,
      verdict,
      note: z.string().max(5000),
      evidence: z.array(evidenceRef).max(20),
    })
    .strict(),
] as const;
