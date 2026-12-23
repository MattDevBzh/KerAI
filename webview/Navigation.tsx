import { tabTarget } from './DesktopNavigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  BarChart3,
  Bell,
  ChartNoAxesCombined,
  BookOpen,
  AppWindow,
  Monitor,
  Bot,
  BrainCircuit,
  FileCheck2,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  LayoutDashboard,
  LayoutTemplate,
  MessageSquare,
  Package,
  PanelsTopLeft,
  Presentation,
  Settings,
  Tickets,
  ListTree,
  Trophy,
  Workflow,
  Inbox,
  Rocket,
  Zap,
  Activity,
  FileSearch,
  Database,
  Sparkles,
} from 'lucide-react';
import { searchText } from './Ergonomics';

export const navigationScreens = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'notifications', label: 'Notifications et tâches', icon: Bell },
  { id: 'sessions', label: 'Sessions', icon: PanelsTopLeft },
  { id: 'reviews', label: 'Relecture', icon: GitPullRequest },
  { id: 'stats', label: 'Stats', icon: ChartNoAxesCombined },
  { id: 'discussion', label: 'Discussion', icon: MessageSquare },
  { id: 'presentation', label: 'Présentation', icon: Presentation },
  { id: 'validation', label: 'Validation', icon: FileCheck2 },
  { id: 'applications', label: 'Applications', icon: AppWindow },
  { id: 'workstation', label: 'Poste de dev', icon: Monitor },
  { id: 'workflows', label: 'Mes équipes', icon: Workflow },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'skills', label: 'Skills', icon: BookOpen },
  { id: 'kits', label: 'Kits', icon: Package },
  { id: 'canvases', label: 'Canvas', icon: LayoutTemplate },
  { id: 'usage', label: 'Consommation', icon: BarChart3 },
  { id: 'devops', label: 'Vue d’ensemble', icon: FolderGit2 },
  { id: 'devops-tickets', label: 'Tickets', icon: Tickets },
  { id: 'devops-backlog', label: 'Backlog', icon: ListTree },
  { id: 'devops-prs', label: 'PR', icon: GitPullRequest },
  { id: 'devops-pipelines', label: 'Pipelines', icon: Workflow },
  { id: 'devops-production', label: 'Production', icon: Rocket },
  { id: 'devops-inbox', label: 'À ton attention', icon: Inbox },
  { id: 'delivery', label: 'Livraison', icon: GitBranch },
  { id: 'diagnostic-explorer', label: 'Explorer les logs', icon: FileSearch },
  { id: 'diagnostic-sources', label: 'Sources de logs', icon: Database },
  { id: 'diagnostic-incidents', label: 'Incidents', icon: Activity },
  { id: 'diagnostic-analyses', label: 'Analyses', icon: Sparkles },
  { id: 'automations', label: 'Automatisations', icon: Zap },
  { id: 'memory', label: 'Mémoire', icon: BrainCircuit },
  { id: 'quests', label: 'Quêtes', icon: Trophy },
  { id: 'settings', label: 'Réglages', icon: Settings },
] as const;

export type View = (typeof navigationScreens)[number]['id'];

export const navigationGroups = [
  {
    id: 'work',
    label: 'Travail',
    description: 'Dashboard, sessions, relectures, discussions et présentations',
    icon: PanelsTopLeft,
    views: [
      'dashboard',
      'sessions',
      'notifications',
      'reviews',
      'discussion',
      'presentation',
    ] as readonly View[],
  },
  {
    id: 'decisions',
    label: 'Décisions',
    description: 'Validations, statistiques et consommation',
    icon: FileCheck2,
    views: ['validation', 'stats', 'usage'] as readonly View[],
  },
  {
    id: 'applications',
    label: 'Applications',
    description: 'Applications et automatisations',
    icon: AppWindow,
    views: ['workstation', 'applications', 'automations'] as readonly View[],
  },
  {
    id: 'delivery',
    label: 'DevOps',
    description: 'Tickets, pull requests, contrôles et livraison',
    icon: FolderGit2,
    views: [
      'devops',
      'devops-tickets',
      'devops-backlog',
      'devops-prs',
      'devops-pipelines',
      'devops-production',
      'devops-inbox',
      'delivery',
    ] as readonly View[],
  },
  {
    id: 'diagnostic',
    label: 'Diagnostic',
    description: 'Logs, sources, incidents et analyses',
    icon: Activity,
    views: [
      'diagnostic-explorer',
      'diagnostic-sources',
      'diagnostic-incidents',
      'diagnostic-analyses',
    ] as readonly View[],
  },
  {
    id: 'library',
    label: 'Bibliothèque',
    description: 'Canvas, équipes, agents, skills, kits, mémoire et quêtes',
    icon: BookOpen,
    views: [
      'canvases',
      'workflows',
      'agents',
      'skills',
      'kits',
      'memory',
      'quests',
    ] as readonly View[],
  },
] as const;

export function navigationGroup(view: View) {
  return navigationGroups.find((group) => group.views.includes(view));
}

export function StudioNavigation({
  view,
  query,
  onNavigate,
  sessionCount,
  validationCount,
  trophies,
  devopsUnread,
  header,
  footer,
  sessionResults,
  railFooter,
  collapsed,
  onExpand,
}: {
  header: ReactNode;
  footer: ReactNode;
  sessionResults?: ReactNode;
  railFooter: ReactNode;
  collapsed: boolean;
  onExpand: () => void;
  view: View;
  query: string;
  onNavigate: (view: View) => void;
  sessionCount: number;
  validationCount: number;
  trophies?: number;
  devopsUnread?: number;
}) {
  const [expanded, setExpanded] = useState<string | undefined>(
    () => navigationGroup(view)?.id ?? 'work',
  );
  useEffect(() => setExpanded(navigationGroup(view)?.id ?? 'work'), [view]);

  const renderScreen = (id: View, nested = false) => {
    const screen = navigationScreens.find((item) => item.id === id)!;
    return (
      <button
        key={screen.id}
        className={`nav-item ${nested ? 'nav-child' : ''} ${view === screen.id ? 'active' : ''}`}
        title={screen.label}
        {...tabTarget({ view: screen.id })}
        onClick={() => onNavigate(screen.id)}
        aria-label={screen.label}
        aria-current={view === screen.id ? 'page' : undefined}
      >
        <screen.icon size={nested ? 16 : 18} aria-hidden="true" />
        <span>{screen.label}</span>
        {screen.id === 'quests' && (
          <small className="quest-menu-count" title="Trophées remportés">
            {trophies ?? '—'}
          </small>
        )}
        {screen.id === 'sessions' && sessionCount > 0 && <small>{sessionCount}</small>}
        {screen.id === 'validation' && validationCount > 0 && <small>{validationCount}</small>}
        {screen.id === 'devops-inbox' && !!devopsUnread && <small>{devopsUnread}</small>}
      </button>
    );
  };
  const search = searchText(query);
  const matches = navigationScreens.filter((screen) =>
    searchText(
      `${screen.label} ${navigationGroup(screen.id)?.label ?? ''} ${navigationGroup(screen.id)?.description ?? ''}`,
    ).includes(search),
  );
  const selectedGroup =
    navigationGroups.find((group) => group.id === expanded) ?? navigationGroups[0];
  return (
    <nav className="studio-navigation" aria-label="Navigation principale">
      <div className="navigation-rail">
        <div className="nav-groups">
          {navigationGroups.map((group) => (
            <button
              key={group.id}
              className={`nav-group-toggle navigation-group ${group.views.includes(view) ? 'is-current' : ''}`}
              data-group={group.id}
              title={group.description}
              aria-label={`${group.label}, navigation`}
              aria-expanded={!search && !collapsed && expanded === group.id}
              aria-controls={`nav-group-${group.id}`}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' && !collapsed && expanded === group.id) {
                  event.preventDefault();
                  document
                    .getElementById(`nav-group-${group.id}`)
                    ?.querySelector('button')
                    ?.focus();
                }
              }}
              onClick={() => {
                setExpanded(group.id);
                onExpand();
              }}
            >
              <span className="nav-group-icon">
                <group.icon size={20} aria-hidden="true" />
              </span>
              <span>{group.label}</span>
              {group.id === 'decisions' && validationCount > 0 && (
                <small
                  className="rail-count"
                  aria-label={`${validationCount} validations en attente`}
                >
                  {validationCount}
                </small>
              )}
              {group.id === 'delivery' && !!devopsUnread && (
                <small className="rail-count">{devopsUnread}</small>
              )}
            </button>
          ))}
        </div>
        <div className="navigation-rail-footer">{railFooter}</div>
      </div>
      <div
        className="navigation-panel navigation-group"
        data-group={selectedGroup.id}
        id="navigation-panel"
        hidden={collapsed}
      >
        {header}
        <div className="navigation-pages">
          <h2 className="navigation-panel-heading">{search ? 'Résultats' : selectedGroup.label}</h2>
          {search &&
            (matches.length ? (
              matches.map((screen) => renderScreen(screen.id))
            ) : (
              <p className="muted navigation-empty" role="status">
                Aucun écran. Essayez un autre mot.
              </p>
            ))}
          {search && sessionResults}
          {navigationGroups.map((group) => (
            <div
              className="nav-group-pages"
              key={group.id}
              id={`nav-group-${group.id}`}
              hidden={!!search || expanded !== group.id}
            >
              {!search && group.views.map((id) => renderScreen(id, true))}
            </div>
          ))}
        </div>
        {footer}
      </div>
    </nav>
  );
}
