import { strFromU8, unzipSync } from 'fflate';
import {
  all,
  attr,
  children,
  child,
  first,
  NS,
  relId,
  type Relation,
} from '../shared/officeArchive';
import { readWord, wordMain, wordValue } from '../shared/wordLayouts';
import type { OutputScope, PresentationDraft } from '../shared/presentation';
import {
  copyTheme,
  make,
  OfficeWriter,
  parseXml,
  readTemplate,
  remove,
  removeAll,
  removeUnknownRelations,
  replaceElement,
  sourceRoot,
  type OfficeReference,
} from './OfficePackage';

function setWord(parent: Element, tag: string, attrs: Record<string, string>) {
  const el = child(parent, tag) ?? make(parent, 'w', tag);
  for (const key of Object.keys(attrs)) el.setAttributeNS(NS.w, 'w:' + key, attrs[key]);
  return el;
}
function properties(parent: Element, name: string) {
  let pr = child(parent, name);
  if (!pr) {
    pr = make(parent, 'w', name);
    if (parent.firstChild !== pr) parent.insertBefore(pr, parent.firstChild);
  }
  return pr;
}
function cleanFurniture(writer: OfficeWriter, file: string) {
  const root = sourceRoot(writer.pack, file);
  const fields = all(root, 'p').map((p) => ({
    p,
    fields: [...all(p, 'fldSimple'), ...all(p, 'instrText')]
      .map(
        (e) =>
          (attr(e, 'instr') ?? e.textContent ?? '').trim().match(/^(PAGE|NUMPAGES)(?:\s|$)/i)?.[1],
      )
      .filter(Boolean),
  }));
  writer.clean(root);
  removeAll(root, 'sdtPr', 'sdtEndPr', 'alias', 'tag');
  for (const { p, fields: numbers } of fields) {
    for (const [i, n] of numbers.entries()) {
      if (i) make(make(p, 'w', 'r'), 'w', 't').textContent = ' / ';
      const field = make(p, 'w', 'fldSimple', { 'w:instr': n!.toUpperCase() });
      make(make(field, 'w', 'r'), 'w', 't').textContent = '1';
    }
  }
  const links = writer.images(file, root);
  removeUnknownRelations(root, links);
  writer.links(file, links);
  return root;
}

/** Start with reviewed content only. Import native paragraph, table and page formatting
 * separately so example text, field instructions and external resources cannot follow. */
export function templateWord(
  base: Buffer,
  draft: PresentationDraft,
  scope: OutputScope,
  ref: OfficeReference,
) {
  const pack = readTemplate(ref.data);
  const {
    section,
    doc,
    body: original,
    examples,
    hasTitle,
    styles,
    stylesPath,
    references,
  } = readWord(pack);
  const writer = new OfficeWriter(pack, ref.artwork);
  const files = unzipSync(base);
  const generated = (path: string) => parseXml(strFromU8(files[path])).documentElement;
  const root = generated(wordMain);
  const body = child(root, 'body')!;
  const links: Relation[] = [];
  const { look } = draft;
  const override = (tag: (typeof ref.changes)[number]) => ref.changes.includes(tag);
  const cleaned = new WeakMap<Element, Element>();
  const clean = (raw?: Element) => {
    if (!raw) return;
    const cached = cleaned.get(raw);
    if (cached) return cached.cloneNode(true) as Element;
    const node = raw.cloneNode(true) as Element;
    writer.clean(node);
    removeUnknownRelations(node, []);
    removeAll(
      node,
      'sectPr',
      'pPrChange',
      'rPrChange',
      'tblPrChange',
      'tcPrChange',
      'trPrChange',
      'vanish',
      'textDirection',
      'framePr',
      'pageBreakBefore',
    );
    cleaned.set(raw, node.cloneNode(true) as Element);
    return node;
  };
  const include = (type: string, target: string, id = 'rKerai' + type) => {
    links.push({ id, type, target });
  };
  const theme = copyTheme(writer, wordMain);
  if (theme) include('theme', theme);
  const styleDoc = styles ? sourceRoot(pack, stylesPath) : generated('word/styles.xml');
  writer.clean(styleDoc);
  removeUnknownRelations(styleDoc, []);
  writer.part('word/styles.xml', 'wordprocessingml.styles', styleDoc);
  include('styles', 'word/styles.xml');
  const numbering = pack.related(wordMain, 'numbering');
  if (numbering === 'word/numbering.xml') {
    const definitions = sourceRoot(pack, numbering);
    writer.clean(definitions);
    removeAll(definitions, 'numPicBullet', 'lvlPicBulletId');
    removeUnknownRelations(definitions, []);
    for (const item of all(definitions, 'lvlText')) {
      if (/[\p{Letter}]{2,}/u.test(wordValue(item) ?? ''))
        item.setAttributeNS(NS.w, 'w:val', '%1.');
    }
    writer.part(numbering, 'wordprocessingml.numbering', definitions);
    include('numbering', numbering);
  }
  // Author-provided HTTP links come from the newly generated body, never the template.
  const linkParts = generated('word/_rels/document.xml.rels');
  const external = children(linkParts).filter(
    (e) => attr(e, 'Type') === NS.r + '/hyperlink' && /^https?:\/\//i.test(attr(e, 'Target') ?? ''),
  );
  for (const el of external) {
    const nextId = 'rKeraiWeb' + links.length;
    for (const link of all(body, 'hyperlink'))
      if (relId(link) === attr(el, 'Id')) link.setAttributeNS(NS.r, 'r:id', nextId);
    links.push({ type: 'hyperlink', target: attr(el, 'Target')!, id: nextId });
  }
  const paper = attr(first(doc, 'background'), 'color');
  const background = child(root, 'background');
  if (background) {
    if (override('paper') || paper)
      background.setAttributeNS(NS.w, 'w:color', override('paper') ? look.paper : paper!);
    else remove(background);
  }
  const nativeTable = first(original, 'tbl');
  if (nativeTable)
    for (const table of all(body, 'tbl')) {
      const pr = clean(child(nativeTable, 'tblPr'));
      if (pr) {
        removeAll(pr, 'tblCaption', 'tblDescription', 'tblpPr');
        replaceElement(table, 'tblPr', pr);
      }
      const rows = children(nativeTable).filter((el) => el.localName === 'tr');
      children(table)
        .filter((e) => e.localName === 'tr')
        .forEach((row, i) => {
          const source = rows[Math.min(i, 1, rows.length - 1)];
          const originalCells = children(source).filter((e) => e.localName === 'tc');
          children(row)
            .filter((e) => e.localName === 'tc')
            .forEach((cell, j) => {
              const sample = originalCells[Math.min(j, originalCells.length - 1)];
              const pr = clean(child(sample, 'tcPr'));
              if (pr) {
                removeAll(pr, 'gridSpan', 'vMerge', 'hMerge', 'tcW');
                replaceElement(cell, 'tcPr', pr);
              }
              const rp = clean(child(first(sample, 'r'), 'rPr'));
              if (rp) for (const r of all(cell, 'r')) replaceElement(r, 'rPr', rp);
            });
        });
    }
  for (const p of children(body).filter((e) => e.localName === 'p')) {
    const level = Number(wordValue(first(p, 'pStyle'))?.match(/^Heading([1-6])$/)?.[1]) || 0;
    const marker = first(p, 't');
    const list = /^(?:•|\d+\.) $/.test(marker?.textContent ?? '');
    const role = level
      ? level === 1 && hasTitle
        ? 'title'
        : 'h' + Math.max(1, level - Number(hasTitle))
      : list
        ? 'list'
        : 'body';
    const sample = examples.get(role) ?? (level ? examples.get('h1') : examples.get('body'));
    const pp = clean(child(sample?.p, 'pPr'));
    if (pp) replaceElement(p, 'pPr', pp);
    const pr = properties(p, 'pPr');
    if (sample?.id && styles) {
      const ps = properties(pr, 'pStyle');
      ps.setAttributeNS(NS.w, 'w:val', sample.id);
      if (!pp && sample.style) removeAll(pr, 'spacing');
    }
    if (!numbering || (!list && (!level || scope === 'insert'))) removeAll(pr, 'numPr');
    if (list && numbering && first(pr, 'numPr') && marker) marker.textContent = '';
    if (level && override('centered'))
      setWord(pr, 'jc', { val: look.centered ? 'center' : 'left' });
    const rp = clean(child(first(sample?.p, 'r'), 'rPr'));
    for (const run of all(p, 'r')) {
      const emphasis = children(child(run, 'rPr')).filter((e) =>
        ['i', 'b', 'rStyle'].includes(e.localName),
      );
      if (rp) replaceElement(run, 'rPr', rp);
      const style = properties(run, 'rPr');
      for (const el of emphasis) replaceElement(style, el.localName, el);
      if (override(level ? 'accent' : 'ink')) {
        remove(child(style, 'color'));
        setWord(style, 'color', { val: level ? look.accent : look.ink });
      }
      if (override(level ? 'headingFont' : 'font')) {
        const face = level ? look.headingFont : look.font;
        remove(child(style, 'rFonts'));
        setWord(style, 'rFonts', { ascii: face, hAnsi: face });
      }
      if (override(level ? 'titleSize' : 'bodySize'))
        setWord(style, 'sz', {
          val: String(
            Math.round(
              2 *
                (level
                  ? Math.max(look.bodySize + 1, look.titleSize * (level === 1 ? 1 : 0.77))
                  : look.bodySize),
            ),
          ),
        });
    }
  }
  const old = child(body, 'sectPr');
  if (section) {
    const page = root.ownerDocument!.importNode(section, true);
    writer.clean(page);
    removeAll(page, 'sectPrChange', 'printerSettings', 'pgNumType');
    for (const item of children(page).filter((e) =>
      /^(header|footer)Reference$/.test(e.localName),
    )) {
      const refInfo = references.find((r) => r.id === relId(item));
      if (scope === 'insert' || !refInfo) {
        remove(item);
        continue;
      }
      const { target, type, id } = refInfo;
      if (!writer.files[target])
        writer.part(target, 'wordprocessingml.' + type, cleanFurniture(writer, target));
      if (!links.some((l) => l.id === id)) include(type, target, id);
    }
    if (scope === 'insert') removeAll(page, 'titlePg');
    remove(old);
    body.appendChild(page);
  } else removeAll(old, 'headerReference', 'footerReference');
  removeUnknownRelations(root, links);
  writer.part(wordMain, 'wordprocessingml.document.main', root);
  writer.links(wordMain, links);
  return writer.finish(wordMain);
}
