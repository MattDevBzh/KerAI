import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Folder,
  FolderOpen,
  GitPullRequest,
  Inbox,
  LayoutGrid,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  SquarePen,
  Users,
  X,
} from 'lucide-react';
import type { ClientMessage, Feature, StudioState } from '../src/shared/types';
import type { DevOpsState } from '../src/shared/devops';
import { tabTarget } from './DesktopNavigation';
import { navigationGroup, navigationGroups, navigationScreens, type View } from './Navigation';
import { searchText } from './Ergonomics';
import { featureStatus } from './SessionPrimitives';
import { SessionResults } from './SessionResults';
import { StudioDialog } from './StudioDialog';

const atelier: View[] = ['workflows', 'agents', 'skills', 'kits', 'canvases', 'memory'];
const title = (view: View) =>
  view === 'workflows' ? 'Équipes' : navigationScreens.find((s) => s.id === view)!.label;
const section = (view: View) => (atelier.includes(view) ? 'Atelier' : navigationGroup(view)?.label);
type Navigate = (id: View) => boolean;
type OpenSession = (feature: Feature, stepId?: string, attemptId?: string) => boolean;

export function FilSections({ view, navigate }: { view: View; navigate: Navigate }) {
  const group = navigationGroup(view);
  const items = atelier.includes(view)
    ? atelier
    : group && ['delivery', 'diagnostic', 'applications'].includes(group.id)
      ? group.views
      : undefined;
  if (!items) return null;
  return (
    <nav className="fil-sections" aria-label={section(view)}>
      {items.map((id) => (
        <button
          key={id}
          {...tabTarget({ view: id })}
          onClick={() => navigate(id)}
          aria-current={id === view ? 'page' : undefined}
        >
          {title(id)}
        </button>
      ))}
    </nav>
  );
}

export function FilSidebar({
  state,
  view,
  selected,
  collapsed,
  collapse,
  navigate,
  openSession,
  newSession,
  newChat,
  tools,
  project,
  busy,
  dispatch,
  count,
  validations,
  unread,
}: {
  state: StudioState;
  view: View;
  selected?: Feature;
  collapsed: boolean;
  collapse: () => void;
  navigate: Navigate;
  openSession: OpenSession;
  newSession: () => void;
  newChat: () => void;
  tools: (search: boolean) => void;
  project: (id: string) => void;
  busy: boolean;
  dispatch: (m: ClientMessage) => void;
  count: number;
  validations: number;
  unread?: number;
}) {
  const recent = useMemo(
    () =>
      state.features
        .filter((f) => !f.archived)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 12),
    [state.features],
  );
  const catalog = state.projectCatalog;
  const projects = catalog?.projects.filter((p) => !p.hidden || p.id === catalog.activeProjectId);
  const [all, setAll] = useState(false);
  const label = collapsed ? 'Agrandir le menu' : 'Réduire le menu';
  const account = state.runtime.account || 'Copilot';
  const status =
    state.runtime.state === 'ready'
      ? 'Connecté'
      : state.runtime.state === 'checking'
        ? 'Vérification…'
        : state.runtime.state === 'unavailable'
          ? 'Indisponible'
          : 'À vérifier';
  return (
    <>
      <button
        className="icon-button navigation-collapse"
        title={label}
        aria-label={label}
        aria-expanded={!collapsed}
        aria-controls="navigation-panel"
        onClick={collapse}
      >
        {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
      </button>
      <nav id="navigation-panel" className="fil-rail" aria-label="Navigation principale">
        <div className="fil-shortcuts">
          <button title="Nouveau chat" aria-label="Nouveau chat" onClick={newChat}>
            <MessageCircle />
            <span>Nouveau chat</span>
          </button>
          <button title="Nouvelle session" aria-label="Nouvelle session" onClick={newSession}>
            <SquarePen />
            <span>Nouvelle session</span>
          </button>
          <button
            title="Rechercher"
            aria-label="Rechercher"
            aria-keyshortcuts="Control+k Meta+k"
            onClick={() => tools(true)}
          >
            <Search />
            <span>Rechercher</span>
            <kbd>{navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <button
            title="Sessions"
            aria-label="Sessions"
            aria-current={view === 'sessions' && !selected ? 'page' : undefined}
            {...tabTarget({ view: 'sessions' })}
            onClick={() => navigate('sessions')}
          >
            <Inbox />
            <span>Sessions</span>
            {count > 0 && <small>{count}</small>}
          </button>
          <button
            title="DevOps"
            aria-label="DevOps"
            aria-current={navigationGroup(view)?.id === 'delivery' ? 'page' : undefined}
            {...tabTarget({ view: 'devops' })}
            onClick={() => navigate('devops')}
          >
            <GitPullRequest />
            <span>DevOps</span>
            {!!unread && <small>{unread}</small>}
          </button>
          <button
            title="Atelier"
            aria-label="Atelier"
            aria-current={atelier.includes(view) ? 'page' : undefined}
            {...tabTarget({ view: 'workflows' })}
            onClick={() => navigate('workflows')}
          >
            <Users />
            <span>Atelier</span>
          </button>
          <button title="Tous les outils" aria-label="Tous les outils" onClick={() => tools(false)}>
            <LayoutGrid />
            <span>Tous les outils</span>
            {validations > 0 && <small title="Validations en attente">{validations}</small>}
          </button>
        </div>
        {!collapsed && (
          <div className="fil-library">
            <h2>Projets</h2>
            {projects?.length ? (
              (all
                ? projects
                : [...projects]
                    .sort(
                      (a, b) =>
                        Number(b.id === catalog?.activeProjectId) -
                        Number(a.id === catalog?.activeProjectId),
                    )
                    .slice(0, 4)
              ).map((p) => (
                <button
                  key={p.id}
                  title={p.path}
                  disabled={busy}
                  className={p.id === catalog?.activeProjectId ? 'fil-active-project' : ''}
                  onClick={() => project(p.id)}
                >
                  {p.id === catalog?.activeProjectId ? <FolderOpen /> : <Folder />}
                  <span>{p.name}</span>
                </button>
              ))
            ) : (
              <button title={state.workspace.path} onClick={() => navigate('settings')}>
                <FolderOpen />
                <span>{state.workspace.name || 'Configurer un projet'}</span>
              </button>
            )}
            {projects && projects.length > 4 && (
              <button className="fil-more" onClick={() => setAll(!all)}>
                {all ? 'Réduire' : 'Tous les projets (' + projects.length + ')'}
              </button>
            )}
            {recent.length > 0 && <h2>Récentes</h2>}
            {recent.map((f) => (
              <button
                key={f.id}
                title={f.title + ' · ' + featureStatus[f.status].label}
                aria-current={selected?.id === f.id ? 'page' : undefined}
                {...tabTarget({ view: f.reviewTarget ? 'reviews' : 'sessions', featureId: f.id })}
                onClick={() => openSession(f)}
              >
                <i
                  className={'fil-status ' + f.status}
                  aria-label={featureStatus[f.status].label}
                  role="img"
                />
                {f.workChat && <MessageCircle size={14} aria-label="Chat de travail" />}
                <span>{f.title}</span>
              </button>
            ))}
          </div>
        )}
        <div className="fil-account">
          <button
            aria-label="Vérifier Copilot"
            title={account + ' · ' + status + ' · Vérifier Copilot'}
            onClick={() => dispatch({ type: 'checkRuntime' })}
          >
            <i className={'connection-dot ' + state.runtime.state} />
            <span>{account}</span>
            <RefreshCw />
          </button>
        </div>
      </nav>
    </>
  );
}

export function FilTools({
  state,
  links,
  navigate,
  openSession,
  close,
  search,
  dispatch,
  validations,
}: {
  state: StudioState;
  links: DevOpsState['links'];
  navigate: Navigate;
  openSession: OpenSession;
  close: () => void;
  search: boolean;
  dispatch: (m: ClientMessage) => void;
  validations: number;
}) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const term = searchText(query);
  const matches = navigationScreens.filter((s) =>
    searchText(
      [s.label, title(s.id), section(s.id), navigationGroup(s.id)?.label].join(' '),
    ).includes(term),
  );
  const go = (id: View) => {
    if (navigate(id)) close();
  };
  return (
    <StudioDialog
      className="fil-tools"
      title={search ? 'Rechercher' : 'Tous les outils'}
      onClose={close}
    >
      <label className="search-field">
        <Search size={16} />
        <input
          ref={input}
          type="search"
          aria-label="Rechercher un écran ou une session"
          placeholder="Outil, session, ticket, résultat…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && matches.length === 1 && !event.nativeEvent.isComposing)
              go(matches[0].id);
          }}
        />
        {query && (
          <button
            className="icon-button"
            aria-label="Effacer"
            onClick={() => {
              setQuery('');
              input.current?.focus();
            }}
          >
            <X size={15} />
          </button>
        )}
      </label>
      {term.length >= 2 && (
        <SessionResults
          features={state.features}
          query={query}
          links={links}
          open={(...args) => {
            if (openSession(...args)) close();
          }}
        />
      )}
      <nav aria-label="Outils">
        {navigationGroups.map((g) => {
          const screens = matches.filter((s) => g.views.includes(s.id));
          if (!screens.length) return null;
          return (
            <section key={g.id}>
              <h3>{g.id === 'library' ? 'Atelier' : g.label}</h3>
              {screens.map((s) => (
                <button key={s.id} {...tabTarget({ view: s.id })} onClick={() => go(s.id)}>
                  <s.icon size={16} />
                  {title(s.id)}
                  {s.id === 'validation' && validations > 0 && <small>{validations}</small>}
                </button>
              ))}
            </section>
          );
        })}
      </nav>
      {!matches.length && (
        <p className="muted" role="status">
          Aucun outil trouvé.
        </p>
      )}
      <div className="fil-tools-end">
        {matches.some((s) => s.id === 'settings') && (
          <button {...tabTarget({ view: 'settings' })} onClick={() => go('settings')}>
            Réglages
          </button>
        )}
        {(!term || searchText('Migrer les profils du projet').includes(term)) && (
          <button
            onClick={() => {
              close();
              dispatch({ type: 'migrateUserKit' });
            }}
          >
            <Boxes size={15} />
            Migrer les profils du projet
          </button>
        )}
      </div>
    </StudioDialog>
  );
}
