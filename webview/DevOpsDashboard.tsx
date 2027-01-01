import { TicketsUI } from './TicketsUI';
import { PrDesk, type DevOpsMission } from './PrDesk';
import type { DevOpsState } from '../src/shared/devops';
import type { DevOpsUIProps } from './DevOpsUI';
export function DevOpsDashboard({
  active,
  kind,
  onMission,
  ...props
}: {
  active: boolean;
  kind: 'prs' | 'tickets';
  state: DevOpsState;
  features: DevOpsUIProps['features'];
  dispatch: DevOpsUIProps['dispatch'];
  onOpenFeature: DevOpsUIProps['onOpenFeature'];
  onConfigure: () => void;
  onMission?: DevOpsMission;
  prepareLot?: () => void;
  onTraceTicket?: (id: number) => void;
  onBacklog?: (id: number) => void;
}) {
  if (kind === 'tickets') return <TicketsUI active={active} {...props} onMission={onMission} />;
  return active ? <PrDesk {...props} onMission={onMission} /> : null;
}
