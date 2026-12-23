import type { StudioState } from './types';
import { allFeatures } from './subplans';

export interface AttentionNotification {
  id: string;
  title: string;
  body: string;
  featureId: string;
  stepId?: string;
  completed?: boolean;
  at?: string;
  project?: string;
}

/** Seed loaded sessions silently, then notify once per new decision, including new revisions. */
export class AttentionNotifications {
  current: AttentionNotification[] = [];
  private requestKeys = new Map<string, string>();
  private previous = new Map<string, Set<string>>();
  private requests = new Map<string, Set<string>>();

  update(state: StudioState): AttentionNotification[] {
    this.current = [];
    const requestKeys = new Map<string, string>();
    const notifications: AttentionNotification[] = [];
    const features = allFeatures(state.features);
    for (const feature of features) {
      const currentRequests = (state.humanRequests ?? []).filter((r) => r.featureId === feature.id);
      const current: AttentionNotification[] = [];
      if (!feature.archived) {
        for (const step of feature.steps) {
          const attempt = step.attempts.at(-1);
          const requests = currentRequests.filter((r) => r.stepId === step.id);
          const label = requests.length
            ? 'Une réponse est attendue'
            : step.status === 'awaiting_review'
              ? 'Un résultat est prêt à valider'
              : step.status === 'waiting_input'
                ? 'Une décision est attendue'
                : ['failed', 'interrupted'].includes(step.status)
                  ? 'Une intervention est nécessaire'
                  : undefined;
          if (label) {
            const base = `${feature.id}:${step.id}:${attempt?.id}:${attempt?.revision ?? 0}:${step.status}`;
            const added = requests.find((r) => !this.requests.get(feature.id)?.has(r.id));
            const key = added ? base + ':' + added.id : (this.requestKeys.get(base) ?? base);
            requestKeys.set(base, key);
            current.push({
              id: key,
              title: label,
              body: `${feature.title} · ${step.name}`,
              featureId: feature.id,
              stepId: step.id,
              project: feature.projects?.[0]?.name,
              at: feature.updatedAt,
            });
          }
        }
        if (feature.status === 'awaiting_final_validation' || feature.status === 'completed')
          current.push({
            id: `${feature.id}:${feature.status}:${feature.finalValidation?.id ?? ''}`,
            title:
              feature.status === 'completed' ? 'Session terminée' : 'Dernière validation attendue',
            body: feature.title,
            featureId: feature.id,
            stepId: feature.activeStepId,
            completed: feature.status === 'completed',
            at: feature.updatedAt,
            project: feature.projects?.[0]?.name,
          });
      }
      this.current.push(...current);
      const previous = this.previous.get(feature.id);
      const previousRequests = this.requests.get(feature.id);
      if (previous)
        notifications.push(
          ...current.filter(
            (item) =>
              !previous.has(item.id) ||
              currentRequests.some(
                (request) => request.stepId === item.stepId && !previousRequests?.has(request.id),
              ),
          ),
        );
      this.previous.set(feature.id, new Set(current.map((item) => item.id)));
      this.requests.set(feature.id, new Set(currentRequests.map((request) => request.id)));
    }
    const ids = new Set(features.map((f) => f.id));
    for (const id of this.previous.keys())
      if (!ids.has(id)) {
        this.previous.delete(id);
        this.requests.delete(id);
      }
    this.requestKeys = requestKeys;
    return notifications;
  }
}
