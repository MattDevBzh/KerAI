import { deliveryScope } from '../src/shared/deliveryDraft';
import type { DevOpsState } from '../src/shared/devops';
import type { DeliveryFeature } from '../src/shared/deliveryDraft';

/** One scope follows the work from its source ticket to the delivered branch. */
export function SessionDeliveryJourney({
  feature,
  currentTicket,
  state,
  active,
  onOpenSession,
  onInspectChanges,
  onPrepareDelivery,
  disabled = false,
}: {
  feature: DeliveryFeature;
  currentTicket?: { id: number; url: string };
  state: DevOpsState;
  active: 'ticket' | 'session' | 'delivery';
  onOpenSession: () => void;
  onInspectChanges?: () => void;
  onPrepareDelivery?: () => void;
  disabled?: boolean;
}) {
  const links = state.links.filter(
    (link) => link.featureId === feature.id && link.projectKey === deliveryScope(state),
  );
  const ticket = currentTicket
    ? { ticketId: currentTicket.id, url: currentTicket.url }
    : (feature.ticketSource ??
      (links.filter((link) => link.ticketId).length === 1
        ? links.find((link) => link.ticketId)
        : undefined));
  const ticketId = ticket && 'ticketId' in ticket ? ticket.ticketId : undefined;
  const ticketUrl = ticket && ('url' in ticket ? ticket.url : ticket.ticketUrl);
  const pr = state.deliverySession?.featureId === feature.id ? state.existingPr : undefined;
  const linkedPr = links
    .filter((link) => !currentTicket || link.ticketId === currentTicket.id)
    .flatMap((link) =>
      link.pullRequestIds.map((id) => ({ id, url: link.pullRequestUrls?.[id] })),
    )[0];
  const prId = pr?.id ?? linkedPr?.id;
  const prUrl =
    pr?.url ?? linkedPr?.url ?? state.pullRequests.find((item) => item.id === prId)?.url;
  const action =
    active === 'delivery'
      ? 'Relire les changements, puis préparer la PR.'
      : feature.status === 'completed'
        ? (feature.projects?.length ?? 0) > 1
          ? 'Choisir le projet à livrer dans le bilan de la session.'
          : 'Examiner les changements et préparer la PR.'
        : feature.status === 'awaiting_final_validation'
          ? 'Valider le résultat de la session avant la livraison.'
          : 'Terminer et valider le travail de la session.';
  return (
    <section className="session-delivery-journey" aria-label="Du ticket à la PR">
      <div className="journey-scope">
        <strong>
          {(active === 'delivery' && state.config
            ? `${state.config.project} / ${state.config.repository}`
            : feature.projects?.map((project) => project.name).join(' + ')) ||
            state.config?.project ||
            'Projet de la session'}
        </strong>
        <span>
          {(active === 'delivery' ? state.deliverySession?.branch : feature.branch) ||
            'Branche de la session'}
        </span>
      </div>
      <ol>
        <li aria-current={active === 'ticket' ? 'step' : undefined}>
          {ticketId ? (
            ticketUrl ? (
              <a href={ticketUrl} target="_blank" rel="noreferrer">
                Ticket #{ticketId}
              </a>
            ) : (
              <span>Ticket #{ticketId}</span>
            )
          ) : (
            <span>
              {links.some((l) => l.ticketId) ? 'Plusieurs tickets associés' : 'Besoin direct'}
            </span>
          )}
        </li>
        <li aria-current={active === 'session' ? 'step' : undefined}>
          <button
            type="button"
            className="text-button"
            disabled={disabled || active === 'session'}
            onClick={onOpenSession}
          >
            Session
          </button>
        </li>
        <li aria-current={active === 'delivery' ? 'step' : undefined}>
          {onInspectChanges ? (
            <button
              type="button"
              className="text-button"
              disabled={disabled}
              onClick={onInspectChanges}
            >
              Changements
            </button>
          ) : (
            <span>Changements</span>
          )}
        </li>
        <li>
          {prId && prUrl ? (
            <a href={prUrl} target="_blank" rel="noreferrer">
              PR #{prId}
            </a>
          ) : onPrepareDelivery ? (
            <button
              type="button"
              className="text-button"
              disabled={disabled}
              onClick={onPrepareDelivery}
            >
              {(feature.projects?.length ?? 0) > 1
                ? 'Choisir le projet à livrer'
                : 'Préparer la PR'}
            </button>
          ) : (
            <span>PR à préparer</span>
          )}
        </li>
      </ol>
      <p>
        <strong>Prochaine action :</strong> {action}
      </p>
    </section>
  );
}
