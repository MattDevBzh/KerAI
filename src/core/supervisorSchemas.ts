import { z } from 'zod';
const id = z.string().min(1).max(150);
const destination = { id, version: z.number().int().positive() };
const line = z
  .object({
    owner: id,
    source: id,
    title: z.string().trim().min(1).max(300),
    need: z.string().trim().max(8000),
    criteria: z.string().trim().max(3000),
    exclusions: z.string().trim().max(2000),
    workflow: id,
    ticket: z.number().int().positive().optional(),
    repository: z.string().max(700).optional(),
    after: z.number().int().min(0).optional(),
    featureId: id.optional(),
  })
  .strict();
const review = {
  owner: id,
  featureId: id,
  repository: z.string().min(1).max(700),
  pr: z.number().int().positive(),
};
export const supervisorCommand = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('monitor'), ...review, mode: z.enum(['once', 'watch', 'stop']) })
    .strict(),
  z
    .object({
      action: z.literal('reviewFix'),
      ...review,
      signature: id,
      head: id,
      lot: z.string().uuid(),
    })
    .strict(),
  z.object({ action: z.literal('scope'), id, read: z.boolean(), model: z.boolean() }).strict(),
  z
    .object({
      action: z.literal('prepare'),
      lot: z.string().uuid(),
      name: z.string().trim().min(1).max(100),
      lines: z.array(line).min(1).max(12),
    })
    .strict(),
  z
    .object({
      action: z.literal('create'),
      lot: id,
      versions: z.array(z.object(destination).strict()).min(1).max(12),
    })
    .strict(),
  z
    .object({
      action: z.literal('control'),
      ...destination,
      op: z.enum(['pause', 'revoke', 'priority', 'reconcile', 'verify', 'release']),
    })
    .strict(),
  z
    .object({
      action: z.literal('authorize'),
      ...destination,
      stamp: z.string().max(100000),
      minutes: z.number().int().min(1).max(240),
      runs: z.number().int().min(1).max(20),
      write: z.boolean(),
    })
    .strict(),
  z
    .object({ action: z.literal('capacity'), capacity: z.union([z.literal(1), z.literal(2)]) })
    .strict(),
  z.object({ action: z.literal('freeze'), frozen: z.boolean() }).strict(),
  z.object({ action: z.literal('read'), ids: z.array(id).max(1000) }).strict(),
  z
    .object({
      action: z.literal('ask'),
      question: z.string().trim().min(1).max(1500),
      projectId: id,
    })
    .strict(),
  z.object({ action: z.literal('clear') }).strict(),
]);
export type SupervisorCommand = z.infer<typeof supervisorCommand>;
export type SupervisorLine = z.infer<typeof line>;
