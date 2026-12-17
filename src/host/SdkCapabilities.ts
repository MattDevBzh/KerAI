import { isReviewStep } from '../shared/reviews';
import { z } from 'zod';
import type { RunInput } from '../shared/types';
import type { NativeCitation } from '../shared/sdk';
import type { SessionEvent } from '@microsoft/copilot-sdk';
import { prGeneratedTextSchema } from '../core/pullRequestSchemas';
import { prAdminProposalSchema } from '../core/prAdministrationSchemas';
import { analysisSchema } from '../core/observationSchemas';
import { remainingBudget } from '../core/budgets';
import { toCredits } from '../shared/credits';

const finding = z
  .object({
    id: z.string(),
    severity: z.enum(['info', 'warning', 'blocking']),
    message: z.string(),
    file: z.string().nullable(),
    line: z.number().int().positive().nullable(),
  })
  .strict();
const review = z
  .object({
    verdict: z.enum(['pass', 'changes_requested']),
    summary: z.string(),
    findings: z.array(finding),
  })
  .strict();
const question = z
  .object({ id: z.string(), text: z.string(), choices: z.array(z.string()).nullable() })
  .strict();
export const structuredDeliverable = z
  .object({ content: z.string(), questions: z.array(question), review: review.nullable() })
  .strict();

/** Conversational turns retain natural text and native ask_user. Only final machine contracts use JSON. */
export function responseContract(input: RunInput, native: boolean) {
  if (input.prResponse === 'pr-draft')
    return { kind: input.prResponse, schema: prGeneratedTextSchema };
  if (input.prResponse === 'pr-administration')
    return {
      kind: input.prResponse,
      schema: prAdminProposalSchema.extend({
        title: prAdminProposalSchema.shape.title.unwrap().nullable(),
        description: prAdminProposalSchema.shape.description.unwrap().nullable(),
      }),
    };
  if (input.observation) return { schema: analysisSchema, kind: 'observation' as const };
  const pairTurn = input.pairTurn ?? input.attempt.pair?.turn?.kind;
  const conversationalReview = Boolean(pairTurn && !['work', 'solo'].includes(pairTurn));
  const needsReview = isReviewStep(input.feature, input.step, input.automation?.reviewStepId);
  if (input.mode === 'discussion' || conversationalReview || (input.nativeReadOnly && !needsReview))
    return undefined;
  if (needsReview || (!native && !input.attempt.pair))
    return {
      schema: needsReview ? structuredDeliverable.extend({ review }) : structuredDeliverable,
      kind: 'deliverable' as const,
      requiresReview: Boolean(needsReview),
    };
  return undefined;
}

/** Normalize to the existing host contracts so historical reports remain readable. */
export function decodeStructuredResponse(
  content: string,
  kind: 'observation' | 'deliverable' | NonNullable<RunInput['prResponse']>,
  requiresReview = false,
): string {
  // Keep the writers' own validation, including redaction, diff resolution and bounded repair.
  if (kind === 'pr-draft' || kind === 'pr-administration') return content;
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new Error('La réponse structurée Copilot est invalide. Relance cette étape.');
  }
  if (kind === 'observation') return JSON.stringify(analysisSchema.parse(value));
  const parsed = structuredDeliverable.parse(value);
  if (requiresReview && !parsed.review)
    throw new Error('Le verdict de revue manque dans la réponse structurée. Relance la relecture.');
  const blocks = [parsed.content];
  if (parsed.questions.length)
    blocks.push(
      '```feature-studio-questions\n' +
        JSON.stringify({
          questions: parsed.questions.map(({ choices, ...q }) => ({
            ...q,
            ...(choices ? { choices } : {}),
          })),
        }) +
        '\n```',
    );
  if (parsed.review)
    blocks.push(
      '```feature-studio-review\n' +
        JSON.stringify({
          ...parsed.review,
          findings: parsed.review.findings.map(({ file, line, ...f }) => ({
            ...f,
            ...(file ? { file } : {}),
            ...(line ? { line } : {}),
          })),
        }) +
        '\n```',
    );
  return blocks.join('\n\n');
}

export function runtimeBudget(input: RunInput) {
  const budget = input.feature.budget ?? input.settings.budgetDefaults;
  const {
    runs: remainingRuns,
    nanoAiu: remainingNanoAiu,
    tokens: remainingTokens,
  } = input.remainingBudget ??
  remainingBudget(
    [
      {
        ...input.feature,
        steps: input.feature.steps.map((step) => ({
          ...step,
          attempts: step.attempts.filter(
            (attempt) =>
              attempt.id !== input.attempt.id || attempt.status !== 'running' || attempt.usage,
          ),
        })),
      },
    ],
    budget,
  );
  const credits = remainingNanoAiu === undefined ? undefined : toCredits(remainingNanoAiu);
  return {
    maxToolTurns: Math.min(1000, Math.max(1, Math.floor(budget?.maxToolTurns ?? 60))),
    // Runtime credits are session-wide with a floor of 30. A resumed session already has
    // billed history, so its tighter remaining budget is enforced from live usage below.
    limits:
      !input.resumeSessionId && credits !== undefined && credits >= 30
        ? { maxAiCredits: credits }
        : undefined,
    remainingNanoAiu,
    remainingRuns,
    remainingTokens,
  };
}

export function nativeCitations(
  event: Extract<SessionEvent, { type: 'assistant.message' }>,
  safe: (text: string) => string,
): NativeCitation[] {
  const data = event.data.citations;
  if (!data) return [];
  const sources = new Map(data.sources.slice(0, 100).map((s) => [s.id, s]));
  const result: NativeCitation[] = [];
  for (const span of data.spans.slice(0, 100)) {
    if (
      !Number.isInteger(span.startIndex) ||
      !Number.isInteger(span.endIndex) ||
      span.startIndex < 0 ||
      span.endIndex <= span.startIndex ||
      span.endIndex > event.data.content.length
    )
      continue;
    for (const reference of span.references.slice(0, 20)) {
      const source = sources.get(reference.sourceId);
      if (!source) continue;
      const url =
        source.url && /^https?:\/\//i.test(source.url)
          ? safe(source.url).slice(0, 4000)
          : undefined;
      const path =
        source.path && !source.path.includes('\0') ? safe(source.path).slice(0, 4000) : undefined;
      if (!url && !path) continue;
      result.push({
        sourceId: safe(source.id).slice(0, 200),
        title: source.title ? safe(source.title).slice(0, 1000) : undefined,
        url,
        path,
        citedText: reference.citedText ? safe(reference.citedText).slice(0, 4000) : undefined,
        startIndex: span.startIndex,
        endIndex: span.endIndex,
      });
      if (result.length >= 100) return result;
    }
  }
  return result;
}

/** Frequent core tools stay visible; occasional domain tools are discovered inside the allowlist. */
export const occasionalTool = (name: string) =>
  /^studio_(devops_|browser_|navigation_|remote_review|read_personal_resource|write_review_report)/.test(
    name,
  );
