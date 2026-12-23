export const desktopViews = [
  'dashboard',
  'sessions',
  'notifications',
  'reviews',
  'stats',
  'discussion',
  'presentation',
  'validation',
  'applications',
  'workstation',
  'workflows',
  'agents',
  'skills',
  'kits',
  'canvases',
  'usage',
  'devops',
  'devops-tickets',
  'devops-backlog',
  'devops-prs',
  'devops-pipelines',
  'devops-production',
  'devops-inbox',
  'delivery',
  'diagnostic-explorer',
  'diagnostic-sources',
  'diagnostic-incidents',
  'diagnostic-analyses',
  'automations',
  'memory',
  'quests',
  'settings',
] as const;

export interface DesktopTarget {
  view: (typeof desktopViews)[number];
  featureId?: string;
  stepId?: string;
  discussionId?: string;
  operationsTarget?: { ticketId?: number; buildId?: number; pipelineId?: number; prId?: number };
}
export type TabPalette = Partial<
  Record<'bg' | 'side' | 'panel' | 'fg' | 'muted' | 'border' | 'accent', string>
>;
export interface TabMetadata {
  title: string;
  dirty?: boolean;
  palette?: TabPalette;
}
export interface UpdateSnapshot {
  phase:
    | 'disabled'
    | 'idle'
    | 'checking'
    | 'downloading'
    | 'ready'
    | 'current'
    | 'manual'
    | 'error';
  message: string;
  currentVersion: string;
  version?: string;
  percent?: number;
  checkedAt?: string;
  automatic: boolean;
}
export interface TabsSnapshot {
  tabs: { id: string; title: string; pinned: boolean; dirty: boolean }[];
  activeId: string;
  windows: { id: number; title: string }[];
  windowId: number;
  canReopen: boolean;
  palette?: TabPalette;
  update?: UpdateSnapshot;
}
export type TabsCommand =
  | { action: 'new'; target?: DesktopTarget; background?: boolean; newWindow?: boolean }
  | { action: 'activate' | 'close' | 'duplicate' | 'pin' | 'detach'; id: string }
  | { action: 'move'; id: string; beforeId?: string; windowId?: number }
  | { action: 'reopen' | 'closeOthers' | 'checkUpdates' | 'installUpdate' | 'settings' }
  | { action: 'menu'; id: string };

export function parseDesktopTarget(value: unknown): DesktopTarget | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const raw = value as Record<string, unknown>;
  if (!desktopViews.includes(raw.view as DesktopTarget['view'])) return;
  const target: DesktopTarget = { view: raw.view as DesktopTarget['view'] };
  for (const key of ['featureId', 'stepId', 'discussionId'] as const) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== 'string' || raw[key].length > 256 || /[\u0000-\u001f]/.test(raw[key]))
      return;
    target[key] = raw[key];
  }
  if (raw.operationsTarget !== undefined) {
    if (!raw.operationsTarget || typeof raw.operationsTarget !== 'object') return;
    target.operationsTarget = {};
    for (const key of ['ticketId', 'buildId', 'pipelineId', 'prId'] as const) {
      const id = (raw.operationsTarget as Record<string, unknown>)[key];
      if (id === undefined) continue;
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return;
      target.operationsTarget[key] = id;
    }
  }
  return target;
}

export function tabSeed(state: Record<string, unknown> | undefined, target?: DesktopTarget) {
  return {
    ...state,
    navigationVersion: 3,
    view: 'sessions',
    featureId: '',
    stepId: '',
    discussionId: '',
    hqFeatureId: undefined,
    pairOpen: false,
    operationsTarget: {},
    ...target,
  };
}
