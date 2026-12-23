import { z } from 'zod';
const id = z.number().int().positive();
const continuation = z.string().min(1).max(2000).optional();
const fieldPath = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*){0,5}$/)
  .refine(
    (p) => !p.split('.').some((part) => ['__proto__', 'prototype', 'constructor'].includes(part)),
  );
export const productionProbeSchema = z
  .object({
    environmentId: id,
    url: z
      .string()
      .url()
      .max(2000)
      .refine((raw) => {
        const url = new URL(raw);
        return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
      }, 'Utilise une URL HTTPS sans identifiants ni fragment.'),
    commitPath: fieldPath,
    versionPath: fieldPath,
  })
  .strict();
export const operationsPreferencesSchema = z
  .object({
    probes: z.array(productionProbeSchema).max(50).default([]),
    receipts: z
      .record(
        z.string().max(200),
        z
          .object({
            revision: z.string().max(1000),
            read: z.boolean(),
            snoozedUntil: z.iso.datetime().optional(),
            updatedAt: z.iso.datetime(),
          })
          .strict(),
      )
      .default({}),
  })
  .strict();
export const devOpsOperationsVariants = [
  z.object({ type: z.literal('devopsOperationsPipelines'), continuation }).strict(),
  z
    .object({ type: z.literal('devopsOperationsBuilds'), pipelineId: id.optional(), continuation })
    .strict(),
  z.object({ type: z.literal('devopsOperationsBuild'), buildId: id }).strict(),
  z
    .object({
      type: z.literal('devopsOperationsLog'),
      buildId: id,
      logId: id,
      startLine: z.number().int().min(0).max(10000000).optional(),
    })
    .strict(),
  z.object({ type: z.literal('devopsOperationsReadiness'), prId: id }).strict(),
  z.object({ type: z.literal('devopsOperationsEnvironments'), continuation }).strict(),
  z
    .object({ type: z.literal('devopsOperationsDeployments'), environmentId: id, continuation })
    .strict(),
  z.object({ type: z.literal('devopsOperationsTrace'), ticketId: id }).strict(),
  z.object({ type: z.literal('devopsOperationsSaveProbe'), probe: productionProbeSchema }).strict(),
  z.object({ type: z.literal('devopsOperationsVerify'), environmentId: id, buildId: id }).strict(),
  z.object({ type: z.literal('devopsOperationsInbox') }).strict(),
  z
    .object({
      type: z.literal('devopsOperationsReceipt'),
      id: z.string().min(1).max(200),
      revision: z.string().min(1).max(1000),
      action: z.enum(['read', 'unread', 'snooze', 'unsnooze']),
    })
    .strict(),
] as const;
