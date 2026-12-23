import { StateReceiver } from '../src/shared/stateTransfer';
import type { ClientMessage, HostMessage } from '../src/shared/types';
export { isDesktop } from './environment';
import './environment';
interface PersistedView extends Record<string, unknown> {
  operationsTarget?: import('../src/shared/desktopTabs').DesktopTarget['operationsTarget'];
  discussionDrafts?: Record<string, string>;
  diagnostic?: {
    query: import('../src/shared/diagnostic').LogQuery;
    columns: string[];
    analysis?: string;
    mission?: import('./useMission').MissionDraft;
    analysisTitle?: string;
  };
  sessionGitDefaults?: Record<string, { remote?: string; baseRef?: string }>;
  sessionViews?: Record<string, { tab?: string; scroll?: number; follow?: boolean }>;
  taskDraft?: import('../src/shared/taskDrafts').TaskDraft;
  taskDrafts?: import('../src/shared/taskDrafts').TaskDraft[];
  sessionStarter?: import('../src/shared/sessionStarters').SessionStarterId;
  ticketViews?: Record<
    string,
    { name: string; filters: import('../src/shared/devopsTickets').TicketFilters }[]
  >;
  deliveryEvidence?: Record<string, import('../src/shared/deliveryEvidence').DeliveryEvidence>;
  deliveryDrafts?: Record<string, import('../src/shared/deliveryDraft').DeliveryDraft>;
  hqFeatureId?: string;
  statistics?: import('../src/shared/statistics').StatsFilters;
  reviewList?: import('../src/shared/sessionList').SessionListFilters;
  starterReceipts?: { model: string; at: number; inputTokens?: number; outputTokens?: number }[];
  dashboardVisits?: Record<string, number>;
  sessionList?: import('../src/shared/sessionList').SessionListFilters;
  navigationVersion?: number;
  view?: string;
  featureId?: string;
  stepId?: string;
  discussionId?: string;
  pairOpen?: boolean;
  pairAttachments?: Record<
    string,
    {
      images: import('../src/shared/images').ImageAttachment[];
      selection?: import('../src/shared/codeSelection').CodeSelection;
    }
  >;
  pairDrafts?: Record<string, string>;
  celebrationEnabled?: boolean;
  featureProposal?: {
    discussionId: string;
    draft: import('../src/shared/discussions').DiscussionFeatureDraft;
  };
}
interface VsCodeApi {
  postMessage(
    message: ClientMessage | { type: 'persistViewForMigration'; state: PersistedView },
  ): void;
  getState(): PersistedView | undefined;
  setState(state: PersistedView): void;
}
declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}
const desktop = window.keraiDesktop;
const vscode = desktop ? undefined : window.acquireVsCodeApi?.();
const host = desktop ?? vscode;
export const isHosted = Boolean(host);
export const isDemo = !isHosted && new URLSearchParams(window.location.search).get('demo') === '1';
let persistedView: PersistedView = host?.getState() ?? {};
function saveHostView() {
  host?.setState(persistedView);
  vscode?.postMessage({ type: 'persistViewForMigration', state: persistedView });
}
// VS Code only exposes getState inside the webview. Mirror it for the user's explicit export.
vscode?.postMessage({ type: 'persistViewForMigration', state: persistedView });
export const initialView = {
  ...persistedView,
  view:
    (persistedView.navigationVersion ?? 0) < 2 && persistedView.view === 'dashboard'
      ? 'sessions'
      : persistedView.view,
};
export function savedFeatureProposal() {
  return persistedView.featureProposal;
}
export function savedReviewList() {
  return persistedView.reviewList;
}
export function lastDashboardVisit(key: string) {
  const at = persistedView.dashboardVisits?.[key];
  return typeof at === 'number' && Number.isFinite(at) ? at : undefined;
}
export function recordDashboardVisit(key: string) {
  const visits = { ...persistedView.dashboardVisits };
  delete visits[key];
  persistView({
    dashboardVisits: Object.fromEntries([...Object.entries(visits), [key, Date.now()]].slice(-40)),
  });
}
export function starterReceipts() {
  return persistedView.starterReceipts ?? [];
}
export function savedSessionList() {
  return persistedView.sessionList;
}
export function savedStatistics() {
  return persistedView.statistics;
}
export function celebrationEnabled() {
  return persistedView.celebrationEnabled !== false;
}
export function saveCelebrationEnabled(enabled: boolean) {
  persistedView = { ...persistedView, celebrationEnabled: enabled };
  saveHostView();
}
export function persistView(state: PersistedView) {
  persistedView = { ...persistedView, ...state, navigationVersion: 3 };
  saveHostView();
}
export function send(message: ClientMessage) {
  host?.postMessage(message);
}
const listeners = new Set<(message: HostMessage) => void>();
const receiver = new StateReceiver();
let resyncPending = false;
function receiveMessage(incoming: HostMessage) {
  let message = incoming;
  if (!message) return;
  if (message.type === 'starterResult' && message.decision) {
    const { model, inputTokens, outputTokens } = message.decision;
    persistView({
      starterReceipts: [
        ...(persistedView.starterReceipts ?? []),
        { model, inputTokens, outputTokens, at: Date.now() },
      ].slice(-50),
    });
  }
  if (message.type === 'state' || message.type === 'stateDelta') {
    const state = receiver.receive(message);
    if (!state) {
      if (!resyncPending) {
        resyncPending = true;
        send({ type: 'resyncState' });
      }
      return;
    }
    resyncPending = false;
    message = { type: 'state', state };
  }
  if (
    [
      'canvasResult',
      'presentationResult',
      'diagnosticResult',
      'workstationResult',
      'taskDrafts',
      'instructionSaved',
      'sessionQuote',
      'dashboardState',
      'autopilotSaved',
      'correctionLoopRenewed',
      'autopilotPreview',
      'dashboardSaved',
      'state',
      'hqWindowResult',
      'navigationState',
      'accountCredits',
      'questState',
      'rewardState',
      'secretThemeState',
      'discussionState',
      'discussionResult',
      'reportDiscussionOpened',
      'discussionReportOpened',
      'featureCreateResult',
      'reviewBranchesResult',
      'sessionGitPrepared',
      'workflowDeleteResult',
      'starterResult',
      'projectResult',
      'featureTeamResult',
      'optionalStepResult',
      'agentFavoriteResult',
      'devopsState',
      'notificationState',
      'notificationSync',
      'showNotifications',
      'error',
      'notice',
      'startup',
      'navigate',
      'runPreview',
      'contextCompactionProgress',
      'contextCompactionResult',
      'pairActionResult',
      'checkpointComparison',
      'inlineDiffResult',
      'stepApprovalResult',
      'artifactSaveResult',
      'agentReportExported',
      'sessionBatchResult',
      'sessionBatchProgress',
      'statsStorageResult',
      'correctionResult',
      'featureFinalizationResult',
      'profileSaveResult',
      'kitResult',
      'workshopResult',
      'catalogueDeleteResult',
      'themeState',
      'zoomState',
      'livingHqState',
      'sessionLayoutState',
      'navigationLayoutState',
      'observationPreview',
      'observationSource',
      'sessionStorage',
      'sessionJournal',
      'deleteFeatureResult',
    ].includes(message.type)
  )
    for (const listener of listeners) listener(message);
}
if (desktop) desktop.subscribe(receiveMessage);
else
  window.addEventListener('message', (event: MessageEvent<HostMessage>) =>
    receiveMessage(event.data),
  );
export function subscribe(callback: (message: HostMessage) => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function savedPairDraft(attemptId: string) {
  return persistedView.pairDrafts?.[attemptId] ?? '';
}
export function savePairDraft(attemptId: string, content: string) {
  if (!attemptId) return;
  const drafts = { ...persistedView.pairDrafts };
  if (content) drafts[attemptId] = content;
  else delete drafts[attemptId];
  persistedView = { ...persistedView, pairDrafts: drafts };
  saveHostView();
}

export function savedSessionStarter() {
  return persistedView.sessionStarter;
}
export function savedDeliveryDraft(key: string) {
  return persistedView.deliveryDrafts?.[key];
}
export function saveDeliveryDraft(
  key: string,
  draft: import('../src/shared/deliveryDraft').DeliveryDraft,
) {
  persistView({ deliveryDrafts: { ...persistedView.deliveryDrafts, [key]: draft } });
}

export const savedTaskDraft = () => persistedView.taskDraft;
export const savedTaskDrafts = () => persistedView.taskDrafts ?? [];

export const savedPairAttachments = (id: string) => persistedView.pairAttachments?.[id];
export const savePairAttachments = (
  id: string,
  value: NonNullable<PersistedView['pairAttachments']>[string],
) => persistView({ pairAttachments: { ...persistedView.pairAttachments, [id]: value } });

export function sessionView(id: string) {
  return persistedView.sessionViews?.[id];
}
export function saveSessionView(
  id: string,
  value: { tab?: string; scroll?: number; follow?: boolean },
) {
  const views = {
    ...persistedView.sessionViews,
    [id]: { ...persistedView.sessionViews?.[id], ...value },
  };
  persistView({ sessionViews: Object.fromEntries(Object.entries(views).slice(-200)) });
}

export function sessionGitDefaults(projectId: string) {
  return persistedView.sessionGitDefaults?.[projectId];
}
export function saveSessionGitDefaults(
  projectId: string,
  value: { remote?: string; baseRef?: string },
) {
  persistView({ sessionGitDefaults: { ...persistedView.sessionGitDefaults, [projectId]: value } });
}

export const savedTicketViews = (scope: string) => persistedView.ticketViews?.[scope] ?? [];
export const saveTicketViews = (scope: string, views: ReturnType<typeof savedTicketViews>) =>
  persistView({ ticketViews: { ...persistedView.ticketViews, [scope]: views.slice(0, 20) } });
export const savedDeliveryEvidence = (scope: string) => persistedView.deliveryEvidence?.[scope];
export const saveDeliveryEvidence = (
  scope: string,
  value: import('../src/shared/deliveryEvidence').DeliveryEvidence,
) =>
  persistView({
    deliveryEvidence: Object.fromEntries(
      Object.entries({ ...persistedView.deliveryEvidence, [scope]: value }).slice(-50),
    ),
  });

export const savedDiscussionDrafts = () => persistedView.discussionDrafts ?? {};
