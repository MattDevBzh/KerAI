export const presentationFormats = ['docx', 'md', 'pptx'] as const;
export type PresentationFormat = (typeof presentationFormats)[number];
export const presentationFonts = [
  'Aptos',
  'Aptos Display',
  'Calibri',
  'Arial',
  'Georgia',
  'Garamond',
  'Cambria',
  'Verdana',
  'Tahoma',
  'Helvetica',
  'Trebuchet MS',
  'Times New Roman',
  'Segoe UI',
  'Inter',
  'Montserrat',
  'Roboto',
  'Open Sans',
  'Lato',
  'Courier New',
  'Consolas',
] as const;
export const markdownBlocks = [
  'titre',
  'section',
  'sous-titre',
  'paragraphe',
  'puces',
  'numéros',
  'citation',
  'tableau',
  'code',
  'séparateur',
  'cases',
  'gras',
  'italique',
  'lien',
] as const;
export type MarkdownBlock = (typeof markdownBlocks)[number];
export type PresentationLook = {
  font: (typeof presentationFonts)[number];
  headingFont: (typeof presentationFonts)[number];
  accent: string;
  paper: string;
  ink: string;
  titleSize: number;
  bodySize: number;
  centered: boolean;
  aspect: 'wide' | 'standard';
};
export const layoutKinds = ['cover', 'story', 'split', 'metrics', 'steps', 'statement'] as const;
export type LayoutKind = (typeof layoutKinds)[number];
export type OutputScope = 'full' | 'insert';
export const adjustable = [
  'font',
  'headingFont',
  'titleSize',
  'bodySize',
  'centered',
  'ink',
  'paper',
  'accent',
] as const;
export type StyleKey = (typeof adjustable)[number];
/** Available only in the local save command. Never part of a provider request. */
export type OfficeOutput = {
  scope: OutputScope;
  reference?: { data: string; artwork: boolean; choices: number[]; changes: StyleKey[] };
};
export const zoneRoles = ['title', 'text', 'value', 'label', 'heading', 'cell'] as const;
export type SlideFrame = {
  id: number;
  page: number;
  kind: LayoutKind;
  slots: {
    role: (typeof zoneRoles)[number];
    box: number[];
    capacity: number;
    group?: number;
    cell?: number[];
  }[];
};
export type SlidePlan = { frames: SlideFrame[]; sequence: number[] };
export type FilledSlide = { id: number; values: string[] };
export type PresentationInput = {
  format: PresentationFormat;
  prompt: string;
  instructions: string;
  source: string;
  structure?: MarkdownBlock[];
  composition?: {
    scope: OutputScope;
    plan?: SlidePlan;
    layouts?: { kind: LayoutKind; zones: number }[];
  };
  model?: string;
};
export type PresentationDraft = {
  content: string;
  look: PresentationLook;
  slides?: FilledSlide[];
  actualModel?: string;
};
export type PresentationCommand =
  | { action: 'generate'; input: PresentationInput }
  | { action: 'cancel' }
  | { action: 'save'; format: PresentationFormat; draft: PresentationDraft; office?: OfficeOutput };
export type PresentationRequest = {
  type: 'presentation';
  requestId: string;
  command: PresentationCommand;
};
export type PresentationResult = {
  type: 'presentationResult';
  requestId: string;
  draft?: PresentationDraft;
  saved?: boolean;
  cancelled?: boolean;
  error?: string;
};
export const presentationLimits = {
  prompt: 6000,
  instructions: 3000,
  source: 60000,
  content: 120000,
  officeBytes: 16 * 1024 * 1024,
};
export function defaultLook(format: PresentationFormat): PresentationLook {
  const slides = format === 'pptx';
  return {
    font: 'Aptos',
    headingFont: 'Aptos Display',
    accent: '166361',
    paper: 'FFFFFF',
    ink: '192E42',
    titleSize: slides ? 32 : 24,
    bodySize: slides ? 18 : 11,
    centered: false,
    aspect: 'wide',
  };
}
export function presentationTitle(content: string) {
  return (
    (
      content.match(/^#\s+(.+)$/m)?.[1] ??
      content.split('\n').find((line) => line.trim()) ??
      'Présentation'
    )
      .replace(/[*_`<>]/g, '')
      .trim()
      .slice(0, 120) || 'Présentation'
  );
}
/** The preview and editable slide deck use the same heading and continuation breaks. */
export function presentationSlides(
  { content, look }: PresentationDraft,
  scope: OutputScope = 'full',
  naturalLines = false,
) {
  const maxColumns = Math.floor((look.aspect === 'wide' ? 1430 : 1020) / look.bodySize);
  const maxLines = Math.max(4, Math.min(11, Math.floor(230 / look.bodySize)));
  const slides: { title: string; body: string; cover: boolean }[] = [];
  const plain = (s: string) =>
    s
      .replace(/!?(?:\[([^\[\]]+)\])\(([^)]+)\)/g, '$1 ($2)')
      .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
      .trim();
  const rawSections = content.trim().split(/\r?\n(?=#{1,2}\s+)/);
  // The same reviewed draft can switch between a full deck and an insert.
  // Omit an opening title with at most a short subtitle, never a list of facts.
  const opening = rawSections[0]
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim());
  const titlePage =
    opening.length <= 2 &&
    /^#\s/.test(opening[0] ?? '') &&
    (!opening[1] || (opening[1].length <= 120 && !/^\s*(?:[-*+>]|[0-9]+[.)])\s/.test(opening[1])));
  const sections =
    scope === 'insert' && rawSections.length > 1 && titlePage ? rawSections.slice(1) : rawSections;
  for (const section of sections) {
    const lines = section.split(/\r?\n/);
    const heading = lines[0].match(/^(#{1,2})\s+(.+)$/);
    if (heading) lines.shift();
    const label = heading ? plain(heading[2]) : 'Présentation';
    const title = Array.from(label).length <= 105 ? label : 'Présentation';
    if (title !== label) lines.unshift(label);
    let batch: string[] = [];
    let rows = 0;
    const publish = () => {
      slides.push({
        title,
        body: batch.join('\n'),
        cover: scope === 'full' && slides.length === 0 && heading?.[1] === '#' && rows <= 2,
      });
      batch = [];
      rows = 0;
    };
    for (const raw of lines) {
      const line = plain(raw)
        .replace(/^###*\s+/, '')
        .replace(/^[-*+]\s+/, '• ');
      if (!line || /^([-*_])\1\1+$/.test(line)) continue;
      const chars = Array.from(line);
      for (let offset = 0; offset < chars.length; ) {
        if (rows === maxLines) publish();
        let count = Math.min(maxColumns, chars.length - offset);
        if (offset + count < chars.length) {
          const space = chars.slice(offset, offset + count).lastIndexOf(' ');
          if (space > maxColumns / 2) count = space + 1;
        }
        const fragment = chars.slice(offset, offset + count).join('');
        if (naturalLines && offset > 0 && batch.length) batch[batch.length - 1] += fragment;
        else batch.push(naturalLines ? fragment : fragment.trimEnd());
        rows++;
        offset += count;
      }
    }
    publish();
  }
  return slides;
}
