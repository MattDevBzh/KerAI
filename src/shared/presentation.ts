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
export type PresentationInput = {
  format: PresentationFormat;
  prompt: string;
  instructions: string;
  source: string;
  structure?: MarkdownBlock[];
  model?: string;
};
export type PresentationDraft = { content: string; look: PresentationLook };
export type PresentationCommand =
  | { action: 'generate'; input: PresentationInput }
  | { action: 'cancel' }
  | { action: 'save'; format: PresentationFormat; draft: PresentationDraft };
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
export function presentationSlides({ content, look }: PresentationDraft) {
  const maxColumns = Math.floor((look.aspect === 'wide' ? 1430 : 1020) / look.bodySize);
  const maxLines = Math.max(4, Math.min(11, Math.floor(230 / look.bodySize)));
  const slides: { title: string; body: string; cover: boolean }[] = [];
  const plain = (s: string) =>
    s
      .replace(/!?(?:\[([^\[\]]+)\])\(([^)]+)\)/g, '$1 ($2)')
      .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
      .trim();
  const sections = content.trim().split(/\r?\n(?=#{1,2}\s+)/);
  for (const section of sections) {
    const lines = section.split(/\r?\n/);
    const heading = lines[0].match(/^(#{1,2})\s+(.+)$/);
    if (heading) lines.shift();
    const label = heading ? plain(heading[2]) : 'Présentation';
    const title = Array.from(label).length <= 105 ? label : 'Présentation';
    if (title !== label) lines.unshift(label);
    let batch: string[] = [];
    const publish = () => {
      slides.push({
        title,
        body: batch.join('\n'),
        cover: slides.length === 0 && heading?.[1] === '#' && batch.length <= 2,
      });
      batch = [];
    };
    for (const raw of lines) {
      const line = plain(raw)
        .replace(/^###*\s+/, '')
        .replace(/^[-*+]\s+/, '• ');
      if (!line || /^([-*_])\1\1+$/.test(line)) continue;
      const chars = Array.from(line);
      for (let offset = 0; offset < chars.length; ) {
        if (batch.length === maxLines) publish();
        let count = Math.min(maxColumns, chars.length - offset);
        if (offset + count < chars.length) {
          const space = chars.slice(offset, offset + count).lastIndexOf(' ');
          if (space > maxColumns / 2) count = space + 1;
        }
        batch.push(
          chars
            .slice(offset, offset + count)
            .join('')
            .trimEnd(),
        );
        offset += count;
      }
    }
    publish();
  }
  return slides;
}
