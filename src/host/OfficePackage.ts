import { nativeTable } from '../shared/powerPointFrames';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { strToU8, unzipSync, zipSync, type Unzipped } from 'fflate';
import { posix } from 'node:path';
import {
  all,
  archiveParts,
  attr,
  children,
  NS,
  partFilter,
  relPath,
  TemplateError,
  packageLimit,
  type OfficeArchive,
  type Relation,
} from '../shared/officeArchive';
import { presentationLimits, type OfficeOutput } from '../shared/presentation';

export type OfficeReference = NonNullable<OfficeOutput['reference']>;
const invalid = () =>
  new TemplateError('Modèle Office illisible. Choisis un fichier valide sans protection.');
export function parseXml(text: string) {
  const parser = new DOMParser({
    errorHandler: () => {
      throw invalid();
    },
  });
  return parser.parseFromString(text, 'application/xml');
}
export function readTemplate(data: string) {
  try {
    const bytes = Buffer.from(data, 'base64');
    if (bytes.length > presentationLimits.officeBytes) throw invalid();
    const files = unzipSync(bytes, { filter: partFilter() });
    return archiveParts(bytes, files, parseXml);
  } catch (e) {
    if (e instanceof TemplateError) throw e;
    throw invalid();
  }
}
export const remove = (node?: Node | null) => {
  node?.parentNode?.removeChild(node);
};
export const removeAll = (node: Element | Document | undefined, ...names: string[]) => {
  if (names.length === 1) {
    for (const item of all(node, names[0])) remove(item);
    return;
  }
  const rejected = new Set(names);
  for (const item of all(node, '*')) if (rejected.has(item.localName)) remove(item);
};
export const sourceRoot = (pack: OfficeArchive, path: string) =>
  pack.xml(path).documentElement.cloneNode(true) as Element;
export const serialize = (node: Node) => new XMLSerializer().serializeToString(node);
const prefix = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function make(
  parent: Element,
  ns: 'p' | 'w' | 'a',
  tag: string,
  attrs: Record<string, string> = {},
) {
  const el = parent.ownerDocument!.createElementNS(NS[ns], ns + ':' + tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('w:')) el.setAttributeNS(NS.w, key, value);
    else if (key.startsWith('r:')) el.setAttributeNS(NS.r, key, value);
    else el.setAttribute(key, value);
  }
  parent.appendChild(el);
  return el;
}
/** Rebuild OPC relationships. Never package the original document, notes, metadata,
 * hidden slides, linked pictures, executable parts or embedded spreadsheets. */
export class OfficeWriter {
  readonly files: Unzipped = Object.create(null);
  private readonly types = new Map<string, string>();
  private size = 0;
  constructor(
    readonly pack: OfficeArchive,
    readonly artwork: boolean,
  ) {}
  private write(file: string, data: Uint8Array) {
    if (Object.hasOwn(this.files, file)) return;
    this.size += data.byteLength;
    if (this.size > packageLimit)
      throw new TemplateError(
        'Le document produit est trop lourd. Réduis le nombre de pages ou les images.',
      );
    this.files[file] = data as Unzipped[string];
  }
  part(path: string, type: string, node: Element | string) {
    this.types.set(path, 'application/vnd.openxmlformats-officedocument.' + type + '+xml');
    this.write(path, strToU8(prefix + (typeof node === 'string' ? node : serialize(node))));
  }
  links(path: string, rels: Relation[]) {
    if (!rels.length) return;
    const ids = new Set<string>();
    const entries = rels.map(({ id, type, target }) => {
      if (ids.has(id)) throw invalid();
      ids.add(id);
      if (type === 'hyperlink' && /^https?:\/\//i.test(target))
        return `<Relationship Id="${esc(id)}" Type="${NS.r}/hyperlink" Target="${esc(target)}" TargetMode="External"/>`;
      return `<Relationship Id="${esc(id)}" Type="${NS.r}/${type}" Target="${esc(posix.relative(posix.dirname(path), target).replace(/ /g, '%20'))}"/>`;
    });
    this.write(
      path ? relPath(path) : '_rels/.rels',
      strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          entries.join('') +
          '</Relationships>',
      ),
    );
  }
  /** Keep the artwork and native geometry, never the source paragraphs. */
  clean(root: Element, tables = false) {
    for (const frame of all(root, 'graphicFrame'))
      if (!tables || !nativeTable(frame)) remove(frame);
    removeAll(
      root,
      'hlinkClick',
      'hlinkHover',
      'hlinkMouseOver',
      'hyperlink',
      'extLst',
      'oleObj',
      'object',
      'control',
      'controls',
      'contentPart',
      'custDataLst',
      'transition',
      'timing',
      'snd',
      'sndAc',
      'audioFile',
      'videoFile',
      'audioCd',
      'media',
      'oleObject',
      'extVmlDrawing',
      'legacyDrawing',
      'legacyDrawingHF',
      'dataBinding',
      'altChunk',
      'subDoc',
      'instrText',
      'delInstrText',
      'customXml',
      'fldSimple',
      'fldChar',
      'ins',
      'del',
      'moveFrom',
      'moveTo',
      'commentReference',
      'commentRangeStart',
      'commentRangeEnd',
      'bookmarkStart',
      'bookmarkEnd',
      'footnoteReference',
      'endnoteReference',
      'lastRenderedPageBreak',
      'docVars',
      'webHidden',
      'txBoxContent',
      'script',
      'OLEObject',
      'attachedTemplate',
      'mailMerge',
      'altChunkPr',
      'docVar',
      'binData',
      'movie',
      'HTMLControl',
      'smartTagPr',
      'embedRegular',
      'embedBold',
      'embedItalic',
      'embedBoldItalic',
      'tblCaption',
      'tblDescription',
      'sound',
      'audio',
      'video',
      'webVideoPr',
    );
    for (const node of [root, ...all(root, '*')]) {
      const tableStyle =
        tables && node.namespaceURI === NS.a && node.localName === 'tableStyleId'
          ? node.textContent?.trim()
          : undefined;
      for (const sub of Array.from(node.childNodes))
        if ([3, 4, 7, 8].includes(sub.nodeType)) remove(sub);
      if (tableStyle && /^\{[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\}$/i.test(tableStyle))
        node.appendChild(node.ownerDocument!.createTextNode(tableStyle));
      for (const key of [
        'descr',
        'title',
        'tooltip',
        'action',
        'alt',
        'href',
        'src',
        'o:title',
        'o:href',
        'o:althref',
        'o:relid',
        'o:ole',
        'o:movie',
        'o:connectlocs',
        'macro',
        'spid',
      ])
        node.removeAttribute(key);
      if (node.localName === 'cNvPr' || node.localName === 'docPr')
        node.setAttribute('name', 'Objet ' + (attr(node, 'id') ?? ''));
      if (node.localName === 'cSld') node.removeAttribute('name');
    }
  }
  images(source: string, root: Element) {
    const retained = new Map<string, Relation>();
    for (const node of [...all(root, 'blip'), ...all(root, 'imagedata')]) {
      node.removeAttributeNS(NS.r, 'link');
      const id = attr(node, 'embed') ?? attr(node, 'id');
      const path = id ? this.pack.related(source, 'image', id) : undefined;
      const bytes = path && this.artwork ? this.pack.imageFile(path) : undefined;
      if (path && id && bytes) {
        this.write(path, bytes);
        retained.set(id, { id, type: 'image', target: path });
        continue;
      }
      let item: Node = node;
      if (source.startsWith('word/')) {
        while (
          item.parentNode &&
          item.parentNode !== root &&
          !['drawing', 'pict', 'AlternateContent'].includes((item as Element).localName)
        )
          item = item.parentNode!;
        if (item !== root) remove(item);
        continue;
      }
      while (
        item.parentNode &&
        item.parentNode !== root &&
        !['pic', 'blipFill', 'drawing', 'pict', 'bgPr'].includes((item as Element).localName ?? '')
      )
        item = item.parentNode!;
      if ((item.parentNode as Element)?.localName === 'pic') item = item.parentNode!;
      if ((item.parentNode as Element)?.localName === 'bgPr')
        item = item.parentNode!.parentNode ?? item;
      if ((item.parentNode as Element)?.localName === 'bg') item = item.parentNode!;
      if (item !== root) remove(item);
    }
    return [...retained.values()];
  }
  finish(main: string) {
    this.links('', [{ id: 'rId1', type: 'officeDocument', target: main }]);
    const defaults = {
      rels: 'application/vnd.openxmlformats-package.relationships+xml',
      xml: 'application/xml',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      gif: 'image/gif',
    };
    this.write(
      '[Content_Types].xml',
      strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          Object.entries(defaults)
            .map(([ext, t]) => `<Default Extension="${ext}" ContentType="${t}"/>`)
            .join('') +
          [...this.types]
            .map(([path, t]) => `<Override PartName="/${esc(path)}" ContentType="${t}"/>`)
            .join('') +
          '</Types>',
      ),
    );
    return Buffer.from(zipSync(this.files, { level: 3 }));
  }
}
export function copyTheme(writer: OfficeWriter, source: string) {
  const path = writer.pack.related(source, 'theme');
  if (path && /^((ppt|word)\/theme\/theme\d+\.xml)$/.test(path) && !writer.files[path]) {
    const theme = sourceRoot(writer.pack, path);
    writer.clean(theme);
    writer.links(path, writer.images(path, theme));
    writer.part(path, 'theme', theme);
  }
  return path && writer.files[path] ? path : undefined;
}
export function removeUnknownRelations(root: Element, rels: Relation[]) {
  const valid = new Set(rels.map((r) => r.id));
  for (const el of [root, ...all(root, '*')]) {
    for (const a of Array.from(el.attributes))
      if ((a.namespaceURI === NS.r || a.prefix === 'r') && !valid.has(a.value))
        el.removeAttributeNode(a);
  }
}
export function replaceElement(parent: Element, tag: string, source?: Element) {
  for (const el of children(parent)) if (el.localName === tag) remove(el);
  if (source)
    parent.insertBefore(parent.ownerDocument!.importNode(source, true), parent.firstChild);
}
