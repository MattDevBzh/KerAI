import { z } from 'zod';
import { LOG_LEVELS } from '../shared/diagnostic';
const id = z.string().min(1).max(150);
const field = z.string().min(1).max(200);
export const logQuerySchema = z
  .object({
    sourceIds: z.array(id).max(100),
    text: z.string().max(2000),
    exclude: z.string().max(2000),
    caseSensitive: z.boolean(),
    levels: z.array(z.enum(LOG_LEVELS)).max(7),
    servers: z.array(z.string().max(500)).max(100),
    from: z.number().finite().min(-8640000000000000).max(8640000000000000).optional(),
    to: z.number().finite().min(-8640000000000000).max(8640000000000000).optional(),
    filters: z
      .array(
        z
          .object({
            field,
            operator: z.enum([
              'contains',
              'notContains',
              'equals',
              'notEquals',
              'exists',
              'gt',
              'lt',
            ]),
            value: z.string().max(2000),
          })
          .strict(),
      )
      .max(12),
    bookmarked: z.boolean(),
    signature: z.string().max(100).optional(),
    offset: z.number().int().min(0).max(100000000),
    limit: z.number().int().min(1).max(200),
    order: z.enum(['asc', 'desc']),
  })
  .strict()
  .refine(
    (q) => q.from === undefined || q.to === undefined || q.from <= q.to,
    'La fin doit suivre le début.',
  );
const levelRules = z
  .array(z.object({ token: z.string().trim().min(1).max(64), level: z.enum(LOG_LEVELS) }).strict())
  .max(32)
  .refine((rules) => {
    const tokens = rules.map((r) =>
      r.token
        .trim()
        .replace(/^[\[({](.*)[\])}]$/, '$1')
        .trim()
        .toLowerCase(),
    );
    return tokens.every(Boolean) && new Set(tokens).size === tokens.length;
  }, 'Chaque marqueur doit être non vide et unique.');
export const diagnosticCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('library') }).strict(),
  z.object({ action: z.literal('pick'), directory: z.boolean().optional() }).strict(),
  z
    .object({
      action: z.literal('import'),
      name: z.string().trim().min(1).max(120),
      mode: z.enum(['import', 'linked']),
      inputs: z
        .array(
          z
            .object({
              path: z.string().trim().min(1).max(4096),
              server: z.string().trim().max(200).optional(),
            })
            .strict(),
        )
        .min(1)
        .max(100),
      mapping: z
        .object({
          timestamp: field.optional(),
          level: field.optional(),
          message: field.optional(),
          server: field.optional(),
          service: field.optional(),
          category: field.optional(),
          traceId: field.optional(),
        })
        .strict(),
      offsetMinutes: z.number().int().min(-840).max(840),
      recursive: z.boolean(),
    })
    .strict(),
  z.object({ action: z.literal('levels'), sourceId: id, rules: levelRules }).strict(),
  z
    .object({
      action: z.literal('previewLevels'),
      sourceId: id,
      rules: levelRules,
      sample: z.string().min(1).max(8000),
    })
    .strict(),
  z.object({ action: z.literal('refresh'), sourceId: id }).strict(),
  z.object({ action: z.literal('remove'), sourceId: id }).strict(),
  z.object({ action: z.literal('query'), query: logQuerySchema }).strict(),
  z.object({ action: z.literal('detail'), eventId: id }).strict(),
  z.object({ action: z.literal('bookmark'), eventId: id, value: z.boolean() }).strict(),
  z
    .object({
      action: z.literal('saveQuery'),
      id: id.optional(),
      name: z.string().trim().min(1).max(100),
      query: logQuerySchema,
    })
    .strict(),
  z.object({ action: z.literal('deleteQuery'), id }).strict(),
  z
    .object({
      action: z.literal('export'),
      query: logQuerySchema,
      format: z.enum(['jsonl', 'csv']),
      original: z.boolean().optional(),
      expectedTotal: z.number().int().nonnegative().optional(),
      eventIds: z.array(id).min(1).max(20).optional(),
    })
    .strict(),
  z.object({ action: z.literal('cancel'), targetId: id }).strict(),
]);
export const diagnosticMessageSchema = z
  .object({ type: z.literal('diagnostic'), requestId: id, command: diagnosticCommandSchema })
  .strict();
