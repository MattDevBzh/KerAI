import type { SessionEvent } from '@microsoft/copilot-sdk';
import type { Usage } from '../shared/types';

function numeric(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** One deduplicated SDK event. An unavailable subtotal of zero is not a measured zero. */
export function recordUsage(
  usage: Usage,
  data: Extract<SessionEvent, { type: 'assistant.usage' }>['data'],
) {
  const name = data.model?.trim();
  const model = name && name !== 'auto' ? name : 'Non communiqué';
  const breakdown = (usage.byModel ??= Object.create(null));
  const part = (breakdown[model] ??= {});
  const amount =
    data.aiCreditsStatus === 'unavailable' ? undefined : data.copilotUsage?.totalNanoAiu;
  for (const metric of [usage, part]) {
    if (!numeric(data.inputTokens) || !numeric(data.outputTokens)) metric.incompleteTokens = true;
    if (numeric(data.inputTokens))
      metric.inputTokens = (metric.inputTokens ?? 0) + data.inputTokens;
    if (numeric(data.outputTokens))
      metric.outputTokens = (metric.outputTokens ?? 0) + data.outputTokens;
    if (!numeric(amount) || data.aiCreditsStatus === 'partial') metric.incompleteCost = true;
    if (numeric(amount)) metric.cost = (metric.cost ?? 0) + amount;
  }
  if (numeric(amount)) usage.unit = 'nano-AIU';
  if (numeric(data.cacheReadTokens))
    usage.cacheReadTokens = (usage.cacheReadTokens ?? 0) + data.cacheReadTokens;
  if (numeric(data.cacheWriteTokens))
    usage.cacheWriteTokens = (usage.cacheWriteTokens ?? 0) + data.cacheWriteTokens;
  if (numeric(data.duration)) usage.durationMs = (usage.durationMs ?? 0) + data.duration;
}
