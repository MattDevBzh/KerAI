import type { DevOpsState } from './devops';
import { deliveryScope } from './deliveryDraft';
import type { StudioState } from './types';

export interface MissionTarget {
  projectId: string;
  path: string;
  branch: string;
  head?: string;
  repository?: string;
}
export function missionTarget(state: StudioState, devops?: DevOpsState): MissionTarget {
  return {
    projectId: state.projectCatalog?.activeProjectId ?? '',
    path: state.workspace.path,
    branch: state.workspace.branch,
    head: state.workspace.head,
    repository: devops ? deliveryScope(devops) : undefined,
  };
}
export function deliveryTarget(projectId: string, state: DevOpsState) {
  return {
    projectId,
    path: state.workspacePath ?? '',
    repository: deliveryScope(state),
    worktree: state.deliverySession?.path ?? state.workspacePath ?? '',
    featureId: state.deliverySession?.featureId,
    branch: state.snapshot?.branch,
    head: state.snapshot?.head,
    fingerprint: state.snapshot?.fingerprint,
  };
}
export type DeliveryTarget = ReturnType<typeof deliveryTarget>;
export function sameTarget<T extends object>(left: T, right: T) {
  return [...Object.keys(left), ...Object.keys(right)].every(
    (key) => left[key as keyof T] === right[key as keyof T],
  );
}
