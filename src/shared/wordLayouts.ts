import {
  all,
  attr,
  child,
  children,
  first,
  officeImages,
  relId,
  TemplateError,
  type OfficeArchive,
} from './officeArchive';

export const wordMain = 'word/document.xml';
export type WordLayout = {
  width: number;
  height: number;
  margins: { left: number; right: number; top: number; bottom: number };
  columns: number;
  header: boolean;
  footer: boolean;
  logo?: string;
  table: boolean;
  border?: string;
};
export const wordValue = (e?: Element) => attr(e, 'val');
const number = (el: Element | undefined, name: string, fallback: number) => {
  const n = Number(attr(el, name));
  return Number.isFinite(n) && n >= 0 && n < 50000 ? n : fallback;
};
export function readWord(pack: OfficeArchive) {
  const doc = pack.xml(wordMain);
  const body = child(doc.documentElement, 'body');
  if (doc.documentElement.localName !== 'document' || !body)
    throw new TemplateError('Ce modèle n’est pas un document Word.');
  const section = all(body, 'sectPr').at(-1);
  const pg = child(section, 'pgSz'),
    m = child(section, 'pgMar');
  const stylesPath = pack.related(wordMain, 'styles') ?? 'word/styles.xml';
  const styles = pack.has(stylesPath) ? pack.xml(stylesPath) : undefined;
  const references = children(section).flatMap((el) => {
    const type = el.localName.replace(/Reference$/, '');
    if (type !== 'header' && type !== 'footer') return [];
    const target = pack.related(wordMain, type, relId(el));
    return target && new RegExp('^word/' + type + '\\d+\\.xml$').test(target)
      ? [{ el, type, target, id: relId(el) }]
      : [];
  });
  const head = references.find((r) => r.type === 'header');
  const layout: WordLayout = {
    width: number(pg, 'w', 11906) || 11906,
    height: number(pg, 'h', 16838) || 16838,
    margins: {
      top: number(m, 'top', 1440),
      bottom: number(m, 'bottom', 1440),
      left: number(m, 'left', 1440),
      right: number(m, 'right', 1440),
    },
    columns: Math.min(10, number(child(section, 'cols'), 'num', 1) || 1),
    header: !!head,
    footer: references.some((r) => r.type === 'footer'),
    table: !!first(body, 'tbl'),
    logo: head ? officeImages(pack, head.target)[0]?.target : undefined,
    border: head ? attr(first(first(pack.xml(head.target), 'pBdr'), 'bottom'), 'color') : undefined,
  };
  const styleMap = new Map(all(styles, 'style').map((el) => [attr(el, 'styleId') ?? '', el]));
  const type = (id: string, para?: Element) => {
    const style = styleMap.get(id);
    const name = wordValue(child(style, 'name')) ?? '';
    const level = Number(
      wordValue(child(child(para, 'pPr'), 'outlineLvl')) ??
        wordValue(child(child(style, 'pPr'), 'outlineLvl')),
    );
    for (const key of [id, name]) {
      if (/^(Title|Titre|DocumentTitle)$/i.test(key)) return 'title';
      const n = key.match(/^(?:heading|titre)\s*([1-6])$/i);
      if (n) return 'h' + n[1];
    }
    if (level >= 0 && level < 6) return 'h' + (level + 1);
    if (/title|titre|cover/i.test(name + ' ' + id) && !/subtitle|sous.titre/i.test(name + ' ' + id))
      return 'title';
    if (first(para, 'numPr') || /list|puce/i.test(name + ' ' + id)) return 'list';
    return 'body';
  };
  const paragraphs = children(body).filter(
    (p) => p.localName === 'p' && all(p, 't').some((t) => t.textContent?.trim()),
  );
  const examples = new Map<string, { id: string; p?: Element; style?: Element }>();
  for (const [i, p] of paragraphs.entries()) {
    const id = wordValue(first(p, 'pStyle')) || 'Normal';
    let role = type(id, p);
    if (
      !i &&
      role === 'body' &&
      (Number(wordValue(first(p, 'sz'))) >= 32 ||
        (first(p, 'b') && wordValue(first(p, 'jc')) === 'center'))
    )
      role = 'title';
    if (!examples.has(role)) examples.set(role, { id, p, style: styleMap.get(id) });
  }
  for (const [id, style] of styleMap) {
    if (attr(style, 'type') !== 'paragraph') continue;
    const role = type(id);
    if (
      !examples.has(role) &&
      (role !== 'body' || id === 'Normal' || attr(style, 'default') === '1')
    )
      examples.set(role, { id, style });
  }
  // A template using # Heading 1 without a separate title keeps its heading hierarchy.
  const hasTitle = !!examples.get('title')?.p || (!examples.get('h1')?.p && examples.has('title'));
  return {
    doc,
    body,
    section,
    styles,
    stylesPath,
    styleMap,
    examples,
    hasTitle,
    layout,
    references,
  };
}
