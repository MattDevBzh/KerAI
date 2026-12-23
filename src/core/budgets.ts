import type { Feature, FeatureBudget, Usage, UsageTotals } from '../shared/types';
import { allFeatures } from '../shared/subplans';

export const defaultBudget: FeatureBudget = {
  maxRuns: 0,
  maxPromptChars: 60000,
  modelProfile: 'current',
};
const measured = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
export function usageTotals(feature: Feature): UsageTotals {
  return totalUsage(
    allFeatures([feature]).flatMap((f) =>
      f.steps.flatMap((step) => step.attempts.map((a) => a.usage)),
    ),
  );
}

/** One cumulative snapshot per attempt, even if a model filter selects only a share. */
export function totalUsage(snapshots: (Usage | undefined)[]): UsageTotals {
  const totals: UsageTotals = {
    runs: 0,
    inputTokens: 0,
    outputTokens: 0,
    nanoAiu: 0,
    unknownTokenRuns: 0,
    unknownCostRuns: 0,
  };
  for (const usage of snapshots) {
    totals.runs++;
    if (measured(usage?.inputTokens)) totals.inputTokens += usage.inputTokens;
    if (measured(usage?.outputTokens)) totals.outputTokens += usage.outputTokens;
    if (usage?.incompleteTokens || !measured(usage?.inputTokens) || !measured(usage?.outputTokens))
      totals.unknownTokenRuns++;
    if (usage?.unit === 'nano-AIU' && measured(usage.cost)) totals.nanoAiu += usage.cost;
    if (usage?.incompleteCost || usage?.unit !== 'nano-AIU' || !measured(usage?.cost))
      totals.unknownCostRuns++;
  }
  return totals;
}
export function executionCallCount(feature: Feature): number {
  return allFeatures([feature])
    .flatMap((f) => f.steps)
    .reduce(
      (total, step) =>
        total +
        step.attempts.reduce(
          (sum, attempt) => sum + (attempt.pair ? Math.max(1, attempt.pair.calls) : 1),
          0,
        ),
      0,
    );
}
// The caller holds the workspace lease for the whole turn. A child borrows
// the available balance, then only measured usage remains on the tree.
export function remainingBudget(path: Feature[], fallback = defaultBudget) {
  const remaining: { runs?: number; tokens?: number; nanoAiu?: number } = {};
  const tighten = (key: keyof typeof remaining, value: number) => {
    remaining[key] = Math.max(0, Math.min(remaining[key] ?? Infinity, value));
  };
  for (const feature of path) {
    const budget = feature.budget ?? fallback;
    if (budget.maxRuns > 0) tighten('runs', budget.maxRuns - executionCallCount(feature));
    if (budget.maxTokens === undefined && budget.maxNanoAiu === undefined) continue;
    const totals = usageTotals(feature);
    if (budget.maxTokens !== undefined)
      tighten(
        'tokens',
        totals.unknownTokenRuns ? 0 : budget.maxTokens - totals.inputTokens - totals.outputTokens,
      );
    if (budget.maxNanoAiu !== undefined)
      tighten('nanoAiu', totals.unknownCostRuns ? 0 : budget.maxNanoAiu - totals.nanoAiu);
  }
  return remaining;
}
/** Guard for a new call, never a conversion to a monetary cost guarantee. */
export function budgetBlockReason(feature: Feature): string | undefined {
  const budget = feature.budget ?? defaultBudget,
    totals = usageTotals(feature);
  if (budget.maxRuns > 0 && executionCallCount(feature) >= budget.maxRuns)
    return 'Budget : nombre maximal de runs atteint.';
  if (budget.maxTokens !== undefined) {
    if (totals.unknownTokenRuns)
      return 'Budget : consommation de tokens inconnue pour une tentative. Reprise humaine requise.';
    if (totals.inputTokens + totals.outputTokens >= budget.maxTokens)
      return 'Budget : plafond de tokens mesurés atteint.';
  }
  if (budget.maxNanoAiu !== undefined) {
    if (totals.unknownCostRuns)
      return 'Budget : consommation en crédits inconnue pour une tentative. Reprise humaine requise.';
    if (totals.nanoAiu >= budget.maxNanoAiu) return 'Budget : plafond de crédits mesuré atteint.';
  }
  return undefined;
}
