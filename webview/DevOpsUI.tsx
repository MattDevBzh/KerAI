import { SelectionActions } from './SelectionActions';
import { hostName, isDesktop } from './environment';
import { PrAdministration } from './PrAdministration';
import { DevOpsActionError } from './DevOpsActionError';
import { DeliveryFeedback } from './DeliveryFeedback';
import { DeliveryStages } from './DeliveryStages';
import { SessionDeliveryJourney } from './SessionDeliveryJourney';
import { PullRequestPreparation } from './PullRequestPreparation';
import type { AgentProfile } from '../src/shared/types';
import { useEffect, useState, useRef } from 'react';
import { isHosted, savedDeliveryDraft, saveDeliveryDraft } from './bridge';
import {
  deliveryScope,
  deliveryTicket,
  prepareSessionPullRequest,
  suggestedDeliveryFeature,
  type DeliveryFeature,
  type DeliveryDraft,
} from '../src/shared/deliveryDraft';
import './validation-delivery.css';
import type {
  DevOpsClientMessage,
  DevOpsConfig,
  DevOpsState,
  DevOpsLink,
  DevOpsPullRequest,
  DevOpsTicket,
} from '../src/shared/devops';
import './devops.css';
import { devOpsPlainText } from '../src/shared/devopsText';
export interface DevOpsUIProps {
  state?: DevOpsState;
  agents?: AgentProfile[];
  features: DeliveryFeature[];
  draftScope?: string;
  dispatch: (message: DevOpsClientMessage) => void;
  onOpenFeature: (id: string) => void;
  mode: 'dashboard' | 'delivery';
  visible?: boolean;
}
export function PullRequestCard({
  pr,
  links,
  tickets,
  features,
  busy,
  dispatch,
  onOpenFeature,
  expanded = false,
}: {
  expanded?: boolean;
  pr: DevOpsPullRequest;
  links: DevOpsLink[];
  tickets: DevOpsState['tickets'];
  features: DevOpsUIProps['features'];
  busy: boolean;
  dispatch: DevOpsUIProps['dispatch'];
  onOpenFeature: DevOpsUIProps['onOpenFeature'];
}) {
  const [featureId, setFeatureId] = useState('');
  const [ticketId, setTicketId] = useState('');
  const [replaces, setReplaces] = useState<{ featureId: string; ticketId?: number }>();
  const cancel = () => {
    setReplaces(undefined);
    setFeatureId('');
    setTicketId('');
  };
  return (
    <article className="devops-card" aria-label={`PR ${pr.id}`}>
      <h3>
        <a href={pr.url} target="_blank" rel="noreferrer">
          #{pr.id} · {pr.title}
        </a>
      </h3>
      <p>
        <span className="devops-tag">
          {pr.isDraft ? 'Brouillon' : expanded ? devOpsPrStatus(pr.status) : pr.status}
        </span>{' '}
        {pr.sourceBranch.replace('refs/heads/', '')} → {pr.targetBranch.replace('refs/heads/', '')}
      </p>
      {expanded && (
        <>
          <dl className="devops-metadata">
            <div>
              <dt>Auteur</dt>
              <dd>{pr.createdBy || 'Non renseigné'}</dd>
            </div>
            <div>
              <dt>Créée</dt>
              <dd>{devOpsDate(pr.creationDate)}</dd>
            </div>
            {pr.closedDate && (
              <div>
                <dt>Clôturée</dt>
                <dd>{devOpsDate(pr.closedDate)}</dd>
              </div>
            )}
            <div>
              <dt>Calcul de fusion Azure</dt>
              <dd>{pr.mergeStatus ? devOpsMergeStatus(pr.mergeStatus) : 'Non renseigné'}</dd>
            </div>
          </dl>
          <details>
            <summary>Aperçu de la description</summary>
            <pre className="devops-text">
              {devOpsPlainText(pr.description ?? '') || 'Aucune description.'}
            </pre>
          </details>
          <details>
            <summary>Relecteurs ({pr.reviewers?.length ?? 'non renseignés'})</summary>
            {pr.reviewers?.length ? (
              <ul className="devops-reviewers">
                {pr.reviewers.map((reviewer) => (
                  <li key={reviewer.id}>
                    <strong>{reviewer.displayName}</strong>
                    <span>
                      {reviewer.isRequired ? 'Obligatoire · ' : ''}
                      {reviewVote(reviewer.vote)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Aucun relecteur renseigné.</p>
            )}
            <p className="devops-muted">
              Les votes sont indicatifs. Les politiques de validation sont à vérifier dans Azure
              DevOps.
            </p>
          </details>
        </>
      )}
      {links.map((link) => (
        <div className="devops-actions" key={link.featureId + String(link.ticketId)}>
          <button onClick={() => onOpenFeature(link.featureId)}>
            Feature {features.find((f) => f.id === link.featureId)?.title ?? link.featureId}
            {link.ticketId ? ` · ticket #${link.ticketId}` : ''}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setFeatureId(link.featureId);
              setTicketId(link.ticketId === undefined ? '' : String(link.ticketId));
              setReplaces({ featureId: link.featureId, ticketId: link.ticketId });
            }}
          >
            Modifier le lien
          </button>
          <button
            disabled={busy}
            onClick={() =>
              dispatch({
                type: 'devopsUnlinkPullRequest',
                pullRequestId: pr.id,
                featureId: link.featureId,
                ...(link.ticketId === undefined ? {} : { ticketId: link.ticketId }),
              })
            }
          >
            Retirer le lien PR
          </button>
        </div>
      ))}
      <form
        className="devops-pr-link"
        onSubmit={(event) => {
          event.preventDefault();
          if (!featureId) return;
          dispatch({
            type: 'devopsLinkPullRequest',
            pullRequestId: pr.id,
            featureId,
            ...(ticketId ? { ticketId: Number(ticketId) } : {}),
            ...(replaces ? { replaces } : {}),
          });
          cancel();
        }}
      >
        <label>
          Session feature pour la PR #{pr.id}
          <select
            value={featureId}
            disabled={busy || !features.length}
            onChange={(event) => setFeatureId(event.target.value)}
            required
          >
            <option value="">Choisir une feature…</option>
            {features.map((feature) => (
              <option key={feature.id} value={feature.id}>
                {feature.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ticket facultatif pour la PR #{pr.id}
          <select
            value={ticketId}
            disabled={busy}
            onChange={(event) => setTicketId(event.target.value)}
          >
            <option value="">Sans ticket</option>
            {tickets.map((ticket) => (
              <option key={ticket.id} value={ticket.id}>
                #{ticket.id} · {ticket.title}
              </option>
            ))}
            {ticketId && !tickets.some((ticket) => String(ticket.id) === ticketId) && (
              <option value={ticketId}>
                #{ticketId} · actualiser le ticket pour conserver ce choix
              </option>
            )}
          </select>
        </label>
        <div className="devops-actions">
          <button disabled={busy || !featureId} type="submit">
            {replaces ? 'Remplacer ce lien PR' : 'Lier cette PR'}
          </button>
          {replaces && (
            <button type="button" disabled={busy} onClick={cancel}>
              Annuler la modification
            </button>
          )}
        </div>
      </form>
    </article>
  );
}

export function devOpsPrStatus(status: string) {
  return (
    (
      { active: 'En cours', completed: 'Terminée', abandoned: 'Abandonnée' } as Record<
        string,
        string
      >
    )[status] ?? status
  );
}
function devOpsMergeStatus(status: string) {
  return (
    (
      {
        conflicts: 'Conflits détectés',
        succeeded: 'Aucun conflit détecté',
        queued: 'Calcul en attente',
        notSet: 'Non calculé',
        failure: 'Échec du calcul',
        rejected: 'Calcul rejeté',
      } as Record<string, string>
    )[status] ?? status
  );
}
export function devOpsDate(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Non renseignée';
  return new Date(value).toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
function reviewVote(vote: number) {
  return (
    (
      {
        10: 'Approuvé',
        5: 'Approuvé avec réserves',
        0: 'Sans vote',
        [-5]: 'En attente de l’auteur',
        [-10]: 'Refusé',
      } as Record<number, string>
    )[vote] ?? `Vote inconnu (${vote})`
  );
}
export function TicketCard({
  ticket,
  links,
  features,
  busy,
  dispatch,
  onOpenFeature,
  expanded = false,
}: {
  ticket: DevOpsTicket;
  links: DevOpsLink[];
  features: DevOpsUIProps['features'];
  busy: boolean;
  dispatch: DevOpsUIProps['dispatch'];
  onOpenFeature: DevOpsUIProps['onOpenFeature'];
  expanded?: boolean;
}) {
  return (
    <article className="devops-card" aria-label={`Ticket ${ticket.id}`}>
      <h3>
        <a href={ticket.url} target="_blank" rel="noreferrer">
          #{ticket.id} · {ticket.title}
        </a>
      </h3>
      <span className="devops-tag">{ticket.state}</span>
      {expanded && (
        <>
          <dl className="devops-metadata">
            <div>
              <dt>Type</dt>
              <dd>{ticket.workItemType || 'Non renseigné'}</dd>
            </div>
            <div>
              <dt>Assigné à</dt>
              <dd>{ticket.assignedTo || 'Non renseigné'}</dd>
            </div>
            <div>
              <dt>Modifié</dt>
              <dd>{devOpsDate(ticket.changedDate)}</dd>
            </div>
            {ticket.createdDate && (
              <div>
                <dt>Créé</dt>
                <dd>{devOpsDate(ticket.createdDate)}</dd>
              </div>
            )}
            {ticket.iterationPath && (
              <div>
                <dt>Itération</dt>
                <dd>{ticket.iterationPath}</dd>
              </div>
            )}
            {ticket.areaPath && (
              <div>
                <dt>Zone</dt>
                <dd>{ticket.areaPath}</dd>
              </div>
            )}
          </dl>
          {ticket.tags?.length ? (
            <div className="devops-tags" aria-label="Tags">
              {ticket.tags.map((tag, i) => (
                <span className="devops-tag" key={i}>
                  {tag}
                </span>
              ))}
            </div>
          ) : (
            <p className="devops-muted">Aucun tag renseigné.</p>
          )}
        </>
      )}
      <details>
        <summary>Description et critères d’acceptation</summary>
        <h4>Description</h4>
        <pre className="devops-text">
          {devOpsPlainText(ticket.description) || 'Aucune description.'}
        </pre>
        <h4>Critères d’acceptation</h4>
        <pre className="devops-text">
          {devOpsPlainText(ticket.acceptanceCriteria) || 'Non renseignés.'}
        </pre>
      </details>
      <details>
        <summary
          onClick={() => {
            if (!ticket.commentsLoaded && !busy)
              dispatch({ type: 'devopsLoadTicket', ticketId: ticket.id });
          }}
        >
          Commentaires ({ticket.commentsLoaded ? ticket.comments.length : 'charger'})
        </summary>
        {!ticket.commentsLoaded && (
          <button
            disabled={busy}
            onClick={() => dispatch({ type: 'devopsLoadTicket', ticketId: ticket.id })}
          >
            Charger les commentaires
          </button>
        )}
        {ticket.comments.map((c) => (
          <blockquote key={c.id}>
            <strong>{c.author}</strong>
            <pre className="devops-text">{devOpsPlainText(c.text)}</pre>
          </blockquote>
        ))}
        {ticket.commentsLoaded && !ticket.comments.length && <p>Aucun commentaire.</p>}
        {ticket.commentsTruncated && (
          <p>200 commentaires affichés. Consulte le ticket pour la suite.</p>
        )}
      </details>
      <div className="devops-actions">
        {links.map((l) => (
          <button key={l.featureId} onClick={() => onOpenFeature(l.featureId)}>
            Ouvrir la feature {features.find((f) => f.id === l.featureId)?.title ?? l.featureId}
          </button>
        ))}
        <button
          disabled={busy}
          onClick={() => dispatch({ type: 'devopsPrepareTicket', ticketId: ticket.id })}
        >
          Préparer le développement
        </button>
        <select
          aria-label={`Lier le ticket ${ticket.id} à une feature`}
          value=""
          disabled={busy || !features.length}
          onChange={(e) => {
            if (e.target.value)
              dispatch({
                type: 'devopsLinkFeature',
                ticketId: ticket.id,
                featureId: e.target.value,
              });
          }}
        >
          <option value="">Lier à une feature…</option>
          {features.map((f) => (
            <option key={f.id} value={f.id}>
              {f.title}
            </option>
          ))}
        </select>
      </div>
    </article>
  );
}

export function DevOpsUI(props: DevOpsUIProps) {
  const draftKey = `${props.draftScope ?? props.state?.snapshot?.remoteUrl ?? 'workspace'}:${deliveryScope(props.state)}${props.state?.deliverySession ? ':' + props.state.deliverySession.featureId : ''}`;
  return <DevOpsContent key={draftKey} {...props} draftKey={draftKey} />;
}
function DevOpsContent({
  state,
  agents = [],
  features,
  dispatch,
  onOpenFeature,
  mode,
  visible = true,
  draftKey,
}: DevOpsUIProps & { draftKey: string }) {
  const inspected = useRef(false);
  useEffect(() => {
    if (
      isHosted &&
      visible &&
      mode !== 'dashboard' &&
      state &&
      !state.snapshot &&
      !state.busy &&
      !inspected.current
    ) {
      inspected.current = true;
      dispatch({ type: 'deliveryInspect' });
    }
  }, [visible, mode, state, dispatch]);
  const [initialDraft] = useState<DeliveryDraft>(() => {
    const saved = savedDeliveryDraft(draftKey);
    if (saved) return saved;
    const suggested =
      state?.deliverySession?.featureId ?? suggestedDeliveryFeature(features, state);
    const feature = features.find((item) => item.id === suggested);
    return {
      selected: [],
      intent: '',
      commitTitle: '',
      prTitle: '',
      description: '',
      target: state?.prSettings?.target ?? 'main',
      isDraft: state?.prSettings?.isDraft ?? true,
      reviewers: state?.prSettings?.reviewers ?? [],
      ticketId: '',
      featureId: suggested,
      remote: state?.config?.remote ?? 'origin',
      ...(feature && state && !state.deliverySession
        ? prepareSessionPullRequest(feature, state)
        : {}),
      ...(state?.deliverySession ? { ticketId: deliveryTicket(suggested, state) } : {}),
    };
  });
  const [config, setConfig] = useState<DevOpsConfig>({
      organization: '',
      project: '',
      repository: '',
      remote: 'origin',
    }),
    [selected, setSelected] = useState<string[]>(initialDraft.selected),
    [intent, setIntent] = useState(initialDraft.intent),
    [title, setTitle] = useState(initialDraft.commitTitle),
    [prTitle, setPrTitle] = useState(initialDraft.prTitle),
    [chat, setChat] = useState(''),
    [target, setTarget] = useState(initialDraft.target),
    [description, setDescription] = useState(initialDraft.description),
    [ticketId, setTicketId] = useState(initialDraft.ticketId),
    [featureId, setFeatureId] = useState(initialDraft.featureId),
    [remote, setRemote] = useState(initialDraft.remote),
    [isDraft, setIsDraft] = useState(initialDraft.isDraft ?? true),
    [reviewers, setReviewers] = useState(initialDraft.reviewers ?? []);
  useEffect(() => {
    if (state?.config) {
      setConfig(state.config);
    }
  }, [
    state?.config?.organization,
    state?.config?.project,
    state?.config?.repository,
    state?.config?.remote,
  ]);
  useEffect(() => {
    if (!state?.snapshot) return;
    setSelected((current) =>
      current.filter((p) => state?.snapshot?.files.some((f) => f.path === p && !f.blocked)),
    );
  }, [state?.snapshot]);
  useEffect(() => {
    if (state?.preview?.kind === 'commit') setTitle(state.preview.title);
  }, [state?.preview]);
  useEffect(() => {
    saveDeliveryDraft(draftKey, {
      isDraft,
      reviewers,
      selected,
      intent,
      commitTitle: title,
      prTitle,
      description,
      target,
      ticketId,
      featureId,
      remote,
    });
  }, [
    draftKey,
    isDraft,
    reviewers,
    selected,
    intent,
    title,
    prTitle,
    description,
    target,
    ticketId,
    featureId,
    remote,
  ]);
  if (!visible) return null;
  if (!state)
    return (
      <div className="devops-panel">
        <h1>{mode === 'dashboard' ? 'Azure DevOps' : 'Livraison'}</h1>
        <p>Initialisation…</p>
      </div>
    );
  const send = (message: DevOpsClientMessage) => dispatch(message),
    busy = state.busy,
    scopeKey = state.config
      ? `${state.config.organization}/${state.config.project}/${state.config.repository}`.toLowerCase()
      : '';
  const previewNeedsRefresh =
    !!state.preview &&
    (state.preview.kind === 'commit'
      ? title !== state.preview.title ||
        [...selected].sort().join('\0') !== [...state.preview.paths].sort().join('\0')
      : state.preview.kind === 'push'
        ? remote !== state.preview.remote
        : isDraft !== (state.preview.isDraft ?? true) ||
          JSON.stringify(reviewers) !== JSON.stringify(state.preview.reviewers ?? []) ||
          prTitle !== state.preview.title ||
          description !== state.preview.description ||
          target !== state.preview.target ||
          (ticketId ? Number(ticketId) : undefined) !== state.preview.ticketId ||
          (featureId || undefined) !== state.preview.featureId);
  const chosenFeature = features.find((feature) => feature.id === featureId);
  const chooseFeature = (id: string) => {
    setFeatureId(id);
    setTicketId(deliveryTicket(id, state));
    const feature = features.find((item) => item.id === id);
    const previous = chosenFeature ? prepareSessionPullRequest(chosenFeature, state) : undefined;
    const unchanged =
      (!prTitle.trim() && !description.trim()) ||
      (previous && prTitle === previous.prTitle && description === previous.description);
    if (feature && unchanged) {
      const generated = prepareSessionPullRequest(feature, state);
      setPrTitle(generated.prTitle);
      setDescription(generated.description);
    }
  };
  const relatedTickets = state.links
    .filter((link) => link.projectKey === scopeKey && link.featureId === featureId && link.ticketId)
    .map((link) => link.ticketId!);
  const previousDraftFeature = features.find(
    (item) => item.id !== featureId && description.includes(`(${item.id})`),
  );
  const branchMismatch = Boolean(
    (state.deliverySession?.branch ?? chosenFeature?.branch) &&
      state.snapshot?.branch &&
      (state.deliverySession?.branch ?? chosenFeature?.branch) !== state.snapshot.branch,
  );
  const prBlocker = busy
    ? 'Une opération est en cours. Attends sa fin avant de préparer la PR.'
    : !state.config || !state.authenticated
      ? 'Configure le dépôt et connecte Azure DevOps dans la section Configuration et connexion.'
      : !state.snapshot
        ? 'Actualise les fichiers du dépôt avant de préparer la PR.'
        : branchMismatch
          ? 'La branche courante ne correspond pas à la session choisie. Vérifie la branche dans ton outil Git puis actualise.'
          : state.deliverySession && state.snapshot.files.length
            ? 'Termine le commit des fichiers de cette session avant de préparer la PR.'
            : !target.trim()
              ? 'Renseigne la branche cible de la PR.'
              : target.trim() === state.snapshot.branch
                ? 'Les branches source et cible doivent être différentes.'
                : !prTitle.trim()
                  ? 'Renseigne le titre de la PR ou fais-le rédiger par l’agent.'
                  : undefined;
  const inputConfig = (key: keyof DevOpsConfig, label: string) => (
    <label>
      {label}
      <input
        value={config[key]}
        onChange={(e) => setConfig({ ...config, [key]: e.target.value })}
        required
        maxLength={200}
      />
    </label>
  );
  const commitPreview = () =>
    send({
      type: 'deliveryPreviewCommit',
      paths: selected,
      intent,
    });
  const deliveryPreview = state.preview && (
    <section className="devops-card delivery-preview">
      <h2>
        Aperçu à confirmer ·{' '}
        {state.preview.kind === 'commit'
          ? 'Commit local'
          : state.preview.kind === 'push'
            ? 'Publication de branche'
            : state.preview.isDraft === false
              ? 'PR prête à relire'
              : 'PR brouillon'}
      </h2>
      <strong>{state.preview.title}</strong>
      <p>
        {state.preview.branch}
        {state.preview.target ? ` → ${state.preview.target}` : ''} ·{' '}
        {state.preview.head.slice(0, 12)}
      </p>
      {state.preview.remote && (
        <p>
          Destination : {state.preview.remote} · {state.snapshot?.remoteUrl}
        </p>
      )}
      {state.preview.description && <pre className="devops-text">{state.preview.description}</pre>}
      {state.preview.kind === 'pr' && (
        <details open>
          <summary>
            Diff de la PR · point commun avec {state.preview.target} → {state.preview.branch}
          </summary>
          {state.preview.targetHead && (
            <p>Commit cible relu : {state.preview.targetHead.slice(0, 12)}</p>
          )}
          <pre className="delivery-diff">
            {state.preview.diff ?? 'Comparaison à vérifier dans Azure DevOps.'}
          </pre>
          {state.preview.diffTruncated && (
            <p>
              Diff tronqué à 100 000 caractères. Relisez la comparaison complète avant publication.
            </p>
          )}
          {!!state.snapshot?.files.length && (
            <p>
              Les {state.snapshot.files.length} fichiers encore modifiés dans le dossier de travail
              ne sont pas inclus dans cette PR tant qu’ils ne sont pas commités et publiés.
            </p>
          )}
        </details>
      )}
      {state.preview.paths.length > 0 && (
        <ul>
          {state.preview.paths.map((p) => (
            <li key={p}>
              <code>{p}</code>
            </li>
          ))}
        </ul>
      )}
      <p>
        Un changement de fichiers, d’index, de branche ou de destination invalide cet aperçu. Une
        confirmation {hostName} sera demandée.
      </p>
      {state.preview.kind === 'commit' && (
        <p>
          Valide avec le bouton « Valider le commit » près du titre. Hooks et signature Git non
          exécutés dans ce mode. Utilise le terminal si ton projet les impose.
        </p>
      )}
      {state.preview.kind !== 'commit' && (
        <button
          disabled={busy || previewNeedsRefresh}
          onClick={() =>
            send({
              type: 'deliveryExecute',
              kind: state.preview!.kind,
              fingerprint: state.preview!.fingerprint,
            })
          }
        >
          {state.preview.kind === 'push' ? 'Confirmer le push' : 'Confirmer la création de PR'}
        </button>
      )}
      {previewNeedsRefresh && state.preview.kind !== 'commit' && (
        <p>Actualise l’aperçu pour prendre en compte les champs ou la sélection modifiés.</p>
      )}
    </section>
  );
  return (
    <div
      className={`devops-panel ${mode === 'delivery' ? 'delivery-workspace' : ''} ${state.deliverySession ? 'delivery-with-session' : ''}`}
    >
      <header>
        <div>
          <h1>
            {mode === 'dashboard'
              ? 'Azure DevOps'
              : state.deliverySession
                ? `Préparer la PR · ${state.deliverySession.title}`
                : 'Agent de livraison'}
          </h1>
          <p>
            {mode === 'dashboard'
              ? 'Tes tickets, tes PR et leurs liens avec les features.'
              : 'Prépare le code à livrer, fais rédiger la PR par ton agent, puis relis et publie.'}
          </p>
        </div>
        <button
          disabled={busy}
          onClick={() => send({ type: mode === 'dashboard' ? 'devopsRefresh' : 'deliveryInspect' })}
        >
          Actualiser
        </button>
      </header>
      {state.error && (
        <div className="devops-error" role="alert">
          {state.error}
          <p>
            Le brouillon est conservé. Corrige la cause indiquée, puis prépare à nouveau l’aperçu de
            cette étape.
          </p>
        </div>
      )}
      {state.notices.map((n, i) => (
        <p className="devops-notice" key={i}>
          {n}
        </p>
      ))}
      <details className="devops-card" open={!state.config}>
        <summary>Configuration et connexion {state.account ? `· ${state.account}` : ''}</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send({ type: 'devopsConfigure', config });
          }}
        >
          <div className="devops-fields">
            {inputConfig('organization', 'Organisation')}
            {inputConfig('project', 'Projet')}
            {inputConfig('repository', 'Dépôt')}
            {inputConfig('remote', 'Remote Git')}
          </div>
          <p>
            Exemple : https://dev.azure.com/<strong>organisation</strong>/<strong>projet</strong>
            /_git/<strong>dépôt</strong>. Ces champs sont configurables ici.
          </p>
          <div className="devops-actions">
            <button disabled={busy} type="submit">
              Enregistrer la configuration
            </button>
            <button
              disabled={busy || !state.config}
              type="button"
              onClick={() => send({ type: 'devopsAuthenticate' })}
            >
              {state.authenticated ? 'Remplacer le jeton' : 'Connecter Azure DevOps'}
            </button>
            {state.authenticated && (
              <button
                type="button"
                disabled={busy}
                onClick={() => send({ type: 'devopsDisconnect' })}
              >
                Déconnecter
              </button>
            )}
          </div>
          <p>
            {isDesktop
              ? 'Le jeton est saisi dans une fenêtre KerAI dédiée et chiffré avec le coffre du système.'
              : 'Le jeton est saisi dans une fenêtre sécurisée VS Code et conservé dans SecretStorage.'}
            Lecture : Work Items et Code ; Build et Test Management pour le kit DevOps ; Identity en
            lecture pour rechercher les relecteurs. Écriture Code uniquement pour créer des PR. Les
            identifiants Git du push restent ceux de ton environnement.
          </p>
        </form>
      </details>
      {mode === 'dashboard' ? (
        <>
          <section className="devops-card">
            <h2>À faire</h2>
            <ul>
              {!state.config && <li>Renseigner l’organisation, le projet et le dépôt.</li>}
              {state.config && !state.authenticated && <li>Connecter ton compte Azure DevOps.</li>}
              {state.config && state.authenticated && !state.refreshedAt && (
                <li>Actualiser pour charger tes tickets et tes PR.</li>
              )}
              {state.tickets
                .filter((t) => !['Closed', 'Done', 'Removed'].includes(t.state))
                .slice(0, 8)
                .map((t) => (
                  <li key={t.id}>
                    <a href={t.url} target="_blank" rel="noreferrer">
                      #{t.id} — {t.title}
                    </a>
                    <span>
                      {' '}
                      ·{' '}
                      {state.links.some((l) => l.ticketId === t.id && l.projectKey === scopeKey)
                        ? 'Feature liée'
                        : 'Feature à créer ou lier'}
                    </span>
                  </li>
                ))}
              {state.pullRequests
                .filter((p) => p.status === 'active')
                .slice(0, 8)
                .map((p) => (
                  <li key={'pr' + p.id}>
                    <a href={p.url} target="_blank" rel="noreferrer">
                      PR #{p.id} — {p.title}
                    </a>{' '}
                    · {p.isDraft ? 'Brouillon' : 'En attente de revue'}
                  </li>
                ))}
              {state.refreshedAt &&
                state.tickets.length === 0 &&
                state.pullRequests.length === 0 && (
                  <li>Aucun ticket assigné ni PR créée pour ce compte dans ce périmètre.</li>
                )}
            </ul>
          </section>
          <div className="devops-columns">
            <section>
              <h2>Mes tickets assignés ({state.tickets.length})</h2>
              {state.tickets.map((ticket) => (
                <TicketCard
                  key={scopeKey + ':' + ticket.id}
                  ticket={ticket}
                  links={state.links.filter(
                    (l) => l.ticketId === ticket.id && l.projectKey === scopeKey,
                  )}
                  features={features}
                  busy={busy}
                  dispatch={send}
                  onOpenFeature={onOpenFeature}
                />
              ))}
            </section>
            <section>
              <h2>Mes PR créées ({state.pullRequests.length})</h2>
              {state.pullRequests.map((pr) => (
                <PullRequestCard
                  key={scopeKey + ':' + pr.id}
                  pr={pr}
                  links={state.links.filter(
                    (l) => l.projectKey === scopeKey && l.pullRequestIds.includes(pr.id),
                  )}
                  tickets={state.tickets}
                  features={features}
                  busy={busy}
                  dispatch={send}
                  onOpenFeature={onOpenFeature}
                />
              ))}
            </section>
          </div>
          {state.truncated && (
            <p>
              Vue limitée à 200 tickets et 200 PR. Consulte Azure DevOps pour la liste complète.
            </p>
          )}
          {state.refreshedAt && (
            <p>Actualisé le {new Date(state.refreshedAt).toLocaleString('fr-FR')}.</p>
          )}
        </>
      ) : (
        <>
          <section className="devops-card delivery-session-context">
            {state.deliverySession && (
              <SessionDeliveryJourney
                feature={
                  features.find((feature) => feature.id === state.deliverySession!.featureId) ?? {
                    id: state.deliverySession.featureId,
                    title: state.deliverySession.title,
                    branch: state.deliverySession.branch,
                  }
                }
                state={state}
                active="delivery"
                disabled={busy}
                onOpenSession={() => onOpenFeature(state.deliverySession!.featureId)}
                onInspectChanges={() => {
                  const target = document.getElementById('delivery-commit');
                  if (target instanceof HTMLDetailsElement) target.open = true;
                  target?.scrollIntoView({ block: 'start' });
                }}
              />
            )}
            <span className="delivery-eyebrow">Du code à la revue</span>
            <h2>Ta livraison, une étape à la fois</h2>
            {state.deliverySession && (
              <details className="delivery-workspace-location">
                <summary>Espace de travail de la session</summary>
                <p>
                  <code>{state.deliverySession.path}</code>
                </p>
                <button disabled={busy} onClick={() => send({ type: 'deliverySelectSession' })}>
                  Livrer le dossier du projet
                </button>
              </details>
            )}
            {state.existingPr && (
              <p role="status">
                Une PR existe pour {state.existingPr.sourceBranch.replace('refs/heads/', '')} →{' '}
                {state.existingPr.targetBranch.replace('refs/heads/', '')} :{' '}
                <a href={state.existingPr.url} target="_blank" rel="noreferrer">
                  Ouvrir la PR #{state.existingPr.id} · {state.existingPr.title}
                </a>
              </p>
            )}
            <DeliveryStages state={state} />
            <dl className="devops-metadata">
              <div>
                <dt>Dépôt configuré</dt>
                <dd>
                  {state.config
                    ? `${state.config.organization} / ${state.config.project} / ${state.config.repository}`
                    : 'Aucun dépôt Azure DevOps configuré'}
                </dd>
              </div>
              <div>
                <dt>Branche à livrer</dt>
                <dd>
                  {state.snapshot
                    ? `${state.snapshot.branch} · ${state.snapshot.head.slice(0, 12)}`
                    : 'Actualiser pour inspecter le dépôt'}
                </dd>
              </div>
            </dl>
          </section>
          {!state.deliverySession && (
            <section className="devops-card">
              <h2>Conversation</h2>
              <div className="delivery-conversation" aria-live="polite">
                {!state.history.length && (
                  <p>
                    Je t’accompagne pour livrer tes changements. Commence par sélectionner les
                    fichiers du commit ; tes autres fichiers indexés seront conservés.
                  </p>
                )}
                {state.history.map((entry) => (
                  <article className={entry.role} key={entry.id}>
                    <strong>{entry.role === 'user' ? 'Toi' : 'Livraison'}</strong>
                    <p>{entry.text}</p>
                  </article>
                ))}
              </div>
              <form
                className="devops-actions"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (chat.trim()) {
                    send({ type: 'deliveryChat', text: chat });
                    setChat('');
                  }
                }}
              >
                <input
                  aria-label="Message à l’agent de livraison"
                  placeholder="Aide-moi à préparer mon commit…"
                  value={chat}
                  maxLength={4000}
                  onChange={(e) => setChat(e.target.value)}
                />
                <button disabled={busy || !chat.trim()}>Envoyer</button>
              </form>
              <p>
                Profil éditable : <code>fs-delivery</code> dans le catalogue Agents. Les échanges
                restent locaux et n’autorisent aucune action Git.
              </p>
            </section>
          )}
          <details
            id="delivery-commit"
            className="devops-card delivery-step"
            open={
              !state.deliverySession ||
              !!state.snapshot?.files.length ||
              state.deliveryResults?.commit?.status === 'error' ||
              state.deliveryProgress?.kind === 'commit'
            }
          >
            <summary>1. Préparer le commit</summary>
            <p>
              Branche courante : <strong>{state.snapshot?.branch ?? 'à inspecter'}</strong> ·{' '}
              {state.snapshot?.head.slice(0, 12)}
            </p>
            <p>
              Chaque fichier sélectionné sera inclus entièrement : changements indexés et non
              indexés. Les autres fichiers déjà indexés resteront intacts.
            </p>
            <div className="delivery-files">
              <SelectionActions
                label="Fichiers à livrer"
                ids={(state.snapshot?.files ?? [])
                  .filter((file) => !file.blocked)
                  .map((file) => file.path)}
                selected={selected}
                onChange={setSelected}
                disabled={!!busy}
              />
              {state.snapshot?.files.map((file) => (
                <label key={file.path}>
                  <input
                    type="checkbox"
                    disabled={busy || !!file.blocked}
                    checked={selected.includes(file.path)}
                    onChange={(e) => {
                      setSelected(
                        e.target.checked
                          ? [...selected, file.path]
                          : selected.filter((p) => p !== file.path),
                      );
                    }}
                  />
                  <code>{file.path}</code>
                  <span className="devops-tag">
                    {file.untracked
                      ? 'nouveau'
                      : `${file.staged !== ' ' ? 'indexé ' + file.staged : ''} ${file.unstaged !== ' ' ? 'travail ' + file.unstaged : ''}`}
                  </span>
                  {file.blocked && <span>{file.blocked}</span>}
                </label>
              ))}
              {state.snapshot?.files.length === 0 && <p>Aucun fichier modifié.</p>}
            </div>
            <details>
              <summary>Diff des fichiers suivis (HEAD → travail)</summary>
              <pre className="delivery-diff">
                {state.snapshot?.diff ||
                  'Aucun diff suivi. Les fichiers nouveaux sont listés au-dessus.'}
              </pre>
              {state.snapshot?.diffTruncated && (
                <p>Diff tronqué à 100 000 caractères. Inspecte le diff complet dans Git.</p>
              )}
            </details>
            {(
              [
                ['Indexé', state.snapshot?.stagedDiff],
                ['Non indexé', state.snapshot?.unstagedDiff],
                ['Nouveaux fichiers', state.snapshot?.untrackedDiff],
              ] as const
            ).map(([name, content]) => (
              <details key={name}>
                <summary>{name}</summary>
                <pre className="delivery-diff">{content || 'Aucun changement.'}</pre>
              </details>
            ))}
            <label>
              Intention du changement
              <input
                value={intent}
                onChange={(e) => {
                  setIntent(e.target.value);
                }}
                placeholder="ajouter le tableau de bord Azure DevOps"
                maxLength={1000}
              />
            </label>
            <label>
              Titre du commit (modifiable)
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Saisis un titre ou utilise Générer le titre du commit"
                maxLength={200}
              />
            </label>
            <div className="devops-actions">
              <button disabled={busy || !selected.length} onClick={commitPreview}>
                Générer le titre du commit
              </button>
              <button
                className="delivery-primary"
                disabled={busy || !selected.length || !title.trim() || !state.snapshot}
                onClick={() =>
                  send({
                    type: 'deliveryCommit',
                    paths: selected,
                    title: title.trim(),
                    fingerprint: state.snapshot!.fingerprint,
                  })
                }
              >
                Valider le commit
              </button>
            </div>
            {(!selected.length || !title.trim()) && (
              <p className="delivery-hint">
                {!selected.length
                  ? 'Sélectionne les fichiers à inclure dans le commit.'
                  : 'Saisis un titre ou génère-le à partir de ton intention.'}
              </p>
            )}
            <DevOpsActionError state={state} actions={['deliveryPreviewCommit']} />
            {state.deliveryResults?.commit?.status !== 'error' && (
              <DevOpsActionError state={state} actions={['deliveryCommit']} />
            )}
            <p>
              {selected.length} fichier(s) sélectionné(s). Le titre peut être modifié ou saisi
              directement. La validation crée un commit local après confirmation {hostName} ; le
              push reste séparé. La génération du titre est locale, sans consommation de crédits.
            </p>
            {state.preview?.kind === 'commit' && deliveryPreview}
          </details>
          <DeliveryFeedback state={state} kind="commit" />
          <div className="devops-columns">
            <section id="delivery-push" className="devops-card delivery-step">
              <h2>2. Publier la branche</h2>
              <p className="delivery-hint">
                Envoie le commit <code>{state.snapshot?.head.slice(0, 12) ?? 'à inspecter'}</code>{' '}
                de <strong>{state.snapshot?.branch ?? 'ta branche'}</strong> vers le dépôt distant.
              </p>
              <label>
                Remote Git
                <input value={remote} onChange={(e) => setRemote(e.target.value)} maxLength={100} />
              </label>
              <p>{state.snapshot?.remoteUrl ?? 'Vérifie la destination dans l’aperçu.'}</p>
              {!!state.snapshot?.files.length && (
                <p className="delivery-warning">
                  {state.snapshot.files.length} fichier(s) ne sont pas commités et ne seront pas
                  envoyés par le push.
                  {state.deliveryResults?.commit?.status === 'error'
                    ? ' Corrige d’abord l’erreur du commit ci-dessus pour publier ces changements.'
                    : ''}
                </p>
              )}
              <button
                className="delivery-primary"
                disabled={busy || !remote}
                onClick={() => send({ type: 'deliveryPreviewPush', remote })}
              >
                Préparer le push
              </button>
              <DevOpsActionError state={state} actions={['deliveryPreviewPush']} />
              <DeliveryFeedback state={state} kind="push" />
              {state.preview?.kind === 'push' && deliveryPreview}
            </section>
            <details
              id="delivery-pr"
              className="devops-card delivery-step"
              open={
                !state.deliverySession ||
                (!state.existingPr && !state.snapshot?.files.length) ||
                !!state.prGeneration ||
                !!state.prGenerating ||
                state.preview?.kind === 'pr' ||
                !!prTitle
              }
            >
              <summary>3. Créer une PR Azure DevOps</summary>
              <p>
                {state.config
                  ? `${state.config.organization} / ${state.config.project} / ${state.config.repository}`
                  : 'Configure Azure DevOps dans son menu dédié.'}
              </p>
              <label>
                Session associée
                <select
                  value={featureId}
                  disabled={busy || !!state.deliverySession}
                  onChange={(e) => chooseFeature(e.target.value)}
                >
                  <option value="">Aucune</option>
                  {features.map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.title}
                    </option>
                  ))}
                </select>
              </label>
              <div className="devops-actions">
                {!state.deliverySession && (
                  <button
                    disabled={busy || !chosenFeature}
                    onClick={() => {
                      if (!chosenFeature) return;
                      const generated = prepareSessionPullRequest(chosenFeature, state);
                      setPrTitle(generated.prTitle);
                      setDescription(generated.description);
                      setTicketId(generated.ticketId);
                    }}
                  >
                    Préremplir depuis cette session
                  </button>
                )}
                {chosenFeature && (
                  <button onClick={() => onOpenFeature(chosenFeature.id)}>Relire la session</button>
                )}
              </div>
              {previousDraftFeature && chosenFeature && (
                <p className="delivery-scope-warning" role="status">
                  Le texte conservé référence encore la session {previousDraftFeature.title}.
                  Relisez vos modifications ou préremplissez depuis la session {chosenFeature.title}
                  .
                </p>
              )}
              {branchMismatch && (
                <p className="delivery-scope-warning" role="status">
                  Cette session indique la branche {chosenFeature?.branch}. La PR portera sur la
                  branche courante {state.snapshot?.branch}. Vérifiez le dépôt et le diff avant de
                  continuer.
                </p>
              )}
              {relatedTickets.length > 1 && (
                <p>Plusieurs tickets sont liés à cette session. Choisissez celui de cette PR.</p>
              )}
              <label>
                Branche cible
                <input maxLength={200} value={target} onChange={(e) => setTarget(e.target.value)} />
              </label>
              <PullRequestPreparation
                state={state}
                agents={agents}
                featureId={featureId}
                target={target}
                title={prTitle}
                description={description}
                apply={(nextTitle, nextDescription) => {
                  setPrTitle(nextTitle);
                  setDescription(nextDescription);
                }}
                dispatch={send}
                reviewers={reviewers}
                setReviewers={setReviewers}
                isDraft={isDraft}
                setIsDraft={setIsDraft}
              >
                <label>
                  Titre de la PR
                  <input
                    value={prTitle}
                    onChange={(e) => setPrTitle(e.target.value)}
                    maxLength={200}
                  />
                </label>
                <label>
                  Description
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={20000}
                  />
                </label>
              </PullRequestPreparation>
              <label>
                Ticket associé
                <select value={ticketId} onChange={(e) => setTicketId(e.target.value)}>
                  <option value="">Aucun</option>
                  {ticketId && !state.tickets.some((ticket) => String(ticket.id) === ticketId) && (
                    <option value={ticketId}>#{ticketId} · lié à la session</option>
                  )}
                  {state.tickets.map((t) => (
                    <option value={t.id} key={t.id}>
                      #{t.id} · {t.title}
                    </option>
                  ))}
                </select>
              </label>

              <details>
                <summary>Relire le brouillon avant publication</summary>
                <strong>{prTitle || 'Titre à renseigner'}</strong>
                <p>
                  {state.snapshot?.branch ?? 'Branche à inspecter'} → {target} ·{' '}
                  {ticketId ? `Ticket #${ticketId}` : 'Sans ticket'}
                </p>
                <pre className="devops-text delivery-draft-preview">
                  {description || 'Description à préparer'}
                </pre>
              </details>
              <button
                className="delivery-primary"
                disabled={!!prBlocker}
                aria-describedby="pr-create-blocker"
                onClick={() =>
                  send({
                    type: 'deliveryPreviewPr',
                    isDraft,
                    reviewers,
                    title: prTitle,
                    description,
                    target,
                    ...(ticketId ? { ticketId: Number(ticketId) } : {}),
                    ...(featureId ? { featureId } : {}),
                  })
                }
              >
                {isDraft ? 'Préparer la PR brouillon' : 'Préparer la PR prête à relire'}
              </button>
              {prBlocker && <p id="pr-create-blocker">{prBlocker}</p>}
              <DevOpsActionError state={state} actions={['deliveryPreviewPr']} />
              <DeliveryFeedback state={state} kind="pr" />
              {state.preview?.kind === 'pr' && deliveryPreview}
            </details>
          </div>
          {state.deliverySession && (
            <PrAdministration state={state} agents={agents} dispatch={send} />
          )}
        </>
      )}
      {busy && !state.prGenerating && <p role="status">Opération en cours…</p>}
    </div>
  );
}

export function DevOpsFeatureLinks({
  state,
  featureId,
  onOpenDashboard,
}: {
  state?: DevOpsState;
  featureId: string;
  onOpenDashboard?: () => void;
}) {
  const links = state?.links.filter((l) => l.featureId === featureId) ?? [];
  if (!links.length) return null;
  return (
    <div className="devops-feature-links" aria-label="Liens Azure DevOps">
      {links.map((link, i) => (
        <span key={i}>
          {link.ticketId && link.ticketUrl && (
            <a href={link.ticketUrl} target="_blank" rel="noreferrer">
              Ticket #{link.ticketId}
            </a>
          )}
          {link.pullRequestIds.map((id) => {
            const pr = state?.pullRequests.find(
              (p) =>
                p.id === id &&
                state?.config &&
                `${state.config.organization}/${state.config.project}/${state.config.repository}`.toLowerCase() ===
                  link.projectKey,
            );
            return pr || link.pullRequestUrls?.[id] ? (
              <a
                key={id}
                href={pr?.url ?? link.pullRequestUrls?.[id]}
                target="_blank"
                rel="noreferrer"
              >
                PR #{id}
                {pr ? ` · ${pr.status}` : ''}
              </a>
            ) : (
              <span key={id}>
                PR #{id} ({link.projectKey})
              </span>
            );
          })}
        </span>
      ))}
      {onOpenDashboard && <button onClick={onOpenDashboard}>Voir Azure DevOps</button>}
    </div>
  );
}
