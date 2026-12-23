import type { Unzipped } from 'fflate';
import { presentationLimits } from './presentation';

export const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
};
export class TemplateError extends Error {}
type Xml = Document | Element | undefined;
export const all = (doc: Xml, name: string) =>
  doc ? Array.from(doc.getElementsByTagNameNS('*', name)) : [];
export const first = (doc: Xml, name: string) => doc?.getElementsByTagNameNS('*', name)[0];
export const children = (el: Xml): Element[] =>
  el ? Array.from(el.childNodes).filter((n): n is Element => n.nodeType === 1) : [];
export const child = (el: Xml, name: string) => children(el).find((c) => c.localName === name);
export const attr = (el: Element | undefined, key: string) =>
  el ? Array.from(el.attributes).find((a) => a.localName === key)?.value : undefined;
export const relId = (el: Element | undefined) =>
  el?.getAttributeNS(NS.r, 'id') || el?.getAttribute('r:id') || '';
export const relPath = (path: string) => path.replace(/[^/]+$/, '_rels/$&.rels');
export type Relation = { id: string; type: string; target: string };
const allowed =
  /^(?:ppt\/(?:presentation|tableStyles|slides\/slide\d+|slideMasters\/slideMaster\d+|slideLayouts\/slideLayout\d+|theme\/theme\d+)|word\/(?:document|styles|numbering|theme\/theme\d+|header\d+|footer\d+))\.xml$/;
const media = /^(?:ppt|word)\/media\/[a-zA-Z0-9._ -]+\.(?:jpe?g|png|gif)$/i;
export const xmlLimit = 24 * 1024 * 1024;
export const packageLimit = 64 * 1024 * 1024;
export function partFilter() {
  let total = 0,
    xml = 0,
    count = 0;
  const seen = new Set<string>();
  return (entry: { name: string; originalSize: number; size: number; compression: number }) => {
    const { name, originalSize } = entry;
    if (++count > 5000 || /(?:^|\/)(?:vbaProject\.bin|activeX\/)/i.test(name))
      throw new TemplateError(
        'Modèle Office trop complexe ou contenant des macros ou contrôles actifs.',
      );
    const picture = media.test(name);
    if (!picture && !allowed.test(name.replace('/_rels/', '/').replace(/\.rels$/, '')))
      return false;
    total += originalSize;
    if (!picture) xml += originalSize;
    if (
      seen.has(name) ||
      !Number.isSafeInteger(originalSize) ||
      originalSize < 0 ||
      total > packageLimit ||
      xml > xmlLimit ||
      (!picture && originalSize > 8 * 1024 * 1024) ||
      (entry.compression === 0 && entry.size !== originalSize)
    )
      throw new TemplateError('Modèle Office trop volumineux une fois décompressé ou endommagé.');
    seen.add(name);
    return true;
  };
}
export function archiveParts(bytes: Uint8Array, files: Unzipped, parse: (s: string) => Document) {
  if (!bytes.length || bytes.length > presentationLimits.officeBytes)
    throw new TemplateError('Le modèle Office dépasse 16 Mio.');
  const cache = new Map<string, Document>();
  const links = new Map<string, Relation[]>();
  const xml = (path: string) => {
    if (cache.has(path)) return cache.get(path)!;
    const data = files[path];
    if (!data) throw new TemplateError('Modèle Office incomplet. Vérifie le fichier choisi.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new TemplateError('Modèle XML non pris en charge.');
    const doc = parse(text);
    if (!doc?.documentElement || first(doc, 'parsererror'))
      throw new TemplateError('Le modèle Office est illisible.');
    cache.set(path, doc);
    return doc;
  };
  function relations(path: string) {
    if (links.has(path)) return links.get(path)!;
    const result: Relation[] = [];
    if (files[relPath(path)])
      for (const el of all(xml(relPath(path)), 'Relationship')) {
        if (el.getAttribute('TargetMode') === 'External') continue;
        const raw = el.getAttribute('Target') ?? '';
        if (!raw || /[:\\?#]/.test(raw)) continue;
        const parts = raw.startsWith('/') ? [] : path.split('/').slice(0, -1);
        for (const segment of raw.replace(/%20/gi, ' ').split('/')) {
          if (segment === '..') parts.pop();
          else if (segment && segment !== '.') parts.push(segment);
        }
        const target = parts.join('/');
        const id = el.getAttribute('Id') || '',
          type = el.getAttribute('Type')?.split('/').pop() || '';
        if (
          !/^[a-zA-Z_][\w.-]{0,80}$/.test(id) ||
          !files[target] ||
          target.split('/')[0] !== path.split('/')[0]
        )
          continue;
        if (type === 'image' && !media.test(target)) continue;
        result.push({ id, type, target });
      }
    links.set(path, result);
    return result;
  }
  const related = (file: string, type: string, id?: string) =>
    relations(file).find((r) => r.type === type && (id === undefined || id === r.id))?.target;
  function imageFile(path?: string) {
    if (!path || !media.test(path)) return;
    const data = files[path];
    if (!data?.length) return;
    if (
      /\.png$/i.test(path) &&
      data[0] === 137 &&
      data[1] === 80 &&
      data[2] === 78 &&
      data[3] === 71
    )
      return data;
    if (/\.jpe?g$/i.test(path) && data[0] === 255 && data[1] === 216 && data[2] === 255)
      return data;
    if (/\.gif$/i.test(path) && data[0] === 71 && data[1] === 73 && data[2] === 70) return data;
  }
  return {
    xml,
    relations,
    related,
    imageFile,
    has: (path: string) => !!files[path],
    paths: Object.keys(files),
  };
}
export type OfficeArchive = ReturnType<typeof archiveParts>;
export function officeImages(pack: OfficeArchive, path: string) {
  return pack.relations(path).filter((r) => r.type === 'image' && pack.imageFile(r.target));
}
export function toBase64(bytes: Uint8Array) {
  const rows: string[] = [];
  for (let start = 0; start < bytes.length; start += 24576)
    rows.push(btoa(String.fromCharCode(...bytes.subarray(start, start + 24576))));
  return rows.join('');
}
