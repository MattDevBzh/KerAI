import { tabTarget } from './DesktopNavigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, GitPullRequest, RefreshCw, Rocket, Settings2 } from 'lucide-react';
import { DevOpsHeading } from './DevOpsHeading';
import { devOpsDate } from './DevOpsUI';
import { deliveryScope } from '../src/shared/deliveryDraft';
import { StudioDialog } from './ExecutionUI';
import type { ProductionProbe } from '../src/shared/devopsOperations';
import { productionProbeSchema } from '../src/core/devopsOperationsSchemas';
import {
  OperationStatus,
  OperationsAccess,
  OperationsNotices,
  type OperationsUIProps,
} from './DevOpsOperationsUI';

export function DevOpsDeployments({
  state,
  dispatch,
  onConfigure,
  onBuild,
  onOpenFeature,
  targetTicketId,
}: OperationsUIProps) {
  const ops = state.operations,
    key = deliveryScope(state),
    ready = !!state.config && state.authenticated && state.config.provider !== 'github';
  const attempted = useRef(false),
    [ticket, setTicket] = useState(''),
    [probe, setProbe] = useState<ProductionProbe>();
  const [probeError, setProbeError] = useState('');
  const pendingProbe = useRef<ProductionProbe | undefined>(undefined);
  const traceAttempted = useRef<number | undefined>(undefined);
  useEffect(() => {
    const pending = pendingProbe.current;
    if (pending && ops?.probes.some((p) => JSON.stringify(p) === JSON.stringify(pending))) {
      pendingProbe.current = undefined;
      setProbe(undefined);
    }
  }, [ops?.probes]);
  const environment = ops?.environments?.items.find((e) => e.id === ops.deployments?.environmentId);
  useEffect(() => {
    attempted.current = false;
    setTicket('');
    setProbe(undefined);
    traceAttempted.current = undefined;
    pendingProbe.current = undefined;
    setProbeError('');
  }, [key]);
  useEffect(() => {
    if (!ready || state.busy) return;
    if (targetTicketId && traceAttempted.current !== targetTicketId) {
      traceAttempted.current = targetTicketId;
      setTicket(String(targetTicketId));
      dispatch({ type: 'devopsOperationsTrace', ticketId: targetTicketId });
    } else if (!ops?.environments && !attempted.current) {
      attempted.current = true;
      dispatch({ type: 'devopsOperationsEnvironments' });
    }
  }, [key, ready, state.busy, ops?.environments, targetTicketId]);
  const trace = ops?.trace;
  const links = trace
    ? state.links.filter((l) => l.projectKey === key && l.ticketId === trace.ticketId)
    : [];
  const deploymentRows = ops?.deployments?.items ?? [];
  const activeProbe = ops?.probes.find((p) => p.environmentId === environment?.id);
  const observation =
    ops?.production?.environmentId === environment?.id ? ops?.production : undefined;
  return (
    <div className="devops-panel devops-operations">
      <DevOpsHeading
        kind="production"
        title="Jusqu’en production"
        subtitle="Relie le besoin, le code et les déploiements. Vérifie la version annoncée par ton application."
        state={state}
      >
        <button onClick={onConfigure}>
          <Settings2 size={16} />
          Configuration
        </button>
        <button
          disabled={!ready || state.busy}
          onClick={() => dispatch({ type: 'devopsOperationsEnvironments' })}
        >
          <RefreshCw size={16} />
          Actualiser les environnements
        </button>
      </DevOpsHeading>
      {!ready ? (
        <OperationsAccess state={state} onConfigure={onConfigure} />
      ) : (
        <>
          {state.error && (
            <p role="alert" className="operations-error">
              {state.error}
            </p>
          )}
          <form
            className="operations-trace-form"
            onSubmit={(e) => {
              e.preventDefault();
              dispatch({ type: 'devopsOperationsTrace', ticketId: Number(ticket) });
            }}
          >
            <div>
              <span className="devops-eyebrow">PARTIR DU BESOIN</span>
              <h2>Où en est ce ticket ?</h2>
            </div>
            <label>
              Numéro du ticket
              <input
                aria-label="Ticket à suivre"
                type="number"
                min="1"
                step="1"
                value={ticket}
                onChange={(e) => setTicket(e.target.value)}
                placeholder="42"
              />
            </label>
            <button
              className="primary"
              disabled={state.busy || !Number.isSafeInteger(Number(ticket)) || Number(ticket) < 1}
            >
              Retrouver son parcours
              <ArrowRight size={16} />
            </button>
          </form>
          {trace && (
            <section className="devops-card operations-trace" aria-label="Parcours du ticket">
              <div className="operations-section-heading">
                <h2>
                  #{trace.ticketId} · {trace.title}
                </h2>
                <a href={trace.url} target="_blank" rel="noreferrer">
                  Ticket Azure
                </a>
              </div>
              <div className="operations-journey">
                <div>
                  <span>01 · SESSIONS</span>
                  {links.length ? (
                    links.map((l, i) => (
                      <button
                        key={i}
                        {...tabTarget({ view: 'sessions', featureId: l.featureId })}
                        onClick={() => onOpenFeature(l.featureId)}
                      >
                        Ouvrir la session liée
                      </button>
                    ))
                  ) : (
                    <p>Aucune session liée dans ce projet.</p>
                  )}
                </div>
                <div>
                  <span>02 · PULL REQUESTS</span>
                  {trace.prs.length ? (
                    trace.prs.map((pr) => (
                      <div key={pr.id}>
                        <a href={pr.url} target="_blank" rel="noreferrer">
                          <GitPullRequest size={14} />#{pr.id} · {pr.title}
                        </a>
                        <p>
                          {pr.status === 'completed'
                            ? 'Fusionnée'
                            : pr.status === 'active'
                              ? 'En revue'
                              : 'Abandonnée'}
                          {pr.mergeCommit && (
                            <>
                              {' '}
                              · <code>{pr.mergeCommit.slice(0, 8)}</code>
                            </>
                          )}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p>Aucune PR liée trouvée dans ce dépôt.</p>
                  )}
                </div>
                <div>
                  <span>03 · BUILDS ASSOCIÉS</span>
                  {trace.builds.length ? (
                    trace.builds.map((b) => (
                      <button key={b.id} disabled={state.busy} onClick={() => onBuild(b.id)}>
                        #{b.number}
                        <OperationStatus status={b.result || b.status} />
                      </button>
                    ))
                  ) : (
                    <p>Aucun build associé trouvé dans la fenêtre consultée.</p>
                  )}
                </div>
              </div>
              <OperationsNotices items={trace.notices} />
              <small>
                Lecture du {devOpsDate(trace.fetchedAt)}. Choisis ensuite un environnement pour
                consulter les déploiements enregistrés.
              </small>
            </section>
          )}
          <section className="operations-environments" aria-label="Environnements">
            <div className="operations-section-heading">
              <div>
                <span className="devops-eyebrow">LES ÉTAPES DE LIVRAISON</span>
                <h2>Environnements Azure</h2>
              </div>
              <small>{ops?.environments?.items.length ?? 0} chargés</small>
            </div>
            <div className="operations-environment-grid">
              {ops?.environments?.items.map((e) => (
                <button
                  className={`operations-environment ${environment?.id === e.id ? 'selected' : ''}`}
                  disabled={state.busy}
                  key={e.id}
                  onClick={() =>
                    dispatch({ type: 'devopsOperationsDeployments', environmentId: e.id })
                  }
                >
                  <Rocket size={22} />
                  <strong>{e.name}</strong>
                  <p>{e.description || 'Consulter l’historique des déploiements'}</p>
                  <ArrowRight size={16} />
                </button>
              ))}
            </div>
            {!ops?.environments?.items.length && (
              <p>
                {state.busy
                  ? 'Lecture des environnements…'
                  : 'Aucun environnement YAML reçu. Vérifie leur configuration et les droits de ton compte.'}
              </p>
            )}
            {ops?.environments?.continuation && (
              <button
                disabled={state.busy}
                onClick={() =>
                  dispatch({
                    type: 'devopsOperationsEnvironments',
                    continuation: ops.environments!.continuation,
                  })
                }
              >
                Charger d’autres environnements
              </button>
            )}
            <OperationsNotices items={ops?.environments?.notices} />
          </section>
          {environment && (
            <section
              className="devops-card operations-environment-history"
              aria-label="Historique des déploiements"
            >
              <div className="operations-section-heading">
                <div>
                  <span className="devops-eyebrow">DÉPLOIEMENTS ENREGISTRÉS</span>
                  <h2>{environment.name}</h2>
                  <small>Lecture du {devOpsDate(ops?.deployments?.fetchedAt)}</small>
                </div>
                <div className="devops-actions">
                  <button
                    disabled={state.busy}
                    onClick={() =>
                      dispatch({
                        type: 'devopsOperationsDeployments',
                        environmentId: environment.id,
                      })
                    }
                  >
                    Actualiser l’historique
                  </button>
                  <button
                    disabled={state.busy}
                    onClick={() =>
                      setProbe(
                        activeProbe ?? {
                          environmentId: environment.id,
                          url: '',
                          commitPath: 'sourceCommit',
                          versionPath: 'version',
                        },
                      )
                    }
                  >
                    Configurer la vérification
                  </button>
                  <a href={environment.url} target="_blank" rel="noreferrer">
                    Voir dans Azure
                  </a>
                </div>
              </div>
              <p>
                Chaque ligne représente une étape de déploiement. Le commit indiqué est celui du
                pipeline ; la vérification de l’application est présentée séparément.
              </p>
              <OperationsNotices items={ops?.deployments?.notices} />
              {trace && (
                <p>
                  {deploymentRows.filter((d) => d.ticketIds.includes(trace.ticketId)).length}{' '}
                  étape(s) associée(s) au ticket #{trace.ticketId} dans les résultats chargés.
                </p>
              )}
              <div className="operations-deployments">
                {deploymentRows.map((d) => (
                  <article
                    key={d.id}
                    className={trace && d.ticketIds.includes(trace.ticketId) ? 'linked' : ''}
                  >
                    <div>
                      <strong>
                        {d.stage || d.build.pipeline} · {d.job || 'Déploiement'}
                      </strong>
                      <p>
                        {d.build.pipeline} #{d.build.number} ·{' '}
                        {devOpsDate(d.finishTime || d.startTime)}
                      </p>
                      <p>
                        <code>{d.build.commit.slice(0, 12)}</code> ·{' '}
                        {d.build.branch.replace('refs/heads/', '')}
                      </p>
                      <small>
                        Tickets associés :{' '}
                        {d.ticketIds.map((id) => `#${id}`).join(', ') || 'aucun reçu'}
                      </small>
                    </div>
                    <OperationStatus status={d.result || 'inProgress'} />
                    <div className="devops-actions">
                      <button disabled={state.busy} onClick={() => onBuild(d.build.id)}>
                        Voir le build
                      </button>
                      <button
                        disabled={state.busy || !activeProbe}
                        onClick={() =>
                          dispatch({
                            type: 'devopsOperationsVerify',
                            environmentId: environment.id,
                            buildId: d.build.id,
                          })
                        }
                      >
                        Comparer à l’application
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {!deploymentRows.length && (
                <p>Aucun déploiement de ce dépôt identifié dans la page consultée.</p>
              )}
              {ops?.deployments?.continuation && (
                <button
                  disabled={state.busy}
                  onClick={() =>
                    dispatch({
                      type: 'devopsOperationsDeployments',
                      environmentId: environment.id,
                      continuation: ops.deployments!.continuation,
                    })
                  }
                >
                  Charger les déploiements précédents
                </button>
              )}
              {!activeProbe && (
                <div className="operations-notices">
                  <p>
                    Version servie non vérifiée. Configure l’URL JSON de version de cette
                    application pour la comparer à un build.
                  </p>
                </div>
              )}
              {observation && (
                <section
                  className="operations-production-observation"
                  aria-label="Version annoncée par l’application"
                >
                  <h3>Version annoncée par l’application</h3>
                  <OperationStatus status={observation.status} />
                  <p>{observation.detail}</p>
                  <dl>
                    <dt>Build de comparaison</dt>
                    <dd>#{observation.buildId}</dd>
                    <dt>Provenance de l’artefact</dt>
                    <dd>
                      Non établie par cette sonde. Vérifiez le pipeline producteur et l’empreinte du
                      paquet déployé.
                    </dd>
                    <dt>Commit attendu</dt>
                    <dd>
                      <code>{observation.expectedCommit}</code>
                    </dd>
                    <dt>Commit annoncé</dt>
                    <dd>
                      <code>{observation.reportedCommit || 'Non reçu'}</code>
                    </dd>
                    <dt>Version</dt>
                    <dd>{observation.version || 'Non reçue'}</dd>
                    <dt>Contrôle</dt>
                    <dd>
                      <a href={observation.url} target="_blank" rel="noreferrer">
                        {observation.url}
                      </a>{' '}
                      · {devOpsDate(observation.fetchedAt)}
                    </dd>
                  </dl>
                  <p className="devops-muted">
                    Cette lecture concerne ce point de contrôle à cet instant. Elle ne valide ni le
                    comportement de l’application ni l’ensemble de ses instances.
                  </p>
                </section>
              )}
            </section>
          )}
        </>
      )}
      {probe && (
        <StudioDialog
          title="Vérifier la version de l’application"
          subtitle="Une URL HTTPS qui renvoie un JSON contenant le commit complet et la version."
          onClose={() => setProbe(undefined)}
          className="operations-probe-form"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!productionProbeSchema.safeParse(probe).success) {
                setProbeError(
                  'Vérifie l’URL HTTPS sans identifiants et les chemins des champs JSON.',
                );
                return;
              }
              setProbeError('');
              pendingProbe.current = probe;
              dispatch({ type: 'devopsOperationsSaveProbe', probe });
            }}
          >
            {(probeError || state.errorAction === 'devopsOperationsSaveProbe') && (
              <p role="alert">{probeError || state.error}</p>
            )}
            <label>
              URL de version
              <input
                type="url"
                required
                value={probe.url}
                placeholder="https://mon-app.fr/build.json"
                onChange={(e) => setProbe({ ...probe, url: e.target.value })}
              />
            </label>
            <label>
              Chemin du commit dans le JSON
              <input
                required
                value={probe.commitPath}
                placeholder="sourceCommit"
                onChange={(e) => setProbe({ ...probe, commitPath: e.target.value })}
              />
            </label>
            <label>
              Chemin de la version dans le JSON
              <input
                required
                value={probe.versionPath}
                placeholder="version"
                onChange={(e) => setProbe({ ...probe, versionPath: e.target.value })}
              />
            </label>
            <p>
              Exemple : <code>{'{"sourceCommit":"empreinte complète", "version":"2.2.0"}'}</code>.
              Utilise un point pour un champ imbriqué, par exemple <code>build.commit</code>.
            </p>
            <p>
              Aucun jeton Azure ni cookie n’est transmis à cette URL. Le point de contrôle doit être
              accessible sans authentification.
            </p>
            <button className="primary" disabled={state.busy}>
              Enregistrer le point de contrôle
            </button>
          </form>
        </StudioDialog>
      )}
    </div>
  );
}
