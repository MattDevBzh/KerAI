import { useState } from 'react';
import { CircleCheck, CircleDashed, CircleX, Clock3, ExternalLink, RefreshCw } from 'lucide-react';
import type { DevOpsState } from '../src/shared/devops';
import type { DevOpsUIProps } from './DevOpsUI';
import { devOpsDate } from './DevOpsUI';
import { useMission } from './useMission';
import type { DevOpsMission } from './PrDesk';
import { StudioDialog } from './ExecutionUI';
import './devops-workspace.css';
import './devops-operations.css';
export interface OperationsUIProps {
  targetBuildId?: number;
  targetTicketId?: number;
  state: DevOpsState;
  dispatch: DevOpsUIProps['dispatch'];
  onConfigure: () => void;
  onMission: DevOpsMission;
  onBuild: (id: number) => void;
  onOpenFeature: (id: string) => void;
}
const labels: Record<string, string> = {
  succeeded: 'Réussi',
  partiallySucceeded: 'Partiel',
  succeededWithIssues: 'Avec réserves',
  failed: 'Échec',
  canceled: 'Annulé',
  abandoned: 'Abandonné',
  skipped: 'Ignoré',
  inProgress: 'En cours',
  completed: 'Terminé',
  notStarted: 'En attente',
  pending: 'En attente',
  running: 'En cours',
  passed: 'Validé',
  blocked: 'Bloqué',
  unknown: 'Non vérifié',
  optional: 'Information',
  clear: 'Aucun blocage constaté',
  closed: 'PR clôturée',
  matches: 'Commit annoncé conforme',
  differs: 'Autre commit annoncé',
};
export function OperationStatus({ status }: { status: string }) {
  const tone = ['succeeded', 'passed', 'clear', 'matches'].includes(status)
    ? 'success'
    : ['failed', 'blocked', 'differs'].includes(status)
      ? 'danger'
      : ['inProgress', 'running', 'pending', 'notStarted'].includes(status)
        ? 'active'
        : 'neutral';
  const Icon =
    tone === 'success'
      ? CircleCheck
      : tone === 'danger'
        ? CircleX
        : tone === 'active'
          ? Clock3
          : CircleDashed;
  return (
    <span className={`operations-status tone-${tone}`}>
      <Icon size={14} />
      {labels[status] || status || 'Non renseigné'}
    </span>
  );
}
export function OperationsNotices({ items }: { items?: string[] }) {
  return items?.length ? (
    <div className="operations-notices" role="status">
      {items.map((n, i) => (
        <p key={i}>{n}</p>
      ))}
    </div>
  ) : null;
}
export function OperationsAccess({
  state,
  onConfigure,
}: {
  state: DevOpsState;
  onConfigure: () => void;
}) {
  return (
    <div className="devops-card operations-empty">
      <h2>
        {state.config?.provider === 'github'
          ? 'Un suivi dédié à Azure DevOps'
          : 'Connecte ton projet Azure DevOps'}
      </h2>
      <p>Retrouve les pipelines, les déploiements et les demandes qui te concernent.</p>
      <button onClick={onConfigure}>Configurer la connexion</button>
    </div>
  );
}
export function OperationsMission({
  initial,
  onClose,
  onMission,
}: {
  initial: { title: string; description: string };
  onClose: () => void;
  onMission: DevOpsMission;
}) {
  const [draft, setDraft] = useState(initial);
  const creation = useMission(onMission);
  return (
    <StudioDialog
      title="Préparer le diagnostic"
      subtitle="La session sera créée avec cette demande, puis tu choisiras ton équipe et le lancement."
      onClose={() => {
        if (!creation.pending) onClose();
      }}
      className="devops-mission"
    >
      <label>
        Titre
        <input
          value={draft.title}
          maxLength={200}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </label>
      <label>
        Demande
        <textarea
          aria-label="Demande"
          value={draft.description}
          maxLength={20000}
          rows={16}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
      </label>
      {creation.error && <p role="alert">{creation.error}</p>}
      <button
        className="primary"
        disabled={creation.pending || !draft.title.trim() || !draft.description.trim()}
        onClick={() => creation.submit(draft.title, draft.description, onClose)}
      >
        Créer la session de diagnostic
      </button>
    </StudioDialog>
  );
}
export function PrReadinessPanel({
  id,
  state,
  dispatch,
  currentHead,
}: {
  id: number;
  state: DevOpsState;
  dispatch: DevOpsUIProps['dispatch'];
  currentHead?: string;
}) {
  const result = state.operations?.readiness?.id === id ? state.operations.readiness : undefined;
  const stale = !!result && !!currentHead && result.head !== currentHead;
  return (
    <section className="pr-readiness" aria-label="Blocages de la PR">
      <div className="operations-section-heading">
        <div>
          <span className="devops-eyebrow">AVANT LA FUSION</span>
          <h3>Qu’est-ce qui bloque cette PR ?</h3>
        </div>
        <button
          disabled={state.busy}
          onClick={() => dispatch({ type: 'devopsOperationsReadiness', prId: id })}
        >
          <RefreshCw size={15} />
          Vérifier les blocages
        </button>
      </div>
      {!result ? (
        <p>Vérifie les règles de branche, les avis obligatoires et la possibilité de fusion.</p>
      ) : (
        <>
          <OperationStatus status={stale ? 'unknown' : result.status} />
          <small>
            Lecture du {devOpsDate(result.fetchedAt)} · commit {result.head.slice(0, 8)}
          </small>
          {stale && (
            <p role="alert">La PR a changé depuis cette lecture. Actualise ses blocages.</p>
          )}
          <OperationsNotices items={result.notices} />
          <ul className="operations-check-list">
            {result.blockers.map((b) => (
              <li key={b.id}>
                <div>
                  <strong>{b.name}</strong>
                  <p>{b.detail}</p>
                </div>
                <OperationStatus status={stale ? 'unknown' : b.status} />
                <a href={b.url} target="_blank" rel="noreferrer">
                  {b.action}
                  <ExternalLink size={13} />
                </a>
              </li>
            ))}
          </ul>
          <p className="devops-muted">
            Observation datée. Les permissions et la décision finale de fusion restent celles
            d’Azure DevOps.
          </p>
        </>
      )}
    </section>
  );
}
