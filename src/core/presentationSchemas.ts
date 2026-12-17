import { z } from 'zod';
import {
  markdownBlocks,
  layoutKinds,
  zoneRoles,
  adjustable,
  presentationFonts,
  presentationFormats,
  presentationLimits,
} from '../shared/presentation';

const scope = z.enum(['full', 'insert']);
const format = z.enum(presentationFormats);
const color = z.string().regex(/^[0-9a-f]{6}$/i);
const font = z.enum(presentationFonts);
const look = z
  .object({
    font,
    headingFont: font,
    accent: color,
    paper: color,
    ink: color,
    titleSize: z.number().int().min(12).max(56),
    bodySize: z.number().int().min(8).max(32),
    centered: z.boolean(),
    aspect: z.enum(['wide', 'standard']),
  })
  .strict();
const cleanText = (limit: number) =>
  z
    .string()
    .max(limit)
    .regex(/^[^\u0000-\u0008\u000B\u000C\u000E-\u001F]*$/);
const id = z.number().int().min(0).max(500);
const slot = z
  .object({
    role: z.enum(zoneRoles),
    box: z.array(z.number().int().min(-800).max(800)).length(4),
    capacity: z.number().int().min(1).max(6000),
    group: id.optional(),
    cell: z.array(id).length(3).optional(),
  })
  .strict();
const plan = z
  .object({
    frames: z
      .array(
        z
          .object({ id, page: id, kind: z.enum(layoutKinds), slots: z.array(slot).min(1).max(200) })
          .strict(),
      )
      .min(1)
      .max(40),
    sequence: z.array(id).max(40),
  })
  .strict()
  .refine(({ frames, sequence }) => {
    const ids = new Set(frames.map((f) => f.id));
    return (
      ids.size === frames.length &&
      sequence.every((i) => ids.has(i)) &&
      frames.reduce((n, f) => n + f.slots.length, 0) <= 600
    );
  });
export const presentationInputSchema = z
  .object({
    format,
    prompt: cleanText(presentationLimits.prompt).trim().min(1),
    instructions: cleanText(presentationLimits.instructions),
    source: cleanText(presentationLimits.source),
    composition: z
      .object({
        scope,
        plan: plan.optional(),
        layouts: z
          .array(
            z
              .object({ kind: z.enum(layoutKinds), zones: z.number().int().min(0).max(24) })
              .strict(),
          )
          .max(24)
          .optional(),
      })
      .strict()
      .optional(),
    structure: z.array(z.enum(markdownBlocks)).max(48).optional(),
    model: z
      .string()
      .regex(/^[a-zA-Z0-9._:/-]{1,120}$/)
      .optional(),
  })
  .strict()
  .refine((value) =>
    value.format === 'md'
      ? !value.composition
      : !value.structure &&
        (value.format === 'pptx' || !(value.composition?.layouts || value.composition?.plan)),
  );
export const presentationDraftSchema = z
  .object({
    content: cleanText(presentationLimits.content).refine((s) => !!s.trim()),
    look,
    actualModel: z
      .string()
      .regex(/^[a-zA-Z0-9._:/-]{1,120}$/)
      .optional(),
    slides: z
      .array(z.object({ id, values: z.array(cleanText(12000)).min(1).max(200) }).strict())
      .min(1)
      .max(200)
      .refine(
        (rows) =>
          rows.reduce((n, r) => n + r.values.reduce((total, x) => total + x.length, 0), 0) <=
          presentationLimits.content,
      )
      .optional(),
  })
  .strict();
export const presentationMessageSchema = z
  .object({
    type: z.literal('presentation'),
    requestId: z.string().uuid(),
    command: z.discriminatedUnion('action', [
      z.object({ action: z.literal('generate'), input: presentationInputSchema }).strict(),
      z.object({ action: z.literal('cancel') }).strict(),
      z
        .object({
          action: z.literal('save'),
          format,
          draft: presentationDraftSchema,
          office: z
            .object({
              scope,
              reference: z
                .object({
                  data: z
                    .string()
                    .min(4)
                    .max(Math.ceil(presentationLimits.officeBytes / 3) * 4)
                    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
                  artwork: z.boolean(),
                  choices: z.array(z.number().int().min(-1).max(500)).max(200),
                  changes: z.array(z.enum(adjustable)).max(8),
                })
                .strict()
                .optional(),
            })
            .strict()
            .optional(),
        })
        .strict()
        .refine(
          (value) =>
            (!value.office || value.format !== 'md') &&
            (!value.draft.slides ||
              (value.format === 'pptx' &&
                !!value.office?.reference &&
                !value.office.reference.choices.length)),
        ),
    ]),
  })
  .strict();
