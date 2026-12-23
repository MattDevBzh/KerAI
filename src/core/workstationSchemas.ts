import { z } from 'zod';
const text = z
  .string()
  .max(4096)
  .refine((v) => !v.includes('\0'), 'Caractère nul interdit.');
const id = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/);
const url = z
  .string()
  .max(2048)
  .refine((v) => !v || /^https?:\/\//i.test(v), 'URL HTTP(S) requise.');
export const localServiceSchema = z
  .object({
    id,
    projectId: id,
    name: z.string().trim().min(1).max(100),
    executable: text.refine((v) => v.trim().length > 0),
    args: z.array(text).max(100),
    directory: text,
    port: z.number().int().min(1).max(65535).optional(),
    healthUrl: url,
    dependencies: z.array(id).max(30),
  })
  .strict();
export const workstationConfigSchema = z
  .object({
    version: z.literal(1),
    containerEngine: z.enum(['auto', 'docker', 'podman']).optional(),
    tools: z.object({ code: text, visualStudio: text, gitExtensions: text }).strict(),
    projects: z
      .record(
        id,
        z
          .object({
            favorite: z.boolean(),
            tags: z.array(z.string().trim().min(1).max(30)).max(12),
            editor: z.enum(['default', 'code', 'visualStudio']),
            target: text,
            url,
            swagger: url,
          })
          .strict(),
      )
      .refine((v) => Object.keys(v).length <= 500),
    services: z.array(localServiceSchema).max(100),
    profiles: z
      .array(
        z
          .object({
            id,
            name: z.string().trim().min(1).max(100),
            serviceIds: z.array(id).min(1).max(100),
          })
          .strict(),
      )
      .max(50),
  })
  .strict()
  .superRefine((config, ctx) => {
    const ids = new Set(config.services.map((s) => s.id));
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (ids.size !== config.services.length) fail('Identifiants de services dupliqués.');
    if (new Set(config.profiles.map((p) => p.id)).size !== config.profiles.length)
      fail('Identifiants de profils dupliqués.');
    for (const p of config.profiles)
      if (p.serviceIds.some((id) => !ids.has(id))) fail('Profil : service inconnu.');
    const visited = new Set<string>(),
      visiting = new Set<string>();
    const visit = (id: string) => {
      if (visiting.has(id)) {
        fail('Dépendance circulaire entre services.');
        return;
      }
      if (visited.has(id)) return;
      visited.add(id);
      visiting.add(id);
      for (const dep of config.services.find((s) => s.id === id)?.dependencies ?? []) {
        if (!ids.has(dep)) fail('Dépendance inconnue.');
        else visit(dep);
      }
      visiting.delete(id);
    };
    for (const id of ids) visit(id);
  });
export const workstationMessageSchema = z
  .object({
    type: z.literal('workstation'),
    requestId: id,
    command: z.discriminatedUnion('action', [
      z.object({ action: z.literal('snapshot') }).strict(),
      z.object({ action: z.literal('save'), config: workstationConfigSchema }).strict(),
      z.object({ action: z.literal('addProjects') }).strict(),
      z.object({ action: z.literal('trust'), projectId: id }).strict(),
      z.object({ action: z.literal('discover'), projectId: id }).strict(),
      z
        .object({
          action: z.literal('open'),
          projectId: id,
          target: z.enum([
            'editor',
            'code',
            'visualStudio',
            'gitExtensions',
            'terminal',
            'folder',
            'url',
            'swagger',
          ]),
        })
        .strict(),
      z
        .object({
          action: z.literal('service'),
          id,
          operation: z.enum(['start', 'stop', 'restart']),
        })
        .strict(),
      z.object({ action: z.literal('profile'), id, operation: z.enum(['start', 'stop']) }).strict(),
      z
        .object({
          action: z.literal('logs'),
          id,
          container: z.boolean().optional(),
          diagnostic: z.boolean().optional(),
          context: text.optional(),
          engine: z.enum(['docker', 'podman']).optional(),
          target: text.optional(),
        })
        .strict(),
      z
        .object({
          action: z.literal('container'),
          id: z.string().regex(/^[a-f0-9]{64}$/),
          operation: z.enum(['start', 'stop', 'restart']),
          context: text,
          engine: z.enum(['docker', 'podman']).optional(),
          target: text.optional(),
        })
        .strict(),
    ]),
  })
  .strict();
