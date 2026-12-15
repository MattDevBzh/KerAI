import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AlignCenter,
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FileText,
  FileCode2,
  FileUp,
  Presentation,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ModelInfo } from '../src/shared/types';
import {
  defaultLook,
  presentationFonts,
  presentationFormats,
  presentationLimits,
  presentationSlides,
  type PresentationDraft,
  type PresentationFormat,
  type PresentationLook,
  type PresentationCommand,
} from '../src/shared/presentation';
import { documentFormatLabels } from '../src/shared/documentation';
import { isHosted, send, subscribe } from './bridge';
import { analyzeExample, readSource, type StyleSample } from './presentationReference';
import './presentation.css';

const icons = { docx: FileText, md: FileCode2, pptx: Presentation };
const hints = {
  docx: 'Note, rapport ou dossier',
  md: 'Guide ou documentation',
  pptx: 'Diapositives modifiables',
};
type Version = { draft: PresentationDraft; saved: boolean };
type Project = {
  example?: StyleSample;
  mode?: 'text' | 'file';
  instructions?: string;
  version?: Version;
  previous?: Version;
};
const examples = {
  docx: '# Revue de projet\n\n## Bilan de la période\n\nUne synthèse des résultats, suivie des points à trancher.\n\n## Prochaines étapes\n\n- Décisions attendues\n- Actions à engager',
  md: '# Guide de démarrage\n\n## Prérequis\n\n- [ ] Préparer son espace\n- [ ] Vérifier la configuration\n\n> Un repère pour les nouveaux arrivants.',
  pptx: '# Revue de projet\n\nRésultats et prochaines étapes\n\n## Bilan de la période\n\n- Résultats obtenus\n- Prochaines décisions',
};
const sampleIdeas = {
  docx: 'Des titres vert profond, une police classique et des paragraphes courts.',
  md: 'Un sommaire, des titres courts, une checklist et une citation de synthèse.',
  pptx: 'Une couverture sobre, un fond bleu nuit, du texte blanc et des titres turquoise.',
};

function lowContrast(look: PresentationLook) {
  const luminance = (value: string) => {
    const [r, g, b] = [0, 2, 4].map((i) => {
      const c = parseInt(value.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const paper = luminance(look.paper);
  return [look.accent, look.ink].some((color) => {
    const value = luminance(color);
    return (Math.max(value, paper) + 0.05) / (Math.min(value, paper) + 0.05) < 3;
  });
}

export const PresentationAssistant = memo(function PresentationAssistant({
  trusted,
  models,
  onDirty,
}: {
  trusted: boolean;
  models: ModelInfo[];
  onDirty: (value: boolean) => void;
}) {
  const [format, setFormat] = useState<PresentationFormat>('docx');
  const [projects, setProjects] = useState<Partial<Record<PresentationFormat, Project>>>({});
  const [source, setSource] = useState<{ name: string; text: string }>();
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<'generate' | 'save'>();
  const pending = useRef<
    | {
        id: string;
        format: PresentationFormat;
        cancelled?: boolean;
        look?: Partial<PresentationLook>;
      }
    | undefined
  >(undefined);
  const [showStyle, setShowStyle] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const project = projects[format] ?? {};
  const { example, version, previous } = project;
  const useFile = project.mode === 'file';
  const sample = useFile ? example : undefined;
  const draft = version?.draft;
  const look = useMemo(
    () => draft?.look ?? { ...defaultLook(format), ...sample?.look },
    [draft?.look, format, sample],
  );
  const disabled = !!busy || reading;
  const dirty = !!busy || Object.values(projects).some((p) => p.version && !p.version.saved);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const update = (patch: Partial<Project>) =>
    setProjects((old) => ({ ...old, [format]: { ...old[format], ...patch } }));
  function revise(patch: Partial<PresentationDraft>) {
    if (!draft) return;
    setStatus('');
    update({ version: { draft: { ...draft, ...patch }, saved: false } });
  }
  useEffect(
    () =>
      subscribe((message) => {
        const active = pending.current;
        if (!active || message.type !== 'presentationResult' || active.id !== message.requestId)
          return;
        pending.current = undefined;
        setBusy(undefined);
        setCancelled(false);
        if (message.cancelled || active.cancelled) {
          setStatus('Opération annulée. Ton travail est conservé.');
          return;
        }
        if (message.error) {
          setError(message.error);
          return;
        }
        const { format, look } = active;
        const result = message.draft;
        if (result) {
          setProjects((old) => ({
            ...old,
            [format]: {
              ...old[format],
              previous: old[format]?.version,
              version: { draft: { ...result, look: { ...result.look, ...look } }, saved: false },
            },
          }));
          setEditing(false);
          setStatus('Brouillon prêt. Relis le contenu avant de l’enregistrer.');
        } else if (message.saved) {
          setProjects((old) => {
            const item = old[format];
            return item?.version
              ? { ...old, [format]: { ...item, version: { ...item.version, saved: true } } }
              : old;
          });
          setStatus('Fichier enregistré.');
        }
      }),
    [],
  );
  function request(command: Exclude<PresentationCommand, { action: 'cancel' }>) {
    if (disabled || pending.current) return;
    const id = crypto.randomUUID();
    pending.current = { id, format, look: sample?.look };
    setError('');
    setStatus('');
    setBusy(command.action);
    setCancelled(false);
    send({ type: 'presentation', requestId: id, command });
  }
  async function read(file: File, kind: 'source' | 'example') {
    if (disabled) return;
    setReading(true);
    setError('');
    setStatus('');
    if (kind === 'source') setSource(undefined);
    else update({ example: undefined });
    try {
      if (kind === 'source') setSource({ name: file.name, text: await readSource(file) });
      else update({ example: await analyzeExample(file, format) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fichier illisible.');
    } finally {
      setReading(false);
    }
  }
  function picker(kind: 'example' | 'source') {
    const file = kind === 'source' ? source : example;
    const title =
      kind === 'example' ? 'Choisir un modèle .' + format : 'Ajouter une source .txt ou .md';
    return (
      <div className="pres-file">
        <label>
          <FileUp size={17} />
          <span>{file?.name ?? title}</span>
          <input
            type="file"
            aria-label={title}
            accept={kind === 'source' ? '.txt,.md' : '.' + format}
            disabled={disabled}
            onChange={(event) => {
              const f = event.target.files?.[0];
              event.target.value = '';
              if (f) void read(f, kind);
            }}
          />
        </label>
        {file && (
          <button
            type="button"
            className="icon-button"
            disabled={disabled}
            aria-label={kind === 'source' ? 'Retirer la source' : 'Retirer le modèle'}
            onClick={() => {
              setError('');
              if (kind === 'source') setSource(undefined);
              else update({ example: undefined });
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>
    );
  }
  const usableModel = models.some((m) => m.id === model) ? model : '';
  const ok = trusted && isHosted && !!prompt.trim() && (!useFile || !!example) && !disabled;
  return (
    <section className="pres" aria-label="Assistant Présentation">
      <header className="pres-head">
        <div>
          <h1>Assistant Présentation</h1>
          <p>Choisis un format, indique le style et confie la rédaction à GitHub Copilot.</p>
        </div>
      </header>
      <div className="pres-formats" role="group" aria-label="Format du document">
        {presentationFormats.map((id) => {
          const Icon = icons[id];
          return (
            <button
              type="button"
              key={id}
              disabled={disabled}
              aria-pressed={id === format}
              aria-label={documentFormatLabels[id]}
              onClick={() => {
                if (id === format) return;
                setFormat(id);
                setStatus('');
                setError('');
                setEditing(false);
                setShowStyle(false);
              }}
            >
              <Icon size={24} />
              <span>
                <strong>{documentFormatLabels[id]}</strong>
                <small>{hints[id]}</small>
              </span>
              {projects[id]?.version && !projects[id]?.version?.saved && (
                <span className="pres-unsaved" aria-label="Brouillon non enregistré" />
              )}
              {id === format && <Check size={16} />}
            </button>
          );
        })}
      </div>
      <div className="pres-columns">
        <div className="pres-brief">
          <fieldset disabled={disabled}>
            <legend>Style visuel</legend>
            <div className="pres-switch">
              <button
                type="button"
                aria-pressed={!useFile}
                onClick={() => {
                  update({ mode: 'text' });
                  setError('');
                }}
              >
                Décrire le style
              </button>
              <button
                type="button"
                aria-pressed={useFile}
                onClick={() => {
                  update({ mode: 'file' });
                  setError('');
                }}
              >
                Fichier exemple
              </button>
            </div>
            {useFile ? (
              <>
                {picker('example')}
                <small>
                  {format === 'md'
                    ? 'Seuls les types de blocs sont transmis. Le texte et les liens de l’exemple restent locaux.'
                    : 'Analyse locale des couleurs, polices compatibles, tailles et alignements. Le modèle, ses textes et ses images ne sont pas envoyés.'}
                </small>
                {sample && (
                  <div className="pres-extract">
                    {sample.structure?.join(' · ') ?? (
                      <>
                        <i style={{ backgroundColor: '#' + (sample.look.accent ?? look.accent) }} />
                        {[
                          sample.look.headingFont ?? sample.look.font,
                          sample.look.accent && '#' + sample.look.accent,
                          sample.look.titleSize && sample.look.titleSize + ' pt',
                          sample.look.aspect === 'standard'
                            ? '4:3'
                            : sample.look.aspect === 'wide'
                              ? '16:9'
                              : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Profil visuel reconnu'}
                      </>
                    )}
                  </div>
                )}
                {sample && draft && format !== 'md' && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => revise({ look: { ...look, ...sample.look } })}
                  >
                    Appliquer ce style au brouillon
                  </button>
                )}
              </>
            ) : (
              <textarea
                rows={3}
                value={project.instructions ?? ''}
                aria-label="Consignes visuelles"
                maxLength={presentationLimits.instructions}
                onChange={(e) => update({ instructions: e.target.value })}
                placeholder={sampleIdeas[format]}
              />
            )}
          </fieldset>
          <fieldset disabled={disabled}>
            <legend>Contenu</legend>
            <label>
              Que doit retenir ton public ?
              <textarea
                rows={5}
                value={prompt}
                maxLength={presentationLimits.prompt}
                required
                placeholder="Prépare un bilan pour le comité projet. Résume les résultats et termine par les décisions à prendre."
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
            {picker('source')}
            {source ? (
              <details>
                <summary>
                  Relire la source · {source.text.length.toLocaleString('fr-FR')} caractères
                </summary>
                <textarea
                  rows={7}
                  aria-label="Texte source"
                  value={source.text}
                  maxLength={presentationLimits.source}
                  onChange={(e) => setSource({ ...source, text: e.target.value })}
                />
              </details>
            ) : (
              <small>Facultatif. Tes notes brutes seront retravaillées selon ta demande.</small>
            )}
            {models.length > 0 && (
              <label>
                Modèle Copilot
                <select value={usableModel} onChange={(e) => setModel(e.target.value)}>
                  <option value="">Par défaut dans Copilot</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
          <small>
            Copilot reçoit{' '}
            {[
              'ta demande',
              source && 'le texte source',
              useFile
                ? format === 'md' && 'la structure Markdown'
                : project.instructions?.trim() && 'tes consignes visuelles',
            ]
              .filter(Boolean)
              .join(', ')}
            . Cette génération peut consommer des crédits Copilot en dehors du budget des sessions.
          </small>
          {!trusted && <p role="status">Approuve cet espace pour utiliser Copilot.</p>}
          {busy === 'generate' ? (
            <button
              className="button secondary"
              disabled={cancelled}
              onClick={() => {
                if (!pending.current) return;
                pending.current.cancelled = true;
                setCancelled(true);
                send({
                  type: 'presentation',
                  requestId: pending.current.id,
                  command: { action: 'cancel' },
                });
              }}
            >
              <Square size={13} />
              {cancelled ? 'Annulation…' : 'Arrêter la génération'}
            </button>
          ) : (
            <button
              className="button primary"
              disabled={!ok}
              onClick={() =>
                request({
                  action: 'generate',
                  input: {
                    format,
                    prompt,
                    instructions: useFile ? '' : (project.instructions ?? ''),
                    source: source?.text ?? '',
                    ...(sample?.structure ? { structure: sample.structure } : {}),
                    ...(usableModel ? { model: usableModel } : {}),
                  },
                })
              }
            >
              <Sparkles size={16} />
              {draft ? 'Générer une nouvelle version' : 'Générer avec Copilot'}
            </button>
          )}
          {reading && <p role="status">Lecture du fichier…</p>}
          {error && (
            <p role="alert" className="pres-error">
              {error}
            </p>
          )}
          {status && <p role="status">{status}</p>}
        </div>
        <div className="pres-output">
          <div className="pres-bar">
            <h2>{draft ? 'Brouillon' : 'Exemple de mise en page'}</h2>
            {draft && (
              <>
                <button
                  className="button secondary"
                  disabled={disabled}
                  onClick={() => setEditing((v) => !v)}
                >
                  {editing ? 'Aperçu' : 'Modifier le texte'}
                </button>
                {format !== 'md' && (
                  <button
                    className="button secondary"
                    disabled={disabled}
                    aria-expanded={showStyle}
                    onClick={() => setShowStyle(!showStyle)}
                  >
                    Ajuster le style
                  </button>
                )}
              </>
            )}
          </div>
          {draft && format !== 'md' && showStyle && (
            <LookControls
              look={look}
              slides={format === 'pptx'}
              disabled={disabled}
              change={(patch) => revise({ look: { ...look, ...patch } })}
            />
          )}
          {draft && format !== 'md' && lowContrast(look) && (
            <p role="status">
              Le contraste est faible. Utilise « Ajuster le style » pour changer les couleurs.
            </p>
          )}
          {draft && editing ? (
            <label>
              Contenu Markdown
              <textarea
                disabled={disabled}
                className="pres-editor"
                aria-label="Contenu du brouillon"
                value={draft.content}
                maxLength={presentationLimits.content}
                onChange={(e) => revise({ content: e.target.value })}
              />
              {format === 'pptx' && (
                <small>
                  Un titre # crée la couverture. Chaque ## démarre une nouvelle diapositive.
                </small>
              )}
            </label>
          ) : (
            <Preview
              key={format + Boolean(draft)}
              format={format}
              content={draft?.content ?? examples[format]}
              look={look}
            />
          )}
          {!draft && (
            <small>
              Exemple local. Le contenu de ta présentation apparaîtra ici après génération.
            </small>
          )}
          {draft && (
            <div className="pres-save">
              {previous && (
                <button
                  className="text-button"
                  disabled={disabled}
                  onClick={() => {
                    update({ version: previous, previous: version });
                    setStatus('');
                    setEditing(false);
                  }}
                >
                  Intervertir les deux versions
                </button>
              )}
              <button
                className="button primary"
                disabled={disabled || !draft.content.trim()}
                onClick={() => request({ action: 'save', format, draft })}
              >
                <Download size={16} />
                {busy === 'save' ? 'Enregistrement…' : 'Enregistrer en .' + format}
              </button>
            </div>
          )}
          {busy === 'generate' && <p role="status">Copilot prépare le document…</p>}
          <small>
            Les brouillons restent dans cet onglet jusqu’à sa fermeture. L’aperçu est indicatif.
          </small>
        </div>
      </div>
    </section>
  );
});

function LookControls({
  look,
  change,
  disabled,
  slides,
}: {
  look: PresentationLook;
  change: (patch: Partial<PresentationLook>) => void;
  disabled: boolean;
  slides: boolean;
}) {
  return (
    <fieldset className="pres-look" disabled={disabled}>
      {(['accent', 'paper', 'ink'] as const).map((field, i) => (
        <label key={field}>
          {['Titres', 'Fond', 'Texte'][i]}
          <input
            type="color"
            value={'#' + look[field]}
            onChange={(e) => change({ [field]: e.target.value.slice(1) })}
          />
        </label>
      ))}
      {(['headingFont', 'font'] as const).map((field, i) => (
        <label key={field}>
          {i ? 'Police du texte' : 'Police des titres'}
          <select value={look[field]} onChange={(e) => change({ [field]: e.target.value })}>
            {presentationFonts.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      ))}
      {(['titleSize', 'bodySize'] as const).map((field, i) => (
        <label key={field}>
          {i ? 'Corps' : 'Titres'} · {look[field]} pt
          <input
            type="range"
            min={i ? 8 : 12}
            max={i ? 32 : 56}
            value={look[field]}
            onChange={(e) => change({ [field]: Number(e.target.value) })}
          />
        </label>
      ))}
      <button
        className="button secondary"
        aria-pressed={look.centered}
        onClick={() => change({ centered: !look.centered })}
      >
        <AlignCenter size={15} />
        Centrer les titres
      </button>
      {slides && (
        <label>
          Proportions
          <select
            value={look.aspect}
            onChange={(e) => change({ aspect: e.target.value as PresentationLook['aspect'] })}
          >
            <option value="wide">16:9</option>
            <option value="standard">4:3</option>
          </select>
        </label>
      )}
    </fieldset>
  );
}

const Preview = memo(function Preview({
  format,
  content,
  look,
}: {
  format: PresentationFormat;
  content: string;
  look: PresentationLook;
}) {
  const [page, setPage] = useState(0);
  const slides = useMemo(
    () => (format === 'pptx' ? presentationSlides({ content, look }) : []),
    [format, content, look],
  );
  const i = Math.max(0, Math.min(slides.length - 1, page));
  const slide = slides[i];
  const style = {
    '--paper': '#' + look.paper,
    '--ink': '#' + look.ink,
    '--heading': '#' + look.accent,
    '--titleFont': look.headingFont,
    '--bodyFont': look.font,
    '--titleSize': look.titleSize,
    '--bodySize': look.bodySize,
    '--align': look.centered ? 'center' : 'left',
    '--aspect': look.aspect === 'standard' ? '4 / 3' : '16 / 9',
  } as CSSProperties;
  return (
    <div className="pres-preview" style={style}>
      {slide ? (
        <>
          <div className={'pres-slide' + (slide.cover ? ' cover' : '')}>
            <div>
              <h3>{slide.title}</h3>
              <p>{slide.body}</p>
            </div>
          </div>
          <div className="pres-pages">
            <button
              type="button"
              className="icon-button"
              aria-label="Diapositive précédente"
              disabled={!i}
              onClick={() => setPage(i - 1)}
            >
              <ArrowLeft size={16} />
            </button>
            <span>
              Diapositive {i + 1} sur {slides.length}
            </span>
            <button
              className="icon-button"
              type="button"
              aria-label="Diapositive suivante"
              disabled={i === slides.length - 1}
              onClick={() => setPage(i + 1)}
            >
              <ArrowRight size={16} />
            </button>
          </div>
        </>
      ) : (
        <div className={'pres-paper ' + format}>
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{
              img: ({ alt }) => <span>{alt}</span>,
              a: ({ children }) => <span className="pres-link">{children}</span>,
              h1: ({ children }) => <h3>{children}</h3>,
              h2: ({ children }) => <h4>{children}</h4>,
            }}
          >
            {content}
          </Markdown>
        </div>
      )}
    </div>
  );
});
