import { cellNodes, fields } from '../shared/powerPointFrames';
import {
  all,
  attr,
  child,
  children,
  first,
  NS,
  TemplateError,
  type OfficeArchive,
  type Relation,
} from '../shared/officeArchive';
import {
  planSlides,
  readPowerPoint,
  type TextSlot,
  type PlannedSlide,
  type SlideDesign,
  type Rect,
  type PowerPointBook,
} from '../shared/powerPointLayouts';
import type { OfficeOutput, PresentationDraft } from '../shared/presentation';
import {
  copyTheme,
  make,
  OfficeWriter,
  parseXml,
  readTemplate,
  remove,
  removeAll,
  removeUnknownRelations,
  sourceRoot,
  type OfficeReference,
} from './OfficePackage';

function writeSlot(
  shape: Element,
  value: string,
  slot: TextSlot,
  title: boolean,
  draft: PresentationDraft,
  reference: OfficeReference,
) {
  const tx = child(shape, 'txBody') ?? make(shape, slot.cell ? 'a' : 'p', 'txBody');
  const paras = children(tx).filter((el) => el.localName === 'p');
  const source = paras.find((p) => first(p, 'rPr')) ?? paras[0];

  const props = child(tx, 'bodyPr') ?? make(tx, 'a', 'bodyPr');
  if (!child(tx, 'lstStyle')) make(tx, 'a', 'lstStyle');
  for (const p of paras) remove(p);
  if (!draft.slides && !slot.cell) {
    removeAll(props, 'spAutoFit', 'noAutofit', 'normAutofit');
    props.setAttribute('wrap', 'square');
    make(props, 'a', 'normAutofit');
  }
  const { look } = draft;
  for (const [index, line] of value.split('\n').entries()) {
    const paragraph = draft.slides ? (paras[Math.min(index, paras.length - 1)] ?? source) : source;
    const style = child(paragraph, 'pPr');
    const run =
      first(paragraph, 'rPr') ?? first(paragraph, 'defRPr') ?? first(paragraph, 'endParaRPr');
    const p = make(tx, 'a', 'p');
    const pp = style ? (style.cloneNode(true) as Element) : make(p, 'a', 'pPr');
    if (style) p.appendChild(pp);
    const dot = /^•\s+/.test(line);
    const bullet = first(pp, 'buChar') || first(pp, 'buAutoNum');
    if (title && reference.changes.includes('centered'))
      pp.setAttribute('algn', look.centered ? 'ctr' : 'l');
    if (!draft.slides && !bullet && !first(pp, 'buNone')) {
      const none = make(pp, 'a', 'buNone');
      pp.insertBefore(none, child(pp, 'tabLst') ?? child(pp, 'defRPr') ?? null);
    }

    const r = make(p, 'a', 'r');
    const rp = make(r, 'a', 'rPr');
    if (run) {
      for (const a of Array.from(run.attributes)) if (!a.prefix) rp.setAttribute(a.name, a.value);
      for (const el of children(run)) rp.appendChild(el.cloneNode(true));
    }
    const sizeKey = title ? 'titleSize' : 'bodySize';
    const faceKey = title ? 'headingFont' : 'font';
    const colorKey = title ? 'accent' : 'ink';
    if (reference.changes.includes(sizeKey)) rp.setAttribute('sz', String(look[sizeKey] * 100));
    else if (!draft.slides && !attr(rp, 'sz') && !first(shape, 'ph'))
      rp.setAttribute('sz', String(Math.round(slot.size * 100)));
    if (reference.changes.includes(faceKey)) {
      const latin = child(rp, 'latin') ?? make(rp, 'a', 'latin');
      latin.setAttribute('typeface', look[faceKey]);
    }
    if (reference.changes.includes(colorKey)) {
      removeAll(rp, 'solidFill', 'gradFill', 'noFill', 'pattFill', 'blipFill');
      const fill = make(rp, 'a', 'solidFill');
      make(fill, 'a', 'srgbClr', { val: look[colorKey] });
      const start = child(rp, 'ln')?.nextSibling ?? rp.firstChild;
      if (start !== fill) rp.insertBefore(fill, start);
    }
    const text = make(r, 'a', 't');
    text.appendChild(
      text.ownerDocument!.createTextNode(dot && bullet ? line.replace(/^•\s+/, '') : line),
    );
  }
}
function layoutSlide(pack: OfficeArchive, plan: PlannedSlide) {
  const root = parseXml(
    `<p:sld xmlns:p="${NS.p}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
  ).documentElement;
  const tree = first(root, 'spTree')!;
  const elements = all(pack.xml(plan.design.path), 'sp');
  const placed = new Map<number, Element>();
  for (const slot of [
    plan.design.title,
    ...(plan.design.adapted ? [plan.design.adapted.body] : plan.design.zones),
  ]) {
    const item = root.ownerDocument!.importNode(elements[slot.index], true);
    tree.appendChild(item);
    placed.set(slot.index, item);
  }
  return { root, placed };
}
function addColumns(
  root: Element,
  design: SlideDesign,
  book: PowerPointBook,
  shapes: Map<number, Element>,
) {
  if (!design.adapted) return;
  const tree = first(root, 'spTree')!;
  remove(shapes.get(design.adapted.body.index));
  let id = all(root, 'cNvPr').reduce((n, el) => Math.max(n, Number(attr(el, 'id')) || 0), 1);
  function draw(bounds: Rect, fill?: string) {
    const item = make(tree, 'p', 'sp');
    const nv = make(item, 'p', 'nvSpPr');
    make(nv, 'p', 'cNvPr', { id: String(++id), name: (fill ? 'Fond ' : 'Zone ') + id });
    make(nv, 'p', 'cNvSpPr', fill ? {} : { txBox: '1' });
    make(nv, 'p', 'nvPr');
    const props = make(item, 'p', 'spPr'),
      xf = make(props, 'a', 'xfrm');
    const axis = (value: number, total: number) => String(Math.round(value * total));
    make(xf, 'a', 'off', { x: axis(bounds.x, book.width), y: axis(bounds.y, book.height) });
    make(xf, 'a', 'ext', { cx: axis(bounds.w, book.width), cy: axis(bounds.h, book.height) });
    make(make(props, 'a', 'prstGeom', { prst: 'rect' }), 'a', 'avLst');
    if (fill) make(make(props, 'a', 'solidFill'), 'a', 'srgbClr', { val: fill });
    else make(props, 'a', 'noFill');
    make(make(props, 'a', 'ln'), 'a', 'noFill');
    return item;
  }
  for (const tile of design.adapted.tiles) draw(tile, tile.fill);
  for (const slot of design.zones) {
    const shape = draw(slot);
    const tx = make(shape, slot.cell ? 'a' : 'p', 'txBody');
    make(tx, 'a', 'bodyPr', { anchor: 'ctr', lIns: '0', rIns: '0', tIns: '0', bIns: '0' });
    make(tx, 'a', 'lstStyle');
    const run = make(make(make(tx, 'a', 'p'), 'a', 'r'), 'a', 'rPr', {
      sz: String(slot.size * 100),
      b: slot.bold ? '1' : '0',
    });
    make(make(run, 'a', 'solidFill'), 'a', 'srgbClr', { val: slot.color! });
    make(run, 'a', 'latin', { typeface: slot.face ?? (slot.bold ? '+mj-lt' : '+mn-lt') });
    shapes.set(slot.index, shape);
  }
}
export function templatePowerPoint(
  draft: PresentationDraft,
  scope: OfficeOutput['scope'],
  ref: OfficeReference,
) {
  const pack = readTemplate(ref.data);
  const book = readPowerPoint(pack);
  const pages = planSlides(draft, scope, book, ref.choices);
  if (pages.length > 200) throw Error('Plus de 200 diapositives. Réduis le contenu.');
  const writer = new OfficeWriter(pack, ref.artwork);
  const masters = [...new Set(pages.map((page) => page.design.master))];
  const main = 'ppt/presentation.xml';
  const root = parseXml(
    `<p:presentation xmlns:p="${NS.p}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><p:sldMasterIdLst/><p:sldIdLst/><p:sldSz cx="${book.width}" cy="${book.height}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  ).documentElement;
  const mainLinks: Relation[] = [];
  let masterId = 2147483648;
  for (const master of masters) {
    if (!/^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(master))
      throw new TemplateError('Masque de diapositive non pris en charge.');
    const id = 'rId' + (mainLinks.length + 1);
    make(first(root, 'sldMasterIdLst')!, 'p', 'sldMasterId', {
      id: String(masterId++),
      'r:id': id,
    });
    mainLinks.push({ id, type: 'slideMaster', target: master });
    const m = sourceRoot(pack, master);
    writer.clean(m);
    const links = writer.images(master, m);
    const theme = copyTheme(writer, master);
    if (!theme)
      throw new TemplateError(
        'Thème PowerPoint introuvable. Enregistre le modèle avec son thème intégré.',
      );
    const rels = pack.relations(master);
    links.push(rels.find((r) => r.type === 'theme' && r.target === theme)!);
    const list = first(m, 'sldLayoutIdLst')!;
    const layouts = rels.filter(
      (r) =>
        pages.some((page) => page.design.layout === r.target) &&
        r.type === 'slideLayout' &&
        /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(r.target) &&
        pack.related(r.target, 'slideMaster') === master,
    );
    if (!list || !layouts.length)
      throw new TemplateError('Les dispositions PowerPoint ne sont pas reliées à leur masque.');
    for (const entry of children(list)) remove(entry);
    for (const relation of layouts) {
      const path = relation.target;
      links.push(relation);
      make(list, 'p', 'sldLayoutId', { id: String(masterId++), 'r:id': relation.id });
      const layout = sourceRoot(pack, path);
      writer.clean(layout);
      const refs = writer.images(path, layout);
      refs.push(pack.relations(path).find((r) => r.type === 'slideMaster' && r.target === master)!);
      removeUnknownRelations(layout, refs);
      writer.links(path, refs);
      writer.part(path, 'presentationml.slideLayout', layout);
    }
    removeUnknownRelations(m, links);
    writer.links(master, links);
    writer.part(master, 'presentationml.slideMaster', m);
  }
  pages.forEach((plan, i) => {
    const { design, values } = plan;
    if (!writer.files[design.layout])
      throw new TemplateError(
        'Disposition absente du masque. Réenregistre le modèle dans PowerPoint.',
      );
    const path = 'ppt/slides/slide' + (i + 1) + '.xml';
    const id = 'rId' + (mainLinks.length + 1);
    mainLinks.push({ id, type: 'slide', target: path });
    make(first(root, 'sldIdLst')!, 'p', 'sldId', { id: String(256 + i), 'r:id': id });
    const native = design.fromLayout ? layoutSlide(pack, plan) : undefined;
    const slide = native?.root ?? sourceRoot(pack, design.path);
    slide.removeAttribute('show');
    const shapes =
      native?.placed ?? new Map(all(slide, 'sp').map((shape, index) => [index, shape]));
    const pagination = [...shapes].filter(
      ([idx, shape]) =>
        !values.has(idx) &&
        (attr(first(shape, 'ph'), 'type') === 'sldNum' ||
          attr(first(shape, 'cNvPr'), 'name') === 'Pagination' ||
          /^\s*\d+\s*(?:\/\s*\d+)?\s*$/.test(
            all(shape, 't')
              .map((t) => t.textContent)
              .join(''),
          )),
    );
    const tables = !!draft.slides && !!(design.cells.length || design.title.cell);
    if (tables) {
      let index = shapes.size;
      for (const frame of all(slide, 'graphicFrame')) {
        const cells = cellNodes(frame);
        if (!cells.some((_, k) => values.has(index + k))) remove(frame);
        for (const cell of cells) shapes.set(index++, cell);
      }
    }
    writer.clean(slide, tables);
    addColumns(slide, design, book, shapes);
    if (ref.changes.includes('paper')) {
      const canvas = first(slide, 'cSld')!;
      remove(child(canvas, 'bg'));
      const bg = make(canvas, 'p', 'bg');
      canvas.insertBefore(bg, first(slide, 'spTree')!);
      make(make(make(bg, 'p', 'bgPr'), 'a', 'solidFill'), 'a', 'srgbClr', {
        val: draft.look.paper,
      });
    }
    for (const slot of tables ? fields(design) : [design.title, ...design.zones]) {
      const shape = shapes.get(slot.index);
      if (!shape) throw new TemplateError('Zone de texte du modèle introuvable.');
      writeSlot(shape, values.get(slot.index) ?? '', slot, slot === design.title, draft, ref);
    }
    for (const [, shape] of pagination) {
      if (scope === 'insert' || plan.cover) {
        remove(shape);
        continue;
      }
      const t = first(shape, 't');
      if (t) t.appendChild(t.ownerDocument!.createTextNode(String(i + 1)));
    }
    const rels = writer.images(design.path, slide);
    rels.push({ id: 'rKeraiLayout', type: 'slideLayout', target: design.layout });
    removeUnknownRelations(slide, rels);
    writer.links(path, rels);
    writer.part(path, 'presentationml.slide', slide);
  });
  const styles = pack.related(main, 'tableStyles');
  if (
    draft.slides &&
    styles === 'ppt/tableStyles.xml' &&
    pages.some((p) => p.design.cells.length || p.design.title.cell)
  ) {
    const list = sourceRoot(pack, styles);
    if (list.localName === 'tblStyleLst' && list.namespaceURI === NS.a) {
      writer.clean(list);
      removeUnknownRelations(list, []);
      for (const style of children(list)) {
        if (style.localName !== 'tblStyle') remove(style);
        else style.setAttribute('styleName', 'Tableau');
      }
      mainLinks.push({ id: 'rKeraiTables', type: 'tableStyles', target: styles });
      writer.part(styles, 'presentationml.tableStyles', list);
    }
  }
  writer.links(main, mainLinks);
  writer.part(main, 'presentationml.presentation.main', root);
  return writer.finish(main);
}
