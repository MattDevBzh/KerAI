import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  FileText,
  History,
  LayoutTemplate,
  Maximize2,
  Minimize2,
  PanelsTopLeft,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  bundledCanvasTemplates,
  CANVAS_LIMITS,
  canvasKindLabels,
  type CanvasClientMessage,
  type CanvasContent,
  type CanvasHostMessage,
  type CanvasKind,
  type CanvasTemplate,
  type SessionCanvas,
} from '../src/shared/canvas';
import type { ClientMessage, Feature, StudioState } from '../src/shared/types';
import { isDesktop, isHosted, subscribe } from './bridge';
import { Modal, date } from './SessionPrimitives';
import './canvas.css';

type Dispatch = (message: ClientMessage) => void;
type Request = CanvasClientMessage extends infer M
  ? M extends CanvasClientMessage
    ? Omit<M, 'requestId'>
    : never
  : never;
const icons = { document: FileText, board: PanelsTopLeft, html: Code2 };
export const canvasValue = (canvas: CanvasContent): CanvasContent => ({
  title: canvas.title,
  kind: canvas.kind,
  content: canvas.content,
  cards: structuredClone(canvas.cards),
});

function useCanvasRequests(dispatch: Dispatch) {
  const requests = useRef(
    new Map<
      string,
      { resolve: (message: CanvasHostMessage) => void; timer: ReturnType<typeof setTimeout> }
    >(),
  );
  const [pending, setPending] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const off = subscribe((message) => {
      if (message.type !== 'canvasResult') return;
      const current = requests.current.get(message.requestId);
      if (!current) return;
      clearTimeout(current.timer);
      requests.current.delete(message.requestId);
      setPending(requests.current.size);
      if (message.error) setError(message.error);
      if (message.message) setNotice(message.message);
      current.resolve(message);
    });
    return () => {
      off();
      for (const [requestId, value] of requests.current) {
        clearTimeout(value.timer);
        value.resolve({ type: 'canvasResult', requestId, error: 'Vue fermée.' });
      }
      requests.current.clear();
    };
  }, []);
  const request = useCallback(
    (message: Request) =>
      new Promise<CanvasHostMessage>((resolve) => {
        const requestId = crypto.randomUUID();
        setError('');
        setNotice('');
        if (!isHosted) {
          const error = 'Ouvre KerAI pour enregistrer et utiliser tes Canvas.';
          setError(error);
          resolve({ type: 'canvasResult', requestId, error });
          return;
        }
        const timer = setTimeout(() => {
          requests.current.delete(requestId);
          setPending(requests.current.size);
          const error =
            'KerAI n’a pas confirmé cette action. Recharge les données avant de réessayer.';
          setError(error);
          resolve({ type: 'canvasResult', requestId, error });
        }, 30000);
        requests.current.set(requestId, { resolve, timer });
        setPending(requests.current.size);
        dispatch({ ...message, requestId } as CanvasClientMessage);
      }),
    [dispatch],
  );
  return { request, pending: pending > 0, error, notice };
}

function CanvasEditor({
  canvas,
  disabled,
  busy,
  onSave,
  onDirtyChange,
  previewUrl,
  onPreview,
  onRestore,
}: {
  canvas: SessionCanvas;
  disabled: boolean;
  busy: boolean;
  onSave: (value: CanvasContent, revision: number) => Promise<boolean>;
  onDirtyChange: (dirty: boolean) => void;
  previewUrl?: string;
  onPreview?: () => void;
  onRestore?: (revision: number) => void;
}) {
  const [draft, setDraft] = useState(() => canvasValue(canvas));
  const [baseline, setBaseline] = useState(() => canvasValue(canvas));
  const [revision, setRevision] = useState(canvas.revision);
  const [tab, setTab] = useState<'preview' | 'edit' | 'history'>('preview');
  const [compare, setCompare] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const conflict = dirty && canvas.revision !== revision;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]);
  useEffect(() => () => onDirtyChange(false), []);
  useEffect(() => {
    if (!dirty) {
      setDraft(canvasValue(canvas));
      setBaseline(canvasValue(canvas));
      setRevision(canvas.revision);
    }
  }, [canvas.revision, dirty]);
  const save = async () => {
    if (busy || disabled || conflict || !draft.title.trim()) return;
    if (await onSave(draft, revision)) {
      setBaseline(canvasValue(draft));
      setRevision(revision + 1);
      setTab('preview');
    }
  };
  const update = (patch: Partial<CanvasContent>) => setDraft((value) => ({ ...value, ...patch }));
  const board = tab === 'edit' ? draft : canvas;
  return (
    <div className="canvas-editor">
      <div className="canvas-document-bar">
        <div className="canvas-editor-tabs" role="group" aria-label="Affichage du Canvas">
          {(
            [
              ['preview', 'Aperçu'],
              ['edit', 'Modifier'],
              ['history', 'Historique'],
            ] as const
          )
            .filter(([id]) => id !== 'history' || onRestore)
            .map(([id, label]) => (
              <button
                key={id}
                aria-pressed={tab === id}
                disabled={id === 'edit' && disabled}
                onClick={() => setTab(id)}
              >
                {id === 'history' && <History size={14} />}
                {label}
              </button>
            ))}
        </div>
        <span className="canvas-save-status" role="status">
          {dirty
            ? 'Modifications non enregistrées'
            : `Version ${canvas.revision} · ${canvas.author === 'agent' ? 'Copilot' : 'Toi'}`}
        </span>
      </div>
      {conflict && (
        <div className="canvas-conflict" role="alert">
          <strong>Une nouvelle version est disponible.</strong>
          <p>Ta saisie est conservée. Compare les deux versions avant de reprendre.</p>
          <button className="button secondary small" onClick={() => setCompare(!compare)}>
            {compare ? 'Masquer la comparaison' : 'Comparer les versions'}
          </button>
        </div>
      )}
      {compare && (
        <div className="canvas-compare">
          <div>
            <h4>Dernière version enregistrée</h4>
            <pre>
              {canvas.kind === 'board' ? JSON.stringify(canvas.cards, null, 2) : canvas.content}
            </pre>
          </div>
          <div>
            <h4>Ta saisie</h4>
            <pre>
              {draft.kind === 'board' ? JSON.stringify(draft.cards, null, 2) : draft.content}
            </pre>
          </div>
        </div>
      )}
      {tab === 'edit' && (
        <label className="field canvas-title-field">
          <span>Titre du Canvas</span>
          <input
            aria-label="Titre du Canvas"
            maxLength={120}
            value={draft.title}
            onChange={(e) => update({ title: e.target.value })}
            disabled={busy || disabled}
          />
        </label>
      )}
      {tab === 'edit' && canvas.kind !== 'board' && (
        <textarea
          className="canvas-source"
          aria-label={canvas.kind === 'html' ? 'Code HTML du Canvas' : 'Texte du Canvas'}
          value={draft.content}
          maxLength={CANVAS_LIMITS.content}
          onChange={(e) => update({ content: e.target.value })}
          disabled={busy || disabled}
          spellCheck={canvas.kind !== 'html'}
          placeholder={
            canvas.kind === 'html'
              ? '<!doctype html>…'
              : '# Ton document\n\nÉcris ici ou demande à Copilot de commencer.'
          }
        />
      )}
      {tab !== 'history' && canvas.kind === 'board' && (
        <div className="canvas-board">
          {(
            [
              ['todo', 'À faire'],
              ['doing', 'En cours'],
              ['done', 'Terminé'],
            ] as const
          ).map(([status, label]) => (
            <section key={status} className={`canvas-column ${status}`} aria-label={label}>
              <h3>
                <span />
                {label}
                <small>{board.cards.filter((c) => c.status === status).length}</small>
              </h3>
              {board.cards
                .filter((c) => c.status === status)
                .map((card) => (
                  <article className="canvas-task" key={card.id}>
                    {tab === 'edit' ? (
                      <>
                        <input
                          aria-label="Titre de la carte"
                          maxLength={200}
                          value={card.title}
                          disabled={busy}
                          onChange={(e) =>
                            update({
                              cards: draft.cards.map((c) =>
                                c.id === card.id ? { ...c, title: e.target.value } : c,
                              ),
                            })
                          }
                        />
                        <textarea
                          aria-label={`Description de ${card.title}`}
                          maxLength={2000}
                          value={card.description}
                          disabled={busy}
                          onChange={(e) =>
                            update({
                              cards: draft.cards.map((c) =>
                                c.id === card.id ? { ...c, description: e.target.value } : c,
                              ),
                            })
                          }
                        />
                      </>
                    ) : (
                      <>
                        <strong>{card.title}</strong>
                        {card.description && <p>{card.description}</p>}
                      </>
                    )}
                    <div className="canvas-task-actions">
                      <select
                        aria-label={`Statut de ${card.title}`}
                        value={card.status}
                        disabled={disabled || busy || (dirty && tab !== 'edit')}
                        onChange={async (e) => {
                          const cards = board.cards.map((c) =>
                            c.id === card.id
                              ? { ...c, status: e.target.value as typeof status }
                              : c,
                          );
                          if (tab === 'edit') update({ cards });
                          else await onSave({ ...canvasValue(canvas), cards }, canvas.revision);
                        }}
                      >
                        <option value="todo">À faire</option>
                        <option value="doing">En cours</option>
                        <option value="done">Terminé</option>
                      </select>
                      {tab === 'edit' && (
                        <button
                          className="icon-button"
                          aria-label={`Supprimer ${card.title}`}
                          disabled={busy}
                          onClick={() =>
                            update({ cards: draft.cards.filter((c) => c.id !== card.id) })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              {!board.cards.some((c) => c.status === status) && (
                <p className="canvas-column-empty">Aucune carte</p>
              )}
              {tab === 'edit' && (
                <button
                  className="canvas-add-card"
                  disabled={busy || draft.cards.length >= CANVAS_LIMITS.cards}
                  onClick={() =>
                    update({
                      cards: [
                        ...draft.cards,
                        {
                          id: crypto.randomUUID(),
                          title: 'Nouvelle tâche',
                          description: '',
                          status,
                        },
                      ],
                    })
                  }
                >
                  <Plus size={14} />
                  Ajouter une carte
                </button>
              )}
            </section>
          ))}
        </div>
      )}
      {tab === 'preview' && canvas.kind === 'document' && (
        <div className="canvas-paper markdown">
          <Markdown remarkPlugins={[remarkGfm]}>
            {canvas.content ||
              '*Ce document est prêt. Écris ton idée ou demande à Copilot de la développer ici.*'}
          </Markdown>
        </div>
      )}
      {tab === 'preview' && canvas.kind === 'html' && (
        <div className="canvas-preview">
          {previewUrl ? (
            <iframe
              key={previewUrl}
              src={previewUrl}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              title={`Aperçu de ${canvas.title}`}
            />
          ) : (
            <div className="canvas-preview-start">
              <Code2 size={34} />
              <h3>Explorer le prototype</h3>
              <p>L’aperçu fonctionne localement. Les interactions de cette vue sont temporaires.</p>
              <button className="button primary" disabled={!onPreview || busy} onClick={onPreview}>
                Ouvrir l’aperçu interactif
              </button>
              {!onPreview && (
                <small>L’aperçu interactif s’ouvre depuis une session dans KerAI Desktop.</small>
              )}
            </div>
          )}
        </div>
      )}
      {tab === 'history' && (
        <div className="canvas-history">
          <h3>Les versions de votre travail</h3>
          <p>Chaque enregistrement conserve les cinq versions précédentes.</p>
          {!canvas.history.length && <p>Aucune version antérieure pour le moment.</p>}
          {[...canvas.history].reverse().map((v) => (
            <div key={v.revision}>
              <div>
                <strong>
                  Version {v.revision} · {v.title}
                </strong>
                <small>
                  {date(v.updatedAt)} · {v.author === 'agent' ? 'Copilot' : 'Toi'}
                </small>
              </div>
              <button
                className="button secondary small"
                disabled={!onRestore || disabled || busy || dirty}
                onClick={() => onRestore?.(v.revision)}
              >
                Restaurer
              </button>
            </div>
          ))}
        </div>
      )}
      {dirty && (
        <div className="canvas-edit-footer">
          <button
            className="button secondary small"
            disabled={busy}
            onClick={() => {
              setDraft(canvasValue(canvas));
              setBaseline(canvasValue(canvas));
              setRevision(canvas.revision);
              setCompare(false);
            }}
          >
            Abandonner ma saisie
          </button>
          <button
            className="button primary small"
            disabled={
              busy ||
              disabled ||
              conflict ||
              !draft.title.trim() ||
              draft.cards.some((c) => !c.title.trim())
            }
            onClick={() => void save()}
          >
            <Save size={14} />
            {busy ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      )}
    </div>
  );
}

function TemplateCards({
  templates,
  disabled,
  onUse,
}: {
  templates: CanvasTemplate[];
  disabled?: boolean;
  onUse: (template: CanvasTemplate) => void;
}) {
  return (
    <div className="canvas-template-grid">
      {templates.map((t) => {
        const Icon = icons[t.kind];
        return (
          <button
            className={`canvas-template-card ${t.kind}`}
            key={t.id}
            disabled={disabled}
            onClick={() => onUse(t)}
          >
            <div className="canvas-template-art" aria-hidden="true">
              <Icon size={28} />
              <span />
              <span />
              <span />
            </div>
            <div>
              <small>
                {canvasKindLabels[t.kind]} · {t.bundled ? 'Fourni' : 'Personnel'}
              </small>
              <strong>{t.title}</strong>
              <p>{t.description || 'Un modèle réutilisable dans toutes tes sessions.'}</p>
            </div>
            <span className="canvas-template-cta">
              Utiliser ce modèle <Plus size={14} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function SessionCanvasPanel({
  feature,
  state,
  dispatch,
  expanded,
  onExpand,
  onDirtyChange,
}: {
  feature: Feature;
  state: StudioState;
  dispatch: Dispatch;
  expanded: boolean;
  onExpand: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { request, pending, error, notice } = useCanvasRequests(dispatch);
  const [selected, setSelected] = useState(feature.canvases?.[0]?.id ?? '');
  const [dirty, setDirty] = useState(false);
  const [picker, setPicker] = useState(false);
  const [templates, setTemplates] = useState(bundledCanvasTemplates);
  const [preview, setPreview] = useState<{ id: string; revision: number; url: string }>();
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateTitle, setTemplateTitle] = useState('');
  const [templateDescription, setTemplateDescription] = useState('');
  const [remove, setRemove] = useState(false);
  const canvases = feature.canvases ?? [];
  const canvas = canvases.find((c) => c.id === selected) ?? canvases.at(-1);
  const disabled = !isHosted || !state.workspace.trusted || Boolean(feature.archived);
  useEffect(() => {
    if (state.canvasFocus?.featureId === feature.id && !dirty)
      setSelected(state.canvasFocus.canvasId);
  }, [state.canvasFocus?.token, dirty]);
  const openPicker = async () => {
    setPicker(true);
    const r = await request({ type: 'canvasLibrary' });
    if (r.templates) setTemplates(r.templates);
  };
  const save = async (value: CanvasContent, revision: number) =>
    !(
      await request({
        type: 'canvas',
        featureId: feature.id,
        command: { action: 'update', id: canvas!.id, expectedRevision: revision, value },
      })
    ).error;
  return (
    <aside
      className={`session-canvas ${expanded ? 'is-expanded' : ''}`}
      aria-label="Canvas de la session"
    >
      <header className="canvas-panel-heading">
        <div>
          <span className="eyebrow">ESPACE PARTAGÉ</span>
          <h2>
            <PanelsTopLeft size={18} /> Canvas <small>{canvases.length}</small>
          </h2>
        </div>
        <div>
          <button
            className="icon-button"
            aria-label={expanded ? 'Réduire le Canvas' : 'Agrandir le Canvas'}
            onClick={onExpand}
          >
            {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
          <button
            className="button secondary small"
            disabled={disabled || dirty || pending}
            onClick={() => void openPicker()}
          >
            <Plus size={14} />
            Nouveau
          </button>
        </div>
      </header>
      {error && (
        <p className="canvas-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="canvas-notice" role="status">
          {notice}
        </p>
      )}
      {canvases.length > 0 && (
        <div className="canvas-document-picker">
          <label>
            Document ouvert
            <select
              aria-label="Canvas ouvert"
              value={canvas?.id ?? ''}
              disabled={dirty || pending}
              onChange={(e) => {
                setSelected(e.target.value);
                setRemove(false);
              }}
            >
              {canvases.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <span>{canvas && canvasKindLabels[canvas.kind]}</span>
        </div>
      )}
      {canvas ? (
        <>
          <div className="canvas-document-title">
            <h3>{canvas.title}</h3>
            <details className="canvas-more">
              <summary>Actions</summary>
              <div
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button'))
                    event.currentTarget.closest('details')?.removeAttribute('open');
                }}
              >
                <button
                  disabled={pending || dirty}
                  onClick={() => {
                    setTemplateTitle(canvas.title);
                    setTemplateDescription('');
                    setSavingTemplate(true);
                  }}
                >
                  <LayoutTemplate size={15} />
                  Enregistrer dans l’Atelier
                </button>
                <button
                  disabled={pending}
                  onClick={() =>
                    void request({
                      type: 'canvasExport',
                      featureId: feature.id,
                      canvasId: canvas.id,
                    })
                  }
                >
                  <Download size={15} />
                  Exporter
                </button>
                <button disabled={disabled || pending || dirty} onClick={() => setRemove(true)}>
                  <Trash2 size={15} />
                  Supprimer de la session
                </button>
              </div>
            </details>
          </div>
          {remove && (
            <div className="canvas-conflict">
              <p>
                Supprimer « {canvas.title} » et son historique de cette session ? Le modèle de
                l’Atelier reste disponible.
              </p>
              <button className="button secondary small" onClick={() => setRemove(false)}>
                Annuler
              </button>
              <button
                className="button danger small"
                disabled={pending}
                onClick={async () => {
                  const r = await request({
                    type: 'canvas',
                    featureId: feature.id,
                    command: { action: 'delete', id: canvas.id, expectedRevision: canvas.revision },
                  });
                  if (!r.error) setRemove(false);
                }}
              >
                Supprimer le Canvas
              </button>
            </div>
          )}
          <CanvasEditor
            key={canvas.id}
            canvas={canvas}
            disabled={disabled}
            busy={pending}
            onSave={save}
            onDirtyChange={(value) => {
              setDirty(value);
              onDirtyChange(value);
            }}
            previewUrl={
              preview?.id === canvas.id && preview.revision === canvas.revision
                ? preview.url
                : undefined
            }
            onPreview={
              isDesktop
                ? async () => {
                    const r = await request({
                      type: 'canvasPreview',
                      featureId: feature.id,
                      canvasId: canvas.id,
                    });
                    if (r.previewUrl)
                      setPreview({ id: canvas.id, revision: canvas.revision, url: r.previewUrl });
                  }
                : undefined
            }
            onRestore={(revision) =>
              void request({
                type: 'canvas',
                featureId: feature.id,
                command: {
                  action: 'restore',
                  id: canvas.id,
                  expectedRevision: canvas.revision,
                  revision,
                },
              })
            }
          />
        </>
      ) : (
        <div className="canvas-welcome">
          <span className="canvas-welcome-icon">
            <PanelsTopLeft size={32} />
          </span>
          <h3>Une idée prend forme, ensemble.</h3>
          <p>
            Écris, organise ou explore un prototype avec Copilot. Votre travail reste ici entre deux
            échanges.
          </p>
          <TemplateCards
            templates={bundledCanvasTemplates}
            disabled={disabled || pending}
            onUse={async (template) => {
              const r = await request({
                type: 'canvasFromTemplate',
                featureId: feature.id,
                templateId: template.id,
                canvasId: crypto.randomUUID(),
              });
              if (r.canvas) setSelected(r.canvas.id);
            }}
          />
          <p className="canvas-footnote">
            Les Canvas complètent le travail. Les validations restent dans la session.
          </p>
        </div>
      )}
      {picker && (
        <Modal
          title="Un nouveau Canvas"
          subtitle="Pars d’un modèle de l’Atelier. Cette session recevra sa propre copie."
          wide
          onClose={() => {
            if (!pending) setPicker(false);
          }}
        >
          <TemplateCards
            templates={templates}
            disabled={pending}
            onUse={async (template) => {
              const r = await request({
                type: 'canvasFromTemplate',
                featureId: feature.id,
                templateId: template.id,
                canvasId: crypto.randomUUID(),
              });
              if (r.canvas) {
                setSelected(r.canvas.id);
                setPicker(false);
              }
            }}
          />
        </Modal>
      )}
      {savingTemplate && (
        <Modal
          title="Enregistrer dans l’Atelier"
          subtitle="Une copie réutilisable dans tes autres sessions. Le Canvas actuel reste indépendant."
          onClose={() => {
            if (!pending) setSavingTemplate(false);
          }}
        >
          <label className="field">
            <span>Nom du modèle</span>
            <input
              maxLength={120}
              value={templateTitle}
              onChange={(e) => setTemplateTitle(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea
              maxLength={300}
              value={templateDescription}
              onChange={(e) => setTemplateDescription(e.target.value)}
            />
          </label>
          <p className="field-help">
            Le contenu actuel sera copié, y compris les informations que tu y as ajoutées.
          </p>
          <button
            className="button primary"
            disabled={pending || !templateTitle.trim()}
            onClick={async () => {
              const r = await request({
                type: 'canvasTemplateSave',
                id: crypto.randomUUID(),
                expectedRevision: 0,
                value: { ...canvasValue(canvas!), title: templateTitle },
                description: templateDescription,
              });
              if (!r.error) setSavingTemplate(false);
            }}
          >
            <Save size={16} />
            Enregistrer le modèle
          </button>
        </Modal>
      )}
    </aside>
  );
}

export function CanvasLibraryUI({
  state,
  dispatch,
  onOpenSession,
  onDirtyChange,
}: {
  state: StudioState;
  dispatch: Dispatch;
  onOpenSession: (id: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { request, pending, error, notice } = useCanvasRequests(dispatch);
  const [templates, setTemplates] = useState(bundledCanvasTemplates);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [using, setUsing] = useState<CanvasTemplate>();
  const [editing, setEditing] = useState<CanvasTemplate>();
  const [dirty, setDirty] = useState(false);
  const [target, setTarget] = useState('');
  const [deleting, setDeleting] = useState<CanvasTemplate>();
  const available = state.features.filter((f) => !f.archived);
  const disabled = !isHosted || !state.workspace.trusted;
  const load = async () => {
    const r = await request({ type: 'canvasLibrary' });
    if (r.templates) setTemplates(r.templates);
  };
  useEffect(() => {
    if (isHosted) void load();
  }, []);
  const filtered = templates.filter(
    (t) =>
      (kind === 'all' || t.kind === kind) &&
      `${t.title} ${t.description}`
        .toLocaleLowerCase('fr')
        .includes(search.toLocaleLowerCase('fr')),
  );
  return (
    <div className="page canvas-library-page">
      <header className="canvas-library-heading">
        <div>
          <span className="eyebrow">ATELIER · CANVAS</span>
          <h1>De bonnes idées, prêtes à repartir.</h1>
          <p>
            Tes documents, tableaux et prototypes réutilisables. Une copie indépendante pour chaque
            session.
          </p>
        </div>
        <button
          className="button primary"
          disabled={disabled || pending}
          onClick={() =>
            setEditing({
              id: crypto.randomUUID(),
              revision: 0,
              updatedAt: new Date().toISOString(),
              title: 'Mon modèle',
              kind: 'document',
              content: '',
              cards: [],
              description: '',
            })
          }
        >
          <Plus size={16} />
          Créer un modèle
        </button>
      </header>
      <div className="canvas-library-guide">
        <div>
          <LayoutTemplate size={20} />
          <strong>1. Choisis un modèle</strong>
          <span>Fourni ou créé par toi</span>
        </div>
        <div>
          <PanelsTopLeft size={20} />
          <strong>2. Ouvre-le dans une session</strong>
          <span>Copilot et toi, sur le même support</span>
        </div>
        <div>
          <Check size={20} />
          <strong>3. Garde ce qui fonctionne</strong>
          <span>Enregistre une nouvelle version dans l’Atelier</span>
        </div>
      </div>
      {error && (
        <p className="canvas-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="canvas-library-filters">
        <label className="search-field">
          <Search size={16} />
          <input
            placeholder="Rechercher un modèle…"
            aria-label="Rechercher un modèle Canvas"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="canvas-editor-tabs" role="group" aria-label="Types de Canvas">
          {(['all', 'document', 'board', 'html'] as const).map((value) => (
            <button key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>
              {value === 'all' ? 'Tous' : canvasKindLabels[value]}
            </button>
          ))}
        </div>
        <button className="text-button" disabled={pending} onClick={() => void load()}>
          Actualiser
        </button>
      </div>
      <TemplateCards
        templates={filtered}
        disabled={disabled || pending}
        onUse={(t) => {
          setUsing(t);
          setTarget(available[0]?.id ?? '');
        }}
      />
      {!filtered.length && (
        <p className="canvas-no-results">Aucun modèle ne correspond à cette recherche.</p>
      )}
      {templates.some((t) => !t.bundled) && (
        <section className="canvas-personal-models">
          <h2>Gérer mes modèles</h2>
          {templates
            .filter((t) => !t.bundled)
            .map((t) => (
              <div key={t.id}>
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {canvasKindLabels[t.kind]} · version {t.revision}
                  </small>
                </div>
                <button
                  className="button secondary small"
                  disabled={disabled || pending}
                  onClick={() => setEditing(t)}
                >
                  Modifier
                </button>
                <button
                  className="icon-button"
                  aria-label={`Supprimer le modèle ${t.title}`}
                  disabled={disabled || pending}
                  onClick={() => setDeleting(t)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
        </section>
      )}
      {using && (
        <Modal
          title={`Utiliser « ${using.title} »`}
          subtitle="La session choisie recevra une copie. Les autres sessions ne seront pas modifiées."
          onClose={() => {
            if (!pending) setUsing(undefined);
          }}
        >
          <label className="field">
            <span>Session de destination</span>
            <select
              aria-label="Session de destination"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              {available.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.title}
                </option>
              ))}
            </select>
          </label>
          {!available.length && <p>Crée d’abord une session pour y ouvrir ce Canvas.</p>}
          <button
            className="button primary"
            disabled={!target || pending}
            onClick={async () => {
              const r = await request({
                type: 'canvasFromTemplate',
                featureId: target,
                templateId: using.id,
                canvasId: crypto.randomUUID(),
              });
              if (!r.error) {
                setUsing(undefined);
                onOpenSession(target);
              }
            }}
          >
            <Plus size={16} />
            Ouvrir une copie dans la session
          </button>
        </Modal>
      )}
      {editing && (
        <Modal
          title={editing.revision ? 'Modifier le modèle' : 'Créer un modèle'}
          subtitle="Les copies déjà ouvertes dans tes sessions conserveront leur contenu."
          wide
          onClose={() => {
            if (!pending && !dirty) setEditing(undefined);
          }}
        >
          {!editing.revision && (
            <label className="field">
              <span>Type de Canvas</span>
              <select
                aria-label="Type de Canvas"
                disabled={dirty}
                value={editing.kind}
                onChange={(e) => setEditing({ ...editing, kind: e.target.value as CanvasKind })}
              >
                {Object.entries(canvasKindLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <CanvasEditor
            key={`${editing.id}:${editing.kind}`}
            canvas={{ ...editing, author: 'human', createdAt: editing.updatedAt, history: [] }}
            disabled={disabled}
            busy={pending}
            onDirtyChange={(value) => {
              setDirty(value);
              onDirtyChange(value);
            }}
            onSave={async (value, revision) => {
              const r = await request({
                type: 'canvasTemplateSave',
                id: editing.id,
                expectedRevision: revision,
                value,
                description: editing.description,
              });
              if (r.templates) {
                setTemplates(r.templates);
                setEditing(undefined);
                setDirty(false);
                onDirtyChange(false);
              }
              return !r.error;
            }}
          />
          {dirty && (
            <p className="field-help">Enregistre ou abandonne ta saisie avant de fermer.</p>
          )}
        </Modal>
      )}
      {deleting && (
        <Modal
          title="Supprimer ce modèle ?"
          subtitle={`« ${deleting.title} » sera retiré de l’Atelier. Les copies dans tes sessions resteront disponibles.`}
          onClose={() => {
            if (!pending) setDeleting(undefined);
          }}
        >
          <button
            className="button danger"
            disabled={pending}
            onClick={async () => {
              const r = await request({
                type: 'canvasTemplateDelete',
                id: deleting.id,
                expectedRevision: deleting.revision,
              });
              if (r.templates) {
                setTemplates(r.templates);
                setDeleting(undefined);
              }
            }}
          >
            Supprimer le modèle
          </button>
        </Modal>
      )}
    </div>
  );
}
