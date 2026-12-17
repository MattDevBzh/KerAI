import type { PlannedSlide, PowerPointBook } from './powerPointLayouts';
import { fields, isCrowded } from './powerPointFrames';
import type { PresentationDraft, StyleKey } from './presentation';

// Local comparison only. Preserve signs, units, complete dates and word
// boundaries. This flags candidates for review, it cannot certify meaning.
const fold = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/−/g, '-');
function quantities(text: string) {
  const found = new Map<string, string>();
  for (const [raw] of text.matchAll(
    /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}(?:er)?[ \u00a0\u202f]+(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)(?:[ \u00a0\u202f]+\d{4})?|[+−-]?\d+(?:[ \u00a0\u202f]\d{3}\b)*(?:[.,]\d+)?(?:[ \u00a0\u202f]*(?:%|[kMG]?[€£$]|(?:EUR|USD|jours?|mois|heures?|min|k?m[²³]?|kg|MW|kWh|ms)\b))?/giu,
  )) {
    found.set(fold(raw).replace(/\s/g, '').replace(',', '.'), raw);
  }
  return found;
}
const terms = (s: string) => fold(s).match(/[\p{L}\d]+/gu) ?? [];
const strip = (s: string) =>
  s.replace(/^[ \t]*(?:[-*+•]|\d+[.)])[ \t]+/gm, '').replace(/[*_`]/g, '');
export function reviewSource(source: string, prompt: string, text: string, tableRows: string[][]) {
  const expected = quantities(strip(source || prompt)),
    actual = quantities(strip(text)),
    allowed = quantities(strip(prompt));
  const missing = [...expected].filter(([key]) => !actual.has(key)).map(([, v]) => v);
  const added = [...actual]
    .filter(([key]) => !expected.has(key) && !allowed.has(key))
    .map(([, v]) => v);
  const vocabulary = new Set(terms(text));
  const rows = new Set(
    tableRows.map((row) => row.map((x) => fold(x).replace(/\s/g, '')).join('|')),
  );
  const unmatched: string[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const line = strip(raw).trim();
    if (!line || /^[\s|:-]+$/.test(line)) continue;
    const cells = line.replace(/^\||\|$/g, '').split('|');
    if (cells.length > 1) {
      if (!rows.has(cells.map((x) => fold(x).replace(/\s/g, '')).join('|'))) unmatched.push(raw);
      continue;
    }
    const words = terms(line).filter((w) => w.length >= 4 && !/^\d+$/.test(w));
    if (words.length && words.filter((w) => vocabulary.has(w)).length < Math.ceil(words.length / 2))
      unmatched.push(raw);
  }
  return { missing, added, unmatched };
}
export function reviewPages(
  pages: PlannedSlide[],
  book: PowerPointBook,
  draft: PresentationDraft,
  changes: StyleKey[],
  source: string,
  prompt: string,
) {
  const tableRows: string[][] = [];
  const dense: string[] = [],
    omitted: string[] = [],
    empty: string[] = [];
  const paragraphs: string[] = [];
  for (const [k, page] of pages.entries()) {
    if (
      page.design.omitted ||
      (!draft.slides && (page.design.cells.length || page.design.title.cell))
    )
      omitted.push(String(k + 1));
    const rows = new Map<string, string[]>();
    for (const [index, s] of fields(page.design).entries()) {
      if (!draft.slides && s.cell) continue;
      const value = page.values.get(s.index) ?? '';
      const size = index ? 'bodySize' : 'titleSize';
      if (isCrowded(value, s, book, changes.includes(size) ? draft.look[size] : s.size))
        dense.push(`${k + 1}.${index + 1}`);
      if (!value.trim()) empty.push(`${k + 1}.${index + 1}`);
      paragraphs.push(value);
      if (s.cell) {
        const id = s.cell.slice(0, 2).join('.');
        if (!rows.has(id)) rows.set(id, []);
        rows.get(id)!.push(value);
      }
    }
    tableRows.push(...rows.values());
  }
  return {
    ...reviewSource(source, prompt, paragraphs.join('\n'), tableRows),
    dense,
    omitted,
    empty,
  };
}
