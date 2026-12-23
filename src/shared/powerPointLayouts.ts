import { boundPages, cellNodes, tableSlots, textPlacement } from './powerPointFrames';
import {
  all,
  attr,
  child,
  children,
  first,
  relId,
  TemplateError,
  type OfficeArchive,
} from './officeArchive';
import type { LayoutKind, PresentationDraft, OutputScope } from './presentation';
import { presentationSlides } from './presentation';

export type Rect = { x: number; y: number; w: number; h: number };
export type TextSlot = Rect & {
  index: number;
  size: number;
  center: boolean;
  right?: boolean;
  align?: 'center' | 'flex-start' | 'flex-end';
  inset?: readonly number[];
  fill?: string;
  role?: 'text' | 'heading' | 'value' | 'label';
  group?: number;
  cell?: number[];
  bold: boolean;
  color?: string;
  face?: string;
};
export type Decor = Rect & { fill?: string; image?: string; round?: boolean };
export type SlideDesign = {
  path: string;
  layout: string;
  master: string;
  fromLayout: boolean;
  source: number;
  kind: LayoutKind;
  title: TextSlot;
  adapted?: { body: TextSlot; tiles: Decor[] };
  zones: TextSlot[];
  cells: TextSlot[];
  omitted: number;
  art: Decor[];
  paper?: string;
};
export type PowerPointBook = {
  width: number;
  height: number;
  designs: SlideDesign[];
  skipped: number;
  skippedPages: number[];
  hasImages: boolean;
};
export const designNames: Record<LayoutKind, string> = {
  cover: 'Couverture',
  story: 'Synthèse',
  split: 'Comparaison',
  metrics: 'Chiffres clés',
  steps: 'Étapes',
  statement: 'Intertitre',
};
const finite = (value: unknown, fallback: number) =>
  Number.isFinite(Number(value)) && value !== '' ? Number(value) : fallback;
const geom = (el: Element | undefined) => {
  const xf = child(child(el, 'spPr') ?? child(el, 'grpSpPr'), 'xfrm') ?? child(el, 'xfrm');
  const off = child(xf, 'off'),
    ext = child(xf, 'ext');
  if (!xf || !off || !ext) return;
  const x = finite(attr(off, 'x'), 0),
    y = finite(attr(off, 'y'), 0);
  const w = finite(attr(ext, 'cx'), 0),
    h = finite(attr(ext, 'cy'), 0);
  if (w <= 0 || h <= 0) return;
  return { x, y, w, h };
};
function rect(el: Element | undefined, width: number, height: number): Rect | undefined {
  const box = geom(el);
  if (!box || !el) return;
  let parent = el.parentNode as Element;
  while (parent?.localName === 'grpSp') {
    const group = geom(parent);
    const xfrm = child(child(parent, 'grpSpPr'), 'xfrm');
    const start = child(xfrm, 'chOff'),
      size = child(xfrm, 'chExt');
    if (group) {
      const sx = group.w / (Number(attr(size, 'cx')) || group.w),
        sy = group.h / (Number(attr(size, 'cy')) || group.h);
      box.x = group.x + (box.x - Number(attr(start, 'x') || 0)) * sx;
      box.y = group.y + (box.y - Number(attr(start, 'y') || 0)) * sy;
      box.w *= sx;
      box.h *= sy;
    }
    parent = parent.parentNode as Element;
  }
  const result = { x: box.x / width, y: box.y / height, w: box.w / width, h: box.h / height };
  if (Object.values(result).some((n) => !Number.isFinite(n) || Math.abs(n) > 8)) return;
  return result;
}
const placeholder = (s?: Element) => first(s, 'ph');
const role = (s?: Element) => attr(placeholder(s), 'type') ?? '';
const isTitle = (r: string) => r === 'title' || r === 'ctrTitle';
function parentSlot(node: Element | undefined, list: Element[], useType = false) {
  const ph = placeholder(node);
  if (!ph) return;
  const kind = role(node);
  const match = (s: Element) =>
    isTitle(kind)
      ? isTitle(role(s))
      : role(s) === (kind === 'obj' || kind === 'subTitle' || kind === '' ? 'body' : kind);
  const idx = attr(ph, 'idx') ?? '0';
  const exact = list.find((s) => placeholder(s) && (attr(placeholder(s), 'idx') ?? '0') === idx);
  return useType ? (list.find(match) ?? exact) : (exact ?? list.find(match));
}
function palette(pack: OfficeArchive, master: string) {
  const path = pack.related(master, 'theme');
  const scheme = path ? first(pack.xml(path), 'clrScheme') : undefined;
  const map = first(pack.xml(master), 'clrMap');
  return (style?: Element) => {
    const ref = attr(first(style, 'schemeClr'), 'val');
    const entry = ref ? child(scheme, attr(map, ref) ?? ref) : undefined;
    const hex =
      attr(first(style, 'srgbClr'), 'val') ??
      attr(first(entry, 'srgbClr'), 'val') ??
      attr(first(entry, 'sysClr'), 'lastClr');
    return hex && /^[a-f\d]{6}$/i.test(hex) ? hex : undefined;
  };
}
export function readPowerPoint(pack: OfficeArchive): PowerPointBook {
  const main = 'ppt/presentation.xml',
    doc = pack.xml(main);
  if (doc.documentElement.localName !== 'presentation')
    throw new TemplateError('Ce fichier ne contient pas une présentation.');
  const dims = first(doc, 'sldSz'),
    width = Number(attr(dims, 'cx')),
    height = Number(attr(dims, 'cy'));
  if (!(width > 0 && height > 0 && width / height >= 0.3 && width / height <= 5))
    throw new TemplateError('Dimensions du modèle PowerPoint invalides.');
  const designs: SlideDesign[] = [];
  const ordered = children(first(doc, 'sldIdLst')).map((node) =>
    pack.related(main, 'slide', relId(node)),
  );
  const skippedPages: number[] = [];
  const used = new Set<string>();
  const distinct = new Set<string>();
  let skipped = 0,
    hasImages = false;
  if (ordered.length > 300)
    throw new TemplateError('Garde au maximum 300 diapositives dans le modèle.');
  function inspect(path: string, layout: string, master: string, source: number) {
    const fromLayout = path === layout;
    const slide = pack.xml(path),
      layoutDoc = pack.xml(layout),
      masterDoc = pack.xml(master);
    if (/^vert/i.test(attr(layoutDoc.documentElement, 'type') ?? '')) return;
    const paint = palette(pack, master);
    const lshapes = all(layoutDoc, 'sp'),
      mshapes = all(masterDoc, 'sp');
    const frames = all(slide, 'sp');
    const art: Decor[] = [];
    let paper: string | undefined;
    const showMaster =
      attr(slide.documentElement, 'showMasterSp') !== '0' &&
      attr(layoutDoc.documentElement, 'showMasterSp') !== '0';
    for (const file of [...(showMaster ? [master] : []), ...(fromLayout ? [] : [layout]), path]) {
      const part = pack.xml(file);
      const bg = first(part, 'bg');
      const image = (e: Element | undefined) =>
        pack.related(file, 'image', attr(first(e, 'blip'), 'embed') ?? '');
      if (bg) {
        const pic = image(bg);
        paper = paint(bg) ?? paper;
        if (pic) art.push({ x: 0, y: 0, w: 1, h: 1, image: pic });
      }
      for (const node of all(part, '*')) {
        if (art.length >= 100) break;
        if (!['sp', 'pic'].includes(node.localName)) continue;
        const pos = rect(node, width, height);
        if (!pos) continue;
        const fill = paint(child(child(node, 'spPr'), 'solidFill')),
          pic = image(node);
        if (pic || fill)
          art.push({
            ...pos,
            fill,
            image: pic,
            round: attr(first(node, 'prstGeom'), 'prst') === 'ellipse',
          });
      }
    }
    hasImages ||= art.some((item) => !!item.image);
    const candidates: { slot: TextSlot; role: string; numeric: boolean }[] = [];
    for (const [index, shape] of frames.entries()) {
      const l = fromLayout ? shape : parentSlot(shape, lshapes);
      const m = parentSlot(l ?? shape, mshapes, true);
      if (
        [shape, l, m].some(
          (el) =>
            attr(placeholder(el), 'orient') === 'vert' ||
            /^(vert|eaVert)/i.test(attr(first(el, 'bodyPr'), 'vert') ?? '') ||
            Math.abs(Number(attr(first(el, 'xfrm'), 'rot')) || 0) > 600000,
        )
      )
        continue;
      if (['1', 'true'].includes(attr(first(shape, 'cNvPr'), 'hidden') ?? '')) continue;
      const type = role(shape) || role(l) || role(m);
      if (['dt', 'ftr', 'hdr', 'sldNum', 'pic', 'chart', 'tbl', 'dgm', 'media'].includes(type))
        continue;
      if (fromLayout && !placeholder(shape)) continue;
      const text = all(shape, 't')
        .map((t) => t.textContent)
        .join('')
        .trim();
      if (!text && !placeholder(shape)) continue;
      const pos = rect(shape, width, height) ?? rect(l, width, height) ?? rect(m, width, height);
      if (!pos || pos.x + pos.w <= 0 || pos.y + pos.h <= 0 || pos.x >= 1 || pos.y >= 1) continue;
      if (pos.y > 0.883 && pos.h < 0.11 && !placeholder(shape)) continue;
      if (pos.h < 0.013 || pos.w < 0.02) continue;
      const defaults = first(masterDoc, isTitle(type) ? 'titleStyle' : 'bodyStyle');
      const formats = [
        first(shape, 'rPr'),
        first(shape, 'defRPr'),
        first(l, 'defRPr'),
        first(m, 'defRPr'),
        first(defaults, 'defRPr'),
      ].filter((v): v is Element => !!v);
      const size = Number(formats.map((e) => attr(e, 'sz')).find(Boolean)) / 100;
      const align = attr(first(shape, 'pPr'), 'algn') ?? attr(first(l, 'lvl1pPr'), 'algn');
      const slot: TextSlot = {
        ...pos,
        index,
        size: size > 0 && size <= 200 ? size : isTitle(type) ? 32 : 18,
        center: align === 'ctr',
        right: align === 'r',
        ...textPlacement([shape, l, m]),
        bold: formats.some((f) => attr(f, 'b') === '1'),
        color: formats.map((f) => paint(first(f, 'solidFill'))).find(Boolean),
        face: formats
          .map((f) => attr(first(f, 'latin'), 'typeface'))
          .find((v) => v && !v.startsWith('+')),
      };
      candidates.push({ slot, role: type, numeric: /^[+−~€$]?\s*\d[\d\s,.%x×M€k]*$/i.test(text) });
    }
    const cells: TextSlot[] = [];
    let omitted = 0;
    if (!fromLayout) {
      let offset = frames.length;
      let tableNumber = 0;
      for (const frame of all(slide, 'graphicFrame')) {
        const slots = tableSlots(frame, rect(frame, width, height), tableNumber + 1, offset, paint);
        offset += cellNodes(frame).length;
        if (!slots.length) {
          omitted++;
          continue;
        }
        tableNumber++;
        cells.push(...slots);
      }
      skipped += omitted;
    }
    if (!candidates.length && cells.length)
      candidates.push({ slot: cells.shift()!, role: 'title', numeric: false });
    if (!candidates.length || candidates.length + cells.length > 200) return;
    // Native placeholders win. In a hand-drawn deck prefer a wide heading near the top.
    const score = ({ slot: s, numeric }: (typeof candidates)[number]) =>
      s.w * 70 + Math.min(s.size, 54) * 0.8 - s.y * 100 + (s.bold ? 6 : 0) - (numeric ? 42 : 0);
    const heading =
      candidates.find((c) => isTitle(c.role)) ??
      [...candidates].sort((a, b) => score(b) - score(a))[0];
    const title = heading.slot;
    const rest = candidates.filter((c) => c !== heading);
    const order = (a: TextSlot, b: TextSlot) =>
      Math.abs(a.y - b.y) < 0.035 ? a.x - b.x : a.y - b.y;
    const zones = rest.map((c) => c.slot).sort(order);
    const layoutType = attr(layoutDoc.documentElement, 'type');
    const cover =
      !cells.length &&
      !title.cell &&
      (heading.role === 'ctrTitle' ||
        layoutType === 'title' ||
        (source === 1 &&
          zones.length <= 1 &&
          !rest.some((c) => c.role === 'body') &&
          (title.y > 0.16 || !zones.length || rest[0]?.role === 'subTitle')));
    const paired = pairedGroups(zones);
    const metrics =
      rest.filter((c) => c.numeric).length >= 2 ||
      paired.some((group) => group.length > 1 && group[0].size >= group[1].size * 1.35);
    paired.forEach((group, i) => {
      const [top, bottom] = group;
      if (bottom) {
        top.role =
          rest.some((c) => c.slot === top && c.numeric) || top.size >= bottom.size * 1.35
            ? 'value'
            : 'heading';
        bottom.role = top.role === 'value' ? 'label' : 'text';
        top.group = bottom.group = i + 1;
      }
    });
    const kind: LayoutKind =
      cells.length || title.cell
        ? 'story'
        : cover
          ? 'cover'
          : zones.length === 0
            ? 'statement'
            : metrics
              ? 'metrics'
              : paired.length >= 3
                ? 'steps'
                : paired.length === 2
                  ? 'split'
                  : 'story';
    const signature = JSON.stringify([
      layout,
      kind,
      [title, ...zones].map((s) => [s.x, s.y, s.w, s.h, s.color, s.size, s.face, s.center, s.bold]),
      paper,
      art,
    ]);
    if (fromLayout && distinct.has(signature)) return;
    distinct.add(signature);
    designs.push({
      path,
      layout,
      master,
      source,
      kind,
      title,
      zones,
      cells,
      omitted,
      art,
      paper,
      fromLayout,
    });
    if (zones.length) used.add(layout);
  }
  for (const [i, path] of ordered.entries()) {
    if (!path || ['0', 'false'].includes(attr(pack.xml(path).documentElement, 'show') ?? ''))
      continue;
    const layout = pack.related(path, 'slideLayout'),
      master = layout && pack.related(layout, 'slideMaster');
    const before = designs.length;
    if (layout && master) inspect(path, layout, master, i + 1);
    if (before === designs.length) skippedPages.push(i + 1);
  }
  for (const layout of pack.paths.filter((s) =>
    /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(s),
  )) {
    if (used.has(layout) || designs.length >= 400) continue;
    const master = pack.related(layout, 'slideMaster');
    if (master) inspect(layout, layout, master, 0);
  }
  if (!designs.length)
    throw new TemplateError(
      'Aucune zone de texte modifiable détectée. Fournis une diapositive avec un titre et du contenu.',
    );
  // A corporate master often contains a single large content placeholder. Derive
  // editable variants within that exact frame only where the deck lacks one.
  const base = designs
    .filter(
      (d) =>
        d.kind === 'story' &&
        !d.cells.length &&
        d.zones.length === 1 &&
        d.zones[0].w > 0.55 &&
        d.zones[0].h > 0.32,
    )
    .sort(
      (a, b) =>
        Number(a.fromLayout) - Number(b.fromLayout) ||
        b.zones[0].w * b.zones[0].h - a.zones[0].w * a.zones[0].h,
    )[0];
  if (base) {
    const theme = pack.related(base.master, 'theme');
    const brand = theme
      ? attr(first(first(first(pack.xml(theme), 'clrScheme'), 'accent1'), 'srgbClr'), 'val')
      : undefined;
    const accent = brand && /^[0-9a-f]{6}$/i.test(brand) ? brand : (base.title.color ?? '166361');
    for (const [kind, count] of [
      ['metrics', 3],
      ['split', 2],
      ['steps', 3],
    ] as const) {
      if (designs.some((d) => d.kind === kind && pairedGroups(d.zones).length === count)) continue;
      designs.push(adaptedColumns(base, accent, width, kind, count));
    }
  }
  return { width, height, designs, skipped, skippedPages, hasImages };
}

function adaptedColumns(
  base: SlideDesign,
  accent: string,
  width: number,
  kind: LayoutKind,
  count: number,
): SlideDesign {
  const body = base.zones[0];
  const gap = body.w * 0.033,
    w = (body.w - (count - 1) * gap) / count;
  const zones: TextSlot[] = [],
    tiles: Decor[] = [];
  const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const mix = (a: string, b: string, f: number) =>
    [0, 2, 4]
      .map((i) =>
        Math.round(channel(a, i) * (1 - f) + channel(b, i) * f)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const paper = base.paper ?? 'FFFFFF';
  const dark = channel(paper, 0) * 0.3 + channel(paper, 2) * 0.6 + channel(paper, 4) * 0.1 < 140;
  const ink = body.color ?? (dark ? 'FFFFFF' : '172B46');
  const tile = mix(paper, accent, 0.085);
  const key = dark ? mix(accent, 'FFFFFF', 0.55) : mix(accent, '000000', 0.24);
  for (let i = 0; i < count; i++) {
    const x = body.x + i * (w + gap),
      y = body.y + body.h * 0.08;
    tiles.push({ x, y, w, h: body.h * 0.81, fill: tile }, { x, y, w, h: 0.008, fill: accent });
    const field = { x: x + w * 0.078, w: w * 0.844, center: false };
    const pt = Math.min(body.size, (width * w) / 12700 / 10, 22);
    zones.push({
      ...field,
      y: y + body.h * 0.07,
      h: body.h * 0.25,
      index: -i * 2 - 1,
      face: base.title.face ?? body.face,
      size: Math.round(pt * (kind === 'metrics' ? 1.8 : 1.15)),
      bold: true,
      color: key,
    });
    zones.push({
      ...field,
      y: y + body.h * 0.34,
      h: body.h * 0.38,
      index: -i * 2 - 2,
      face: body.face,
      size: Math.round(pt * 0.91),
      bold: false,
      color: ink,
    });
  }
  return { ...base, kind, zones, art: [...base.art, ...tiles], adapted: { body, tiles } };
}

/** Combine vertically aligned label / detail pairs before filling columns. */
export function pairedGroups(zones: TextSlot[]) {
  const groups: TextSlot[][] = [];
  for (const slot of zones) {
    const pair = groups.find((g) => {
      const title = g[0];
      return (
        g.length === 1 &&
        Math.abs(title.x + title.w / 2 - (slot.x + slot.w / 2)) <
          Math.min(title.w, slot.w) * 0.22 &&
        title.y + title.h <= slot.y + 0.045 &&
        slot.y - title.y - title.h < 0.17 &&
        (title.size > slot.size || title.bold || title.h < slot.h * 0.7)
      );
    });
    if (pair) pair.push(slot);
    else groups.push([slot]);
  }
  return groups;
}
export function layoutHints(book: PowerPointBook) {
  const values = new Map<string, { kind: LayoutKind; zones: number }>();
  for (const design of book.designs) {
    const zones = Math.min(24, pairedGroups(design.zones).length);
    values.set(design.kind + zones, { kind: design.kind, zones });
  }
  return [...values.values()].slice(0, 24);
}
export type PlannedSlide = {
  design: SlideDesign;
  index: number;
  values: Map<number, string>;
  title: string;
  cover: boolean;
  warning?: string;
  row?: number;
};
// Keep the full label together even when Copilot puts a noun on the value side
// of the separator. Only a value with its actual unit belongs in the large slot.
function metricParts(text: string) {
  const value = text.match(
    /^[+−~-]?\d+(?:[ \u202f\u00a0]\d{3}\b)*(?:[.,]\d+)?(?:\s?(?:%|[kMG]?[€$£]|millions?\b|jours?\b|mois\b|heures?\b|min\b|h\b|×|x\b|\/\d+|[kMG]?(?:Wh|W|o|B)\b|k?m[²³]?(?=\s|$)|kg\b|ms\b))?/i,
  )?.[0];
  if (!value) return;
  const label = text
    .slice(value.length)
    .trim()
    .replace(/^[:–—-]\s*/, '')
    .replace(/\s+[:–—]\s+(?=\p{Ll})/u, ' ');
  return { value, label };
}
// Copilot may repeat the caption in the large number box. Only remove
// literal repetitions, retaining the sign and measurement unit.
export function metricLead(lead: string, detail: string) {
  const parts = metricParts(lead.trim());
  if (!parts?.label || !/^[\p{L}][\p{L} \-]+$/u.test(parts.label)) return lead;
  const label = parts.label.toLowerCase(),
    caption = detail.trim().toLowerCase();
  return caption === label ||
    (caption.startsWith(label) && /^[\s,.:;–—-]/.test(caption.slice(label.length)))
    ? parts.value
    : lead;
}
export function planSlides(
  draft: PresentationDraft,
  scope: OutputScope,
  book: PowerPointBook,
  choices: number[] = [],
): PlannedSlide[] {
  if (draft.slides) return boundPages(draft.slides, book, scope);
  const slides = presentationSlides(draft, scope, true);
  const options = book.designs.map((d) => ({
    slots: pairedGroups(d.zones),
    area: Math.min(14, d.zones.reduce((n, z) => n + z.w * z.h, 0) * 45),
  }));
  const alternative = book.designs.some((d) => d.kind !== 'cover' && d.zones.length);
  // One extra page signals an over-limit document to the preview and exporter.
  return slides.slice(0, 201).map(({ title, body, cover }, i) => {
    const lines = body.split('\n').filter(Boolean);
    const groups: string[] = [];
    for (const line of lines) {
      if (!groups.length || /^• |^\d+[.)] /.test(line) || !body.includes('• '))
        groups.push(line.trim());
      else groups[groups.length - 1] += ' ' + line.trim();
    }
    const numeric =
      groups.filter((line) => !/^\d+[.)]\s/.test(line) && metricParts(line.replace(/^• /, '')))
        .length >= 2;
    const wanted: LayoutKind = cover
      ? 'cover'
      : !body
        ? 'statement'
        : numeric
          ? 'metrics'
          : groups.length >= 3
            ? 'steps'
            : groups.length === 2
              ? 'split'
              : 'story';
    let best = -Infinity,
      selected = -1;
    book.designs.forEach((d, k) => {
      if (d.cells.length || d.title.cell) return;
      if (!cover && d.kind === 'cover' && alternative) return;
      if (body && !d.zones.length) return;
      const count = options[k].slots.length;
      const score =
        (d.kind === wanted ? 68 : 0) +
        (cover === (d.kind === 'cover') ? 32 : 0) +
        (count === groups.length ? 32 : 0) -
        (count > groups.length ? (groups.length > 0 && d.kind === 'metrics' ? 60 : 35) : 5) *
          Math.abs(groups.length - count) -
        (d.adapted ? 12 : 0) -
        (d.fromLayout ? 22 : 0) +
        (d.source === i + 1 ? 4 : 0) +
        options[k].area -
        (d.kind === 'metrics' && !numeric ? 46 : 0) -
        (d.kind === 'cover' && !cover ? 120 : 0);
      if (score > best) {
        best = score;
        selected = k;
      }
    });
    const choice = choices[i];
    if (choice >= 0 && book.designs[choice] && (!body || book.designs[choice].zones.length))
      selected = choice;
    if (selected < 0) selected = book.designs.findIndex((d) => d.zones.length > 0);
    if (selected < 0) selected = 0;
    const design = book.designs[selected];
    const values = new Map<number, string>([[design.title.index, title]]);
    const slots = options[selected].slots;
    if (slots.length) {
      slots.forEach((fields, k) => {
        const from = Math.ceil((k * groups.length) / slots.length),
          to = Math.ceil(((k + 1) * groups.length) / slots.length);
        let value = groups.slice(from, to).join('\n');
        if (slots.length > 1 && to - from === 1) value = value.replace(/^• /, '');
        if (fields.length === 2) {
          const trimmed = value.replace(/^• /, '');
          const metric = (design.kind === 'metrics' || numeric) && metricParts(trimmed);
          const label = trimmed.match(/^(.{1,62}?)(?:\s*[:—–]\s+|\n)([\s\S]+)$/);
          if (metric) {
            values.set(fields[0].index, metric.value);
            values.set(fields[1].index, metric.label);
          } else if (label) {
            values.set(fields[0].index, label[1]);
            values.set(fields[1].index, label[2]);
          } else {
            values.set(
              fields[0].index,
              trimmed && slots.length > 1 ? String(k + 1).padStart(2, '0') : '',
            );
            values.set(fields[1].index, trimmed);
          }
        } else values.set(fields[0].index, value);
      });
    } else if (body) values.set(design.title.index, title + '\n' + body);
    const crowded = [design.title, ...design.zones].some((s) => {
      const value = values.get(s.index) ?? '';
      const length = Math.max(1, Math.floor((s.w * book.width) / 12700 / (s.size * 0.52)));
      return (
        value.split('\n').reduce((n, line) => n + Math.ceil(line.length / length), 0) >
        Math.ceil((s.h * book.height) / 12700 / (s.size * 1.12)) * 1.6
      );
    });
    return {
      design,
      index: selected,
      values,
      title,
      cover,
      warning:
        !slots.length && body
          ? 'Disposition sans corps. Le texte partage le titre.'
          : crowded
            ? 'Texte dense. Choisis une autre disposition ou raccourcis cette page.'
            : undefined,
    };
  });
}
