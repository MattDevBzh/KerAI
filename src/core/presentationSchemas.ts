import { z } from 'zod';
import {
  markdownBlocks,
  layoutKinds,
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
export const presentationInputSchema = z
  .object({
    format,
    prompt: cleanText(presentationLimits.prompt).trim().min(1),
    instructions: cleanText(presentationLimits.instructions),
    source: cleanText(presentationLimits.source),
    composition: z
      .object({
        scope,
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
      : !value.structure && (value.format === 'pptx' || !value.composition?.layouts),
  );
export const presentationDraftSchema = z
  .object({ content: cleanText(presentationLimits.content).refine((s) => !!s.trim()), look })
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
        .refine((value) => !value.office || value.format !== 'md'),
    ]),
  })
  .strict();
