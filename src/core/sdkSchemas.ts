import { z } from 'zod';

export const nativeCitationSchema = z
  .object({
    sourceId: z.string().max(4000),
    title: z.string().max(4000).optional(),
    url: z.string().max(16000).optional(),
    path: z.string().max(16000).optional(),
    citedText: z.string().max(100000).optional(),
    startIndex: z.number().int().nonnegative(),
    endIndex: z.number().int().nonnegative(),
  })
  .refine((value) => value.endIndex >= value.startIndex, 'Plage de citation invalide.');

export const runtimeContextUsageSchema = z.object({
  currentTokens: z.number().finite().nonnegative(),
  tokenLimit: z.number().finite().nonnegative(),
  messagesLength: z.number().int().nonnegative(),
  systemTokens: z.number().finite().nonnegative().optional(),
  conversationTokens: z.number().finite().nonnegative().optional(),
  toolDefinitionsTokens: z.number().finite().nonnegative().optional(),
  updatedAt: z.string(),
});
