import { useEffect, useMemo, useRef, useState } from 'react';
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
function matchSession(feature: Feature, q: string, link?: DevOpsLink): Hit | undefined {
  if (feature.archived) return;
  const direct = searchText(
    [
      feature.title,
      feature.branch,
      feature.workflowName,
      ...(feature.projects ?? []).map((p) => p.name),
    ].join(' '),
  ).includes(q);
  const match = direct ? { label: feature.workflowName } : matchDecision(feature, q, true, link);
  if (match) return { feature, ...match };
}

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
  const [results, setResults] = useState<{ query: string; ids: string[] }>();
  // The receiver preserves object identity for unmodified sessions. Keep only the
  // match for this query, never a second normalized copy of the complete report.
  const lookup = useMemo(() => {
    const cache = new WeakMap<Feature, { link?: DevOpsLink; hit?: Hit }>();
    return (feature: Feature, link?: DevOpsLink) => {
      let entry = cache.get(feature);
      if (!entry || entry.link !== link) {
        entry = { link, hit: matchSession(feature, q, link) };
        cache.set(feature, entry);
      }
      return entry.hit;
    };
  }, [q]);
  const latest = useRef({ features, links });
  const refresh = useRef<() => void>(undefined);
  useEffect(() => {
    latest.current = { features, links };
    refresh.current?.();
  }, [features, links]);
  useEffect(() => {
    // Debounce typing only. During streaming, finish the current scan and coalesce
    // intervening publications into one follow-up instead of restarting every 100 ms.
    let timer: number | undefined;
    function schedule() {
      timer ??= window.setTimeout(startScan, 135);
    }
    function startScan() {
      const source = latest.current;
      const byId = new Map(source.links.map((link) => [link.featureId, link]));
      const items = source.features
        .filter((f) => !f.archived)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const ids: string[] = [];
      let i = 0;
      function scan() {
        const start = performance.now();
        while (i < items.length && ids.length < 7) {
          const feature = items[i++];
          if (lookup(feature, byId.get(feature.id))) ids.push(feature.id);
          if (performance.now() - start > 6) break;
        }
        if (i < items.length && ids.length < 7) timer = window.setTimeout(scan, 0);
        else {
          setResults({ query: q, ids });
          timer = undefined;
          if (latest.current !== source) schedule();
        }
      }
      scan();
    }
    refresh.current = schedule;
    schedule();
    return () => {
      refresh.current = undefined;
      window.clearTimeout(timer);
    };
  }, [q, lookup]);
  if (!results || results.query !== q || !results.ids.length) return null;
  // Never open a removed session or a report superseded while a scan was running.
  const current = new Map(features.map((f) => [f.id, f]));
  const byId = new Map(links.map((link) => [link.featureId, link]));
  const hits = results.ids.flatMap((id) => {
    const feature = current.get(id);
    const match = feature && lookup(feature, byId.get(id));
    return match ? [match] : [];
  });
  if (!hits.length) return null;
  return (
    <section className="nav-results" aria-label="Sessions trouvées">
      <h2 className="navigation-panel-heading">Sessions récentes</h2>
      {hits.slice(0, 6).map(({ feature, label, stepId, attemptId }) => (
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
      {hits.length > 6 && <p className="muted">Affinez pour voir les autres résultats.</p>}
    </section>
  );
}
