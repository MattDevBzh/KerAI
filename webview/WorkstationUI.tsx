import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Code2,
  ExternalLink,
  FileText,
  FolderOpen,
  GitBranch,
  Layers3,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  Star,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { ClientMessage } from '../src/shared/types';
import {
  type DevProject,
  type LocalServiceConfig,
  type WorkstationCommand,
  type WorkstationConfig,
  type WorkstationResult,
  type WorkstationSnapshot,
} from '../src/shared/workstation';
import { isHosted, subscribe } from './bridge';
import { StudioDialog } from './StudioDialog';
import {
  WorkstationProfilesDialog,
  WorkstationProjectDialog,
  WorkstationServiceDialog,
} from './WorkstationForms';
import './workstation.css';
const toolLabels = {
  code: 'VS Code',
  visualStudio: 'Visual Studio',
  gitExtensions: 'Git Extensions',
};
const statusLabels = {
  running: 'En cours',
  stopped: 'Arrêté',
  exited: 'Terminé',
  failed: 'En erreur',
};
export function WorkstationUI({
  dispatch,
  visible,
  onDiagnostic,
}: {
  dispatch: (message: ClientMessage) => void;
  visible: boolean;
  onDiagnostic: (path: string, name: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<WorkstationSnapshot>();
  const [tab, setTab] = useState<'projects' | 'services' | 'docker'>('projects');
  const [search, setSearch] = useState(''),
    [favorites, setFavorites] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [operationLabel, setOperationLabel] = useState('');
  const [project, setProject] = useState<DevProject>();
  const [service, setService] = useState<LocalServiceConfig | 'new'>();
  const [profiles, setProfiles] = useState(false),
    [tools, setTools] = useState<WorkstationConfig['tools']>();
  const [logs, setLogs] = useState<{
    id: string;
    name: string;
    container: boolean;
    context?: string;
    engine?: WorkstationSnapshot['docker']['engine'];
    target?: string;
    text: string;
  }>();
  const ref = useRef(dispatch);
  ref.current = dispatch;
  const pending = useRef(
    new Map<
      string,
      { resolve: (r: WorkstationResult) => void; timer: ReturnType<typeof setTimeout> }
    >(),
  );
  const inFlight = useRef(false);
  const activeRequest = useRef<string | undefined>(undefined);
  useEffect(() => {
    const stop = subscribe((message) => {
      if (message.type !== 'workstationResult') return;
      const p = pending.current.get(message.requestId);
      if (!p) return;
      pending.current.delete(message.requestId);
      clearTimeout(p.timer);
      if (message.snapshot) setSnapshot(message.snapshot);
      p.resolve(message);
    });
    return () => {
      stop();
      activeRequest.current = undefined;
      inFlight.current = false;
      for (const p of pending.current.values()) {
        clearTimeout(p.timer);
        p.resolve({ type: 'workstationResult', requestId: 'closed', error: 'Vue fermée.' });
      }
      pending.current.clear();
    };
  }, []);
  const call = useCallback(
    async (command: WorkstationCommand, quiet = false): Promise<WorkstationResult> => {
      if (!isHosted) {
        const result: WorkstationResult = {
          type: 'workstationResult',
          requestId: 'demo',
          error: 'Ouvre KerAI Desktop ou l’extension pour accéder à ton Poste de dev.',
        };
        setError(result.error!);
        return result;
      }
      if (inFlight.current)
        return {
          type: 'workstationResult',
          requestId: 'busy',
          error: 'Une opération est déjà en cours.',
        };
      inFlight.current = true;
      setBusy(true);
      setOperationLabel(
        quiet
          ? ''
          : command.action === 'snapshot'
            ? 'Actualisation du poste de travail…'
            : 'Opération en cours… les sondes de disponibilité peuvent prendre quelques secondes.',
      );
      if (!quiet) {
        setError('');
        setNotice('');
      }
      const requestId = crypto.randomUUID();
      activeRequest.current = requestId;
      const result = await new Promise<WorkstationResult>((resolve) => {
        const timer = setTimeout(() => {
          pending.current.delete(requestId);
          resolve({
            type: 'workstationResult',
            requestId,
            error: 'L’opération prend trop de temps. Vérifie les services avant de réessayer.',
          });
        }, 600000);
        pending.current.set(requestId, { resolve, timer });
        ref.current({ type: 'workstation', requestId, command });
      });
      if (activeRequest.current !== requestId) return result;
      activeRequest.current = undefined;
      inFlight.current = false;
      setBusy(false);
      if (result.error) setError(result.error);
      else if (result.notice) setNotice(result.notice);
      return result;
    },
    [],
  );
  useEffect(() => {
    if (!visible) return;
    void call({ action: 'snapshot' });
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !inFlight.current)
        void call({ action: 'snapshot' }, true);
    }, 15000);
    return () => clearInterval(timer);
  }, [visible, call]);
  const save = async (config: WorkstationConfig) => !(await call({ action: 'save', config })).error;
  const [opening, setOpening] = useState<{ id: string; message: string; error?: boolean }>();
  const open = async (
    id: string,
    target: Extract<WorkstationCommand, { action: 'open' }>['target'],
  ) => {
    setOpening({
      id,
      message: target === 'gitExtensions' ? 'Lancement de Git Extensions…' : 'Ouverture en cours…',
    });
    const result = await call({ action: 'open', projectId: id, target });
    setOpening({
      id,
      message: result.error || result.notice || 'Ouverture demandée.',
      error: Boolean(result.error),
    });
  };
  const showLogs = async (
    id: string,
    name: string,
    container = false,
    previous?: {
      context?: string;
      engine?: WorkstationSnapshot['docker']['engine'];
      target?: string;
    },
  ) => {
    const selection =
      previous ??
      (container
        ? {
            context: snapshot?.docker.context,
            engine: snapshot?.docker.engine,
            target: snapshot?.docker.target,
          }
        : {});
    const result = await call({ action: 'logs', id, container, ...selection });
    if (result.logs !== undefined)
      setLogs({ id, name, container, ...selection, text: result.logs });
  };
  const sendDiagnostic = async () => {
    if (!logs) return;
    const result = await call({
      action: 'logs',
      id: logs.id,
      container: logs.container,
      context: logs.context,
      engine: logs.engine,
      target: logs.target,
      diagnostic: true,
    });
    if (result.logPath) {
      setLogs(undefined);
      onDiagnostic(result.logPath, logs.name);
    }
  };
  const filtered =
    snapshot?.projects
      .filter(
        (p) =>
          (!favorites || p.settings.favorite) &&
          `${p.name} ${p.path} ${p.settings.tags.join(' ')} ${p.branch || ''}`
            .toLocaleLowerCase()
            .includes(search.toLocaleLowerCase()),
      )
      .sort(
        (a, b) =>
          Number(b.settings.favorite) - Number(a.settings.favorite) || a.name.localeCompare(b.name),
      ) || [];
  const running = snapshot?.services.filter((s) => s.status === 'running').length || 0;
  return (
    <section className="workstation" aria-label="Poste de dev" aria-busy={busy}>
      <header className="ws-heading">
        <div className="ws-emblem">
          <Monitor size={27} />
        </div>
        <div>
          <span className="ws-eyebrow">TON ORDINATEUR · TOUS TES PROJETS</span>
          <h1>Poste de dev</h1>
          <p>Ouvre ton code. Lance ton environnement. Garde la main.</p>
        </div>
        <div className="ws-heading-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void call({ action: 'snapshot' })}
          >
            <RefreshCw size={15} /> Actualiser
          </button>
          <button
            className="button secondary"
            disabled={!snapshot || busy}
            onClick={() => setTools({ ...snapshot!.config.tools })}
          >
            <Wrench size={15} /> Outils
          </button>
        </div>
      </header>
      <div className="ws-metrics">
        <div>
          <FolderOpen />
          <strong>{snapshot?.projects.length ?? '—'}</strong>
          <span>projets locaux</span>
        </div>
        <div>
          <Activity />
          <strong>{running}</strong>
          <span>services lancés par KerAI</span>
        </div>
        <div>
          <Box />
          <strong>
            {snapshot?.docker.containers.filter((c) => c.state === 'running').length ?? '—'}
          </strong>
          <span>conteneurs en cours</span>
        </div>
        <div>
          <Code2 />
          <strong>
            {snapshot?.projects.filter((p) => p.editorState === 'confirmed').length ?? '—'}
          </strong>
          <span>projets ouverts confirmés</span>
        </div>
      </div>
      {error && (
        <p
          className="ws-alert error"
          role={project || service || profiles || tools || logs ? undefined : 'alert'}
        >
          {error}
        </p>
      )}
      {notice && (
        <p className="ws-alert" role="status">
          {notice}
        </p>
      )}
      {busy && operationLabel && (
        <p className="ws-progress" role="status">
          {operationLabel}
        </p>
      )}
      <nav className="ws-tabs" aria-label="Vues du Poste de dev">
        {(
          [
            { id: 'projects', name: 'Mes projets', icon: FolderOpen },
            { id: 'services', name: 'Services & profils', icon: Activity },
            { id: 'docker', name: 'Conteneurs', icon: Box },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => {
              setTab(t.id);
              setSearch('');
            }}
          >
            <t.icon size={16} />
            {t.name}
            <span>
              {t.id === 'projects'
                ? snapshot?.projects.length || 0
                : t.id === 'services'
                  ? snapshot?.services.length || 0
                  : snapshot?.docker.containers.length || 0}
            </span>
          </button>
        ))}
      </nav>
      {tab === 'projects' && (
        <>
          <div className="ws-toolbar">
            <label className="ws-search">
              <Search size={17} />
              <input
                aria-label="Rechercher un projet"
                placeholder="Projet, branche, chemin ou tag…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <button
              className={`button secondary ${favorites ? 'selected' : ''}`}
              aria-pressed={favorites}
              onClick={() => setFavorites(!favorites)}
            >
              <Star size={15} /> Favoris
            </button>
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void call({ action: 'addProjects' })}
            >
              <Plus size={16} /> Ajouter des projets
            </button>
          </div>
          <div className="ws-project-grid">
            {filtered.map((p) => (
              <article className="ws-project" key={p.id}>
                <div className="ws-project-top">
                  <div className="ws-project-icon">
                    <FolderOpen size={22} />
                  </div>
                  <div>
                    <h2>{p.name}</h2>
                    <p title={p.path}>{p.path}</p>
                  </div>
                  <button
                    className={`icon-button ws-favorite ${p.settings.favorite ? 'active' : ''}`}
                    aria-label={`${p.settings.favorite ? 'Retirer des' : 'Ajouter aux'} favoris ${p.name}`}
                    disabled={busy}
                    onClick={() =>
                      void save({
                        ...snapshot!.config,
                        projects: {
                          ...snapshot!.config.projects,
                          [p.id]: { ...p.settings, favorite: !p.settings.favorite },
                        },
                      })
                    }
                  >
                    <Star size={17} />
                  </button>
                </div>
                <div className="ws-project-state">
                  <span
                    className={`ws-badge ${p.editorState === 'confirmed' ? 'green' : ''}`}
                    title={p.editorDetail}
                  >
                    <span />
                    {p.editorState === 'confirmed'
                      ? 'VS Code ouvert'
                      : p.editorState === 'requested'
                        ? 'Ouverture demandée'
                        : 'Éditeur non confirmé'}
                  </span>
                  <button
                    className="icon-button"
                    aria-label={`Configurer ${p.name}`}
                    onClick={() => setProject(p)}
                  >
                    <Settings2 size={16} />
                  </button>
                </div>
                <div className="ws-git">
                  <GitBranch size={15} />
                  <strong>
                    {p.branch || (p.trusted ? 'Git indisponible' : 'Git après approbation')}
                  </strong>
                  {p.changes !== undefined && (
                    <span>
                      {p.changes
                        ? `${p.changes} fichier${p.changes > 1 ? 's' : ''} modifié${p.changes > 1 ? 's' : ''}`
                        : 'À jour localement'}
                    </span>
                  )}
                </div>
                {p.settings.tags.length > 0 && (
                  <div className="ws-tags">
                    {p.settings.tags.map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                )}
                {!p.available ? (
                  <p className="ws-alert error">Dossier introuvable. Vérifie son emplacement.</p>
                ) : !p.trusted ? (
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void call({ action: 'trust', projectId: p.id })}
                  >
                    <ShieldCheck size={16} /> Approuver ce projet
                  </button>
                ) : (
                  <>
                    <div className="ws-primary-actions">
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() => open(p.id, 'editor')}
                      >
                        <Code2 size={16} />
                        {p.settings.editor === 'visualStudio'
                          ? 'Visual Studio'
                          : p.settings.editor === 'code'
                            ? 'VS Code'
                            : 'Ouvrir le code'}
                      </button>
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={() => open(p.id, 'gitExtensions')}
                      >
                        <GitBranch size={16} /> Git Extensions
                      </button>
                    </div>
                    {opening?.id === p.id && (
                      <p
                        className={opening.error ? 'ws-alert error' : 'ws-alert'}
                        aria-live="polite"
                      >
                        {opening.message}
                      </p>
                    )}
                    <div className="ws-project-shortcuts">
                      <button onClick={() => open(p.id, 'terminal')} disabled={busy}>
                        <Terminal size={14} /> Terminal
                      </button>
                      <button onClick={() => open(p.id, 'folder')} disabled={busy}>
                        <FolderOpen size={14} /> Dossier
                      </button>
                      {p.settings.url && (
                        <button onClick={() => open(p.id, 'url')} disabled={busy}>
                          <ExternalLink size={14} /> Application
                        </button>
                      )}
                      {p.settings.swagger && (
                        <button onClick={() => open(p.id, 'swagger')} disabled={busy}>
                          <FileText size={14} /> Swagger
                        </button>
                      )}
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
          {!filtered.length && (
            <div className="ws-empty">
              <FolderOpen size={40} />
              <h2>
                {snapshot?.projects.length
                  ? 'Aucun projet pour ce filtre'
                  : 'Ton poste de travail commence ici'}
              </h2>
              <p>
                Ajoute tes dossiers de code. Ils restent à leur place et rejoignent le catalogue
                global de KerAI.
              </p>
            </div>
          )}
        </>
      )}
      {tab === 'services' && (
        <>
          <div className="ws-section-title">
            <div>
              <h2>Un clic pour retrouver ton environnement</h2>
              <p>
                Les dépendances sont lancées dans l’ordre. Un service partagé reste actif tant qu’un
                autre profil l’utilise.
              </p>
            </div>
            <button
              className="button secondary"
              disabled={busy || !snapshot?.services.length}
              onClick={() => setProfiles(true)}
            >
              <Layers3 size={15} /> Gérer les profils
            </button>
            <button
              className="button primary"
              disabled={busy || !snapshot?.projects.length}
              onClick={() => setService('new')}
            >
              <Plus size={16} /> Nouveau service
            </button>
          </div>
          {!!snapshot?.config.profiles.length && (
            <div className="ws-profiles">
              {snapshot.config.profiles.map((p) => {
                const active = snapshot.services.some(
                  (s) => s.status === 'running' && s.owners.includes('profile:' + p.id),
                );
                return (
                  <article key={p.id}>
                    <Layers3 size={22} />
                    <div>
                      <h3>{p.name}</h3>
                      <span>{p.serviceIds.length} services sélectionnés</span>
                    </div>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void call({
                          action: 'profile',
                          id: p.id,
                          operation: active ? 'stop' : 'start',
                        })
                      }
                    >
                      {active ? <Square size={14} /> : <Play size={14} />}{' '}
                      {active ? 'Arrêter le profil' : 'Lancer le profil'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
          <div className="ws-services">
            {snapshot?.config.services.map((s) => {
              const state = snapshot.services.find((v) => v.id === s.id);
              const active = state?.status === 'running';
              const shared = state?.owners.some((o) => o !== 'service:' + s.id);
              return (
                <article key={s.id} className="ws-service">
                  <div className="ws-service-title">
                    <div
                      className={`ws-service-symbol ${active ? 'green' : state?.status === 'failed' ? 'red' : ''}`}
                    >
                      <Terminal size={21} />
                    </div>
                    <div>
                      <h3>{s.name}</h3>
                      <p>{snapshot.projects.find((p) => p.id === s.projectId)?.name}</p>
                    </div>
                    <span
                      className={`ws-badge ${active ? 'green' : state?.status === 'failed' ? 'red' : ''}`}
                    >
                      <span />
                      {state ? statusLabels[state.status] : 'Inconnu'}
                    </span>
                    <button
                      className="icon-button"
                      aria-label={`Configurer le service ${s.name}`}
                      disabled={busy || active}
                      onClick={() => setService(s)}
                    >
                      <Settings2 size={16} />
                    </button>
                  </div>
                  <code className="ws-command">
                    {s.executable}{' '}
                    {s.args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}
                  </code>
                  <div className="ws-service-meta">
                    {s.port && (
                      <span className={state?.portState === 'open' && !active ? 'ws-warning' : ''}>
                        Port {s.port} ·{' '}
                        {state?.portState === 'open'
                          ? active
                            ? 'ouvert'
                            : 'occupé hors KerAI'
                          : 'libre'}
                      </span>
                    )}
                    {s.healthUrl && (
                      <span className={state?.health === 'healthy' ? 'ws-healthy' : 'ws-warning'}>
                        Sonde · {state?.health === 'healthy' ? 'disponible' : 'sans réponse 2xx'}
                      </span>
                    )}
                    {state?.pid && <span>PID {state.pid}</span>}
                    {!!s.dependencies.length && <span>{s.dependencies.length} dépendance(s)</span>}
                  </div>
                  {shared && (
                    <p className="ws-note">
                      Utilisé par un profil ou un autre service : arrête le lancement concerné pour
                      le libérer.
                    </p>
                  )}
                  <div className="ws-service-actions">
                    <button
                      className="button primary"
                      disabled={busy || (active && shared)}
                      onClick={() =>
                        void call({
                          action: 'service',
                          id: s.id,
                          operation: active ? 'stop' : 'start',
                        })
                      }
                    >
                      {active ? <Square size={14} /> : <Play size={14} />}{' '}
                      {active ? 'Arrêter' : 'Démarrer'}
                    </button>
                    {active && (
                      <button
                        className="button secondary"
                        disabled={busy || shared}
                        onClick={() =>
                          void call({ action: 'service', id: s.id, operation: 'restart' })
                        }
                      >
                        <RefreshCw size={14} /> Relancer
                      </button>
                    )}
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => void showLogs(s.id, s.name)}
                    >
                      <FileText size={15} /> Logs
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {!snapshot?.services.length && (
            <div className="ws-empty">
              <Terminal size={40} />
              <h2>Prépare tes services une fois</h2>
              <p>
                Détecte les scripts depuis les réglages d’un projet, ou ajoute une commande npm,
                .NET ou tout autre exécutable.
              </p>
            </div>
          )}
        </>
      )}
      {tab === 'docker' && (
        <>
          <div className="ws-section-title">
            <div>
              <h2>Conteneurs de la machine</h2>
              <p>
                {snapshot?.docker.engine === 'podman' ? 'Podman' : 'Docker'} · Contexte :{' '}
                <strong>{snapshot?.docker.context || 'non détecté'}</strong> ·{' '}
                {snapshot?.docker.local ? 'moteur local' : 'moteur non pilotable ici'}
              </p>
            </div>
            <span className="ws-note">
              Tous les projets Compose, y compris ceux lancés hors de KerAI.
            </span>
          </div>
          <div className="ws-engine-choice">
            <label>
              Moteur de conteneurs
              <select
                aria-label="Moteur de conteneurs"
                disabled={busy || !snapshot}
                value={snapshot?.config.containerEngine || 'auto'}
                onChange={(e) =>
                  snapshot &&
                  void save({
                    ...snapshot.config,
                    containerEngine: e.target.value as WorkstationConfig['containerEngine'],
                  })
                }
              >
                <option value="auto">Automatique · Podman puis Docker</option>
                <option value="podman">Podman</option>
                <option value="docker">Docker</option>
              </select>
            </label>
            <p className="ws-note">
              Le choix est conservé pour ce poste. Les actions et les logs utilisent le moteur
              affiché, y compris les machines locales de Podman Desktop.
            </p>
          </div>
          {snapshot?.docker.error && (
            <p className="ws-alert" role="status">
              {snapshot.docker.error}
            </p>
          )}
          <div className="ws-containers">
            {snapshot?.docker.containers.map((c) => (
              <article key={c.id}>
                <Box size={25} />
                <div className="ws-container-info">
                  <h3>{c.name}</h3>
                  <p title={c.image}>{c.image}</p>
                  <div className="ws-tags">
                    <span>{c.composeProject || 'Sans projet Compose'}</span>
                    {c.composeService && <span>{c.composeService}</span>}
                  </div>
                  <code>{c.ports || 'Aucun port publié'}</code>
                </div>
                <div className="ws-container-state">
                  <span className={`ws-badge ${c.state === 'running' ? 'green' : ''}`}>
                    <span />
                    {c.state === 'running' ? 'En cours' : c.state}
                  </span>
                  <small>{c.status}</small>
                </div>
                <div className="ws-container-actions">
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void showLogs(c.id, c.name, true)}
                  >
                    <FileText size={14} /> Logs
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      void call({
                        action: 'container',
                        id: c.id,
                        context: snapshot.docker.context,
                        engine: snapshot.docker.engine,
                        target: snapshot.docker.target,
                        operation: c.state === 'running' ? 'stop' : 'start',
                      })
                    }
                  >
                    {c.state === 'running' ? <Square size={14} /> : <Play size={14} />}{' '}
                    {c.state === 'running' ? 'Arrêter' : 'Démarrer'}
                  </button>
                  {c.state === 'running' && (
                    <button
                      className="icon-button"
                      aria-label={`Redémarrer ${c.name}`}
                      disabled={busy}
                      onClick={() =>
                        void call({
                          action: 'container',
                          id: c.id,
                          context: snapshot.docker.context,
                          engine: snapshot.docker.engine,
                          target: snapshot.docker.target,
                          operation: 'restart',
                        })
                      }
                    >
                      <RefreshCw size={16} />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          {!snapshot?.docker.containers.length && (
            <div className="ws-empty">
              <Box size={40} />
              <h2>
                {snapshot?.docker.available
                  ? 'Aucun conteneur local'
                  : 'Moteur de conteneurs en attente'}
              </h2>
              <p>
                Lance Podman Desktop, Docker Desktop ou ton moteur local, puis actualise. Les
                conteneurs arrêtés seront visibles eux aussi.
              </p>
            </div>
          )}
        </>
      )}
      <footer className="ws-footer">
        <span>
          <Monitor size={13} /> Vue globale · indépendante du projet actif
        </span>
        <span>
          {snapshot
            ? `Actualisé à ${new Date(snapshot.refreshedAt).toLocaleTimeString('fr-FR')}`
            : 'Chargement du poste de travail'}
        </span>
      </footer>
      {project && snapshot && (
        <WorkstationProjectDialog
          project={project}
          config={snapshot.config}
          busy={busy}
          error={error}
          onClose={() => setProject(undefined)}
          discover={async () =>
            (await call({ action: 'discover', projectId: project.id })).discovery
          }
          onSave={(settings, services) =>
            save({
              ...snapshot.config,
              projects: { ...snapshot.config.projects, [project.id]: settings },
              services: [...snapshot.config.services, ...services],
            })
          }
        />
      )}
      {service && snapshot && (
        <WorkstationServiceDialog
          service={service === 'new' ? undefined : service}
          services={snapshot.config.services}
          projects={snapshot.projects}
          busy={busy}
          error={error}
          onClose={() => setService(undefined)}
          onSave={(s) =>
            save({
              ...snapshot.config,
              services: [...snapshot.config.services.filter((v) => v.id !== s.id), s],
            })
          }
          onDelete={(id) =>
            save({
              ...snapshot.config,
              services: snapshot.config.services
                .filter((s) => s.id !== id)
                .map((s) => ({ ...s, dependencies: s.dependencies.filter((dep) => dep !== id) })),
              profiles: snapshot.config.profiles
                .map((p) => ({ ...p, serviceIds: p.serviceIds.filter((v) => v !== id) }))
                .filter((p) => p.serviceIds.length),
            })
          }
        />
      )}
      {profiles && snapshot && (
        <WorkstationProfilesDialog
          config={snapshot.config}
          projects={snapshot.projects}
          busy={busy}
          error={error}
          onClose={() => setProfiles(false)}
          onSave={(p) => save({ ...snapshot.config, profiles: p })}
        />
      )}
      {tools && snapshot && (
        <StudioDialog
          title="Outils du Poste de dev"
          subtitle="Détection automatique, ou chemin absolu propre à cette machine."
          className="ws-dialog"
          onClose={() => setTools(undefined)}
        >
          {error && (
            <p className="ws-alert error" role="alert">
              {error}
            </p>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (await save({ ...snapshot.config, tools })) setTools(undefined);
            }}
          >
            <div className="ws-form-grid">
              {snapshot.tools.map((tool) => (
                <label className="ws-full" key={tool.id}>
                  {toolLabels[tool.id]}
                  <input
                    value={tools[tool.id]}
                    onChange={(e) => setTools({ ...tools, [tool.id]: e.target.value })}
                    placeholder="Détection automatique"
                  />
                  <small>{tool.detail}</small>
                </label>
              ))}
            </div>
            <p className="ws-note">
              Git Extensions s’ouvre sur le dépôt du projet choisi. Visual Studio nécessite Windows.
              La présence exacte d’une fenêtre VS Code est confirmée quand l’extension KerAI y est
              active.
            </p>
            <footer>
              <button className="button primary" disabled={busy}>
                Enregistrer les outils
              </button>
            </footer>
          </form>
        </StudioDialog>
      )}
      {logs && (
        <StudioDialog
          title={`Logs · ${logs.name}`}
          subtitle="Dernière sortie capturée. L’envoi à Diagnostic crée un instantané consultable et filtrable."
          className="ws-dialog ws-log-dialog"
          onClose={() => setLogs(undefined)}
        >
          {error && (
            <p className="ws-alert error" role="alert">
              {error}
            </p>
          )}
          <div className="ws-toolbar">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void showLogs(logs.id, logs.name, logs.container, logs)}
            >
              <RefreshCw size={14} /> Actualiser les logs
            </button>
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void sendDiagnostic()}
            >
              <Search size={14} /> Analyser dans Diagnostic
            </button>
          </div>
          <pre className="ws-log-output">{logs.text}</pre>
        </StudioDialog>
      )}
    </section>
  );
}
