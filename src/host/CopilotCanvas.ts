import { createCanvas } from '@microsoft/copilot-sdk';
import { z } from 'zod';
import { canvasContentSchema, canvasId } from '../core/canvas';
import type { RunCallbacks } from '../shared/types';

export const CANVAS_TOOLS = ['list_canvas_capabilities', 'open_canvas', 'invoke_canvas_action'];
export function copilotCanvas(
  callbacks: RunCallbacks,
  signal: AbortSignal,
  sanitize: (text: string) => string,
) {
  const guard = () => {
    if (signal.aborted || !callbacks.onCanvas || !callbacks.getCanvases)
      throw new Error('Canvas indisponible pour cette tentative.');
  };
  const read = (id: string) => {
    guard();
    const canvas = callbacks.getCanvases!().find((c) => c.id === id);
    if (!canvas) throw new Error('Canvas introuvable.');
    const { history: _history, ...value } = canvas;
    return JSON.parse(sanitize(JSON.stringify(value))) as typeof value;
  };
  return createCanvas({
    id: 'workspace',
    displayName: 'Canvas KerAI',
    description:
      'Documents, tableaux et prototypes partagés avec l’humain. Données persistantes propres à cette session ; aucune validation ni exécution de projet.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        kind: { type: 'string', enum: ['document', 'board', 'html'] },
      },
    },
    open: async (ctx) => {
      guard();
      const input = z
        .object({
          id: canvasId.optional(),
          title: z.string().min(1).max(120).optional(),
          kind: z.enum(['document', 'board', 'html']).optional(),
        })
        .strict()
        .parse(ctx.input ?? {});
      if (input.id) {
        const title = read(input.id).title;
        callbacks.onCanvasOpened?.(input.id);
        return { title, status: input.id };
      }
      const id = canvasId.parse(ctx.instanceId);
      const existing = callbacks.getCanvases!().find((c) => c.id === id);
      if (!existing)
        await callbacks.onCanvas!({
          action: 'create',
          id,
          value: {
            title: sanitize(input.title ?? 'Nouveau Canvas'),
            kind: input.kind ?? 'document',
            content: '',
            cards: [],
          },
        });
      callbacks.onCanvasOpened?.(id);
      return { title: read(id).title, status: id };
    },
    actions: [
      {
        name: 'list',
        description: 'Liste les Canvas de cette session et leurs révisions.',
        handler: () => {
          guard();
          return callbacks.getCanvases!().map(({ id, title, kind, revision }) => ({
            id,
            title,
            kind,
            revision,
          }));
        },
      },
      {
        name: 'read',
        description: 'Lit le contenu courant avant modification.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        handler: (ctx) => read(z.object({ id: canvasId }).strict().parse(ctx.input).id),
      },
      {
        name: 'update',
        description:
          'Remplace le contenu après lecture. La révision attendue empêche d’écraser une modification humaine. Les cartes done ne constituent jamais une validation.',
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            expectedRevision: { type: 'integer', minimum: 1 },
            value: JSON.parse(JSON.stringify(z.toJSONSchema(canvasContentSchema))),
          },
          required: ['id', 'expectedRevision', 'value'],
        },
        handler: async (ctx) => {
          guard();
          const input = z
            .object({
              id: canvasId,
              expectedRevision: z.number().int().positive(),
              value: canvasContentSchema,
            })
            .strict()
            .parse(ctx.input);
          const safe = canvasContentSchema.parse(JSON.parse(sanitize(JSON.stringify(input.value))));
          await callbacks.onCanvas!({ action: 'update', ...input, value: safe });
          return read(input.id);
        },
      },
    ],
  });
}
