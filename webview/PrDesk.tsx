import { GitPullRequest, Link2, RefreshCw, Settings2 } from 'lucide-react';
import { PrCheckBadge } from './PrCheckBadge';
import { PrReadinessPanel } from './DevOpsOperationsUI';
import { DevOpsHeading } from './DevOpsHeading';
import { parsePullRequestUrl } from '../src/shared/reviews';
import { useEffect, useRef, useState } from 'react';
import type { DevOpsState, DevOpsPullRequest } from '../src/shared/devops';
import type { DevOpsUIProps } from './DevOpsUI';
import { PullRequestCard, devOpsPrStatus, devOpsDate } from './DevOpsUI';
import { StudioDialog } from './ExecutionUI';
import { devOpsPlainText } from '../src/shared/devopsText';
import { SelectionActions } from './SelectionActions';
import { deliveryScope } from '../src/shared/deliveryDraft';
import './devops-workspace.css';
import { useMission, type MissionChannel } from './useMission';
export type DevOpsMission = MissionChannel;
export function PrDesk({
  state,
  features,
  dispatch,
  onOpenFeature,
  onConfigure,
  onMission,
}: {
  state: DevOpsState;
  features: DevOpsUIProps['features'];
  dispatch: DevOpsUIProps['dispatch'];
  onOpenFeature: DevOpsUIProps['onOpenFeature'];
  onConfigure: () => void;
  onMission?: DevOpsMission;
}) {
  const [scope, setScope] = useState<'mine' | 'review' | 'all'>(state.prInbox?.scope ?? 'mine');
  const [status, setStatus] = useState<'active' | 'completed' | 'abandoned' | 'all'>(
    (state.prInbox?.status as 'active' | 'completed' | 'abandoned' | 'all') ?? 'active',
  );
  const [url, setUrl] = useState(''),
    [urlError, setUrlError] = useState('');
  const autoLoad = useRef('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<DevOpsPullRequest>();
  const [comments, setComments] = useState<string[]>([]);
  const [reply, setReply] = useState('');
  const creation = useMission(onMission);
  const [mission, setMission] = useState<{ title: string; description: string; url?: string }>();
  const key = deliveryScope(state),
    ready = !!state.config && state.authenticated;
  useEffect(() => {
    setSelected(undefined);
    setComments([]);
    setReply('');
    setQuery('');
    setMission(undefined);
    setScope(state.prInbox?.scope ?? 'mine');
    setStatus((state.prInbox?.status as typeof status) ?? 'active');
    autoLoad.current = '';
  }, [key]);
  const load = (page = 1, nextScope = scope, nextStatus = status) =>
    dispatch({ type: 'devopsSearchPrs', scope: nextScope, page, status: nextStatus });
  useEffect(() => {
    if (ready && !state.busy && !state.prInbox && autoLoad.current !== key) {
      autoLoad.current = key;
      load(1, 'mine', 'active');
    }
  }, [key, ready, state.busy, state.prInbox]);
  useEffect(() => {
    if (state.notices.some((n) => n === 'Réponse publiée sur la PR.')) setReply('');
  }, [state.notices]);
  const detail = state.prInspection?.id === selected?.id ? state.prInspection : undefined;
  useEffect(() => {
    setComments([]);
  }, [detail?.head]);
  const filtered = state.pullRequests.filter((pr) =>
    `${pr.id} ${pr.title} ${pr.sourceBranch} ${pr.targetBranch} ${pr.createdBy ?? ''}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase()),
  );
  const prepare = (kind: 'review' | 'correction' | 'ci') => {
    if (!selected) return;
    const context = `PR : ${selected.url}\nBranche : ${selected.sourceBranch}\nCommit consulté : ${detail?.head ?? 'à relever avant intervention'}\n`;
    creation.begin();
    setMission({
      title: `${kind === 'review' ? 'Relecture' : kind === 'correction' ? 'Corriger les remarques' : 'Diagnostic CI'} · PR #${selected.id}`,
      url: kind === 'review' ? selected.url : undefined,
      description:
        context +
        (kind === 'review'
          ? 'Relire cette PR et présenter les constats et limites.'
          : kind === 'correction'
            ? `Préparer un plan pour les remarques sélectionnées ci-dessous. Vérifier la branche et le commit avant toute modification. Attendre la validation humaine du plan, puis corriger et vérifier dans la session. Préparer une réponse avec les preuves ; ne pas publier automatiquement.\n\n${detail?.comments
                .filter((c) => comments.includes(c.id))
                .map((c) => `${c.author} ${c.path ?? ''}\n${devOpsPlainText(c.text)}`)
                .join('\n\n')}`
            : `Analyser les contrôles ci-dessous. Consulter les résultats et journaux accessibles, distinguer causes prouvées et hypothèses, puis proposer un plan de correction à valider.\n${detail?.checks.map((c) => `${c.name}: ${c.status} · ${c.head ?? 'commit inconnu'} · ${c.url ?? ''}`).join('\n')}\n${detail?.warnings.join('\n')}`),
    });
  };
  return (
    <div className="devops-panel devops-dashboard pr-desk">
      <DevOpsHeading
        kind="prs"
        title="Pull requests"
        subtitle="Des revues claires. Des changements prêts à avancer."
        state={state}
      >
        <button onClick={onConfigure} aria-label="Configuration">
          <Settings2 size={16} /> Configuration
        </button>
        <button disabled={!ready || state.busy} onClick={() => load()}>
          <RefreshCw size={16} /> Actualiser
        </button>
      </DevOpsHeading>
      <details className="devops-card pr-url-entry">
        <summary>
          <Link2 size={15} /> Relire une PR depuis son lien
        </summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            try {
              const target = parsePullRequestUrl(url);
              setUrlError('');
              creation.begin();
              setMission({
                title: `Relecture · PR #${target.number}`,
                url: url.trim(),
                description: `Relire la PR ${url.trim()}. Présenter les constats étayés, leurs limites et les corrections proposées.`,
              });
            } catch {
              setUrlError('Saisis un lien de PR GitHub ou Azure DevOps valide.');
            }
          }}
        >
          <label>
            Lien de la pull request
            <input
              type="url"
              required
              maxLength={2000}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://github.com/propriétaire/dépôt/pull/42"
            />
          </label>
          <button disabled={!url.trim() || !onMission}>Préparer la relecture</button>
          {urlError && <p role="alert">{urlError}</p>}
        </form>
      </details>
      {!ready ? (
        <section className="devops-empty">
          <h2>Connecte ton dépôt pour démarrer</h2>
          <button onClick={onConfigure}>Configurer Azure DevOps ou GitHub</button>
        </section>
      ) : (
        <>
          <div className="pr-toolbar">
            <div className="devops-actions" aria-label="Périmètre des PR">
              {(
                [
                  ['mine', 'Mes PR'],
                  ['review', 'À relire'],
                  ['all', 'Toutes les PR'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  disabled={state.busy}
                  aria-pressed={scope === id}
                  onClick={() => {
                    setScope(id);
                    load(1, id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <label>
              État
              <select
                aria-label="État des PR"
                value={status}
                disabled={state.busy}
                onChange={(e) => {
                  const value = e.target.value as typeof status;
                  setStatus(value);
                  load(1, scope, value);
                }}
              >
                <option value="active">En cours</option>
                <option value="completed">Terminées</option>
                <option value="abandoned">Abandonnées</option>
                <option value="all">Tous les états</option>
              </select>
            </label>
            <label>
              Rechercher dans cette page
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Numéro, titre, branche, auteur…"
              />
            </label>
          </div>
          <p className="devops-muted" role="status">
            {state.busy
              ? 'Chargement…'
              : `${filtered.length} PR sur cette page · ${state.prInbox ? `page ${state.prInbox.page}` : 'liste personnelle chargée'}`}{' '}
            · {devOpsDate(state.refreshedAt)}
          </p>
          {state.error && (
            <p role="alert" className="devops-error">
              {state.error}
            </p>
          )}
          {state.notices.map((n, i) => (
            <p key={i} role="status">
              {n}
            </p>
          ))}
          <div className="pr-list">
            {filtered.map((pr) => (
              <article key={pr.id} className="pr-row" aria-label={`PR ${pr.id}`}>
                <div className="pr-row-identity">
                  <GitPullRequest
                    className={`pr-state-icon pr-state-${pr.isDraft ? 'draft' : pr.status}`}
                    size={22}
                    aria-hidden="true"
                  />
                  <div>
                    <button
                      className="pr-title"
                      onClick={() => {
                        setSelected(pr);
                        setReply('');
                        setComments([]);
                        dispatch({ type: 'devopsInspectPr', id: pr.id });
                      }}
                      disabled={state.busy}
                    >
                      #{pr.id} · {pr.title}
                    </button>
                    <p>
                      {pr.sourceBranch.replace('refs/heads/', '')} →{' '}
                      {pr.targetBranch.replace('refs/heads/', '')}
                    </p>
                  </div>
                </div>
                <span className="devops-tag">
                  {pr.isDraft ? 'Brouillon' : devOpsPrStatus(pr.status)}
                </span>
                <span>{pr.createdBy ?? 'Auteur non renseigné'}</span>
                <span>
                  {pr.mergeStatus === 'conflicts'
                    ? 'Conflits'
                    : pr.reviewers?.some((r) => r.vote < 0)
                      ? 'Modifications demandées'
                      : pr.reviewers?.some((r) => r.vote >= 5)
                        ? 'Avis favorable'
                        : 'Revue à consulter'}
                </span>
                <button
                  disabled={state.busy}
                  onClick={() => {
                    setSelected(pr);
                    setReply('');
                    setComments([]);
                    dispatch({ type: 'devopsInspectPr', id: pr.id });
                  }}
                >
                  Ouvrir
                </button>
              </article>
            ))}
          </div>
          {!filtered.length && (
            <p>Aucune PR dans cette page. Change le périmètre, l’état ou la recherche.</p>
          )}
          <div className="devops-actions">
            <button
              disabled={state.busy || !state.prInbox || state.prInbox.page <= 1}
              onClick={() => load(state.prInbox!.page - 1)}
            >
              Page précédente
            </button>
            <button
              disabled={state.busy || !state.prInbox?.hasMore}
              onClick={() => load(state.prInbox!.page + 1)}
            >
              Page suivante
            </button>
          </div>
        </>
      )}
      {selected && !mission && (
        <StudioDialog
          title={`PR #${selected.id} · ${selected.title}`}
          subtitle={`${selected.sourceBranch.replace('refs/heads/', '')} → ${selected.targetBranch.replace('refs/heads/', '')}`}
          className="pr-inspection"
          onClose={() => setSelected(undefined)}
        >
          <div className="devops-actions">
            <a href={selected.url} target="_blank" rel="noreferrer">
              Ouvrir chez le fournisseur
            </a>
            <button disabled={state.busy || !onMission} onClick={() => prepare('review')}>
              Relire avec un agent
            </button>
            <button
              disabled={state.busy}
              onClick={() => dispatch({ type: 'devopsInspectPr', id: selected.id })}
            >
              Actualiser les contrôles
            </button>
          </div>
          {state.error && <p role="alert">{state.error}</p>}
          {!detail ? (
            <p role="status">
              {state.busy
                ? 'Lecture de la PR…'
                : 'Informations non disponibles. Réessaie le chargement.'}
            </p>
          ) : (
            <>
              <p>
                Commit <code>{detail.head}</code> · lu le {devOpsDate(detail.fetchedAt)}
              </p>
              <p className="devops-text">
                {devOpsPlainText(detail.description) || 'Aucune description.'}
              </p>
              <h3 className="ops-section-title">Contrôles et CI</h3>
              {state.config?.provider !== 'github' && (
                <PrReadinessPanel
                  id={selected.id}
                  state={state}
                  dispatch={dispatch}
                  currentHead={detail.head}
                />
              )}
              <p>
                Les résultats sont rattachés au commit indiqué. Les politiques de fusion restent
                celles du fournisseur.
              </p>
              {detail.assessment ? (
                <details open>
                  <summary>
                    Compatibilité de fusion ·{' '}
                    {detail.assessment.compatibility.state === 'verified'
                      ? 'vérifiée'
                      : detail.assessment.compatibility.state === 'failure'
                        ? 'en échec'
                        : 'inconnue'}
                  </summary>
                  <p>
                    Source {detail.head.slice(0, 10)} · cible{' '}
                    {detail.assessment.candidate.targetSha.slice(0, 10)} · fusion{' '}
                    {detail.assessment.candidate.mergeSha?.slice(0, 10) ?? 'inconnue'}
                  </p>
                  {detail.assessment.compatibility.reasons.map((r, i) => (
                    <p key={i}>{r.message}</p>
                  ))}
                  <h4>Avis des relecteurs</h4>
                  {detail.assessment.votes.reasons.map((r, i) => (
                    <p key={i}>{r.message}</p>
                  ))}
                  <details>
                    <summary>Éléments lus</summary>
                    <ul>
                      {detail.assessment.links.map((l, i) => (
                        <li key={i}>
                          {l.label} · {l.reason ?? l.state}
                        </li>
                      ))}
                    </ul>
                  </details>
                </details>
              ) : (
                <p>Compatibilité de fusion non établie.</p>
              )}
              {detail.warnings.map((w, i) => (
                <p role="status" key={i}>
                  {w}
                </p>
              ))}
              {!detail.checks.length ? (
                <p>Aucun contrôle reçu : réussite non établie.</p>
              ) : (
                <ul className="pr-checks">
                  {detail.checks.map((check, i) => (
                    <li key={i}>
                      <strong>{check.name}</strong>
                      <PrCheckBadge
                        status={check.status}
                        head={check.head}
                        currentHead={detail.head}
                      />
                      {check.url && (
                        <a href={check.url} target="_blank" rel="noreferrer">
                          Résultats
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <button
                disabled={state.busy || !onMission || !detail.checks.length}
                onClick={() => prepare('ci')}
              >
                Analyser les contrôles avec un agent
              </button>
              <h3 className="ops-section-title">Discussions ({detail.comments.length})</h3>
              <SelectionActions
                label="Remarques à traiter"
                ids={detail.comments.map((c) => c.id)}
                selected={comments}
                onChange={setComments}
              />
              {detail.comments.map((c) => (
                <label className="pr-comment" key={c.id}>
                  <input
                    type="checkbox"
                    checked={comments.includes(c.id)}
                    onChange={(e) =>
                      setComments(
                        e.target.checked
                          ? [...comments, c.id]
                          : comments.filter((id) => id !== c.id),
                      )
                    }
                  />
                  <span>
                    <strong>
                      {c.author} {c.path}
                    </strong>
                    <span className="devops-text">{devOpsPlainText(c.text)}</span>
                  </span>
                </label>
              ))}
              <button
                disabled={state.busy || !comments.length || !onMission}
                onClick={() => prepare('correction')}
              >
                Préparer la correction ({comments.length})
              </button>
              <details>
                <summary>Rédiger une réponse</summary>
                <label>
                  Réponse à publier
                  <textarea
                    maxLength={10000}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                </label>
                <p>
                  Relis le texte et les preuves. Une confirmation sera demandée avant publication.
                </p>
                <button
                  disabled={state.busy || !reply.trim() || selected.status !== 'active'}
                  onClick={() =>
                    dispatch({
                      type: 'devopsReplyPr',
                      id: selected.id,
                      head: detail.head,
                      text: reply,
                    })
                  }
                >
                  Publier cette réponse
                </button>
              </details>
            </>
          )}
          <details>
            <summary>Session associée et relecteurs</summary>
            <PullRequestCard
              pr={selected}
              links={state.links.filter(
                (l) => l.projectKey === key && l.pullRequestIds.includes(selected.id),
              )}
              tickets={state.tickets}
              features={features}
              busy={state.busy}
              dispatch={dispatch}
              onOpenFeature={onOpenFeature}
              expanded
            />
          </details>
        </StudioDialog>
      )}
      {mission && (
        <StudioDialog
          className="devops-mission"
          title="Préparer la session"
          subtitle="Relis la demande. Tu choisiras les agents et lanceras le travail depuis la session."
          onClose={() => {
            if (!creation.pending) setMission(undefined);
          }}
        >
          <label>
            Titre
            <input
              aria-label="Titre"
              maxLength={200}
              value={mission.title}
              onChange={(e) => setMission({ ...mission, title: e.target.value })}
            />
          </label>
          <label>
            Demande
            <textarea
              aria-label="Demande"
              maxLength={180000}
              rows={14}
              value={mission.description}
              onChange={(e) => setMission({ ...mission, description: e.target.value })}
            />
          </label>
          {creation.error && <p role="alert">{creation.error}</p>}
          <button
            disabled={creation.pending || !mission.title.trim() || !mission.description.trim()}
            onClick={() =>
              creation.submit(
                mission.title,
                mission.description,
                () => {
                  setMission(undefined);
                  setSelected(undefined);
                },
                mission.url,
              )
            }
          >
            Créer la session préparée
          </button>
        </StudioDialog>
      )}
    </div>
  );
}
