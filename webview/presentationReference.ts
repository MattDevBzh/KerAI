import { cellNodes, fields } from '../src/shared/powerPointFrames';
import {
  all as elements,
  attr,
  first,
  partFilter,
  archiveParts,
  toBase64,
  TemplateError,
} from '../src/shared/officeArchive';
import { readPowerPoint, type PowerPointBook } from '../src/shared/powerPointLayouts';
import { readWord, type WordLayout } from '../src/shared/wordLayouts';
import {
  presentationFonts,
  presentationLimits,
  type MarkdownBlock,
  type PresentationFormat,
  type PresentationLook,
} from '../src/shared/presentation';

export interface StyleSample {
  name: string;
  look: Partial<PresentationLook>;
  structure?: MarkdownBlock[];
  office?: {
    data: string;
    book?: PowerPointBook;
    originals?: Map<number, string>[];
    word?: WordLayout;
    images: Record<string, string>;
  };
}
export async function readSource(file: File, example = false) {
  if (!(example ? /\.md$/i : /\.(txt|md)$/i).test(file.name))
    throw Error(
      example
        ? 'Choisis un exemple Markdown (.md).'
        : 'La source doit être un fichier .txt ou .md.',
    );
  if (!file.size || file.size > presentationLimits.source * 4)
    throw Error('Fichier vide ou trop volumineux. Utilise au plus 60 000 caractères.');
  let value: string;
  try {
    value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw Error('Le texte doit être enregistré en UTF-8.');
  }
  if (!value.trim() || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value))
    throw Error('Texte vide ou fichier binaire.');
  if (value.length > presentationLimits.source)
    throw Error(
      'Le texte dépasse 60 000 caractères. Choisis un extrait, aucun texte n’a été tronqué.',
    );
  return value;
}

/** Only a vocabulary of block types crosses the bridge. No excerpts or URLs. */
export function markdownStructure(text: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let fence = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^```|^~~~/.test(line)) {
      if (!fence) blocks.push('code');
      fence = !fence;
    } else if (!fence) {
      const kind: MarkdownBlock = /^#\s/.test(line)
        ? 'titre'
        : /^##\s/.test(line)
          ? 'section'
          : /^#{3,6}\s/.test(line)
            ? 'sous-titre'
            : /^>\s?/.test(line)
              ? 'citation'
              : /^[-+*]\s+\[[xX ]\]/.test(line)
                ? 'cases'
                : /^[-+*]\s/.test(line)
                  ? 'puces'
                  : /^\d+[.)]\s/.test(line)
                    ? 'numéros'
                    : /^([*_-])\1\1+$/.test(line)
                      ? 'séparateur'
                      : /\|.+\|/.test(line)
                        ? 'tableau'
                        : 'paragraphe';
      if (blocks.at(-1) !== kind || kind === 'section') blocks.push(kind);
      if (/\*\*|__/.test(line)) blocks.push('gras');
      else if (/[*_].+[*_]/.test(line)) blocks.push('italique');
      if (/\]\(/.test(line)) blocks.push('lien');
    }
    if (blocks.length >= 48) break;
  }
  return blocks.slice(0, 48);
}

type Xml = Document | Element | undefined;
const color = (value?: string) =>
  value && /^[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : undefined;
const font = (value?: string) =>
  presentationFonts.find((f) => f.toLowerCase() === value?.toLowerCase());
function size(value: string | undefined, divisor: number, heading = false) {
  const n = Math.round(Number(value) / divisor);
  if (n >= (heading ? 12 : 8) && n <= (heading ? 56 : 32)) return n;
}
async function visualParts(file: File) {
  if (!file.size || file.size > presentationLimits.officeBytes)
    throw Error('Modèle vide ou supérieur à 16 Mio.');
  const { unzip } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<import('fflate').Unzipped>((resolve, reject) => {
    const allow = partFilter();
    let invalid: unknown;
    const timer = setTimeout(() => {
      cancel();
      reject(Error('Analyse trop longue. Fournis un exemple plus léger.'));
    }, 15000);
    const cancel = unzip(
      bytes,
      {
        filter(part) {
          if (invalid) return false;
          try {
            return allow(part);
          } catch (error) {
            invalid = error;
            return false;
          }
        },
      },
      (error, files) => {
        clearTimeout(timer);
        if (error || invalid)
          reject(
            invalid instanceof TemplateError
              ? invalid
              : Error(
                  'Modèle illisible ou trop volumineux. Utilise un fichier Office sans mot de passe.',
                ),
          );
        else resolve(files);
      },
    );
  });
  const pack = archiveParts(bytes, files, (s) =>
    new DOMParser().parseFromString(s, 'application/xml'),
  );
  return { pack, data: toBase64(bytes) };
}
function wordLook(doc: Document, styles: Document | undefined): Partial<PresentationLook> {
  if (doc.documentElement.localName !== 'document')
    throw Error('Ce modèle n’est pas un document Word.');
  const styleNodes = elements(styles, 'style');
  const paragraphs = elements(doc, 'p');
  const styleId = (p: Element) => attr(first(p, 'pStyle'), 'val') ?? '';
  const headingId = /^(Heading1|Titre1|Title|Titre)$/i;
  const example = paragraphs.find((p) => headingId.test(styleId(p)));
  const title =
    styleNodes.find((s) => example && attr(s, 'styleId') === styleId(example)) ??
    styleNodes.find((s) => /^(Heading1|Titre1)$/i.test(attr(s, 'styleId') ?? '')) ??
    styleNodes.find((s) => headingId.test(attr(s, 'styleId') ?? ''));
  const normal = styleNodes.find((s) => /^Normal$/i.test(attr(s, 'styleId') ?? ''));
  const body = paragraphs.find((p) => /^(Normal)?$/i.test(styleId(p)) && first(p, 't'));
  const lookup = (nodes: Xml[], name: string, attribute = 'val') =>
    nodes.map((node) => attr(first(node, name), attribute)).find(Boolean);
  const heading = [example, title],
    base = [body, normal, first(styles, 'docDefaults')];
  const align = lookup(heading, 'jc');
  return {
    font: font(lookup(base, 'rFonts', 'ascii') ?? lookup(base, 'rFonts', 'hAnsi')),
    headingFont: font(lookup(heading, 'rFonts', 'ascii')),
    titleSize: size(lookup(heading, 'sz'), 2, true),
    bodySize: size(lookup(base, 'sz'), 2),
    accent: color(lookup(heading, 'color')),
    ink: color(lookup(base, 'color')),
    paper: color(attr(first(doc, 'background'), 'color')),
    centered: align ? align === 'center' : undefined,
  };
}
function slideLook(
  doc: Document,
  slides: (Document | undefined)[],
  master: Document | undefined,
): Partial<PresentationLook> {
  if (doc.documentElement.localName !== 'presentation')
    throw Error('Ce modèle n’est pas un PowerPoint.');
  const dimensions = first(doc, 'sldSz');
  const ratio = Number(attr(dimensions, 'cx')) / Number(attr(dimensions, 'cy'));
  const textShapes = slides.flatMap((slide) =>
    elements(slide, 'sp').filter((sp) => first(sp, 'txBody') && first(sp, 't')),
  );
  const title =
    textShapes.find((shape) => /^(ctrTitle|title)$/.test(attr(first(shape, 'ph'), 'type') ?? '')) ??
    textShapes[0];
  const bodyShapes = textShapes.filter(
    (shape) =>
      shape !== title &&
      !['ctrTitle', 'title', 'dt', 'ftr', 'sldNum'].includes(
        attr(first(shape, 'ph'), 'type') ?? '',
      ) &&
      !['Pagination', 'Titre'].includes(attr(first(shape, 'cNvPr'), 'name') ?? ''),
  );
  const body =
    bodyShapes.find(
      (shape) =>
        attr(first(shape, 'cNvPr'), 'name') === 'Contenu' ||
        attr(first(shape, 'ph'), 'type') === 'body',
    ) ?? bodyShapes[0];
  function properties(shape: Xml, style: string) {
    const runs =
      first(shape, 'rPr') ?? first(shape, 'defRPr') ?? first(first(master, style), 'defRPr');
    return {
      font: font(attr(first(runs, 'latin'), 'typeface')),
      size: attr(runs, 'sz'),
      color: color(attr(first(first(runs, 'solidFill'), 'srgbClr'), 'val')),
    };
  }
  const head = properties(title, 'titleStyle'),
    regular = properties(body, 'bodyStyle');
  const align = attr(first(title, 'pPr'), 'algn');
  return {
    aspect: ratio > 0 && Number.isFinite(ratio) ? (ratio < 1.5 ? 'standard' : 'wide') : undefined,
    accent: head.color,
    ink: regular.color,
    paper: color(attr(first(first(slides[0], 'bg'), 'srgbClr'), 'val')),
    font: regular.font,
    headingFont: head.font,
    bodySize: size(regular.size, 100),
    titleSize: size(head.size, 100, true),
    centered: align ? align === 'ctr' : undefined,
  };
}
export async function analyzeExample(file: File, format: PresentationFormat): Promise<StyleSample> {
  if (
    !file.name.toLowerCase().endsWith('.' + format) &&
    !(format === 'docx' && /\.dotx$/i.test(file.name)) &&
    !(format === 'pptx' && /\.potx$/i.test(file.name))
  )
    throw Error('Le modèle doit être un fichier .' + format + '.');
  if (format === 'md')
    return {
      name: file.name,
      structure: markdownStructure(await readSource(file, true)),
      look: {},
    };
  const isWord = format === 'docx';
  const { pack, data } = await visualParts(file);
  const info = isWord ? readWord(pack) : undefined;
  const book = isWord ? undefined : readPowerPoint(pack);
  const master = book?.designs[0].master;
  const themePath = pack.related(master ?? 'word/document.xml', 'theme');
  const theme = themePath ? pack.xml(themePath) : undefined;
  const look = info
    ? wordLook(info.doc, info.styles)
    : slideLook(
        pack.xml('ppt/presentation.xml'),
        book!.designs.slice(0, 4).map((d) => pack.xml(d.path)),
        master ? pack.xml(master) : undefined,
      );
  if (info) {
    const sample = info.examples.get(info.hasTitle ? 'title' : 'h1');
    const heading = [sample?.p, sample?.style];
    const get = (name: string, key = 'val') =>
      heading.map((el) => attr(first(el, name), key)).find(Boolean);
    look.headingFont = font(get('rFonts', 'ascii')) ?? look.headingFont;
    look.accent = color(get('color')) ?? look.accent;
    look.titleSize = size(get('sz'), 2, true) ?? look.titleSize;
  }
  const images: Record<string, string> = {};
  const media = new Set([
    info?.layout.logo,
    ...(book?.designs.flatMap((d) => d.art.map((a) => a.image)) ?? []),
  ]);
  for (const path of media) {
    if (!path) continue;
    const bytes = pack.imageFile(path);
    if (bytes)
      images[path] =
        'data:image/' +
        (/\.png$/i.test(path) ? 'png' : /\.gif$/i.test(path) ? 'gif' : 'jpeg') +
        ';base64,' +
        toBase64(bytes);
  }
  look.font ??= font(attr(first(first(theme, 'minorFont'), 'latin'), 'typeface'));
  look.headingFont ??=
    font(attr(first(first(theme, 'majorFont'), 'latin'), 'typeface')) ?? look.font;
  look.accent ??= color(attr(first(first(theme, 'accent1'), 'srgbClr'), 'val'));
  const defined = Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined));
  // Local comparison only. Keep the example outside the plan and the output draft.
  const originals = book?.designs.map((d) => {
    const values = new Map<number, string>();
    if (d.fromLayout || d.adapted) return values;
    const xml = pack.xml(d.path);
    const nodes = [...elements(xml, 'sp'), ...elements(xml, 'graphicFrame').flatMap(cellNodes)];
    for (const slot of fields(d)) {
      const sample = elements(nodes[slot.index], 'p')
        .map((p) =>
          elements(p, 't')
            .map((t) => t.textContent)
            .join(''),
        )
        .join('\n');
      values.set(slot.index, sample.slice(0, 2000));
    }
    return values;
  });
  return {
    name: file.name,
    look: defined,
    office: { data, book, originals, images, word: info?.layout },
  };
}
