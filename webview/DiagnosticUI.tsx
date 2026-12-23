import { useMission, type MissionChannel } from './useMission';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Clock3,
  Database,
  Download,
  FileSearch,
  Filter,
  FolderOpen,
  Layers3,
  Plus,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  emptyLogQuery,
  LOG_LEVELS,
  LOG_LEVEL_LABELS,
  type DiagnosticCommand,
  type DiagnosticResult,
  type LogEvent,
  type LogLibrary,
  type LogQuery,
  type LogSearch,
} from '../src/shared/diagnostic';
import { logAnalysisDraft, maskedLogEvent } from '../src/shared/logAnalysis';
import type { ClientMessage } from '../src/shared/types';
import { initialView, isHosted, persistView, subscribe } from './bridge';
import { DiagnosticLevelsDialog } from './DiagnosticLevelsDialog';
import { DiagnosticSourceDialog } from './DiagnosticSourceDialog';
import { DiagnosticDetail, diagnosticDate, diagnosticLine } from './DiagnosticDetail';
import { StudioDialog } from './StudioDialog';
import './diagnostic.css';

type Screen =
  | 'diagnostic-sources'
  | 'diagnostic-explorer'
  | 'diagnostic-incidents'
  | 'diagnostic-analyses';
const screens: { id: Screen; name: string; icon: typeof Activity }[] = [
  { id: 'diagnostic-explorer', name: 'Explorer', icon: Search },
  { id: 'diagnostic-incidents', name: 'Incidents', icon: Activity },
  { id: 'diagnostic-sources', name: 'Sources', icon: Database },
  { id: 'diagnostic-analyses', name: 'Analyses', icon: Sparkles },
];
const count = (n: number) => n.toLocaleString('fr-FR');
const bytes = (n: number) =>
  n < 1048576 ? Math.round(n / 1024) + ' Ko' : (n / 1048576).toFixed(1) + ' Mo';
const fieldLabels: Record<string, string> = {
  message: 'Message',
  server: 'Serveur',
  service: 'Application',
  category: 'Catégorie',
  traceId: 'Corrélation',
  file: 'Fichier',
  level: 'Niveau',
};
const localInput = (value?: number) =>
  value === undefined
    ? ''
    : new Date(value - new Date(value).getTimezoneOffset() * 60000).toISOString().slice(0, 19);
const toggle = <T,>(values: T[], value: T) =>
  values.includes(value) ? values.filter((v) => v !== value) : [...values, value];

export function DiagnosticUI({
  view,
  dispatch,
  onNavigate,
  onMission,
  projectName,
  pendingImport,
}: {
  view: Screen;
  dispatch: (message: ClientMessage) => void;
  onNavigate: (view: Screen) => void;
  onMission: MissionChannel;
  projectName: string;
  pendingImport?: { path: string; name: string; id: string };
}) {
  const initial = initialView.diagnostic;
  const [library, setLibrary] = useState<LogLibrary>({ sources: [], queries: [] });
  const [draft, setDraft] = useState<LogQuery>({ ...emptyLogQuery, ...initial?.query });
  const [applied, setApplied] = useState(draft),
    [result, setResult] = useState<LogSearch>();
  const [querying, setQuerying] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [levelsId, setLevelsId] = useState<string>();
  const [sourceDialog, setSourceDialog] = useState(false),
    [removeId, setRemoveId] = useState<string>();
  const [sourceDraft, setSourceDraft] =
    useState<Extract<DiagnosticCommand, { action: 'import' }>>();
  const [savedName, setSavedName] = useState<string>(),
    [selected, setSelected] = useState<LogEvent[]>([]);
  const [original, setOriginal] = useState(false);
  const [columns, setColumns] = useState(initial?.columns ?? ['server', 'service']);
  useEffect(() => {
    if (!pendingImport) return;
    setSourceDraft({
      action: 'import',
      name: pendingImport.name,
      mode: 'import',
      inputs: [{ path: pendingImport.path, server: 'Poste local' }],
      mapping: {},
      offsetMinutes: 0,
      recursive: false,
    });
    setSourceDialog(true);
  }, [pendingImport?.id]);
  const [detail, setDetail] = useState<DiagnosticResult['detail']>();
  const [analysis, setAnalysis] = useState(initial?.analysis ?? ''),
    [analysisTitle, setAnalysisTitle] = useState(
      initial?.analysisTitle ?? 'Diagnostic des journaux',
    );
  const creation = useMission(onMission, initial?.mission);
  const preparation = useRef(0);
  useEffect(
    () => () => {
      preparation.current++;
    },
    [],
  );
  const [operation, setOperation] = useState<{
    id: string;
    label: string;
    progress?: DiagnosticResult['progress'];
  }>();
  const pending = useRef(
    new Map<
      string,
      { resolve: (value: DiagnosticResult) => void; reject: (error: Error) => void }
    >(),
  );
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  const latest = useRef(''),
    queryRef = useRef(applied);
  queryRef.current = applied;
  const analysisRef = useRef({ analysis, analysisTitle, mission: creation.draft });
  analysisRef.current = { analysis, analysisTitle, mission: creation.draft };
  useEffect(() => {
    const stop = subscribe((message) => {
      if (message.type !== 'diagnosticResult') return;
      const request = pending.current.get(message.requestId);
      if (!request) return;
      if (message.progress) {
        setOperation((old) =>
          old?.id === message.requestId ? { ...old, progress: message.progress } : old,
        );
        return;
      }
      pending.current.delete(message.requestId);
      if (message.library) setLibrary(message.library);
      if (message.notice) setNotice(message.notice);
      setOperation((old) => (old?.id === message.requestId ? undefined : old));
      message.error ? request.reject(Error(message.error)) : request.resolve(message);
    });
    return () => {
      stop();
      for (const request of pending.current.values()) request.reject(Error('Vue fermée.'));
      pending.current.clear();
    };
  }, []);
  const call = useCallback((command: DiagnosticCommand): Promise<DiagnosticResult> => {
    if (!isHosted)
      return Promise.reject(
        Error('Ouvre KerAI Desktop ou l’extension pour lire les fichiers de ton ordinateur.'),
      );
    const requestId = crypto.randomUUID();
    if (['import', 'refresh', 'levels', 'export'].includes(command.action))
      setOperation({
        id: requestId,
        label: command.action === 'export' ? 'Export des résultats' : 'Indexation des journaux',
      });
    return new Promise((resolve, reject) => {
      pending.current.set(requestId, { resolve, reject });
      dispatchRef.current({ type: 'diagnostic', requestId, command });
    });
  }, []);
  const search = useCallback(
    async (query: LogQuery) => {
      const key = crypto.randomUUID();
      latest.current = key;
      setQuerying(true);
      setError('');
      try {
        const response = await call({ action: 'query', query });
        if (latest.current !== key) return;
        setResult(response.search);
        setApplied(query);
        queryRef.current = query;
        persistView({
          diagnostic: {
            query,
            columns,
            ...analysisRef.current,
          },
        });
      } catch (e) {
        if (latest.current === key) setError((e as Error).message);
      } finally {
        if (latest.current === key) setQuerying(false);
      }
    },
    [call, columns],
  );
  useEffect(() => {
    void call({ action: 'library' })
      .then(() => search(queryRef.current))
      .catch((e) => setError(e.message));
  }, [call]);
  const apply = (query: LogQuery) => {
    setDraft(query);
    void search(query);
  };
  const change = (patch: Partial<LogQuery>) => apply({ ...draft, ...patch, offset: 0 });
  const perform = async (command: DiagnosticCommand, refresh = false) => {
    setError('');
    setNotice('');
    try {
      const response = await call(command);
      if (refresh) await search(queryRef.current);
      return response;
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const showDetail = async (event: LogEvent) => {
    const response = await perform({ action: 'detail', eventId: event.id });
    if (response?.detail) setDetail(response.detail);
  };
  const prepareAnalysis = async (events: LogEvent[]) => {
    setError('');
    try {
      const sequence = ++preparation.current;
      const source = onMission.target;
      const full: LogEvent[] = [];
      for (const event of events.slice(0, 20)) {
        const response = await call({ action: 'detail', eventId: event.id });
        if (sequence !== preparation.current) return;
        if (!creation.matches(source))
          throw new Error(
            'Le projet a changé pendant la préparation. Vérifie la destination avant de recommencer.',
          );
        if (response.detail) full.push(response.detail.event);
      }
      const text = logAnalysisDraft(full);
      setAnalysis(text);
      const mission = creation.begin();
      persistView({
        diagnostic: { query: applied, columns, analysis: text, analysisTitle, mission },
      });
      setDetail(undefined);
      onNavigate('diagnostic-analyses');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const sourceScope = draft.sourceIds.length
    ? library.sources.filter((s) => draft.sourceIds.includes(s.id))
    : library.sources;
  const dirty = JSON.stringify(draft) !== JSON.stringify(applied);
  const hasSources = library.sources.length > 0;
  const busy = Boolean(operation);
  const page = Math.floor(applied.offset / applied.limit) + 1;
  const maxBar = Math.max(1, ...(result?.histogram.map((b) => b.count) ?? []));
  const subtitle =
    view === 'diagnostic-sources'
      ? 'Plusieurs jours. Plusieurs serveurs. Une seule chronologie.'
      : view === 'diagnostic-incidents'
        ? 'Repère les erreurs qui reviennent et retrouve leur contexte.'
        : view === 'diagnostic-analyses'
          ? 'Des observations sourcées pour préparer la bonne intervention.'
          : 'Retrouve le signal dans tes journaux.';
  return (
    <section className="diagnostic-workspace">
      <header className="diagnostic-heading">
        <span className="diagnostic-emblem">
          <Activity size={25} />
        </span>
        <div>
          <span className="diagnostic-eyebrow">JOURNAUX & INVESTIGATION</span>
          <h1>Diagnostic</h1>
          <p>{subtitle}</p>
        </div>
        <div className="diagnostic-heading-actions">
          <span className="diagnostic-local">
            <span />
            Local
          </span>
          <button className="button primary" disabled={busy} onClick={() => setSourceDialog(true)}>
            <Plus size={16} />
            Ajouter des logs
          </button>
        </div>
      </header>
      <nav className="diagnostic-tabs" aria-label="Espace Diagnostic">
        {screens.map((screen) => (
          <button
            key={screen.id}
            aria-current={view === screen.id ? 'page' : undefined}
            onClick={() => onNavigate(screen.id)}
          >
            <screen.icon size={16} />
            {screen.name}
            {screen.id === 'diagnostic-sources' && <span>{library.sources.length}</span>}
          </button>
        ))}
      </nav>
      {error && (
        <div role="alert" className="diagnostic-error">
          {error}
          <button
            className="icon-button"
            aria-label="Masquer l’erreur"
            onClick={() => setError('')}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="diagnostic-notice">
          {notice}
          <button
            className="icon-button"
            aria-label="Masquer le message"
            onClick={() => setNotice('')}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {operation && (
        <div className="diagnostic-progress" role="status">
          <Activity size={18} />
          <div>
            <strong>{operation.label}</strong>
            <span>
              {operation.progress
                ? count(operation.progress.events) +
                  ' événements · ' +
                  bytes(operation.progress.bytes) +
                  (operation.progress.file
                    ? ' · ' + operation.progress.file.split(/[\\/]/).at(-1)
                    : '')
                : 'Préparation en cours…'}
            </span>
          </div>
          <button
            className="button"
            onClick={() => void perform({ action: 'cancel', targetId: operation.id })}
          >
            Annuler
          </button>
        </div>
      )}
      {view === 'diagnostic-sources' ? (
        <div className="diagnostic-sources">
          <div className="diagnostic-section-heading">
            <div>
              <h2>Sources de l’analyse</h2>
              <p>
                Les recherches croisent toutes les sources, ou seulement celles que tu sélectionnes.
              </p>
            </div>
            <span>
              {count(library.sources.reduce((n, s) => n + s.count, 0))} événements conservés
            </span>
          </div>
          {!hasSources && <EmptyDiagnostic add={() => setSourceDialog(true)} />}
          {library.sources.map((source) => (
            <article className="diagnostic-source-card" key={source.id}>
              <div className="diagnostic-source-icon">
                <FolderOpen size={22} />
              </div>
              <div className="diagnostic-source-body">
                <div className="diagnostic-source-title">
                  <h3>{source.name}</h3>
                  <span className="diagnostic-tag">
                    {source.mode === 'linked' ? 'Chemin lié' : 'Import figé'}
                  </span>
                </div>
                <div className="diagnostic-source-metrics">
                  <span>
                    <Layers3 size={14} />
                    {count(source.count)} événements
                  </span>
                  <span>{source.files} fichiers</span>
                  <span>{bytes(source.bytes)}</span>
                  <span>
                    <Clock3 size={14} />
                    {diagnosticDate(Date.parse(source.indexedAt))}
                  </span>
                </div>
                <details>
                  <summary>Chemins et reconnaissance des champs</summary>
                  <ul>
                    {source.inputs.map((input, i) => (
                      <li key={i}>
                        <code>{input.path}</code>
                        <span>
                          {input.server
                            ? 'Serveur attribué : ' + input.server
                            : 'Serveur détecté dans les événements'}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p>
                    Dates sans fuseau : UTC {source.offsetMinutes >= 0 ? '+' : ''}
                    {source.offsetMinutes / 60} h. Mappage :{' '}
                    {Object.keys(source.mapping).length
                      ? JSON.stringify(source.mapping)
                      : 'automatique'}
                    .
                  </p>
                </details>
                {source.warnings.length > 0 && (
                  <details className="diagnostic-source-warning">
                    <summary>Bilan de lecture · {source.warnings.length} signalements</summary>
                    {source.warnings.map((w, index) => (
                      <p className="diagnostic-source-warning" key={index}>
                        {w}
                      </p>
                    ))}
                  </details>
                )}
              </div>
              <div className="diagnostic-source-actions">
                <button className="button" disabled={busy} onClick={() => setLevelsId(source.id)}>
                  Reconnaître les niveaux
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => {
                    apply({ ...emptyLogQuery, sourceIds: [source.id] });
                    onNavigate('diagnostic-explorer');
                  }}
                >
                  Explorer
                </button>
                {source.mode === 'linked' && (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => {
                      setSelected([]);
                      setDetail(undefined);
                      void perform({ action: 'refresh', sourceId: source.id }, true);
                    }}
                  >
                    <RefreshCw size={15} />
                    Actualiser
                  </button>
                )}
                <button
                  className="icon-button"
                  disabled={busy}
                  aria-label={'Retirer ' + source.name}
                  onClick={() => setRemoveId(source.id)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </article>
          ))}
          {hasSources && (
            <p className="diagnostic-hint">
              Les chemins liés sont relus à ta demande. Un fichier illisible ou modifié pendant sa
              lecture est signalé et exclu ; les autres sont traités. Si aucun fichier ne peut être
              lu, l’index précédent est conservé. Pour modifier un serveur ou le mappage, ajoute une
              nouvelle source puis retire l’ancien index.
            </p>
          )}
        </div>
      ) : view === 'diagnostic-analyses' ? (
        <div className="diagnostic-analysis">
          <div className="diagnostic-section-heading">
            <div>
              <h2>Préparer une analyse avec un agent</h2>
              <p>
                Sélectionne des événements dans l’explorateur, puis relis la demande et les extraits
                avant de créer une session.
              </p>
            </div>
            <Sparkles size={28} />
          </div>
          {!analysis ? (
            <div className="diagnostic-empty">
              <FileSearch size={42} />
              <h3>Une bonne analyse commence par des faits</h3>
              <p>
                Choisis les erreurs, les logs d’autres serveurs ou les événements d’une même
                corrélation à rapprocher.
              </p>
              <button className="button primary" onClick={() => onNavigate('diagnostic-explorer')}>
                Choisir des événements
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                creation.submit(analysisTitle, analysis, () => {
                  setAnalysis('');
                  persistView({ diagnostic: { query: applied, columns, analysis: '' } });
                });
              }}
            >
              <label>
                Titre de la session
                <input
                  value={analysisTitle}
                  required
                  maxLength={150}
                  disabled={creation.pending}
                  onChange={(e) => {
                    setAnalysisTitle(e.target.value);
                    persistView({
                      diagnostic: {
                        query: applied,
                        columns,
                        analysis,
                        analysisTitle: e.target.value,
                        mission: creation.draft,
                      },
                    });
                  }}
                />
              </label>
              <p className="diagnostic-hint">
                Projet destinataire : <strong>{projectName}</strong>. Les secrets reconnus sont
                masqués ; relis aussi les données personnelles et les valeurs spécifiques à ton
                application.
              </p>
              <label>
                Demande et extraits à transmettre
                <textarea
                  rows={20}
                  maxLength={100000}
                  disabled={creation.pending}
                  value={analysis}
                  onChange={(e) => {
                    setAnalysis(e.target.value);
                    persistView({
                      diagnostic: {
                        query: applied,
                        columns,
                        analysisTitle,
                        mission: creation.draft,
                        analysis: e.target.value,
                      },
                    });
                  }}
                />
              </label>
              <div className="diagnostic-actions">
                {creation.error && <p role="alert">{creation.error}</p>}
                <button disabled={creation.pending} className="button primary">
                  Créer la session d’analyse
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    if (creation.pending) return;
                    setAnalysis('');
                    persistView({ diagnostic: { query: applied, columns, analysis: '' } });
                  }}
                >
                  Effacer le brouillon
                </button>
              </div>
              <p className="diagnostic-hint">
                La session attendra ton choix d’agents et ton lancement. Une cause proposée restera
                une hypothèse à vérifier.
              </p>
            </form>
          )}
        </div>
      ) : !hasSources ? (
        <EmptyDiagnostic add={() => setSourceDialog(true)} />
      ) : (
        <>
          <form
            className="diagnostic-query"
            onSubmit={(e) => {
              e.preventDefault();
              apply({ ...draft, offset: 0 });
            }}
          >
            <div className="diagnostic-query-main">
              <label className="diagnostic-search">
                <Search size={18} />
                <input
                  aria-label="Rechercher dans les logs"
                  placeholder="Rechercher une expression dans tous les logs…"
                  value={draft.text}
                  maxLength={2000}
                  onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                />
              </label>
              <button className="button primary" disabled={busy || querying}>
                {querying ? 'Recherche…' : 'Rechercher'}
              </button>
              <button
                type="button"
                className="button"
                onClick={() => apply({ ...emptyLogQuery })}
                disabled={busy}
              >
                Réinitialiser
              </button>
            </div>
            <div className="diagnostic-query-controls">
              <details className="diagnostic-popover">
                <summary>
                  <Database size={15} />
                  {draft.sourceIds.length
                    ? draft.sourceIds.length + ' sources'
                    : 'Toutes les sources'}
                  <ChevronDown size={14} />
                </summary>
                <div>
                  {library.sources.map((source) => (
                    <label key={source.id}>
                      <input
                        type="checkbox"
                        checked={!draft.sourceIds.length || draft.sourceIds.includes(source.id)}
                        onChange={() => {
                          const values = draft.sourceIds.length
                            ? draft.sourceIds
                            : library.sources.map((s) => s.id);
                          setDraft({ ...draft, sourceIds: toggle(values, source.id) });
                        }}
                      />
                      {source.name}
                    </label>
                  ))}
                  <small>Une sélection vide signifie toutes les sources.</small>
                </div>
              </details>
              <label>
                Du
                <input
                  aria-label="Début de période"
                  type="datetime-local"
                  step="1"
                  value={localInput(draft.from)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      from: e.target.value ? new Date(e.target.value).getTime() : undefined,
                    })
                  }
                />
              </label>
              <label>
                Au
                <input
                  aria-label="Fin de période"
                  type="datetime-local"
                  step="1"
                  value={localInput(draft.to)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      to: e.target.value ? new Date(e.target.value).getTime() : undefined,
                    })
                  }
                />
              </label>
              <span className="diagnostic-hint">Heure de cet ordinateur</span>
              <button
                type="button"
                className={'button ' + (draft.bookmarked ? 'primary' : '')}
                aria-pressed={draft.bookmarked}
                onClick={() => change({ bookmarked: !draft.bookmarked })}
              >
                <Bookmark size={15} />
                Favoris
              </button>
            </div>
            <div className="diagnostic-levels" aria-label="Filtrer par niveau">
              {LOG_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  className={
                    'diagnostic-level-filter ' + (draft.levels.includes(level) ? 'selected' : '')
                  }
                  aria-pressed={draft.levels.includes(level)}
                  onClick={() => change({ levels: toggle(draft.levels, level) })}
                >
                  <span className={'log-dot log-dot-' + level} />
                  {LOG_LEVEL_LABELS[level]}
                  <span>{count(result?.levels[level] ?? 0)}</span>
                </button>
              ))}
            </div>
            <details className="diagnostic-advanced">
              <summary>
                <Filter size={15} />
                Filtres précis {draft.filters.length > 0 && '(' + draft.filters.length + ')'}
                {draft.servers.length > 0 && ' · ' + draft.servers.length + ' serveurs'}
              </summary>
              <div className="diagnostic-advanced-grid">
                <label>
                  Exclure une expression
                  <input
                    value={draft.exclude}
                    maxLength={2000}
                    placeholder="Expression à ignorer"
                    onChange={(e) => setDraft({ ...draft, exclude: e.target.value })}
                  />
                </label>
                <label className="diagnostic-check">
                  <input
                    type="checkbox"
                    checked={draft.caseSensitive}
                    onChange={(e) => setDraft({ ...draft, caseSensitive: e.target.checked })}
                  />
                  Respecter majuscules et minuscules
                </label>
              </div>
              <div className="diagnostic-server-filters">
                <strong>
                  <Server size={15} />
                  Serveurs
                </strong>
                {[
                  ...new Set([...(result?.servers.map((s) => s.name) ?? []), ...draft.servers]),
                ].map((server) => (
                  <label key={server}>
                    <input
                      type="checkbox"
                      checked={draft.servers.includes(server)}
                      onChange={() =>
                        setDraft({ ...draft, servers: toggle(draft.servers, server) })
                      }
                    />
                    {server || 'Non renseigné'}
                  </label>
                ))}
              </div>
              {draft.filters.map((filter, index) => (
                <div className="diagnostic-filter-row" key={index}>
                  <select
                    aria-label={'Champ du filtre ' + (index + 1)}
                    value={filter.field}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        filters: draft.filters.map((f, i) =>
                          i === index ? { ...f, field: e.target.value } : f,
                        ),
                      })
                    }
                  >
                    {Object.entries(fieldLabels).map(([field, label]) => (
                      <option key={field} value={field}>
                        {label}
                      </option>
                    ))}
                    {result?.fields.map((field) => (
                      <option key={field} value={'field.' + field}>
                        {field}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={'Condition du filtre ' + (index + 1)}
                    value={filter.operator}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        filters: draft.filters.map((f, i) =>
                          i === index
                            ? { ...f, operator: e.target.value as typeof filter.operator }
                            : f,
                        ),
                      })
                    }
                  >
                    {Object.entries({
                      contains: 'contient',
                      notContains: 'ne contient pas',
                      equals: 'est égal à',
                      notEquals: 'est différent de',
                      exists: 'est renseigné',
                      gt: 'nombre supérieur à',
                      lt: 'nombre inférieur à',
                    }).map(([op, label]) => (
                      <option key={op} value={op}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={'Valeur du filtre ' + (index + 1)}
                    disabled={filter.operator === 'exists'}
                    value={filter.value}
                    maxLength={2000}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        filters: draft.filters.map((f, i) =>
                          i === index ? { ...f, value: e.target.value } : f,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={'Retirer le filtre ' + (index + 1)}
                    onClick={() =>
                      setDraft({ ...draft, filters: draft.filters.filter((_, i) => i !== index) })
                    }
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="button"
                disabled={draft.filters.length >= 12}
                onClick={() =>
                  setDraft({
                    ...draft,
                    filters: [
                      ...draft.filters,
                      { field: 'message', operator: 'contains', value: '' },
                    ],
                  })
                }
              >
                <Plus size={15} />
                Ajouter une condition
              </button>
              <p className="diagnostic-hint">
                Les conditions se cumulent. Plusieurs niveaux ou serveurs sont des alternatives. La
                recherche est littérale ; les caractères spéciaux restent du texte.
              </p>
            </details>
            <div className="diagnostic-query-footer">
              <span>
                {sourceScope.length} source{sourceScope.length > 1 ? 's' : ''}
                {dirty ? ' · Filtres modifiés : lance la recherche' : ' · Filtres appliqués'}
              </span>
              <div>
                <select
                  aria-label="Recherches enregistrées"
                  defaultValue=""
                  onChange={(e) => {
                    const saved = library.queries.find((q) => q.id === e.target.value);
                    if (saved) apply(saved.query);
                    e.target.value = '';
                  }}
                >
                  <option value="">Recherches enregistrées</option>
                  {library.queries.map((saved) => (
                    <option key={saved.id} value={saved.id}>
                      {saved.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => setSavedName('')}
                >
                  Enregistrer
                </button>
              </div>
            </div>
          </form>
          {applied.signature && (
            <div className="diagnostic-notice">
              Résultats limités au groupe d’erreurs sélectionné.
              <button className="button" onClick={() => change({ signature: undefined })}>
                Toutes les erreurs
              </button>
            </div>
          )}
          {result && (
            <div className="diagnostic-chart-panel">
              <div className="diagnostic-chart-stats">
                <div>
                  <strong>{count(result.total)}</strong>
                  <span>événements trouvés</span>
                </div>
                <div>
                  <strong className="diagnostic-error-count">
                    {count((result.levels.error ?? 0) + (result.levels.critical ?? 0))}
                  </strong>
                  <span>erreurs et critiques</span>
                </div>
                <div>
                  <strong>{result.serverCount}</strong>
                  <span>serveurs</span>
                </div>
                <small>
                  {result.durationMs} ms ·{' '}
                  {result.undated ? count(result.undated) + ' sans date' : 'dates reconnues'}
                </small>
              </div>
              <div className="diagnostic-histogram" aria-label="Chronologie des événements">
                {result.histogram.length ? (
                  result.histogram.map((bin) => (
                    <button
                      key={bin.from}
                      disabled={!bin.count}
                      title={
                        diagnosticDate(bin.from) +
                        ' — ' +
                        diagnosticDate(bin.to) +
                        ' · ' +
                        count(bin.count) +
                        ' événements dont ' +
                        count(bin.errors) +
                        ' erreurs'
                      }
                      aria-label={
                        count(bin.count) + ' événements à partir du ' + diagnosticDate(bin.from)
                      }
                      onClick={() => change({ from: bin.from, to: bin.to })}
                    >
                      <span
                        className="diagnostic-bar"
                        style={{
                          height: (bin.count ? Math.max(3, (100 * bin.count) / maxBar) : 0) + '%',
                        }}
                      >
                        <i
                          style={{ height: (bin.count ? (100 * bin.errors) / bin.count : 0) + '%' }}
                        />
                      </span>
                    </button>
                  ))
                ) : (
                  <span className="diagnostic-hint">
                    Aucun événement daté dans cette sélection.
                  </span>
                )}
              </div>
              <div className="diagnostic-chart-labels">
                <span>{result.histogram[0] && diagnosticDate(result.histogram[0].from)}</span>
                <small>Clique sur une barre pour explorer la période.</small>
                <span>
                  {result.histogram.at(-1) && diagnosticDate(result.histogram.at(-1)!.to)}
                </span>
              </div>
            </div>
          )}
          {view === 'diagnostic-incidents' ? (
            <div className="diagnostic-incidents">
              <div className="diagnostic-section-heading">
                <div>
                  <h2>Erreurs regroupées</h2>
                  <p>
                    Regroupement par niveau, catégorie et message normalisé. La proximité d’erreurs
                    ne prouve pas une cause commune.
                  </p>
                </div>
                <span>50 groupes maximum</span>
              </div>
              {result?.incidents.map((incident) => (
                <button
                  className="diagnostic-incident"
                  key={incident.signature}
                  onClick={() => {
                    change({ signature: incident.signature });
                    onNavigate('diagnostic-explorer');
                  }}
                >
                  <span className="diagnostic-incident-count">{count(incident.count)}</span>
                  <span>
                    <strong>{incident.message.split('\n')[0]}</strong>
                    <small>
                      {incident.servers} serveur(s) · {diagnosticDate(incident.first)} →{' '}
                      {diagnosticDate(incident.last)}
                    </small>
                  </span>
                  <ArrowRight size={18} />
                </button>
              ))}
              {!result?.incidents.length && (
                <div className="diagnostic-empty">
                  <Activity size={32} />
                  <h3>Aucune erreur dans cette sélection</h3>
                  <p>Élargis la période ou les niveaux pour poursuivre l’investigation.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="diagnostic-results" aria-busy={querying}>
              <div className="diagnostic-result-toolbar">
                <h2>Événements</h2>
                <span>
                  {selected.length
                    ? selected.length + ' sélectionnés'
                    : 'Clique sur un message pour ouvrir le détail'}
                </span>
                <div>
                  <details className="diagnostic-popover">
                    <summary>
                      Colonnes
                      <ChevronDown size={14} />
                    </summary>
                    <div>
                      {['server', 'service', 'category', 'traceId', 'file'].map((column) => (
                        <label key={column}>
                          <input
                            type="checkbox"
                            checked={columns.includes(column)}
                            onChange={() => {
                              const next = toggle(columns, column);
                              setColumns(next);
                              persistView({
                                diagnostic: {
                                  query: applied,
                                  columns: next,
                                  analysisTitle,
                                  mission: creation.draft,
                                  analysis,
                                },
                              });
                            }}
                          />
                          {fieldLabels[column]}
                        </label>
                      ))}
                    </div>
                  </details>
                  <select
                    aria-label="Ordre chronologique"
                    value={draft.order}
                    onChange={(e) => change({ order: e.target.value as LogQuery['order'] })}
                  >
                    <option value="desc">Plus récents d’abord</option>
                    <option value="asc">Plus anciens d’abord</option>
                  </select>
                  <button
                    className="button"
                    disabled={!selected.length || busy}
                    onClick={() => void prepareAnalysis(selected)}
                  >
                    <Sparkles size={15} />
                    Analyser la sélection
                  </button>
                  <details
                    className="diagnostic-popover"
                    onToggle={(e) => {
                      if (!e.currentTarget.open) setOriginal(false);
                    }}
                  >
                    <summary>
                      <Download size={15} />
                      Exporter
                    </summary>
                    <div className="diagnostic-export">
                      <strong>{result?.total ?? 0} résultats filtrés · toutes les pages</strong>
                      <small>
                        Sélection · {selected.length} événement(s), tous filtres confondus
                      </small>
                      <label>
                        <input
                          type="checkbox"
                          checked={original}
                          onChange={(e) => setOriginal(e.target.checked)}
                        />
                        Exporter les originaux sans masquage
                      </label>
                      {original ? (
                        <small>
                          Le JSONL inclut les données brutes. Vérifiez le contenu avant partage.
                        </small>
                      ) : (
                        <>
                          <small>
                            Secrets reconnus masqués. Les champs libres et données brutes sont omis.
                            Relisez le fichier avant partage.
                          </small>
                          {result?.events[0] && (
                            <details>
                              <summary>Aperçu du premier message de la page</summary>
                              <pre>{maskedLogEvent(result.events[0]).message.slice(0, 500)}</pre>
                            </details>
                          )}
                        </>
                      )}
                      {(['jsonl', 'csv'] as const).map((format) => (
                        <div key={format}>
                          {!!selected.length && (
                            <button
                              disabled={busy}
                              onClick={() =>
                                void perform({
                                  action: 'export',
                                  format,
                                  original,
                                  query: applied,
                                  eventIds: selected.map((e) => e.id),
                                  expectedTotal: selected.length,
                                })
                              }
                            >
                              Sélection ({selected.length}) · {format.toUpperCase()}
                            </button>
                          )}
                          <button
                            disabled={busy || querying || !result?.total}
                            onClick={() =>
                              void perform({
                                action: 'export',
                                format,
                                original,
                                query: applied,
                                expectedTotal: result?.total,
                              })
                            }
                          >
                            Tous les résultats · {format.toUpperCase()}
                          </button>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              </div>
              {selected.length > 0 && (
                <div className="diagnostic-selection-note">
                  {selected.length} événements conservés dans la sélection, y compris ceux d’autres
                  pages ou recherches.
                  <button className="button" onClick={() => setSelected([])}>
                    Vider la sélection
                  </button>
                </div>
              )}
              <div className="diagnostic-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>
                        <span className="sr-only">Sélection</span>
                      </th>
                      <th>Date</th>
                      <th>Niveau</th>
                      {columns.map((column) => (
                        <th key={column}>{fieldLabels[column]}</th>
                      ))}
                      <th className="diagnostic-message-column">Message</th>
                      <th>
                        <span className="sr-only">Favori</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result?.events.map((event) => (
                      <tr
                        key={event.id}
                        className={selected.some((e) => e.id === event.id) ? 'selected' : ''}
                      >
                        <td>
                          <input
                            aria-label={'Sélectionner ' + event.id}
                            type="checkbox"
                            checked={selected.some((e) => e.id === event.id)}
                            disabled={
                              !selected.some((e) => e.id === event.id) && selected.length >= 20
                            }
                            onChange={() =>
                              setSelected((old) =>
                                old.some((e) => e.id === event.id)
                                  ? old.filter((e) => e.id !== event.id)
                                  : [...old, event],
                              )
                            }
                          />
                        </td>
                        <td className="diagnostic-date">
                          {event.timestamp === undefined ? (
                            <span className="diagnostic-hint">Sans date</span>
                          ) : (
                            <>
                              <strong>
                                {new Date(event.timestamp).toLocaleTimeString('fr-FR', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                  fractionalSecondDigits: 3,
                                })}
                              </strong>
                              <small>{new Date(event.timestamp).toLocaleDateString('fr-FR')}</small>
                            </>
                          )}
                        </td>
                        <td>
                          <span className={'log-level log-level-' + event.level}>
                            {LOG_LEVEL_LABELS[event.level]}
                          </span>
                        </td>
                        {columns.map((column) => (
                          <td
                            key={column}
                            className="diagnostic-value"
                            title={String(event[column as keyof LogEvent] ?? '')}
                          >
                            {String(event[column as keyof LogEvent] || '—')
                              .split(/[\\/]/)
                              .at(-1)}
                          </td>
                        ))}
                        <td>
                          <button
                            className="diagnostic-event-message"
                            onClick={() => void showDetail(event)}
                          >
                            {event.message.split('\n')[0] || '(message vide)'}
                            <small>
                              {event.file.split(/[\\/]/).at(-1)} · {diagnosticLine(event)}
                            </small>
                          </button>
                        </td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={
                              event.bookmarked
                                ? 'Retirer le favori ' + event.id
                                : 'Marquer le log ' + event.id
                            }
                            aria-pressed={event.bookmarked}
                            onClick={() =>
                              void perform(
                                { action: 'bookmark', eventId: event.id, value: !event.bookmarked },
                                true,
                              )
                            }
                          >
                            <Bookmark size={15} fill={event.bookmarked ? 'currentColor' : 'none'} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {result && !result.total && (
                  <div className="diagnostic-empty">
                    <Search size={32} />
                    <h3>Aucun événement ne correspond</h3>
                    <p>Essaie une période plus large ou retire une condition.</p>
                  </div>
                )}
              </div>
              <div className="diagnostic-pagination">
                <span>
                  {result?.total
                    ? count(applied.offset + 1) +
                      '–' +
                      count(Math.min(applied.offset + applied.limit, result.total)) +
                      ' sur ' +
                      count(result.total)
                    : '0 résultat'}
                  {querying && ' · Recherche en cours…'}
                </span>
                <div>
                  <button
                    className="button"
                    disabled={querying || busy || !applied.offset}
                    onClick={() =>
                      apply({ ...applied, offset: Math.max(0, applied.offset - applied.limit) })
                    }
                  >
                    <ArrowLeft size={15} />
                    Précédent
                  </button>
                  <span>Page {page}</span>
                  <button
                    className="button"
                    disabled={
                      querying || busy || !result || applied.offset + applied.limit >= result.total
                    }
                    onClick={() => apply({ ...applied, offset: applied.offset + applied.limit })}
                  >
                    Suivant
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
      {levelsId && library.sources.find((s) => s.id === levelsId) && (
        <DiagnosticLevelsDialog
          source={library.sources.find((s) => s.id === levelsId)!}
          call={call}
          onClose={() => setLevelsId(undefined)}
          onApplied={() => {
            setLevelsId(undefined);
            setSelected([]);
            setDetail(undefined);
            void search(queryRef.current);
          }}
        />
      )}
      {sourceDialog && (
        <DiagnosticSourceDialog
          call={call}
          initial={sourceDraft}
          onClose={() => setSourceDialog(false)}
          onImport={(command) => {
            setSourceDraft(command);
            setSourceDialog(false);
            void perform(command, true).then((response) => {
              if (response) {
                setSourceDraft(undefined);
                onNavigate('diagnostic-explorer');
              }
            });
          }}
        />
      )}
      {removeId && (
        <StudioDialog
          title="Retirer cet index ?"
          subtitle="Les fichiers d’origine restent à leur emplacement. Les événements et favoris de cette source seront retirés de Diagnostic."
          onClose={() => setRemoveId(undefined)}
        >
          <div className="modal-actions">
            <button className="button" onClick={() => setRemoveId(undefined)}>
              Conserver
            </button>
            <button
              className="button primary"
              onClick={() => {
                const id = removeId;
                setRemoveId(undefined);
                setSelected([]);
                setDetail(undefined);
                const query = {
                  ...applied,
                  sourceIds: applied.sourceIds.filter((s) => s !== id),
                  offset: 0,
                };
                setDraft(query);
                queryRef.current = query;
                void perform({ action: 'remove', sourceId: id }, true);
              }}
            >
              Retirer l’index
            </button>
          </div>
        </StudioDialog>
      )}
      {savedName !== undefined && (
        <StudioDialog title="Recherches enregistrées" onClose={() => setSavedName(undefined)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void perform({
                action: 'saveQuery',
                name: savedName,
                query: { ...draft, offset: 0 },
              }).then((response) => {
                if (response) setSavedName(undefined);
              });
            }}
          >
            <label>
              Nom de la recherche
              <input
                value={savedName}
                required
                maxLength={100}
                onChange={(e) => setSavedName(e.target.value)}
                placeholder="Erreurs API · deux serveurs"
              />
            </label>
            <button className="button primary">Enregistrer les filtres</button>
          </form>
          {library.queries.map((saved) => (
            <div className="diagnostic-saved-query" key={saved.id}>
              <span>{saved.name}</span>
              <button
                className="icon-button"
                aria-label={'Supprimer la recherche ' + saved.name}
                onClick={() => void perform({ action: 'deleteQuery', id: saved.id })}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </StudioDialog>
      )}
      {detail && (
        <DiagnosticDetail
          detail={detail}
          close={() => setDetail(undefined)}
          bookmark={() => {
            void perform(
              { action: 'bookmark', eventId: detail.event.id, value: !detail.event.bookmarked },
              true,
            ).then((response) => {
              if (response)
                setDetail({
                  ...detail,
                  event: { ...detail.event, bookmarked: !detail.event.bookmarked },
                });
            });
          }}
          correlate={(traceId) => {
            apply({
              ...emptyLogQuery,
              sourceIds: applied.sourceIds,
              from: applied.from,
              to: applied.to,
              order: 'asc',
              filters: [{ field: 'traceId', operator: 'equals', value: traceId }],
            });
            setDetail(undefined);
            onNavigate('diagnostic-explorer');
          }}
          analyze={() => void prepareAnalysis([detail.event])}
        />
      )}
    </section>
  );
}
function EmptyDiagnostic({ add }: { add: () => void }) {
  return (
    <div className="diagnostic-empty diagnostic-welcome">
      <div className="diagnostic-empty-illustration">
        <Database size={46} />
        <Activity size={28} />
        <Server size={28} />
      </div>
      <span className="diagnostic-eyebrow">UNE VUE COMMUNE SUR TES JOURNAUX</span>
      <h2>
        Plusieurs serveurs.
        <br />
        Toute l’histoire au même endroit.
      </h2>
      <p>
        Réunis plusieurs journées de logs, explore les erreurs et suis une requête d’un serveur à
        l’autre.
      </p>
      <button className="button primary" onClick={add}>
        <Plus size={17} />
        Ajouter mes premiers logs
      </button>
      <div className="diagnostic-welcome-features">
        <span>
          <FolderOpen size={16} />
          Fichiers ou dossiers
        </span>
        <span>
          <Search size={16} />
          Recherche et filtres précis
        </span>
        <span>
          <Bookmark size={16} />
          Favoris et analyses
        </span>
      </div>
    </div>
  );
}
