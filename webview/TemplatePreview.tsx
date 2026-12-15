import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Layers } from 'lucide-react';
import {
  designNames,
  pairedGroups,
  planSlides,
  type PlannedSlide,
  type PowerPointBook,
  type Rect,
  type SlideDesign,
} from '../src/shared/powerPointLayouts';
import type { PresentationDraft, OutputScope, StyleKey } from '../src/shared/presentation';
import type { StyleSample } from './presentationReference';

type Office = NonNullable<StyleSample['office']>;
export type Arrangement = {
  sample?: StyleSample;
  scope: OutputScope;
  artwork: boolean;
  choices: number[];
  changes: StyleKey[];
};
function label(d: SlideDesign) {
  return (
    designNames[d.kind] +
    (d.adapted ? ' adapté' : '') +
    ' · ' +
    (d.source ? 'diapo ' + d.source : 'masque') +
    ' · ' +
    pairedGroups(d.zones).length +
    ' zone' +
    (pairedGroups(d.zones).length > 1 ? 's' : '')
  );
}
const bounds = ({ x, y, w, h }: Rect): CSSProperties => ({
  left: x * 100 + '%',
  top: y * 100 + '%',
  width: w * 100 + '%',
  height: h * 100 + '%',
});

function Sheet({
  page,
  book,
  draft,
  images,
  changes,
  artwork,
}: {
  page: PlannedSlide;
  book: PowerPointBook;
  draft: PresentationDraft;
  images: Office['images'];
  changes: StyleKey[];
  artwork: boolean;
}) {
  const { design, values } = page;
  const { look } = draft;
  return (
    <div
      className="pres-sheet"
      style={{
        aspectRatio: book.width / book.height,
        backgroundColor:
          '#' + (changes.includes('paper') ? look.paper : (design.paper ?? 'FFFFFF')),
      }}
    >
      {design.art.map((item, k) => {
        const image = artwork && item.image && images[item.image];
        return (
          <span
            key={k}
            style={{
              ...bounds(item),
              background: item.fill ? '#' + item.fill : undefined,
              borderRadius: item.round ? '50%' : undefined,
            }}
          >
            {image && <img src={image} alt="" draggable={false} />}
          </span>
        );
      })}
      {[design.title, ...design.zones].map((s, k) => {
        const font = k ? 'font' : 'headingFont',
          size = k ? 'bodySize' : 'titleSize',
          color = k ? 'ink' : 'accent';
        const pt = changes.includes(size) ? look[size] : s.size;
        return (
          <span
            key={'slot' + s.index}
            style={{
              ...bounds(s),
              color: '#' + (changes.includes(color) ? look[color] : (s.color ?? '192E42')),
              fontWeight: s.bold ? 700 : 400,
              fontFamily: changes.includes(font) ? look[font] : (s.face ?? look[font]),
              textAlign: (!k && changes.includes('centered') ? look.centered : s.center)
                ? 'center'
                : 'left',
              fontSize: (pt * 1270000) / book.width + 'cqw',
            }}
          >
            {values.get(s.index)}
          </span>
        );
      })}
    </div>
  );
}
export function TemplateSlides({
  arrangement,
  draft,
  disabled,
  select,
}: {
  arrangement: Arrangement;
  draft: PresentationDraft;
  disabled: boolean;
  select?: (choices: number[]) => void;
}) {
  const { sample, choices, scope, artwork, changes } = arrangement;
  const office = sample!.office!;
  const book = office.book!;
  const [page, setPage] = useState(0);
  const slides = useMemo(
    () => planSlides(draft, scope, book, choices),
    [draft, scope, book, choices],
  );
  if (slides.length > 200)
    return (
      <p role="alert" className="pres-error">
        Le brouillon dépasse 200 diapositives. Réduis le contenu avant de l’enregistrer.
      </p>
    );
  const index = Math.min(page, slides.length - 1);
  const current = slides[index];
  const first = Math.max(0, Math.min(index - 2, slides.length - 5));
  const props = { draft, book, artwork, changes, images: office.images };
  const hasBody =
    current.design.zones.some((s) => !!current.values.get(s.index)) || !!current.warning;
  return (
    <div className="pres-preview pres-native">
      <div className="pres-layout">
        <Layers size={17} aria-hidden="true" />
        {select ? (
          <select
            aria-label="Disposition de la diapositive"
            value={choices[index] ?? -1}
            disabled={disabled}
            onChange={(event) => {
              const next = Array.from(
                { length: Math.min(slides.length, 200) },
                (_, i) => choices[i] ?? -1,
              );
              next[index] = Number(event.target.value);
              select(next);
            }}
          >
            <option value={-1}>Auto · {label(current.design)}</option>
            {book.designs.map((design, i) => (
              <option key={i} value={i} disabled={hasBody && !design.zones.length}>
                {label(design)}
              </option>
            ))}
          </select>
        ) : (
          <strong>{label(current.design)}</strong>
        )}
      </div>
      <Sheet {...props} page={current} />
      {current.warning && <small role="status">{current.warning}</small>}
      {slides.length > 1 && (
        <div className="pres-strip">
          {slides.slice(first, first + 5).map((slide, k) => (
            <button
              type="button"
              key={first + k}
              onClick={() => setPage(first + k)}
              aria-label={'Voir la diapositive ' + (first + k + 1)}
              aria-pressed={first + k === index}
              title={slide.title}
            >
              <Sheet {...props} page={slide} />
              <small>{first + k + 1}</small>
            </button>
          ))}
        </div>
      )}
      <div className="pres-pages">
        <button
          type="button"
          className="icon-button"
          aria-label="Diapositive précédente"
          disabled={!index}
          onClick={() => setPage(index - 1)}
        >
          <ArrowLeft size={16} />
        </button>
        <span>
          Diapositive {index + 1} sur {slides.length}
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label="Diapositive suivante"
          disabled={index >= slides.length - 1}
          onClick={() => setPage(index + 1)}
        >
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
export function TemplateSummary({
  office,
  artwork,
  change,
}: {
  office: Office;
  artwork: boolean;
  change: (v: boolean) => void;
}) {
  const { book, word } = office;
  return (
    <div className="pres-analysis">
      {book && (
        <>
          <strong>
            {book.designs.length} disposition{book.designs.length > 1 ? 's' : ''} · format d’origine
          </strong>
          <div>
            {Array.from(new Set(book.designs.map((d) => designNames[d.kind]))).map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          {book.skipped > 0 && (
            <small>
              Les tableaux, graphiques et SmartArt du modèle sont écartés. Vérifie les espaces
              libres dans l’aperçu.
            </small>
          )}
        </>
      )}
      {word && (
        <>
          <strong>Mise en page et styles Word</strong>
          <div>
            {[
              'Marges',
              word.header && 'En-tête',
              word.footer && 'Pied de page',
              word.columns > 1 && word.columns + ' colonnes',
              word.table && 'Tableau',
            ]
              .filter(Boolean)
              .map((tag) => (
                <span key={String(tag)}>{tag}</span>
              ))}
          </div>
        </>
      )}
      {(book?.hasImages || word?.header || word?.footer) && (
        <>
          <label>
            <input type="checkbox" checked={artwork} onChange={(e) => change(e.target.checked)} />
            Conserver les images et les logos
          </label>
          <small>
            Les images intégrées peuvent contenir du texte ou des données sensibles. Vérifie-les
            avant diffusion.
          </small>
        </>
      )}
    </div>
  );
}
