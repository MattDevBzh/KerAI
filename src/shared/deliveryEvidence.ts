import type { DevOpsState } from './devops';
import { deliveryScope, type DeliveryFeature } from './deliveryDraft';
import { proofDossier } from './proofs';
import type { Feature } from './types';

export interface DeliveryEvidence {
  at: string;
  scope: string;
  featureId?: string;
  branch?: string;
  head?: string;
  fingerprint?: string;
  tickets: { id: number; url?: string }[];
  pr?: { id: number; url: string };
  tests: { title: string; at: string; state: string; reason?: string }[];
  checks: NonNullable<DevOpsState['prInspection']>['checks'];
  ciReadAt?: string;
  warnings: string[];
}
/** Local evidence is a dated observation, never a deployment or merge approval. */
export function deliveryEvidence(
  state: DevOpsState,
  feature?: DeliveryFeature,
  at = new Date().toISOString(),
): DeliveryEvidence {
  const scope = deliveryScope(state),
    snapshot = state.snapshot;
  const inspection =
    state.existingPr?.id === state.prInspection?.id ? state.prInspection : undefined;
  const tests = feature?.steps
    ? proofDossier(feature as Feature)
        .sources.filter((p) => p.kind === 'test')
        .map((p) => ({ title: p.title, at: p.at, state: p.state, reason: p.reason }))
    : [];
  const warnings = [
    ...(!snapshot ? ['Dépôt local non inspecté.'] : []),
    ...(snapshot?.files.length ? ['Des fichiers locaux ne sont pas commités.'] : []),
    ...(!tests.length
      ? ['Aucune exécution de test attestée dans la session associée.']
      : [
          'Les tests de session sont datés ; vérifie les empreintes des fichiers avant réutilisation.',
        ]),
    ...(!inspection
      ? ['Contrôles CI de cette PR non consultés.']
      : inspection.head !== snapshot?.head
        ? ['Les contrôles CI consultés concernent un autre commit que le HEAD local.']
        : []),
    ...(inspection?.warnings ?? []),
  ];
  return {
    at,
    scope,
    featureId: feature?.id,
    head: snapshot?.head,
    branch: snapshot?.branch,
    fingerprint: snapshot?.fingerprint,
    tickets: state.links
      .filter((l) => l.projectKey === scope && l.featureId === feature?.id && l.ticketId)
      .map((l) => ({ id: l.ticketId!, url: l.ticketUrl })),
    pr: state.existingPr ? { id: state.existingPr.id, url: state.existingPr.url } : undefined,
    tests,
    checks: inspection?.checks ?? [],
    ciReadAt: inspection?.fetchedAt,
    warnings,
  };
}
export function evidenceIsStale(saved: DeliveryEvidence, state: DevOpsState, featureId?: string) {
  return (
    !state.snapshot ||
    saved.scope !== deliveryScope(state) ||
    saved.featureId !== featureId ||
    saved.head !== state.snapshot.head ||
    saved.branch !== state.snapshot.branch ||
    saved.fingerprint !== state.snapshot.fingerprint
  );
}
