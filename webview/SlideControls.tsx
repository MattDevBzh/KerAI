import { useMemo, useState } from 'react';
import { ArrowUp, Plus, X } from 'lucide-react';
import {
  fields,
  isCrowded,
  nativeDesigns,
  slideText,
  textBudget,
} from '../src/shared/powerPointFrames';
import {
  designNames,
  planSlides,
  type PowerPointBook,
  type PlannedSlide,
  type SlideDesign,
} from '../src/shared/powerPointLayouts';
import { presentationSlides } from '../src/shared/presentation';
import { reviewSource, reviewPages } from '../src/shared/slideReview';
import {
  presentationLimits,
  type PresentationDraft,
  type OutputScope,
  type StyleKey,
} from '../src/shared/presentation';

export function pageLabel(d: SlideDesign, id: number) {
  const count = fields(d).filter((s) => s.cell).length;
  return (
    (d.source ? 'Diapo ' + d.source : 'Masque ' + (id + 1)) +
    ' · ' +
    (count
      ? 'Tableau · ' + count + ' cellules'
      : designNames[d.kind] + ' · ' + fields(d).length + ' zones')
  );
}
export function Sequence({
  book,
  scope,
  sequence,
  change,
  valid,
}: {
  book: PowerPointBook;
  scope: OutputScope;
  sequence: number[];
  change: (ids: number[]) => void;
  valid: boolean;
}) {
  const ids = nativeDesigns(book, scope);
  const [picked, setPicked] = useState(-1);
  const current = ids.includes(picked) ? picked : ids[0];
  return (
    <div className="pres-sequence">
      <strong>
        {sequence.length
          ? 'Ordre imposé · ' + sequence.length + ' / 40'
          : 'Choix des pages par Copilot'}
      </strong>
      <small>
        Ajoute une ou plusieurs pages pour imposer leur ordre. Tu peux reprendre la même page
        plusieurs fois.
      </small>
      <div>
        <select
          aria-label="Page à reprendre"
          value={current}
          onChange={(e) => setPicked(Number(e.target.value))}
        >
          {ids.map((i) => (
            <option key={i} value={i}>
              {pageLabel(book.designs[i], i)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button secondary"
          disabled={sequence.length >= 40}
          aria-label="Ajouter cette page"
          onClick={() => change([...sequence, current])}
        >
          <Plus size={16} />
          Ajouter
        </button>
      </div>
      {!!sequence.length && (
        <ol>
          {sequence.map((id, i) => (
            <li key={i}>
              <span>
                {i + 1}. {pageLabel(book.designs[id], id)}
              </span>
              <button
                type="button"
                className="icon-button"
                disabled={!i}
                aria-label={'Remonter la page ' + (i + 1)}
                onClick={() => {
                  const next = [...sequence];
                  [next[i - 1], next[i]] = [next[i], next[i - 1]];
                  change(next);
                }}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={'Retirer la page ' + (i + 1)}
                onClick={() => change(sequence.filter((_, k) => k !== i))}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ol>
      )}
      {ids.length <= 40 && (
        <button
          type="button"
          className="text-button"
          onClick={() => change(sequence.length ? [] : ids)}
        >
          {sequence.length
            ? 'Confier le choix à Copilot'
            : 'Reprendre toutes les pages dans l’ordre'}
        </button>
      )}
      {!valid && <small role="alert">Choisis au maximum 40 pages et 600 zones distinctes.</small>}
    </div>
  );
}

const slotNames = { heading: 'Intertitre', value: 'Chiffre', label: 'Libellé', text: 'Texte' };
export function ZoneEditor({
  book,
  draft,
  current,
  disabled,
  edit,
  changes,
}: {
  book: PowerPointBook;
  draft: PresentationDraft;
  current: PlannedSlide;
  disabled: boolean;
  edit: (patch: Partial<PresentationDraft>) => void;
  changes: StyleKey[];
}) {
  return (
    <div className="pres-fields">
      {fields(current.design).map((s, k) => {
        const value = current.values.get(s.index) ?? '';
        const size = k ? 'bodySize' : 'titleSize';
        const pt = changes.includes(size) ? draft.look[size] : s.size;
        const { capacity } = textBudget(s, book, pt);
        const label = s.cell
          ? `Tableau ${s.cell[0]} · L${s.cell[1]} C${s.cell[2]}`
          : k
            ? slotNames[s.role ?? 'text'] + (s.group ? ' ' + s.group : '')
            : 'Titre';
        return (
          <label key={k}>
            <span>
              {k + 1}. {label}{' '}
              <small>
                {value.length} / ~{capacity}
              </small>
            </span>
            <textarea
              rows={capacity > 100 ? 3 : 1}
              value={value}
              aria-label={'Zone ' + (k + 1) + ' · ' + label}
              maxLength={12000}
              disabled={disabled}
              onChange={(event) => {
                const slides = draft.slides!.map((row, i) =>
                  i === current.row
                    ? {
                        ...row,
                        values: row.values.map((v, j) => (j === k ? event.target.value : v)),
                      }
                    : row,
                );
                edit({
                  slides,
                  content: slideText(slides, (id) => book.designs[id].kind === 'cover'),
                });
              }}
            />
            {isCrowded(value, s, book, pt) && (
              <small className="pres-error">Risque de débordement</small>
            )}
          </label>
        );
      })}
    </div>
  );
}

export type Brief = { prompt: string; source: string; model: string };
export function SlideReview({
  book,
  draft,
  scope,
  choices,
  brief,
  changes,
  checked,
  confirm,
  disabled,
}: {
  book?: PowerPointBook;
  choices: number[];
  draft: PresentationDraft;
  scope: OutputScope;
  brief: Brief;
  changes: StyleKey[];
  checked: boolean;
  confirm: (value: boolean) => void;
  disabled: boolean;
}) {
  const report = useMemo(() => {
    if (book)
      return reviewPages(
        planSlides(draft, scope, book, choices),
        book,
        draft,
        changes,
        brief.source,
        brief.prompt,
      );
    const text = presentationSlides(draft, scope)
      .map((p) => p.title + '\n' + p.body)
      .join('\n');
    return {
      ...reviewSource(brief.source, brief.prompt, text, []),
      dense: [],
      omitted: [],
      empty: [],
    };
  }, [book, draft, scope, changes, brief, choices]);
  const issues = [
    ['Valeurs non retrouvées', report.missing],
    ['Valeurs ajoutées', report.added],
    ['Lignes à comparer', report.unmatched],
    ['Texte dense · page.zone', report.dense],
    ['Zones vides · page.zone', report.empty],
    ['Objets exclus · pages', report.omitted],
  ] as const;
  const count = issues.reduce((n, [, items]) => n + items.length, 0);
  return (
    <div className="pres-review">
      <strong>Contrôle avant export</strong>
      {count === 0 ? (
        <small>Aucun écart détecté par les contrôles automatiques.</small>
      ) : (
        issues.map(
          ([label, items]) =>
            items.length > 0 && (
              <div key={label}>
                <b>
                  {label} ({items.length})
                </b>
                <div>{items.join(items === report.unmatched ? '\n' : ' · ')}</div>
              </div>
            ),
        )
      )}
      <details>
        <summary>Relire la demande et les données de cette version</summary>
        <pre>
          {brief.prompt}
          {brief.source && '\n\n' + brief.source}
        </pre>
      </details>
      <small>
        Comparaison locale des chiffres, dates, mots et lignes de tableau. Les reformulations et le
        sens des phrases restent à vérifier. Les dimensions du texte sont estimées.
      </small>
      {draft.slides?.some((p) => !p.values.some((v) => v.trim())) && (
        <small role="alert">Renseigne au moins une zone sur chaque diapositive.</small>
      )}
      {draft.content.length > presentationLimits.content && (
        <small role="alert">
          Le texte dépasse la limite de {presentationLimits.content} caractères.
        </small>
      )}
      <label>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => confirm(e.target.checked)}
        />
        J’ai vérifié le contenu et la mise en page
      </label>
    </div>
  );
}
