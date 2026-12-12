import { useEffect, useState } from 'react';
import type { DevOpsLink, Feature } from '../src/shared/types';
import { searchText } from './Ergonomics';

type Match = { label: string; stepId?: string; attemptId?: string };
export function matchDecision(
  feature: Feature,
  q: string,
  reports: boolean,
  link?: DevOpsLink,
): Match | undefined {
  const ticket = feature.ticketSource;
  const id = ticket?.ticketId ?? link?.ticketId;
  if (id && searchText(`Ticket #${id} ${ticket?.title ?? ''}`).includes(q))
    return { label: 'Ticket #' + id };
  for (const pr of link?.pullRequestIds ?? [])
    if (searchText('PR #' + pr).includes(q)) return { label: 'PR #' + pr };
  if (
    feature.reviewTarget?.kind === 'pull-request' &&
    searchText(feature.reviewTarget.url).includes(q)
  )
    return { label: 'Pull request' };
  for (const c of feature.criteria ?? []) {
    if (searchText(c.text + ' ' + c.evidence).includes(q)) return { label: 'Critère · ' + c.text };
  }
  for (const c of feature.reviewComments ?? []) {
    if (searchText(c.text).includes(q)) return { label: 'Relecture · ' + c.text, stepId: c.stepId };
  }
  for (const step of feature.steps) {
    const attempt = step.attempts.at(-1);
    if (!attempt) continue;
    const label = step.name + ' · v' + ((attempt.revision ?? 0) + 1);
    if (attempt.proofClaims?.some((c) => searchText(c.text).includes(q)))
      return { stepId: step.id, label: 'Conclusion · ' + label };
    if (attempt.evidence?.some((c) => searchText(c.name).includes(q)))
      return { stepId: step.id, label: 'Test · ' + label };
    if (
      reports &&
      q.length >= 3 &&
      attempt.artifact &&
      searchText(attempt.artifact.content).includes(q)
    )
      return { stepId: step.id, attemptId: attempt.id, label: 'Résultat · ' + label };
  }
}
type Hit = Match & { feature: Feature };
export function SessionResults({
  features,
  links,
  query,
  open,
}: {
  features: Feature[];
  links: DevOpsLink[];
  query: string;
  open: (feature: Feature, step?: string, attempt?: string) => void;
}) {
  const q = searchText(query);
  const [results, setResults] = useState<{ query: string; source: Feature[]; hits: Hit[] }>();
  useEffect(() => {
    // Leave typing and screen search responsive even with large local reports.
    const byId = new Map(links.map((link) => [link.featureId, link]));
    const items = features
      .filter((f) => !f.archived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const hits: Hit[] = [];
    let i = 0;
    const scan = () => {
      const start = performance.now();
      while (i < items.length && hits.length < 7) {
        const feature = items[i++];
        const direct = searchText(
          [
            feature.title,
            feature.branch,
            feature.workflowName,
            ...(feature.projects ?? []).map((p) => p.name),
          ].join(' '),
        ).includes(q);
        const match = direct
          ? { label: feature.workflowName }
          : matchDecision(feature, q, true, byId.get(feature.id));
        if (match) hits.push({ feature, ...match });
        if (performance.now() - start > 6) break;
      }
      if (i < items.length && hits.length < 7) timer = window.setTimeout(scan, 0);
      else setResults({ query: q, source: features, hits });
    };
    let timer = window.setTimeout(scan, 135);
    return () => window.clearTimeout(timer);
  }, [features, links, q]);
  if (!results || results.query !== q || results.source !== features || !results.hits.length)
    return null;
  return (
    <section className="nav-results" aria-label="Sessions trouvées">
      <h2 className="navigation-panel-heading">Sessions récentes</h2>
      {results.hits.slice(0, 6).map(({ feature, label, stepId, attemptId }) => (
        <button type="button" key={feature.id} onClick={() => open(feature, stepId, attemptId)}>
          <strong>{feature.title}</strong>
          <span>{label}</span>
          <small>
            {[feature.projects?.[0]?.name, new Date(feature.updatedAt).toLocaleDateString('fr-FR')]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </button>
      ))}
      {results.hits.length > 6 && <p className="muted">Affinez pour voir les autres résultats.</p>}
    </section>
  );
}
