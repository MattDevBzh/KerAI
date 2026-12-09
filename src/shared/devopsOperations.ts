export interface OperationsPage<T> {
  items: T[];
  fetchedAt: string;
  notices: string[];
  continuation?: string;
}
export interface PipelineSummary {
  id: number;
  name: string;
  path: string;
  url: string;
  latestBuild?: PipelineBuild;
}
export interface PipelineBuild {
  id: number;
  number: string;
  pipelineId: number;
  pipeline: string;
  branch: string;
  commit: string;
  status: string;
  result: string;
  reason: string;
  requestedFor?: string;
  requestedForId?: string;
  queueTime?: string;
  startTime?: string;
  finishTime?: string;
  url: string;
}
export interface PipelineStep {
  id: string;
  parentId?: string;
  name: string;
  type: string;
  state: string;
  result: string;
  startTime?: string;
  finishTime?: string;
  logId?: number;
  issues: string[];
}
export interface PipelineFailure {
  id: number;
  runId: number;
  name: string;
  outcome: string;
  message: string;
  url: string;
}
export interface PipelineDetail {
  build: PipelineBuild;
  fetchedAt: string;
  steps: PipelineStep[];
  failures: PipelineFailure[];
  testSummary: { total: number; passed: number; failed: number; other: number; runs: number };
  artifacts: string[];
  ticketIds: number[];
  baseline?: PipelineBuild;
  changes: { id: string; message: string }[];
  notices: string[];
}
export interface PipelineLog {
  buildId: number;
  logId: number;
  startLine: number;
  nextLine?: number;
  text: string;
  fetchedAt: string;
}
export interface PrBlocker {
  id: string;
  name: string;
  status: 'passed' | 'blocked' | 'pending' | 'unknown' | 'optional';
  detail: string;
  action: string;
  url: string;
  buildId?: number;
}
export interface PrReadiness {
  id: number;
  head: string;
  targetHead: string;
  fetchedAt: string;
  status: 'clear' | 'blocked' | 'pending' | 'unknown' | 'closed';
  blockers: PrBlocker[];
  notices: string[];
}
export interface DeploymentEnvironment {
  id: number;
  name: string;
  description: string;
  url: string;
}
export interface DeploymentRecord {
  id: number;
  environmentId: number;
  stage: string;
  job: string;
  result: string;
  startTime?: string;
  finishTime?: string;
  build: PipelineBuild;
  ticketIds: number[];
}
export interface ProductionProbe {
  environmentId: number;
  url: string;
  commitPath: string;
  versionPath: string;
}
export interface ProductionObservation {
  environmentId: number;
  buildId: number;
  url: string;
  expectedCommit: string;
  reportedCommit?: string;
  version?: string;
  status: 'matches' | 'differs' | 'unknown';
  detail: string;
  fetchedAt: string;
}
export interface DeliveryTrace {
  ticketId: number;
  title: string;
  url: string;
  prs: { id: number; title: string; status: string; url: string; mergeCommit?: string }[];
  builds: PipelineBuild[];
  fetchedAt: string;
  notices: string[];
}
export interface DevOpsInboxItem {
  id: string;
  revision: string;
  kind: 'review' | 'changes' | 'reply' | 'build';
  title: string;
  detail: string;
  url: string;
  prId?: number;
  buildId?: number;
  observedAt: string;
  read: boolean;
  snoozedUntil?: string;
}
export interface DevOpsInboxReceipt {
  revision: string;
  read: boolean;
  snoozedUntil?: string;
  updatedAt: string;
}
export interface DevOpsOperationsState {
  pipelines?: OperationsPage<PipelineSummary>;
  builds?: OperationsPage<PipelineBuild> & { pipelineId?: number };
  build?: PipelineDetail;
  log?: PipelineLog;
  readiness?: PrReadiness;
  environments?: OperationsPage<DeploymentEnvironment>;
  deployments?: OperationsPage<DeploymentRecord> & { environmentId: number };
  trace?: DeliveryTrace;
  probes: ProductionProbe[];
  production?: ProductionObservation;
  inbox?: OperationsPage<DevOpsInboxItem>;
}
export type DevOpsOperationsMessage =
  | { type: 'devopsOperationsPipelines'; continuation?: string }
  | { type: 'devopsOperationsBuilds'; pipelineId?: number; continuation?: string }
  | { type: 'devopsOperationsBuild'; buildId: number }
  | { type: 'devopsOperationsLog'; buildId: number; logId: number; startLine?: number }
  | { type: 'devopsOperationsReadiness'; prId: number }
  | { type: 'devopsOperationsEnvironments'; continuation?: string }
  | { type: 'devopsOperationsDeployments'; environmentId: number; continuation?: string }
  | { type: 'devopsOperationsTrace'; ticketId: number }
  | { type: 'devopsOperationsSaveProbe'; probe: ProductionProbe }
  | { type: 'devopsOperationsVerify'; environmentId: number; buildId: number }
  | { type: 'devopsOperationsInbox' }
  | {
      type: 'devopsOperationsReceipt';
      id: string;
      revision: string;
      action: 'read' | 'unread' | 'snooze' | 'unsnooze';
    };

export function buildDuration(
  build: { startTime?: string; finishTime?: string },
  now = Date.now(),
) {
  if (!build.startTime) return '—';
  const end = build.finishTime ? Date.parse(build.finishTime) : now;
  const seconds = Math.max(0, Math.round((end - Date.parse(build.startTime)) / 1000));
  if (!Number.isFinite(seconds)) return '—';
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
