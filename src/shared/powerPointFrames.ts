import { attr, child, children, first, NS, TemplateError } from './officeArchive';
import type { SlideFrame, SlidePlan, FilledSlide, OutputScope } from './presentation';
import type {
  PowerPointBook,
  TextSlot,
  PlannedSlide,
  SlideDesign,
  Rect,
} from './powerPointLayouts';

// Only accept DrawingML tables. Chart caches, OLE, SmartArt and foreign XML
// have no role in a template and must never cross the package boundary.
export function nativeTable(frame: Element) {
  const data = child(child(frame, 'graphic'), 'graphicData');
  const table = child(data, 'tbl');
  if (
    attr(data, 'uri') !== 'http://schemas.openxmlformats.org/drawingml/2006/table' ||
    table?.namespaceURI !== NS.a ||
    children(data).length !== 1
  )
    return;
  return table;
}

const rowsOf = (table: Element) => children(table).filter((e) => e.localName === 'tr');
const cellsOf = (row: Element) => children(row).filter((e) => e.localName === 'tc');
export function cellNodes(frame: Element) {
  const table = nativeTable(frame);
  return table ? rowsOf(table).flatMap(cellsOf) : [];
}
export function textPlacement(shapes: (Element | undefined)[], cell = false) {
  const props = shapes.map((e) => (cell ? child(e, 'tcPr') : child(child(e, 'txBody'), 'bodyPr')));
  const inherited = (name: string) => props.map((p) => attr(p, name)).find(Boolean);
  const inset = (side: string, n: number) => {
    const value = Number(inherited(cell ? 'mar' + side.toUpperCase() : side + 'Ins'));
    return Number.isFinite(value) ? value : n;
  };
  const anchor = inherited('anchor');
  return {
    align: anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start',
    inset: [inset('t', 45720), inset('r', 91440), inset('b', 45720), inset('l', 91440)],
  } as const;
}

export function tableSlots(
  frame: Element,
  rect: Rect | undefined,
  tableId: number,
  offset: number,
  paint: (e?: Element) => string | undefined,
) {
  const table = nativeTable(frame);
  if (!table || !rect) return [];
  const rows = rowsOf(table);
  const widths = children(child(table, 'tblGrid')).map((c) => Number(attr(c, 'w')));
  const heights = rows.map((r) => Number(attr(r, 'h')));
  if (
    !rows.length ||
    !widths.length ||
    heights.length * widths.length > 200 ||
    ![...heights, ...widths].every((n) => Number.isFinite(n) && n > 0)
  )
    return [];
  const ticks = (parts: number[]) => {
    const total = parts.reduce((s, n) => s + n, 0);
    const out = [0];
    for (const n of parts) out.push(out[out.length - 1] + n / total);
    return out;
  };
  const xs = ticks(widths),
    ys = ticks(heights);
  const slots: TextSlot[] = [];
  for (const [r, row] of rows.entries()) {
    const cells = cellsOf(row);
    if (cells.length !== widths.length) return [];
    for (const [c, tc] of cells.entries()) {
      const index = offset++;
      if ([attr(tc, 'hMerge'), attr(tc, 'vMerge')].some((v) => v === '1' || v === 'true')) continue;
      const endX = xs[c + Number(attr(tc, 'gridSpan') ?? 1)],
        endY = ys[r + Number(attr(tc, 'rowSpan') ?? 1)];
      if (!(endX > xs[c] && endY > ys[r])) return [];
      const run = first(tc, 'rPr') ?? first(tc, 'defRPr') ?? first(tc, 'endParaRPr');
      const align = attr(first(tc, 'pPr'), 'algn');
      const size = Number(attr(run, 'sz')) / 100;
      slots.push({
        index,
        cell: [tableId, r + 1, c + 1],
        x: rect.x + xs[c] * rect.w,
        y: rect.y + ys[r] * rect.h,
        w: (endX - xs[c]) * rect.w,
        h: (endY - ys[r]) * rect.h,
        center: align === 'ctr',
        right: align === 'r',
        bold: attr(run, 'b') === '1',
        face: attr(child(run, 'latin'), 'typeface'),
        size: size > 0 && size <= 200 ? size : 14,
        color: paint(child(run, 'solidFill')),
        fill: paint(child(child(tc, 'tcPr'), 'solidFill')),
        ...textPlacement([tc], true),
      });
    }
  }
  return slots;
}

export function textBudget(s: TextSlot, book: PowerPointBook, pt = s.size) {
  const [t, r, b, l] = s.inset ?? [0, 0, 0, 0];
  const columns = Math.max(
    1,
    Math.floor((s.w * book.width - r - l) / 12700 / (pt * (s.bold ? 0.57 : 0.51))),
  );
  const lines = Math.max(1, Math.floor((s.h * book.height - t - b) / 12700 / (pt * 1.14)));
  return { columns, lines, capacity: Math.min(6000, columns * lines) };
}
export function isCrowded(value: string, s: TextSlot, book: PowerPointBook, pt?: number) {
  const { columns, lines } = textBudget(s, book, pt);
  let count = 0;
  for (const paragraph of value.split('\n')) {
    let used = 0;
    count++;
    for (const word of paragraph.split(/\s+/)) {
      if (used && used + word.length + 1 > columns) {
        count++;
        used = 0;
      }
      if (word.length > columns) return true;
      used += word.length + Number(used > 0);
    }
  }
  return count > lines;
}
export function fields(d: SlideDesign) {
  return [d.title, ...d.zones, ...d.cells];
}
export function nativeDesigns(book: PowerPointBook, scope: OutputScope) {
  const ids = book.designs.flatMap((d, i) => (d.adapted ? [] : [i]));
  const real = ids.filter((i) => !book.designs[i].fromLayout);
  const list = real.length ? real : ids;
  const inner = list.filter((i) => book.designs[i].kind !== 'cover');
  return scope === 'insert' && inner.length ? inner : list;
}
/** Only the anonymous geometry crosses the Copilot boundary. */
export function slidePlan(
  book: PowerPointBook,
  scope: OutputScope,
  sequence: number[],
): SlidePlan | undefined {
  const ids = nativeDesigns(book, scope);
  const selected = sequence.length ? [...new Set(sequence)] : ids;
  if (
    !selected.length ||
    selected.length > 40 ||
    sequence.length > 40 ||
    selected.some((id) => !ids.includes(id)) ||
    selected.reduce((n, id) => n + fields(book.designs[id]).length, 0) > 600
  )
    return;
  const frames: SlideFrame[] = selected.map((id) => {
    const d = book.designs[id];
    return {
      id,
      page: d.source,
      kind: d.kind,
      slots: fields(d).map((s) => ({
        role: s.cell ? 'cell' : s === d.title ? 'title' : (s.role ?? 'text'),
        box: [s.x, s.y, s.w, s.h].map((v) => Math.max(-800, Math.min(800, Math.round(v * 100)))),
        capacity: textBudget(s, book).capacity,
        ...(s.group ? { group: s.group } : {}),
        ...(s.cell ? { cell: s.cell } : {}),
      })),
    };
  });
  return { frames, sequence };
}
export function boundPages(
  slides: FilledSlide[],
  book: PowerPointBook,
  scope: OutputScope,
): PlannedSlide[] {
  const valid = new Set(nativeDesigns(book, 'full'));
  const pages = slides.map(({ id, values }, row) => {
    const design = book.designs[id];
    if (!valid.has(id) || fields(design).length !== values.length)
      throw new TemplateError(
        'La disposition ne correspond plus au modèle. Relance la génération.',
      );
    const slots = fields(design);
    return {
      index: id,
      row,
      design,
      title: values[0],
      cover: design.kind === 'cover',
      values: new Map(slots.map((s, i) => [s.index, values[i]])),
      warning: slots.some((s, i) => isCrowded(values[i], s, book))
        ? 'Texte dense. Vérifie les zones signalées avant export.'
        : undefined,
    };
  });
  const inner = pages.filter((p) => !p.cover);
  return scope === 'insert' && inner.length ? inner : pages;
}
export function slideText(slides: FilledSlide[], isCover: (id: number) => boolean) {
  return slides
    .map(({ id, values }) => (isCover(id) ? '# ' : '## ') + values.join('\n'))
    .join('\n\n');
}
