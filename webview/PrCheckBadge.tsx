import { CheckCircle2, CircleHelp, Clock3, XCircle } from 'lucide-react';
import { prCheckStatus } from '../src/shared/prChecks';
export function PrCheckBadge({
  status,
  head,
  currentHead,
}: {
  status: string;
  head?: string;
  currentHead?: string;
}) {
  const { tone, label } = prCheckStatus(status, head, currentHead),
    Icon = { success: CheckCircle2, error: XCircle, pending: Clock3, unknown: CircleHelp }[tone];
  return (
    <span
      className={`ops-status ops-status-${tone}`}
      title={head && head !== currentHead ? `${head} · ${status}` : undefined}
    >
      <Icon size={14} aria-hidden="true" />
      {label}
    </span>
  );
}
