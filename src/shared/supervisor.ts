import type { Feature, FeatureStep, StudioState } from './types';
import { hqScene } from './hqCinema';
import { sessionHqStation } from './sessionHq';
import type { SupervisorCommand } from '../core/supervisorSchemas';
export type { SupervisorCommand };
export const lanes = ['À faire', 'Fonctionnel', 'Technique', 'Dev', 'Relecture'] as const;
export type Phase =
  | 'prepared'
  | 'creating'
  | 'ready'
  | 'queued'
  | 'running'
  | 'paused'
  | 'uncertain'
  | 'revoked'
  | 'done';
export interface ReviewLink {
  owner: string;
  featureId: string;
  repository: string;
  pr: number;
}
export interface ReviewPoint extends ReviewLink {
  watching: boolean;
  at?: string;
  label?: string;
  head?: string;
  signature?: string;
  failure?: string;
}
export interface Mission {
  review?: ReviewLink & { head: string; signature: string };
  id: string;
  lot: string;
  name: string;
  owner: string;
  source: string;
  title: string;
  target: string;
  branch: string;
  head: string;
  workflow: string;
  team: string;
  need: string;
  exclusions: string;
  criteria: string;
  ticket?: number;
  fingerprint?: string;
  repository?: string;
  revision?: number;
  after?: string;
  featureId?: string;
  phase: Phase;
  reason: string;
  created: string;
  changed: string;
  priority: boolean;
  generation: number;
  version: number;
  mandate?: {
    policy: 1;
    actor: string;
    stamp: string;
    contract: string;
    until: number;
    maxRuns: number;
    write: boolean;
    budget: string;
    start: number;
    branch: string;
    head: string;
  };
  grants?: NonNullable<Mission['mandate']>[];
  history: {
    at: string;
    phase: Phase;
    reason: string;
    generation: number;
    version: number;
    attempt?: string;
  }[];
  evidence?: Evidence[];
}
export interface Evidence {
  at: string;
  attempt: string;
  test: string;
  purpose: 'base' | 'validation';
  head: string;
  digest: string;
  cases?: number;
  result: string;
  current: boolean;
  commit?: string;
  artifact: string;
}
export interface DeliveryReceipt {
  id: string;
  kind: 'commit' | 'push' | 'pr' | 'update';
  head: string;
  branch: string;
  target?: string;
  featureId?: string;
  at: string;
  observed?: string;
}
export interface SupervisorState {
  projects: {
    id: string;
    name: string;
    read: boolean;
    model: boolean;
    loaded: boolean;
    branch?: string;
    workflows: { id: string; name: string }[];
  }[];
  reviews?: ReviewPoint[];
  missions: Mission[];
  frozen: boolean;
  capacity: 1 | 2;
  readOnly?: string;
  revision: number;
  suppressed?: string[];
  read: Record<string, string>;
  receipts: DeliveryReceipt[];
  warnings: string[];
  replies?: { scope: string; question: string; text: string; at: string }[];
}
export function stepLane(step: FeatureStep) {
  const key = step.agentId + ' ' + step.id + ' ' + step.name;
  if (/review|test|relecture|vérif|audit|recette|qualité/i.test(key)) return 4;
  if (/specs|fonctionnel|besoin|analyst|cadrage métier|diagnos/i.test(key)) return 1;
  if (/plan|architect|technique|concept/i.test(key)) return 2;
  if (step.policy !== 'read-only' || /dev|builder|impl[ée]m|correct/i.test(key)) return 3;
  return 1;
}
export function missionRevision(f: Feature) {
  return JSON.stringify([
    f.descriptionRevision,
    f.teamRevision,
    f.activeStepId,
    f.status,
    f.optionalRequest?.id,
    f.autopilot?.updatedAt,
    f.steps.map((s) => {
      const a = s.attempts.at(-1);
      return [s.id, s.status, a?.id, a?.revision, a?.evidence?.length, a?.approvedAt];
    }),
  ]);
}
export function orderMissions(ms: Mission[], now: number) {
  const score = (m: Mission) =>
    now - Date.parse(m.changed) >= 3600000
      ? 8
      : Number(ms.some((o) => o.after === m.id)) * 4 + Number(m.priority) * 2;
  return [...ms].sort(
    (a, b) => score(b) - score(a) || a.changed.localeCompare(b.changed) || a.id.localeCompare(b.id),
  );
}
export function blocked(
  m: Mission,
  state: Pick<SupervisorState, 'missions' | 'frozen' | 'readOnly' | 'capacity'>,
  now: number,
) {
  if (state.readOnly) return state.readOnly;
  if (state.frozen) return 'Départs gelés';
  if (m.phase !== 'queued') return m.reason;
  if (!m.mandate || m.mandate.until <= now) return 'Mandat expiré';
  if (m.after && !state.missions.some((o) => o.id === m.after && o.phase === 'done'))
    return 'En attente du volet précédent';
  if (state.missions.some((o) => o.phase === 'uncertain')) return 'Reprise à vérifier';
  const active = state.missions.filter((o) => o.phase === 'running');
  if (active.length >= state.capacity || active.some((o) => o.owner === m.owner))
    return 'Copie occupée';
  if (active.some((o) => !!o.mandate?.write === m.mandate?.write))
    return m.mandate.write ? 'Écriture occupée' : 'Lecture occupée';
  return '';
}
export function supervisorCards(state: StudioState, scope: SupervisorState) {
  const allowed = new Map(scope.projects.filter((p) => p.read && p.loaded).map((p) => [p.id, p]));
  const ms = new Map(scope.missions.filter((m) => m.featureId).map((m) => [m.featureId, m]));
  const count = new Map<string, number>();
  for (const f of state.features) count.set(f.id, (count.get(f.id) ?? 0) + 1);
  return state.features
    .flatMap((root) => {
      const owner = root.projects?.[0]?.id;
      if (
        !owner ||
        !allowed.has(owner) ||
        root.archived ||
        count.get(root.id) !== 1 ||
        root.projects?.some((p) => !allowed.has(p.id))
      )
        return [];
      const mission = ms.get(root.id);
      if (scope.suppressed?.includes(root.id)) return [];
      const { feature, step, request } = hqScene(root, state);
      const station =
        step &&
        sessionHqStation(
          step,
          state.agents,
          !!request,
          feature.optionalRequest?.stepId === step.id,
        );
      const active = station?.status === 'running';
      const done =
        feature === root && ['completed', 'awaiting_final_validation'].includes(root.status);
      const waiting =
        !!request ||
        !!feature.optionalRequest ||
        ['waiting_input', 'awaiting_review', 'interrupted', 'failed', 'cancelled'].includes(
          step?.status ?? '',
        );
      const paused =
        mission?.phase === 'paused' ||
        mission?.phase === 'revoked' ||
        mission?.phase === 'uncertain' ||
        feature.autopilot?.status === 'paused';
      const review = scope.reviews?.find((r) => r.featureId === root.id && r.watching);
      const lane =
        done && review
          ? 4
          : done
            ? 5
            : !step || (!feature.steps.some((s) => s.attempts.length) && !active && !waiting)
              ? 0
              : stepLane(step);
      const attempt =
        step && !['pending', 'stale'].includes(step.status) ? step.attempts.at(-1) : undefined;
      const label =
        done && review
          ? 'PR #' + review.pr + ' · ' + (review.label ?? 'Suivi distant')
          : done
            ? root.status === 'completed'
              ? 'Validée localement'
              : 'Validation finale'
            : request
              ? 'À décider'
              : active && paused
                ? 'Pause demandée'
                : waiting
                  ? station?.label
                  : paused
                    ? 'En pause'
                    : mission?.phase === 'queued'
                      ? 'En file'
                      : station?.label;
      const stamp = JSON.stringify([
        missionRevision(feature),
        request?.id,
        scope.reviews
          ?.filter((r) => r.featureId === root.id)
          .map((r) => [r.pr, r.signature, r.label]),
        mission?.version,
        mission?.evidence?.length,
      ]);
      return [
        {
          root,
          feature,
          owner,
          mission,
          step,
          station,
          active,
          lane,
          attempt,
          done,
          waiting,
          paused,
          label: label || 'À préparer',
          stamp,
          unread: scope.read[root.id] !== stamp,
          project: allowed.get(owner)!.name,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        Number(b.waiting) - Number(a.waiting) ||
        b.root.updatedAt.localeCompare(a.root.updatedAt) ||
        a.root.id.localeCompare(b.root.id),
    );
}
export type Card = ReturnType<typeof supervisorCards>[number];
export function forecast(scope: SupervisorState, cards: Card[], now: number, occupied: boolean) {
  const queue = orderMissions(
    scope.missions.filter((m) => m.phase === 'queued'),
    now,
  );
  return queue
    .map((m, i) => ({
      id: m.featureId,
      text:
        blocked(m, scope, now) ||
        (occupied && !scope.missions.some((x) => x.phase === 'running')
          ? 'Opération en cours'
          : i
            ? 'Après libération de la copie'
            : 'Prochain départ admissible'),
    }))
    .concat(
      cards
        .filter((c) => c.active || c.waiting || c.paused)
        .map((c) => {
          const i = c.feature.steps.findIndex((s) => s.id === c.step?.id);
          const next = c.feature.steps
            .slice(i + 1)
            .find((s) => !['approved', 'skipped'].includes(s.status));
          return {
            id: c.root.id,
            text: c.waiting
              ? 'Ta réponse est attendue'
              : c.paused
                ? 'Reprise à confirmer'
                : next
                  ? 'Après validation → ' + next.name
                  : 'Puis bilan et validation humaine',
          };
        }),
    );
}
