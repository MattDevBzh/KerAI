import { z } from 'zod';
import {
  CANVAS_KINDS,
  CANVAS_LIMITS,
  type CanvasMutation,
  type SessionCanvas,
} from '../shared/canvas';

export const canvasId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/);
export const canvasContentSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    kind: z.enum(CANVAS_KINDS),
    content: z.string().max(CANVAS_LIMITS.content),
    cards: z
      .array(
        z
          .object({
            id: canvasId,
            title: z.string().trim().min(1).max(200),
            description: z.string().max(2000),
            status: z.enum(['todo', 'doing', 'done']),
          })
          .strict(),
      )
      .max(CANVAS_LIMITS.cards)
      .refine(
        (cards) => new Set(cards.map((card) => card.id)).size === cards.length,
        'Identifiants de cartes dupliqués.',
      ),
  })
  .strict();
const revision = z.number().int().positive();
const revisionSchema = canvasContentSchema.extend({
  revision,
  updatedAt: z.string(),
  author: z.enum(['human', 'agent']),
});
export const sessionCanvasSchema = revisionSchema.extend({
  id: canvasId,
  createdAt: z.string(),
  templateId: canvasId.optional(),
  history: z.array(revisionSchema).max(CANVAS_LIMITS.history),
});
export const canvasTemplateSchema = canvasContentSchema.extend({
  id: canvasId,
  revision,
  updatedAt: z.string(),
  description: z.string().max(300),
  bundled: z.boolean().optional(),
});
export const canvasMutationSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create'),
      id: canvasId,
      value: canvasContentSchema,
      templateId: canvasId.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('update'),
      id: canvasId,
      expectedRevision: revision,
      value: canvasContentSchema,
    })
    .strict(),
  z
    .object({ action: z.literal('restore'), id: canvasId, expectedRevision: revision, revision })
    .strict(),
  z.object({ action: z.literal('delete'), id: canvasId, expectedRevision: revision }).strict(),
]);
export const canvasMessageVariants = [
  z
    .object({
      type: z.literal('canvas'),
      featureId: canvasId,
      requestId: z.string().uuid(),
      command: canvasMutationSchema,
    })
    .strict(),
  z
    .object({
      type: z.enum(['canvasPreview', 'canvasExport']),
      featureId: canvasId,
      canvasId,
      requestId: z.string().uuid(),
    })
    .strict(),
  z.object({ type: z.literal('canvasLibrary'), requestId: z.string().uuid() }).strict(),
  z
    .object({
      type: z.literal('canvasTemplateSave'),
      requestId: z.string().uuid(),
      id: canvasId,
      expectedRevision: z.number().int().nonnegative(),
      value: canvasContentSchema,
      description: z.string().max(300),
    })
    .strict(),
  z
    .object({
      type: z.literal('canvasTemplateDelete'),
      requestId: z.string().uuid(),
      id: canvasId,
      expectedRevision: revision,
    })
    .strict(),
  z
    .object({
      type: z.literal('canvasFromTemplate'),
      requestId: z.string().uuid(),
      featureId: canvasId,
      templateId: canvasId,
      canvasId,
    })
    .strict(),
] as const;

export function mutateCanvases(
  previous: SessionCanvas[],
  raw: CanvasMutation,
  author: 'human' | 'agent',
  at = new Date().toISOString(),
): SessionCanvas[] {
  const command = canvasMutationSchema.parse(raw);
  const current = previous.find((c) => c.id === command.id);
  if (command.action === 'create') {
    if (current) throw new Error('Ce Canvas existe déjà. Recharge la session.');
    if (previous.length >= CANVAS_LIMITS.documents)
      throw new Error('Cette session contient déjà 24 Canvas.');
    return [
      ...previous,
      sessionCanvasSchema.parse({
        ...command.value,
        id: command.id,
        revision: 1,
        createdAt: at,
        updatedAt: at,
        author,
        history: [],
        templateId: command.templateId,
      }),
    ];
  }
  if (!current) throw new Error('Canvas introuvable dans cette session.');
  if (command.expectedRevision !== current.revision)
    throw new Error(
      'Ce Canvas a changé. Ta saisie est conservée ; compare avec la dernière version avant de réessayer.',
    );
  if (command.action === 'delete') return previous.filter((c) => c.id !== current.id);
  const value =
    command.action === 'restore'
      ? current.history.find((v) => v.revision === command.revision)
      : command.value;
  if (!value) throw new Error('Cette version n’est plus disponible.');
  if (value.kind !== current.kind) throw new Error('Le type du Canvas ne peut pas changer.');
  const {
    id: _id,
    createdAt: _created,
    history: _history,
    templateId: _template,
    ...snapshot
  } = current;
  const next = sessionCanvasSchema.parse({
    ...current,
    ...canvasContentSchema.parse({
      title: value.title,
      kind: value.kind,
      content: value.content,
      cards: value.cards,
    }),
    revision: current.revision + 1,
    updatedAt: at,
    author,
    history: [...current.history, snapshot].slice(-CANVAS_LIMITS.history),
  });
  return previous.map((c) => (c.id === current.id ? next : c));
}
