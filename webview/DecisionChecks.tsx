import { currentTestEvidence, evidenceIsCurrent } from '../src/core/validation';
import type { Attempt, Feature, FeatureStep } from '../src/shared/types';

/** Display recorded checks only. The host still rechecks all blockers at approval time. */
export function DecisionChecks({
  feature,
  step,
  attempt,
  open,
}: {
  feature: Feature;
  step: FeatureStep;
  attempt: Attempt;
  open: (tab: 'evidence' | 'review') => void;
}) {
  const checks = currentTestEvidence(attempt).map((proof) => {
    const verified = feature.proofChecks?.[`test:${attempt.id}:${proof.id}`];
    const stale =
      step.status === 'stale' ||
      (attempt.descriptionRevision ?? 0) !== (feature.descriptionRevision ?? 0) ||
      !evidenceIsCurrent(attempt, proof) ||
      verified?.state === 'changed' ||
      verified?.state === 'unavailable';
    const failed =
      proof.error || proof.exitCode !== 0 || (proof.quality && proof.quality.status !== 'passed');
    const bound = Object.keys(proof.fileHashes).length > 0 || Boolean(proof.native?.snapshot);
    return {
      proof,
      status: stale
        ? 'À rejouer'
        : failed
          ? 'Échec ou incomplet'
          : !bound
            ? 'Sans empreinte'
            : verified?.state === 'unchanged'
              ? 'Revérifié'
              : 'Réussi au lancement',
    };
  });
  const criteria = feature.criteria ?? [];
  const pending = criteria.filter((c) => c.status !== 'passed' || !c.evidence.trim()).length;
  const counts = new Map<string, number>();
  for (const { status } of checks) counts.set(status, (counts.get(status) ?? 0) + 1);
  return (
    <div className="decision-checks" role="group" aria-label="Contrôles avant validation">
      <button type="button" onClick={() => open('evidence')}>
        <strong>Tests de cette tentative</strong>
        <span>
          {checks.length
            ? [...counts].map(([label, n]) => n + ' · ' + label).join(' / ')
            : 'Aucun test enregistré'}
        </span>
      </button>
      {!!criteria.length && (
        <details>
          <summary>
            Critères de la session · {criteria.length - pending}/{criteria.length} justifiés
          </summary>
          {criteria.map((c) => (
            <div key={c.id}>
              <strong>
                {c.status === 'failed'
                  ? 'Échec'
                  : c.status === 'passed' && c.evidence.trim()
                    ? 'Justifié'
                    : 'À vérifier'}{' '}
                · {c.text}
              </strong>
              {c.evidence.trim() && <p>{c.evidence}</p>}
              {checks.map(({ proof, status }) =>
                proof.quality?.cases
                  .filter((t) => t.criterionIds.includes(c.id))
                  .map((t) => (
                    <p key={proof.id + ':' + t.id}>
                      {t.title} ·{' '}
                      {t.status === 'skipped'
                        ? 'Non exécuté'
                        : t.status === 'failed'
                          ? 'Échec'
                          : status}
                    </p>
                  )),
              )}
            </div>
          ))}
          <button type="button" onClick={() => open('review')}>
            Examiner les critères
          </button>
        </details>
      )}
    </div>
  );
}
