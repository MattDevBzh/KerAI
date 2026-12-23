import { tabTarget } from './DesktopNavigation';
import { useEffect, useRef, useState } from 'react';
import { Bell, Check, Clock3, Inbox, RefreshCw, Settings2 } from 'lucide-react';
import { deliveryScope } from '../src/shared/deliveryDraft';
import type { DevOpsInboxItem } from '../src/shared/devopsOperations';
import { DevOpsHeading } from './DevOpsHeading';
import { devOpsDate } from './DevOpsUI';
import {
  OperationsAccess,
  OperationsNotices,
  PrReadinessPanel,
  type OperationsUIProps,
} from './DevOpsOperationsUI';

export function DevOpsInboxUI({
  state,
  dispatch,
  onConfigure,
  onBuild,
  onOpenFeature,
}: OperationsUIProps) {
  const key = deliveryScope(state),
    ready = !!state.config && state.authenticated && state.config.provider !== 'github',
    inbox = state.operations?.inbox;
  const [filter, setFilter] = useState<'unread' | 'all' | 'snoozed'>('unread'),
    [auto, setAuto] = useState(true),
    [selected, setSelected] = useState<number>();
  const latest = useRef({ state, ready, auto });
  latest.current = { state, ready, auto };
  const attempted = useRef(false),
    lastPoll = useRef(0);
  useEffect(() => {
    attempted.current = false;
    setSelected(undefined);
    setFilter('unread');
    lastPoll.current = 0;
  }, [key]);
  useEffect(() => {
    if (ready && !state.busy && !inbox && !attempted.current) {
      attempted.current = true;
      lastPoll.current = Date.now();
      dispatch({ type: 'devopsOperationsInbox' });
    }
  }, [key, ready, state.busy, inbox]);
  useEffect(() => {
    const poll = () => {
      const { state, ready, auto } = latest.current;
      if (
        ready &&
        auto &&
        !state.busy &&
        document.visibilityState === 'visible' &&
        Date.now() - lastPoll.current >= 60000
      ) {
        lastPoll.current = Date.now();
        dispatch({ type: 'devopsOperationsInbox' });
      }
    };
    const timer = setInterval(poll, 60000);
    window.addEventListener('focus', poll);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', poll);
    };
  }, [key]);
  const snoozed = (i: DevOpsInboxItem) =>
    !!i.snoozedUntil && Date.parse(i.snoozedUntil) > Date.now();
  const items = inbox?.items ?? [],
    unread = items.filter((i) => !i.read && !snoozed(i));
  const visible = items.filter((i) =>
    filter === 'snoozed' ? snoozed(i) : filter === 'all' || (!i.read && !snoozed(i)),
  );
  const receipt = (item: DevOpsInboxItem, action: 'read' | 'unread' | 'snooze' | 'unsnooze') =>
    dispatch({ type: 'devopsOperationsReceipt', id: item.id, revision: item.revision, action });
  const refresh = () => {
    lastPoll.current = Date.now();
    dispatch({ type: 'devopsOperationsInbox' });
  };
  return (
    <div className="devops-panel devops-operations">
      <DevOpsHeading
        kind="inbox"
        title="À ton attention"
        subtitle="Les revues, réponses et échecs qui concernent ton travail."
        state={state}
      >
        <button onClick={onConfigure}>
          <Settings2 size={16} />
          Configuration
        </button>
        <button disabled={!ready || state.busy} onClick={refresh}>
          <RefreshCw size={16} />
          Actualiser
        </button>
      </DevOpsHeading>
      {!ready ? (
        <OperationsAccess state={state} onConfigure={onConfigure} />
      ) : (
        <>
          <div className="operations-inbox-summary">
            <div>
              <Bell size={25} />
              <strong>{unread.length}</strong>
              <span>élément(s) non lu(s)</span>
            </div>
            <p>
              Lecture du {devOpsDate(inbox?.fetchedAt)}
              <br />
              Le suivi porte sur le dépôt sélectionné.
            </p>
            <label>
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
              Actualiser chaque minute quand cet écran est visible
            </label>
          </div>
          {state.error && (
            <p role="alert" className="operations-error">
              {state.error}
            </p>
          )}
          <div className="operations-tabs" aria-label="Filtrer les notifications">
            {(
              [
                ['unread', 'Non lus'],
                ['all', 'Tous'],
                ['snoozed', 'Reportés'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
          <section className="operations-inbox-list" aria-label="Notifications DevOps">
            {visible.map((item) => {
              const links = item.prId
                ? state.links.filter(
                    (l) => l.projectKey === key && l.pullRequestIds.includes(item.prId!),
                  )
                : [];
              return (
                <article
                  className={`operations-inbox-item ${item.read ? 'read' : 'unread'}`}
                  key={item.id}
                >
                  <span className={`operations-inbox-icon ${item.kind}`}>
                    <Inbox size={20} />
                  </span>
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                    {snoozed(item) && (
                      <small>Reporté jusqu’au {devOpsDate(item.snoozedUntil)}</small>
                    )}
                    <div className="devops-actions">
                      <a href={item.url} target="_blank" rel="noreferrer">
                        Consulter dans Azure
                      </a>
                      {item.buildId && (
                        <button disabled={state.busy} onClick={() => onBuild(item.buildId!)}>
                          Examiner le build
                        </button>
                      )}
                      {item.prId && (
                        <button
                          disabled={state.busy}
                          onClick={() => {
                            setSelected(item.prId);
                            dispatch({ type: 'devopsOperationsReadiness', prId: item.prId! });
                          }}
                        >
                          Voir les blocages
                        </button>
                      )}
                      {[...new Set(links.map((l) => l.featureId))].map((id) => (
                        <button
                          key={id}
                          {...tabTarget({ view: 'sessions', featureId: id })}
                          onClick={() => onOpenFeature(id)}
                        >
                          Reprendre la session
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="operations-inbox-actions">
                    <button
                      disabled={state.busy}
                      onClick={() => receipt(item, item.read ? 'unread' : 'read')}
                    >
                      <Check size={14} />
                      {item.read ? 'Marquer non lu' : 'Marquer lu'}
                    </button>
                    <button
                      disabled={state.busy}
                      onClick={() => receipt(item, snoozed(item) ? 'unsnooze' : 'snooze')}
                    >
                      <Clock3 size={14} />
                      {snoozed(item) ? 'Réafficher' : 'Reporter 1 h'}
                    </button>
                  </div>
                </article>
              );
            })}
            {!visible.length && (
              <div className="devops-card operations-empty">
                <Check size={36} />
                <h2>
                  {state.busy
                    ? 'Lecture de tes demandes…'
                    : filter === 'unread'
                      ? 'Aucun élément non lu dans les données reçues'
                      : 'Aucun élément dans cette vue'}
                </h2>
                <p>
                  {inbox
                    ? 'Les limites de collecte sont indiquées ci-dessous.'
                    : 'Actualise pour consulter les événements du dépôt.'}
                </p>
              </div>
            )}
          </section>
          <OperationsNotices items={inbox?.notices} />
          {selected && <PrReadinessPanel id={selected} state={state} dispatch={dispatch} />}
        </>
      )}
    </div>
  );
}
