import { useState, useEffect, useMemo } from 'react';
import {
  ArrowUpRight,
  Bell,
  Bot,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleUserRound,
  GitPullRequest,
  History,
  Inbox,
  ListTodo,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import type {
  CenterCommand,
  CenterEntry,
  CenterPreferences,
  CenterState,
} from '../src/core/notificationCenter';
import { StudioDialog } from './StudioDialog';
import { searchText } from './Ergonomics';

type Send = (command: CenterCommand) => void;
type Source = CenterEntry['source'];
type HistoryTab = 'validated' | 'ignored' | 'done';
const origins = { ticket: 'Tickets', pr: 'Pull requests', kerai: 'KerAI', personal: 'Personnel' };
const icons = { ticket: Ticket, pr: GitPullRequest, kerai: Bot, personal: CircleUserRound };
const kinds = {
  mention: 'Mention',
  review: 'Relecture',
  assigned: 'Affectation',
  session: 'Session terminée',
  decision: 'Décision',
  task: 'Tâche',
};
const historyLabels = { validated: 'Validées', ignored: 'Ignorées', done: 'Tâches terminées' };
const fullDate = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const shortDate = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    ...(new Date(iso).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  });
const dateOf = (item: CenterEntry) => item.resolvedAt ?? item.at;
function Origin({ item }: { item: CenterEntry }) {
  const Icon = icons[item.source];
  return (
    <span className={'center-origin ' + item.source}>
      <Icon size={15} />
      {item.reference || origins[item.source]}
    </span>
  );
}
function Recipient({ item }: { item: CenterEntry }) {
  if (!item.via) return <span className="center-muted">{item.section || item.project || '—'}</span>;
  return (
    <span className="center-recipient">
      {item.via === 'En direct' ? <CircleUserRound size={14} /> : <Users size={14} />}
      {item.via}
    </span>
  );
}
function ItemTitle({ item }: { item: CenterEntry }) {
  return (
    <span className="center-main">
      <strong>{item.taskTitle || item.title}</strong>
      <small>
        {[
          item.source === 'ticket' || item.source === 'pr' ? kinds[item.kind] : '',
          item.source === 'kerai'
            ? item.detail
            : item.source === 'personal'
              ? item.note
              : item.author,
          item.source === 'kerai' || item.source === 'personal' ? '' : item.project,
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
    </span>
  );
}

function Settings({ state, send, close }: { state: CenterState; send: Send; close: () => void }) {
  const [values, set] = useState(state.preferences);
  return (
    <StudioDialog title="Notifications et abonnements" className="center-dialog" onClose={close}>
      <form
        className="center-fields"
        onSubmit={(e) => {
          e.preventDefault();
          send({ action: 'settings', preferences: values });
          close();
        }}
      >
        <label className="center-checkbox">
          <input
            type="checkbox"
            checked={values.desktop}
            onChange={(e) => set({ ...values, desktop: e.target.checked })}
          />
          Afficher les alertes sur le bureau
        </label>
        <label className="center-checkbox">
          <input
            type="checkbox"
            checked={values.azure}
            onChange={(e) => set({ ...values, azure: e.target.checked })}
          />
          Surveiller Azure DevOps pendant que KerAI est ouvert
        </label>
        {values.azure && (
          <>
            <label>
              Destinataires
              <select
                value={values.groups}
                onChange={(e) =>
                  set({ ...values, groups: e.target.value as CenterPreferences['groups'] })
                }
              >
                <option value="all">Moi et tous mes groupes</option>
                <option value="subscriptions">Moi et mes groupes avec un abonnement actif</option>
                <option value="none">Moi uniquement</option>
              </select>
            </label>
            <label>
              Vérifier les nouveautés
              <select
                value={values.interval}
                onChange={(e) =>
                  set({
                    ...values,
                    interval: Number(e.target.value) as CenterPreferences['interval'],
                  })
                }
              >
                {[1, 3, 5, 15].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? 'Toutes les minutes' : 'Toutes les ' + n + ' minutes'}
                  </option>
                ))}
              </select>
            </label>
            <p className="center-hint">
              KerAI recherche les mentions dans les commentaires des tickets modifiés et des PR
              actives, les affectations et les demandes de relecture. Le premier relevé reprend une
              heure de mentions, sans alerte bureau.
            </p>
            <p className="center-hint">
              Les abonnements actifs aident à choisir les groupes à suivre. Les règles de messagerie
              Azure restent inchangées. Ce relevé local ne reproduit pas leurs filtres.
            </p>
            {!state.sources.length && (
              <p className="center-hint">
                {state.syncing
                  ? 'Lecture des projets…'
                  : 'Connecte Azure DevOps dans un projet approuvé, puis actualise les notifications.'}
              </p>
            )}
            {state.sources.map((s, i) => (
              <div className="center-project" key={s.name + i}>
                <strong>{s.name}</strong>
                <small>
                  {s.syncedAt
                    ? 'Dernier relevé le ' + fullDate(s.syncedAt)
                    : 'Aucun relevé disponible'}
                </small>
                {s.notices.map((msg, i) => (
                  <p key={i}>{msg}</p>
                ))}
                <details>
                  <summary>Groupes suivis ({s.groups.length})</summary>
                  <ul>
                    {s.groups.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </details>
                <details>
                  <summary>Abonnements Azure actifs ({s.subscriptions.length})</summary>
                  <ul>
                    {s.subscriptions.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </details>
              </div>
            ))}
          </>
        )}
        <div className="center-actions">
          <button type="button" className="button secondary" onClick={close}>
            Annuler
          </button>
          <button type="submit" className="button primary">
            Enregistrer
          </button>
        </div>
      </form>
    </StudioDialog>
  );
}

function Detail({
  item,
  sections,
  send,
  close,
  openSession,
}: {
  item?: CenterEntry;
  sections: string[];
  send: Send;
  close: () => void;
  openSession: (id: string, step?: string) => void;
}) {
  const [edit, setEdit] = useState(!item);
  const [title, setTitle] = useState(
    (
      item?.taskTitle ||
      (item?.source === 'kerai' ? item.title + ' · ' + item.detail : item?.title) ||
      ''
    ).slice(0, 300),
  );
  const [section, setSection] = useState(item?.section ?? '');
  const [note, setNote] = useState(item?.note ?? '');
  const act = (command: CenterCommand) => {
    send(command);
    close();
  };
  return (
    <StudioDialog
      title={
        edit
          ? item?.status === 'todo'
            ? 'Modifier la tâche'
            : 'Nouvelle tâche'
          : item?.taskTitle || item?.title || ''
      }
      className="center-dialog"
      onClose={close}
    >
      {item && (
        <div className="center-detail">
          <div className="center-metadata">
            <Origin item={item} />
            <span>{kinds[item.kind]}</span>
            {item.via && <Recipient item={item} />}
          </div>
          {(edit || item.taskTitle) && item.source !== 'personal' && <strong>{item.title}</strong>}
          <small>
            {[item.author, item.project, fullDate(item.at)].filter(Boolean).join(' · ')}
          </small>
          {item.detail && <p className="center-excerpt">{item.detail}</p>}
          {item.note && !edit && <p className="center-note">{item.note}</p>}
          {item.resolvedAt && (
            <small>
              {item.status === 'done'
                ? 'Terminée'
                : item.status === 'ignored'
                  ? 'Ignorée'
                  : item.automatic
                    ? 'Classée automatiquement'
                    : 'Validée'}{' '}
              le {fullDate(item.resolvedAt)}
            </small>
          )}
          {item.url && (
            <a href={item.url} title={item.url} target="_blank" rel="noreferrer">
              Ouvrir {item.reference} dans Azure DevOps <ArrowUpRight size={15} />
            </a>
          )}
          {item.featureId && (
            <button
              className="text-button"
              onClick={() => openSession(item.featureId!, item.stepId)}
            >
              Ouvrir la session <ArrowUpRight size={15} />
            </button>
          )}
        </div>
      )}
      {edit ? (
        <form
          className="center-fields"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            const fields = { title: title.trim(), section: section.trim(), note: note.trim() };
            act(
              item ? { action: 'task', id: item.id, ...fields } : { action: 'create', ...fields },
            );
          }}
        >
          <label>
            Intitulé
            <input
              autoFocus
              required
              maxLength={300}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Que veux-tu faire ?"
            />
          </label>
          <label>
            Rubrique
            <input
              value={section}
              list="center-sections"
              maxLength={64}
              onChange={(e) => setSection(e.target.value)}
              placeholder="Choisir ou créer une rubrique"
            />
          </label>
          <datalist id="center-sections">
            {sections.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <label>
            Note
            <textarea
              rows={3}
              maxLength={1600}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contexte ou prochaine étape"
            />
          </label>
          <div className="center-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => (item ? setEdit(false) : close())}
            >
              Annuler
            </button>
            <button type="submit" className="button primary" disabled={!title.trim()}>
              {item?.status === 'todo' ? 'Enregistrer' : 'Ajouter aux tâches'}
            </button>
          </div>
        </form>
      ) : (
        item && (
          <>
            {item.status === 'pending' && (
              <p className="center-hint">
                Valider classe cette notification uniquement dans KerAI.
              </p>
            )}
            <div className="center-actions">
              {item.status === 'pending' && (
                <>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => act({ action: 'ignore', id: item.id })}
                  >
                    <X size={15} />
                    Ignorer
                  </button>
                  <button className="button secondary" onClick={() => setEdit(true)}>
                    <ListTodo size={16} />
                    Créer une tâche
                  </button>
                  <button
                    className="button primary"
                    onClick={() => act({ action: 'validate', id: item.id })}
                  >
                    <Check size={16} />
                    Valider
                  </button>
                </>
              )}
              {item.status === 'todo' ? (
                <>
                  <button className="button secondary" onClick={() => setEdit(true)}>
                    <Pencil size={14} />
                    Modifier
                  </button>
                  <button
                    className="button primary"
                    onClick={() => act({ action: 'complete', id: item.id })}
                  >
                    <Check size={16} />
                    Terminer
                  </button>
                </>
              ) : (
                item.status !== 'pending' && (
                  <button
                    className="button secondary"
                    onClick={() =>
                      act({ action: item.status === 'done' ? 'reopen' : 'restore', id: item.id })
                    }
                  >
                    <RotateCcw size={15} />
                    {item.status === 'done' ? 'Rouvrir la tâche' : 'Remettre à traiter'}
                  </button>
                )
              )}
            </div>
          </>
        )
      )}
    </StudioDialog>
  );
}

export function NotificationCenterUI({
  state,
  target,
  send,
  openSession,
}: {
  state: CenterState;
  target?: { id?: string };
  send: Send;
  openSession: (id: string, step?: string) => void;
}) {
  const [tab, setTab] = useState<'pending' | 'todo' | 'history'>('pending');
  const [history, setHistory] = useState<HistoryTab>('validated');
  const [source, setSource] = useState<Source | 'all'>('all');
  const [query, setQuery] = useState('');
  const [grouping, setGrouping] = useState('origin');
  const [selected, select] = useState<string>();
  const [settings, showSettings] = useState(false);
  const [limit, setLimit] = useState(40);
  const { entries, preferences } = state;
  const item = entries.find((x) => x.id === selected);
  const open = (entry: CenterEntry) => {
    select(entry.id);
    if (!entry.seenAt) send({ action: 'seen', id: entry.id });
  };
  useEffect(() => {
    if (!target) return;
    const entry = entries.find((e) => e.id === target.id);
    setTab(
      entry && entry.status !== 'pending'
        ? entry.status === 'todo'
          ? 'todo'
          : 'history'
        : 'pending',
    );
    if (entry && entry.status !== 'pending' && entry.status !== 'todo') setHistory(entry.status);
    setSource('all');
    setQuery('');
    select(undefined);
    if (entry) open(entry);
  }, [target]);
  const filter = tab === 'history' ? history : tab;
  useEffect(() => setLimit(40), [filter, source, query]);
  const search = searchText(query);
  const filtered = useMemo(
    () =>
      entries
        .filter(
          (e) =>
            e.status === filter &&
            (source === 'all' || e.source === source) &&
            (!search ||
              searchText(
                [
                  e.title,
                  e.reference,
                  e.detail,
                  e.project,
                  e.author,
                  e.taskTitle,
                  e.section,
                  e.note,
                  e.via,
                  kinds[e.kind],
                ].join(' '),
              ).includes(search)),
        )
        .sort((a, b) => dateOf(b).localeCompare(dateOf(a))),
    [entries, filter, source, search],
  );
  const count = (status: CenterEntry['status']) =>
    entries.filter((e) => e.status === status).length;
  const sections = [
    ...new Set(entries.map((e) => e.section).filter((s): s is string => !!s)),
  ].sort();
  const buckets = new Map<string, CenterEntry[]>();
  if (tab === 'todo')
    for (const entry of filtered.slice(0, limit)) {
      const label =
        grouping === 'origin' ? origins[entry.source] : entry.section || 'Sans rubrique';
      if (!buckets.has(label)) buckets.set(label, []);
      buckets.get(label)!.push(entry);
    }
  const last = state.sources
    .map((s) => s.syncedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  const needsAttention = state.sources.some((s) => s.notices.length);
  return (
    <section className="center-page" aria-label="Notifications et tâches">
      <div className="center-header">
        <div>
          <h2>Notifications et tâches</h2>
          <div className="center-sync" role="status">
            {state.syncing
              ? 'Actualisation…'
              : !preferences.azure
                ? 'Suivi Azure en pause'
                : last
                  ? 'Dernier relevé à ' +
                    new Date(last).toLocaleTimeString('fr-FR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : state.sources.length
                    ? 'Relevé Azure indisponible'
                    : 'Sessions KerAI'}
            {needsAttention && (
              <button className="text-button" onClick={() => showSettings(true)}>
                Détails du relevé
              </button>
            )}
          </div>
        </div>
        <div className="center-buttons">
          {preferences.azure && (
            <button
              className="icon-button"
              disabled={state.syncing}
              onClick={() => send({ action: 'sync' })}
              title="Actualiser les notifications"
              aria-label="Actualiser les notifications"
            >
              <RefreshCw className={state.syncing ? 'spin' : ''} size={16} />
            </button>
          )}
          <button className="button secondary" onClick={() => showSettings(true)}>
            <Settings2 size={16} />
            Abonnements
          </button>
          <button className="button primary" onClick={() => select('new')}>
            <Plus size={16} />
            Nouvelle tâche
          </button>
        </div>
      </div>
      {state.error && (
        <p role="alert" className="notice">
          {state.error}
        </p>
      )}
      <nav className="center-tabs" aria-label="Classement">
        <button onClick={() => setTab('pending')} aria-pressed={tab === 'pending'}>
          <Inbox size={17} />À traiter <span>{count('pending')}</span>
        </button>
        <button onClick={() => setTab('todo')} aria-pressed={tab === 'todo'}>
          <ListTodo size={17} />
          Mes tâches <span>{count('todo')}</span>
        </button>
        <button onClick={() => setTab('history')} aria-pressed={tab === 'history'}>
          <History size={17} />
          Historique
        </button>
      </nav>
      {tab === 'history' && (
        <div className="center-subtabs">
          {(Object.keys(historyLabels) as HistoryTab[]).map((h) => (
            <button key={h} aria-pressed={history === h} onClick={() => setHistory(h)}>
              {historyLabels[h]} · {count(h)}
            </button>
          ))}
        </div>
      )}
      <div className="center-toolbar">
        <label className="center-search">
          <Search size={16} />
          <input
            aria-label="Rechercher dans la liste"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Titre, auteur, projet, rubrique…"
          />
        </label>
        <select
          aria-label="Provenance"
          value={source}
          onChange={(e) => setSource(e.target.value as Source | 'all')}
        >
          <option value="all">Toutes les origines</option>
          {(Object.keys(origins) as Source[]).map((s) => (
            <option key={s} value={s}>
              {origins[s]}
            </option>
          ))}
        </select>
        {tab === 'todo' && (
          <select
            aria-label="Regrouper les tâches"
            value={grouping}
            onChange={(e) => setGrouping(e.target.value)}
          >
            <option value="origin">Par origine</option>
            <option value="section">Par rubrique</option>
          </select>
        )}
      </div>
      {!filtered.length ? (
        <div className="center-empty">
          {tab === 'todo' ? (
            <CircleCheck size={30} />
          ) : tab === 'pending' ? (
            <Bell size={30} />
          ) : (
            <History size={30} />
          )}
          {query || source !== 'all' ? (
            <>
              <strong>Aucun résultat</strong>
              <button
                className="text-button"
                onClick={() => {
                  setSource('all');
                  setQuery('');
                }}
              >
                Effacer les filtres
              </button>
            </>
          ) : tab === 'history' ? (
            <strong>Aucun élément dans cet historique</strong>
          ) : tab === 'todo' ? (
            <>
              <strong>Aucune tâche en cours</strong>
              <span>Crée une tâche ou transforme une notification en tâche.</span>
            </>
          ) : (
            <>
              <strong>Rien à traiter</strong>
              <span>
                Les prochaines demandes de KerAI et les mentions Azure DevOps apparaîtront ici.
              </span>
            </>
          )}
        </div>
      ) : tab === 'todo' ? (
        <div className="center-groups">
          {[...buckets.entries()].map(([key, items]) => (
            <section key={key} className="center-group">
              <h3>
                {key}
                <span>{items.length}</span>
              </h3>
              {items.map((e) => (
                <div key={e.id} className={'center-task ' + e.source}>
                  <button
                    className="icon-button"
                    aria-label={'Terminer ' + e.taskTitle}
                    onClick={() => send({ action: 'complete', id: e.id })}
                  >
                    <Circle size={19} />
                    <CircleCheck size={19} />
                  </button>
                  <button className="center-task-body" onClick={() => open(e)}>
                    <ItemTitle item={e} />
                    {e.section && grouping === 'origin' && (
                      <span className="center-section">{e.section}</span>
                    )}
                    <Origin item={e} />
                    <ChevronRight size={15} />
                  </button>
                </div>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <div className="center-table">
          <table>
            <thead>
              <tr>
                <th>Origine</th>
                <th>Objet</th>
                <th>{history === 'done' && tab === 'history' ? 'Rubrique' : 'Destinataire'}</th>
                <th>
                  {tab === 'pending' ? 'Date' : history === 'done' ? 'Terminée le' : 'Classée le'}
                </th>
                <th aria-label="Détail" />
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((e) => (
                <tr key={e.id} onClick={() => open(e)} className={!e.seenAt ? 'is-new' : ''}>
                  <td>
                    <Origin item={e} />
                  </td>
                  <td>
                    <button
                      className="center-link"
                      onClick={(event) => {
                        event.stopPropagation();
                        open(e);
                      }}
                    >
                      <ItemTitle item={e} />
                    </button>
                  </td>
                  <td>
                    {tab === 'history' && history === 'done' ? (
                      e.section || 'Sans rubrique'
                    ) : (
                      <Recipient item={e} />
                    )}
                  </td>
                  <td>
                    <time dateTime={dateOf(e)} title={fullDate(dateOf(e))}>
                      {shortDate(dateOf(e))}
                    </time>
                    {e.automatic && <small>Automatique</small>}
                  </td>
                  <td>
                    <ChevronRight size={15} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {limit < filtered.length && (
        <button className="button secondary" onClick={() => setLimit(limit + 40)}>
          Afficher la suite · {filtered.length - limit} restantes
        </button>
      )}
      {(item || selected === 'new') && (
        <Detail
          key={selected}
          item={item}
          sections={sections}
          openSession={openSession}
          send={(command) => {
            send(command);
            if (command.action === 'create' || command.action === 'task') {
              setTab('todo');
              setSource('all');
              setQuery('');
            }
          }}
          close={() => select(undefined)}
        />
      )}
      {settings && <Settings state={state} send={send} close={() => showSettings(false)} />}
    </section>
  );
}
