import { tabTarget } from './DesktopNavigation';
import { ArrowUpRight, GitPullRequest, Rocket, Tickets } from 'lucide-react';
import type { DevOpsState } from '../src/shared/devops';
import { deliveryScope } from '../src/shared/deliveryDraft';
import type { DevOpsUIProps } from './DevOpsUI';
import { devOpsDate } from './DevOpsUI';

export function DevOpsOverview({
  state,
  features,
  onNavigate,
  onOpenFeature,
}: {
  state: DevOpsState;
  features: DevOpsUIProps['features'];
  onNavigate: DevOpsUIProps['onNavigate'];
  onOpenFeature: DevOpsUIProps['onOpenFeature'];
}) {
  const active = state.pullRequests.filter((pr) => pr.status === 'active');
  const blocked = active.filter(
    (pr) => pr.mergeStatus === 'conflicts' || pr.reviewers?.some((r) => r.vote < 0),
  );
  const draft = active.filter((pr) => pr.isDraft && !blocked.includes(pr));
  const tickets = state.tickets.filter(
    (t) => !['closed', 'done', 'removed', 'resolved'].includes(t.state.toLowerCase()),
  );
  const related = new Set(
    state.links.filter((l) => l.projectKey === deliveryScope(state)).map((l) => l.featureId),
  );
  const ready = features.filter((f) => related.has(f.id) && f.status === 'completed');
  return (
    <>
      <section className="devops-overview-intro">
        <div>
          <span className="devops-eyebrow">
            {state.config?.provider === 'github' ? 'GITHUB' : 'AZURE DEVOPS'} ·{' '}
            {state.config?.repository ?? 'DÉPÔT À CONFIGURER'}
          </span>
          <h2>Du ticket à la pull request.</h2>
          <p>
            {!state.authenticated
              ? 'Connecte ton compte pour retrouver les tickets et les PR du dépôt.'
              : 'Retrouve les points à traiter et poursuis le travail au bon endroit.'}
          </p>
        </div>
        <p className="devops-muted">
          {state.refreshedAt ? `Lecture du ${devOpsDate(state.refreshedAt)}` : 'Données à charger'}
        </p>
      </section>
      <div className="devops-overview-grid">
        <section className="devops-card ops-route-card">
          <div className="ops-route-heading">
            <span className="devops-eyebrow">01 · CLARIFIER</span>
            <Tickets size={24} />
          </div>
          <h2>Tickets</h2>
          <p>{tickets.length} ticket(s) assigné(s) actif(s) dans les données chargées.</p>
          <button
            {...tabTarget({ view: 'devops-tickets' })}
            onClick={() => onNavigate?.('devops-tickets')}
          >
            Explorer les tickets <ArrowUpRight size={16} />
          </button>
        </section>
        <section className="devops-card ops-route-card">
          <div className="ops-route-heading">
            <span className="devops-eyebrow">02 · RELIRE</span>
            <GitPullRequest size={24} />
          </div>
          <h2>Pull requests</h2>
          <p>
            {blocked.length} PR avec conflit ou demande de modification · {draft.length}{' '}
            brouillon(s).
          </p>
          <button {...tabTarget({ view: 'devops-prs' })} onClick={() => onNavigate?.('devops-prs')}>
            Ouvrir les pull requests <ArrowUpRight size={16} />
          </button>
        </section>
        <section className="devops-card ops-route-card">
          <div className="ops-route-heading">
            <span className="devops-eyebrow">03 · LIVRER</span>
            <Rocket size={24} />
          </div>
          <h2>Du commit à la PR</h2>
          <p>
            {ready.length} session(s) liée(s) terminée(s). Prépare les fichiers, la branche et le
            dossier de livraison.
          </p>
          <button {...tabTarget({ view: 'delivery' })} onClick={() => onNavigate?.('delivery')}>
            Préparer une livraison <ArrowUpRight size={16} />
          </button>
        </section>
      </div>
      <section className="devops-card">
        {state.config?.provider !== 'github' && (
          <div className="devops-actions operations-shortcuts">
            <button
              {...tabTarget({ view: 'devops-pipelines' })}
              onClick={() => onNavigate?.('devops-pipelines')}
            >
              Suivre les pipelines
            </button>
            <button
              {...tabTarget({ view: 'devops-production' })}
              onClick={() => onNavigate?.('devops-production')}
            >
              Jusqu’en production
            </button>
            <button
              {...tabTarget({ view: 'devops-backlog' })}
              onClick={() => onNavigate?.('devops-backlog')}
            >
              Backlog et critères
            </button>
            <button
              {...tabTarget({ view: 'devops-inbox' })}
              onClick={() => onNavigate?.('devops-inbox')}
            >
              À ton attention
            </button>
          </div>
        )}
        <h2>À traiter en premier</h2>
        <ul className="devops-next-actions">
          {blocked.slice(0, 5).map((pr) => (
            <li key={pr.id}>
              <span>
                <strong>
                  PR #{pr.id} · {pr.title}
                </strong>
                <small>
                  {pr.mergeStatus === 'conflicts'
                    ? 'Conflits signalés par le fournisseur'
                    : 'Modifications demandées par un relecteur'}
                </small>
              </span>
              <button
                {...tabTarget({ view: 'devops-prs' })}
                onClick={() => onNavigate?.('devops-prs')}
              >
                Consulter les PR
              </button>
            </li>
          ))}
          {ready.slice(0, 4).map((f) => (
            <li key={f.id}>
              <span>
                <strong>{f.title}</strong>
                <small>Session terminée · livraison à vérifier</small>
              </span>
              <button
                {...tabTarget({ view: 'sessions', featureId: f.id })}
                onClick={() => onOpenFeature(f.id)}
              >
                Ouvrir la session
              </button>
            </li>
          ))}
          {!blocked.length && !ready.length && (
            <li>
              Aucun blocage ou session terminée dans les données chargées. Consulte les PR « À
              relire » pour parcourir les demandes de revue.
            </li>
          )}
        </ul>
        <p className="devops-muted">
          Ce résumé porte sur les données consultées. Les contrôles CI et la fusion sont vérifiés
          dans le détail de chaque PR.
          {state.truncated
            ? ' Le chargement initial est partiel ; utilise les listes paginées.'
            : ''}
        </p>
      </section>
    </>
  );
}
