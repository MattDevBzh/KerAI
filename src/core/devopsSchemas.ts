import { prAdministrationMessageVariants } from './prAdministrationSchemas';
import { pullRequestSettingsSchema, prReviewersSchema } from './pullRequestSchemas';
import { ticketFiltersSchema, ticketDevelopmentPlanSchema } from './devopsTicketSchemas';
import { z } from 'zod';
import { devOpsOperationsVariants } from './devopsOperationsSchemas';
import { devOpsBacklogVariants } from './devopsBacklogSchemas';
export const devOpsConfigSchema = z
  .object({
    provider: z.enum(['azure-devops', 'github']).optional(),
    organization: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/),
    project: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((v) => !/[\x00-\x1f/\\]/.test(v)),
    repository: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((v) => !/[\x00-\x1f/\\]/.test(v)),
    remote: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/),
  })
  .strict();
const ticketId = z.number().int().positive(),
  featureId = z.string().min(1).max(150),
  fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
export const devOpsMessageVariants = [
  ...devOpsBacklogVariants,
  ...devOpsOperationsVariants,
  ...prAdministrationMessageVariants,
  z
    .object({ type: z.literal('devopsAuthenticate'), method: z.enum(['cli', 'token']).optional() })
    .strict(),
  z
    .object({
      type: z.literal('devopsUpdateTicket'),
      ticketId,
      snapshotId: z.string().uuid(),
      sourceProjectKey: z.string().min(1).max(500),
      title: z.string().trim().min(1).max(200),
      description: z.string().max(50000),
      acceptanceCriteria: z.string().max(20000),
    })
    .strict(),
  z
    .object({
      type: z.literal('devopsSearchPrs'),
      scope: z.enum(['mine', 'review', 'all']),
      page: z.number().int().min(1).max(1000),
      status: z.enum(['active', 'completed', 'abandoned', 'all']),
    })
    .strict(),
  z.object({ type: z.literal('devopsInspectPr'), id: ticketId }).strict(),
  z
    .object({
      type: z.literal('devopsReplyPr'),
      id: ticketId,
      head: z.string().regex(/^[a-f0-9]{40,64}$/i),
      text: z.string().trim().min(1).max(10000),
    })
    .strict(),
  z.object({ type: z.literal('deliverySelectSession'), featureId: featureId.optional() }).strict(),
  z
    .object({ type: z.literal('deliverySavePrSettings'), settings: pullRequestSettingsSchema })
    .strict(),
  z
    .object({
      type: z.literal('deliveryGeneratePr'),
      featureId,
      target: z.string().min(1).max(200),
    })
    .strict(),
  z.object({ type: z.literal('deliveryCancelGeneration') }).strict(),
  z
    .object({
      type: z.literal('deliverySearchReviewers'),
      query: z.string().trim().min(2).max(200),
    })
    .strict(),
  z
    .object({
      type: z.enum(['devopsRefresh', 'devopsDisconnect', 'deliveryInspect']),
    })
    .strict(),
  z.object({ type: z.literal('devopsConfigure'), config: devOpsConfigSchema }).strict(),
  z.object({ type: z.literal('devopsLoadTicket'), ticketId }).strict(),
  z.object({ type: z.literal('devopsLinkFeature'), ticketId, featureId }).strict(),
  z
    .object({
      type: z.literal('devopsSearchTickets'),
      sourceProjectKey: z.string().min(1).max(500),
      filters: ticketFiltersSchema,
      more: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('devopsPrepareTicket'),
      ticketId,
      sourceProjectKey: z.string().min(1).max(500).optional(),
    })
    .strict(),
  z
    .object({ type: z.literal('devopsCreateFeature'), ticketId, plan: ticketDevelopmentPlanSchema })
    .strict(),
  z
    .object({
      type: z.literal('devopsLinkPullRequest'),
      pullRequestId: ticketId,
      featureId,
      ticketId: ticketId.optional(),
      replaces: z.object({ featureId, ticketId: ticketId.optional() }).strict().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('devopsUnlinkPullRequest'),
      pullRequestId: ticketId,
      featureId,
      ticketId: ticketId.optional(),
    })
    .strict(),
  z.object({ type: z.literal('deliveryChat'), text: z.string().trim().min(1).max(4000) }).strict(),
  z
    .object({
      type: z.literal('deliveryPreviewCommit'),
      paths: z
        .array(z.string().min(1).max(4000))
        .min(1)
        .max(200)
        .refine((p) => new Set(p).size === p.length),
      title: z.string().trim().min(1).max(200).optional(),
      intent: z.string().max(1000).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('deliveryCommit'),
      paths: z
        .array(z.string().min(1).max(4000))
        .min(1)
        .max(200)
        .refine((p) => new Set(p).size === p.length),
      title: z.string().trim().min(1).max(200),
      fingerprint,
    })
    .strict(),
  z
    .object({ type: z.literal('deliveryPreviewPush'), remote: devOpsConfigSchema.shape.remote })
    .strict(),
  z
    .object({
      type: z.literal('deliveryPreviewPr'),
      isDraft: z.boolean().optional(),
      reviewers: prReviewersSchema.optional(),
      title: z.string().trim().min(1).max(200),
      description: z.string().max(20000),
      target: z.string().min(1).max(200),
      ticketId: ticketId.optional(),
      featureId: featureId.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('deliveryExecute'),
      kind: z.enum(['commit', 'push', 'pr']),
      fingerprint,
    })
    .strict(),
] as const;
export const devOpsMessageSchema = z.discriminatedUnion('type', devOpsMessageVariants);
export const deliveryRulesSchema = z
  .object({
    types: z
      .array(z.string().regex(/^[a-z][a-z0-9-]{0,20}$/))
      .min(1)
      .max(20)
      .default(['feat', 'fix', 'docs', 'test', 'chore']),
    defaultType: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,20}$/)
      .default('chore'),
    scope: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{0,40}$/)
      .default(''),
    maxLength: z.number().int().min(30).max(200).default(100),
    summary: z.string().min(1).max(150).default('mettre à jour les fichiers sélectionnés'),
  })
  .strict();
