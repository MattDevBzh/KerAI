import { slidePlan } from '../src/shared/powerPointFrames';
import { Sequence, SlideReview, type Brief } from './SlideControls';
import { layoutHints } from '../src/shared/powerPointLayouts';
import { TemplateSlides, TemplateSummary, type Arrangement } from './TemplatePreview';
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
  adjustable,
  type OutputScope,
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
type Version = Arrangement & { brief: Brief; draft: PresentationDraft; saved: boolean };
type Project = {
  example?: StyleSample;
  scope?: OutputScope;
  free?: boolean;
  sequence?: number[];
  artwork?: boolean;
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
  const [reviewed, setReviewed] = useState<Version>();
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<'generate' | 'save'>();
  const pending = useRef<
    | {
        id: string;
        format: PresentationFormat;
        cancelled?: boolean;
        arrangement: Arrangement;
        brief: Brief;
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
  const scope = project.scope ?? 'full',
    artwork = project.artwork ?? true;
  const book = sample?.office?.book;
  const faithful = book && !project.free;
  const sequence = useMemo(() => project.sequence ?? [], [project.sequence]);
  const plan = useMemo(
    () => (book && faithful ? slidePlan(book, scope, sequence) : undefined),
    [book, faithful, sequence, scope],
  );
  const next: Arrangement = { sample, scope, artwork, changes: [], choices: [] };
  const arrangement = version ?? next;
  const slides = format === 'pptx';
  const insert = scope === 'insert';
  const look = useMemo(
    () => draft?.look ?? { ...defaultLook(format), ...sample?.look },
    [draft?.look, format, sample],
  );
  const disabled = !!busy || reading;
  const dirty = !!busy || Object.values(projects).some((p) => p.version && !p.version.saved);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const update = (patch: Partial<Project>) =>
    setProjects((old) => ({ ...old, [format]: { ...old[format], ...patch } }));
  function revise(patch: Partial<PresentationDraft>, design: Partial<Arrangement> = {}) {
    if (!draft || !version) return;
    setStatus('');
    update({ version: { ...version, ...design, draft: { ...draft, ...patch }, saved: false } });
  }
  function detach(mode?: 'text') {
    setStatus('');
    update({
      ...(mode ? { mode } : { example: undefined }),
      sequence: [],
      ...(version?.sample?.office
        ? {
            version: {
              ...version,
              draft: { ...version.draft, slides: undefined },
              sample: undefined,
              changes: [],
              choices: [],
              saved: false,
            },
          }
        : {}),
    });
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
        const { format, arrangement } = active;
        const result = message.draft;
        if (result) {
          setReviewed(undefined);
          setProjects((old) => ({
            ...old,
            [format]: {
              ...old[format],
              previous: old[format]?.version,
              version: {
                ...arrangement,
                brief: active.brief,
                draft: { ...result, look: { ...result.look, ...arrangement.sample?.look } },
                saved: false,
              },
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
    pending.current = {
      id,
      format,
      arrangement: next,
      brief: { prompt, source: source?.text ?? '', model },
    };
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
    else update({ example: undefined, sequence: [], free: false });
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
            accept={
              kind === 'source'
                ? '.txt,.md'
                : slides
                  ? '.pptx,.potx'
                  : format === 'docx'
                    ? '.docx,.dotx'
                    : '.md'
            }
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
              else detach();
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>
    );
  }
  const usableModel = model.trim();
  const modelValid = !usableModel || /^[a-zA-Z0-9._:/-]{1,120}$/.test(usableModel);
  const ok =
    trusted &&
    isHosted &&
    !!prompt.trim() &&
    (!useFile || !!example) &&
    !disabled &&
    (!faithful || !!plan) &&
    modelValid;
  return (
    <section className="pres" aria-label="Assistant Présentation">
      <header className="pres-head">
        <div>
          <h1>Assistant Présentation</h1>
          <p>Pars de ta charte ou décris un style. Copilot rédige, tu choisis la mise en page.</p>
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
          {format !== 'md' && (
            <fieldset disabled={disabled}>
              <legend>Livrable</legend>
              <div className="pres-switch pres-scope">
                {(['full', 'insert'] as const).map((id) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={id === scope}
                    onClick={() => {
                      if (scope === id) return;
                      update({
                        scope: id,
                        sequence: [],
                        ...(version
                          ? { version: { ...version, scope: id, choices: [], saved: false } }
                          : {}),
                      });
                      setStatus('');
                    }}
                  >
                    {id === 'insert'
                      ? slides
                        ? 'Diapositives à intégrer'
                        : 'Extrait à intégrer'
                      : slides
                        ? 'Présentation complète'
                        : 'Document complet'}
                  </button>
                ))}
              </div>
              <small>
                {insert
                  ? slides
                    ? faithful || draft?.slides
                      ? 'Sans couverture supplémentaire ni pagination. Copie les pages en conservant la mise en forme source.'
                      : 'Le titre # et son court sous-titre sont omis avant les sections ##. Aucune pagination ajoutée. Copie les diapositives en conservant la mise en forme source.'
                    : 'Sans titre principal, en-tête ou pied de page ajouté.'
                  : slides
                    ? 'Couverture et diapositives de contenu dans un PowerPoint modifiable.'
                    : 'Titre, sections et habillage des pages du document.'}
              </small>
            </fieldset>
          )}
          <fieldset disabled={disabled}>
            <legend>Style visuel</legend>
            <div className="pres-switch">
              <button
                type="button"
                aria-pressed={!useFile}
                onClick={() => {
                  detach('text');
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
                    : slides
                      ? 'PowerPoint .pptx ou .potx. Les textes, les images et le fichier du modèle restent locaux. Copilot reçoit la structure de page et les contraintes des zones.'
                      : 'Word .docx ou .dotx. Le modèle est traité localement et ses textes sont écartés.'}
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
                {sample?.office && (
                  <TemplateSummary
                    office={sample.office}
                    artwork={artwork}
                    change={(artwork) => {
                      update({
                        artwork,
                        ...(version?.sample === sample
                          ? { version: { ...version, artwork, saved: false } }
                          : {}),
                      });
                      setStatus('');
                    }}
                  />
                )}
                {book && (
                  <>
                    <div className="pres-switch">
                      <button
                        type="button"
                        aria-pressed={!!faithful}
                        onClick={() => update({ free: false })}
                      >
                        Fidèle au modèle
                      </button>
                      <button
                        type="button"
                        aria-pressed={!faithful}
                        onClick={() => update({ free: true })}
                      >
                        Adaptation libre
                      </button>
                    </div>
                    {faithful ? (
                      <Sequence
                        key={sample?.name + scope}
                        book={book}
                        sequence={sequence}
                        scope={scope}
                        valid={!!plan}
                        change={(sequence) => update({ sequence })}
                      />
                    ) : (
                      <small>
                        Placement automatique du Markdown, avec dispositions supplémentaires. Les
                        tableaux du modèle sont écartés.
                      </small>
                    )}
                    {draft && (
                      <small>Le mode et la sélection s’appliquent à la prochaine génération.</small>
                    )}
                  </>
                )}
                {sample && draft && format !== 'md' && !draft.slides && !faithful && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => revise({ look: { ...look, ...sample.look } }, next)}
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
            <label>
              Modèle Copilot
              {models.length > 0 ? (
                <select value={usableModel} onChange={(e) => setModel(e.target.value)}>
                  <option value="">Par défaut dans Copilot</option>
                  {usableModel && !models.some((m) => m.id === usableModel) && (
                    <option value={usableModel}>{usableModel} · hors catalogue</option>
                  )}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <input
                    className="pres-model"
                    placeholder="Par défaut dans Copilot"
                    value={model}
                    maxLength={120}
                    onChange={(e) => setModel(e.target.value)}
                  />
                  <small>
                    Catalogue indisponible. Tu peux saisir l’identifiant exact du modèle Copilot ou
                    laisser le champ vide.
                  </small>
                </>
              )}
              {!modelValid && <small role="alert">Identifiant Copilot invalide.</small>}
            </label>
          </fieldset>
          <small>
            Copilot reçoit{' '}
            {[
              'ta demande',
              format !== 'md' && 'le type de livrable',
              sample?.office?.book && 'les dispositions disponibles',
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
                    ...(format === 'md'
                      ? {}
                      : {
                          composition: {
                            scope,
                            ...(plan
                              ? { plan }
                              : sample?.office?.book
                                ? { layouts: layoutHints(sample.office.book) }
                                : {}),
                          },
                        }),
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
            <h2>
              {draft ? 'Brouillon' : faithful ? 'Pages du modèle' : 'Exemple de mise en page'}
            </h2>
            {draft && (
              <>
                <button
                  className="button secondary"
                  disabled={disabled}
                  onClick={() => setEditing((v) => !v)}
                >
                  {editing ? 'Aperçu' : draft.slides ? 'Modifier les zones' : 'Modifier le texte'}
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
              slides={slides && !version?.sample?.office}
              disabled={disabled}
              change={(patch) =>
                revise(
                  { look: { ...look, ...patch } },
                  {
                    changes: adjustable.filter(
                      (key) => version?.changes.includes(key) || key in patch,
                    ),
                  },
                )
              }
            />
          )}
          {version && draft && (
            <small>
              Copilot ·{' '}
              {draft.actualModel
                ? 'modèle utilisé ' + draft.actualModel
                : 'modèle utilisé non communiqué'}
              {version.brief.model && version.brief.model !== draft.actualModel
                ? ' · demandé ' + version.brief.model
                : ''}
            </small>
          )}
          {version?.sample?.office && (
            <small>
              Modèle appliqué · {version.sample.name}
              {version.sample !== sample ? ' · Le nouveau modèle reste à appliquer.' : ''}
            </small>
          )}
          {draft &&
            format !== 'md' &&
            (!version?.sample?.office?.book || version.changes.length > 0) &&
            lowContrast(look) && (
              <p role="status">
                Le contraste est faible. Utilise « Ajuster le style » pour changer les couleurs.
              </p>
            )}
          {draft && editing && !draft.slides ? (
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
                  {insert
                    ? 'Chaque ## démarre une diapositive à intégrer.'
                    : 'Un titre # crée la couverture. Chaque ## démarre une nouvelle diapositive.'}
                </small>
              )}
            </label>
          ) : arrangement.sample?.office?.book ? (
            <TemplateSlides
              key={String(!!draft) + arrangement.sample.name}
              draft={
                draft ?? {
                  look,
                  content:
                    '# Revue de projet\n\nCap sur le prochain trimestre\n\n## Le pilote en chiffres\n\n- 3 — Équipes\n- 42 — Participants\n- 6 — Ateliers\n\n## Deux priorités\n\n- Déploiement — Ouvrir le service à tous\n- Formation — Accompagner les équipes',
                }
              }
              arrangement={arrangement}
              disabled={disabled}
              browse={!draft && faithful ? sequence : undefined}
              edit={draft?.slides && editing ? revise : undefined}
              select={draft && !draft.slides ? (choices) => revise({}, { choices }) : undefined}
            />
          ) : (
            <Preview
              key={format + Boolean(draft)}
              format={format}
              arrangement={arrangement}
              content={draft?.content ?? examples[format]}
              look={look}
            />
          )}
          {!draft && (
            <small>
              {faithful
                ? 'Aperçu local du modèle. Seules les données de ta demande et de ta source alimentent le brouillon.'
                : 'Exemple local. Le contenu de ta présentation apparaîtra ici après génération.'}
            </small>
          )}
          {version && draft && slides && (
            <SlideReview
              book={version.sample?.office?.book}
              choices={version.choices}
              draft={draft}
              scope={version.scope}
              brief={version.brief}
              changes={version.changes}
              checked={version === reviewed}
              confirm={(v) => setReviewed(v ? version : undefined)}
              disabled={disabled}
            />
          )}
          {draft && (
            <div className="pres-save">
              {previous && (
                <button
                  className="text-button"
                  disabled={disabled}
                  onClick={() => {
                    update({
                      version: previous,
                      previous: version,
                      scope: previous.scope,
                      sequence: [],
                      free: !previous.draft.slides,
                      artwork: previous.artwork,
                      example: previous.sample,
                      mode: previous.sample ? 'file' : 'text',
                    });
                    setStatus('');
                    setEditing(false);
                  }}
                >
                  Intervertir les deux versions
                </button>
              )}
              <button
                className="button primary"
                disabled={
                  disabled ||
                  !draft.content.trim() ||
                  draft.content.length > presentationLimits.content ||
                  (slides && version !== reviewed) ||
                  draft.slides?.some((page) => !page.values.some((v) => v.trim()))
                }
                onClick={() =>
                  request({
                    action: 'save',
                    format,
                    draft,
                    ...(format === 'md'
                      ? {}
                      : {
                          office: {
                            scope: arrangement.scope,
                            ...(arrangement.sample?.office
                              ? {
                                  reference: {
                                    data: arrangement.sample.office.data,
                                    artwork: arrangement.artwork,
                                    choices: arrangement.choices,
                                    changes: arrangement.changes,
                                  },
                                }
                              : {}),
                          },
                        }),
                  })
                }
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
  arrangement,
  content,
  look,
}: {
  format: PresentationFormat;
  arrangement: Arrangement;
  content: string;
  look: PresentationLook;
}) {
  const [page, setPage] = useState(0);
  const { scope, sample, artwork } = arrangement;
  const word = sample?.office?.word;
  const logo = word?.logo && artwork && sample?.office?.images[word.logo];
  const padding = word
    ? [word.margins.top, word.margins.right, word.margins.bottom, word.margins.left]
        .map((d) => Math.min(40, (d * 100) / word.width) + '%')
        .join(' ')
    : undefined;
  const head = scope === 'full' && word?.header;
  const slides = useMemo(
    () => (format === 'pptx' ? presentationSlides({ content, look }, scope) : []),
    [format, content, look, scope],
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
        <div
          className={'pres-paper ' + format}
          style={{ padding, aspectRatio: word ? word.width / word.height : undefined }}
        >
          {head && (
            <div
              className="pres-letterhead"
              style={{
                borderColor:
                  word?.border && /^[a-f0-9]{6}$/i.test(word.border)
                    ? '#' + word.border
                    : undefined,
              }}
            >
              {logo && <img src={logo} alt="Logo du modèle" />}
            </div>
          )}
          <div style={{ columnCount: word?.columns }}>
            <Markdown
              remarkPlugins={[remarkGfm]}
              components={{
                img: ({ alt }) => <span>{alt}</span>,
                a: ({ children }) => <span className="pres-link">{children}</span>,
                h1: ({ children }) => <h3>{children}</h3>,
                h2: ({ children }) => <h4>{children}</h4>,
              }}
            >
              {scope === 'insert' ? content.replace(/^# [^\r\n]+\r?\n+(?=[\s\S]*\S)/, '') : content}
            </Markdown>
          </div>
          {scope === 'full' && word?.footer && <div className="pres-letterend">1</div>}
        </div>
      )}
    </div>
  );
});
