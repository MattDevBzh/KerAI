import { z } from 'zod';

const instant = z.string().datetime({ offset: true });
const id = z.string().min(1).max(180);
const title = z.string().trim().min(1).max(300);
const section = z.string().trim().max(64);

export const centerPreferences = z
  .object({
    desktop: z.boolean().default(true),
    azure: z.boolean().default(true),
    groups: z.enum(['all', 'subscriptions', 'none']).default('all'),
    interval: z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(15)]).default(3),
  })
  .strict();

const entry = z
  .object({
    id,
    source: z.enum(['ticket', 'pr', 'kerai', 'personal']),
    kind: z.enum(['mention', 'review', 'assigned', 'session', 'decision', 'task']),
    title,
    detail: z.string().max(2400),
    at: instant,
    project: z.string().max(300).optional(),
    author: z.string().max(200).optional(),
    via: z.string().max(300).optional(),
    reference: z.string().max(70).optional(),
    url: z
      .string()
      .url()
      .regex(/^https:\/\/dev\.azure\.com\//)
      .optional(),
    featureId: id.optional(),
    stepId: id.optional(),
    status: z.enum(['pending', 'ignored', 'validated', 'todo', 'done']),
    seenAt: instant.optional(),
    resolvedAt: instant.optional(),
    automatic: z.boolean().optional(),
    taskTitle: title.optional(),
    section: section.optional(),
    note: z.string().trim().max(1600).optional(),
  })
  .strict();

export const sourceCursor = z.object({
  since: instant,
  lastId: z.number().int().nonnegative(),
  firstSeen: instant,
  alertSince: instant,
  retry: z.array(z.number().int().positive()).max(30).optional(),
  prOffset: z.number().int().nonnegative(),
  seenPrs: z.array(z.number().int().positive()).max(2000).optional(),
});

export const centerFile = z
  .object({
    version: z.literal(1),
    preferences: centerPreferences,
    entries: z.array(entry),
    cursors: z.record(z.string().regex(/^[a-f0-9]{64}$/), sourceCursor),
  })
  .strict();

const taskFields = { title, section, note: z.string().trim().max(1600) };
export const centerCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('focus'), featureId: id.optional() }).strict(),
  z.object({ action: z.literal('sync') }).strict(),
  z.object({ action: z.literal('settings'), preferences: centerPreferences }).strict(),
  z.object({ action: z.literal('create'), ...taskFields }).strict(),
  z.object({ action: z.literal('task'), id, ...taskFields }).strict(),
  z
    .object({ action: z.enum(['seen', 'ignore', 'validate', 'restore', 'complete', 'reopen']), id })
    .strict(),
]);

export type CenterCommand = z.infer<typeof centerCommand>;
export type CenterEntry = z.infer<typeof entry>;
export type CenterFile = z.infer<typeof centerFile>;
export type SourceCursor = z.infer<typeof sourceCursor>;
export type CenterPreferences = z.infer<typeof centerPreferences>;
export interface CenterSource {
  name: string;
  groups: string[];
  subscriptions: string[];
  notices: string[];
  syncedAt?: string;
}
export interface CenterSync {
  syncing: boolean;
  sources: CenterSource[];
}
export interface CenterState extends CenterSync {
  entries: CenterEntry[];
  preferences: CenterPreferences;
  error?: string;
}

export function changeEntry(item: CenterEntry, command: CenterCommand, now: string): CenterEntry {
  const fresh = { ...item, seenAt: item.seenAt ?? now };
  switch (command.action) {
    case 'seen':
      return item.seenAt ? item : fresh;
    case 'ignore':
    case 'validate':
      if (item.status === 'pending')
        return {
          ...fresh,
          status: command.action === 'ignore' ? 'ignored' : 'validated',
          resolvedAt: now,
        };
      break;
    case 'task':
      if (item.status === 'pending' || item.status === 'todo')
        return {
          ...fresh,
          status: 'todo',
          taskTitle: command.title,
          section: command.section,
          note: command.note,
        };
      break;
    case 'complete':
      if (item.status === 'todo') return { ...fresh, status: 'done', resolvedAt: now };
      break;
    case 'reopen':
      if (item.status === 'done') return { ...fresh, status: 'todo', resolvedAt: undefined };
      break;
    case 'restore':
      if (item.status === 'validated' || item.status === 'ignored')
        return { ...fresh, status: 'pending', resolvedAt: undefined, automatic: false };
  }
  throw new Error('Cet élément a déjà changé. Vérifie son état dans la liste.');
}
