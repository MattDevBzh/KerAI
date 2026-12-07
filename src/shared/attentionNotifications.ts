import type { StudioState } from './types';
import { allFeatures } from './subplans';

export interface AttentionNotification {
  id: string;
  title: string;
  body: string;
  featureId: string;
  stepId?: string;
}

/** Seed loaded sessions silently, then notify once per new decision, including new revisions. */
export class AttentionNotifications {
  private previous = new Map<string, Set<string>>();
  private requests = new Map<string, Set<string>>();

  update(state: StudioState): AttentionNotification[] {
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
          if (label)
            current.push({
              id: `${feature.id}:${step.id}:${attempt?.id}:${attempt?.revision ?? 0}:${step.status}`,
              title: label,
              body: `${feature.title} · ${step.name}`,
              featureId: feature.id,
              stepId: step.id,
            });
        }
        if (feature.status === 'awaiting_final_validation' || feature.status === 'completed')
          current.push({
            id: `${feature.id}:${feature.status}:${feature.finalValidation?.id ?? ''}`,
            title:
              feature.status === 'completed' ? 'Session terminée' : 'Dernière validation attendue',
            body: feature.title,
            featureId: feature.id,
            stepId: feature.activeStepId,
          });
      }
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
    return notifications;
  }
}
