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
const elements = (xml: Xml, name: string) =>
  xml ? Array.from(xml.getElementsByTagNameNS('*', name)) : [];
const first = (xml: Xml, name: string) => xml?.getElementsByTagNameNS('*', name)[0];
const attr = (el: Element | undefined, name: string) =>
  el ? Array.from(el.attributes).find((a) => a.localName === name)?.value : undefined;
const color = (value?: string) =>
  value && /^[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : undefined;
const font = (value?: string) =>
  presentationFonts.find((f) => f.toLowerCase() === value?.toLowerCase());
function size(value: string | undefined, divisor: number, heading = false) {
  const n = Math.round(Number(value) / divisor);
  if (n >= (heading ? 12 : 8) && n <= (heading ? 56 : 32)) return n;
}
function xmlFile(bytes: Uint8Array | undefined) {
  if (!bytes) return;
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('XML non pris en charge.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('Modèle Office illisible.');
  return doc;
}

async function visualParts(file: File, parts: string[]) {
  if (!file.size || file.size > presentationLimits.officeBytes)
    throw Error('Modèle vide ou supérieur à 16 Mio.');
  const { unzip } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    let total = 0,
      invalid = false;
    const seen = new Set<string>();
    const timer = setTimeout(() => {
      cancel();
      reject(Error('Analyse trop longue. Fournis un exemple plus léger.'));
    }, 15000);
    const cancel = unzip(
      bytes,
      {
        filter(part) {
          if (!parts.includes(part.name)) return false;
          total += part.originalSize;
          if (seen.has(part.name) || !Number.isFinite(total) || total > 8 * 1024 * 1024)
            invalid = true;
          seen.add(part.name);
          return !invalid;
        },
      },
      (error, files) => {
        clearTimeout(timer);
        if (error || invalid || !files?.[parts[0]])
          reject(
            Error(
              'Modèle illisible ou trop volumineux. Utilise un fichier Office sans mot de passe.',
            ),
          );
        else resolve(files);
      },
    );
  });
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
  if (!file.name.toLowerCase().endsWith('.' + format))
    throw Error('Le modèle doit être un fichier .' + format + '.');
  if (format === 'md')
    return {
      name: file.name,
      structure: markdownStructure(await readSource(file, true)),
      look: {},
    };
  const isWord = format === 'docx';
  const themePath = isWord ? 'word/theme/theme1.xml' : 'ppt/theme/theme1.xml';
  const parts = isWord
    ? ['word/document.xml', 'word/styles.xml', themePath]
    : [
        'ppt/presentation.xml',
        'ppt/slideMasters/slideMaster1.xml',
        themePath,
        'ppt/slides/slide1.xml',
        'ppt/slides/slide2.xml',
        'ppt/slides/slide3.xml',
      ];
  const files = await visualParts(file, parts);
  const main = xmlFile(files[parts[0]])!;
  const theme = xmlFile(files[themePath]);
  const styles = xmlFile(files[parts[1]]);
  const look = isWord
    ? wordLook(main, styles)
    : slideLook(
        main,
        parts.slice(3).map((path) => xmlFile(files[path])),
        styles,
      );
  look.font ??= font(attr(first(first(theme, 'minorFont'), 'latin'), 'typeface'));
  look.headingFont ??=
    font(attr(first(first(theme, 'majorFont'), 'latin'), 'typeface')) ?? look.font;
  look.accent ??= color(attr(first(first(theme, 'accent1'), 'srgbClr'), 'val'));
  const defined = Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined));
  if (!Object.keys(defined).length)
    throw Error('Aucun style exploitable détecté. Décris le visuel ou choisis un autre modèle.');
  return { name: file.name, look: defined };
}
