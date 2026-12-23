import pptxgen from 'pptxgenjs';
import { Document, Packer, Paragraph, Table, Footer, SimpleField, BorderStyle } from 'docx';
import {
  presentationSlides,
  presentationTitle,
  type PresentationDraft,
  type OutputScope,
} from '../shared/presentation';

export function wordPresentation(
  { content, look }: PresentationDraft,
  children: (Paragraph | Table)[],
  scope: OutputScope = 'full',
) {
  const heading = (factor: number) => ({
    run: {
      font: look.headingFont,
      bold: true,
      color: look.accent,
      size: Math.round(Math.max(look.bodySize + 1, look.titleSize * factor) * 2),
    },
    paragraph: {
      alignment: look.centered ? ('center' as const) : ('left' as const),
      keepNext: true,
    },
  });
  return Packer.toBuffer(
    new Document({
      title: presentationTitle(content),
      creator: 'KerAI',
      background: { color: look.paper },
      styles: {
        default: {
          document: { run: { font: look.font, size: look.bodySize * 2, color: look.ink } },
          heading1: heading(1),
          heading2: heading(0.77),
          heading3: heading(0.65),
          heading4: heading(0.56),
          heading5: heading(0.5),
          heading6: heading(0.48),
        },
      },
      sections: [
        {
          properties: { page: { margin: { top: 1150, right: 1190, bottom: 1120, left: 1190 } } },
          footers:
            scope === 'insert'
              ? undefined
              : {
                  default: new Footer({
                    children: [
                      new Paragraph({
                        alignment: 'right',
                        border: {
                          top: { color: look.accent, style: BorderStyle.SINGLE, size: 8, space: 6 },
                        },
                        children: [new SimpleField('PAGE', '1')],
                      }),
                    ],
                  }),
                },
          children,
        },
      ],
    }),
  );
}

export async function powerPointPresentation(
  draft: PresentationDraft,
  scope: OutputScope = 'full',
) {
  const { look, content } = draft;
  const pages = presentationSlides(draft, scope);
  if (pages.length > 200)
    throw Error(
      'Plus de 200 diapositives. Réduis le contenu ou utilise un corps de texte plus petit.',
    );
  const deck = new pptxgen();
  const width = look.aspect === 'standard' ? 10 : 13.333;
  deck.layout = look.aspect === 'standard' ? 'LAYOUT_4x3' : 'LAYOUT_WIDE';
  deck.title = presentationTitle(content);
  deck.author = 'KerAI';
  deck.theme = { headFontFace: look.headingFont, bodyFontFace: look.font };
  const textWidth = width - 1.42;
  pages.forEach(({ title, body, cover }, i) => {
    const slide = deck.addSlide();
    slide.background = { color: look.paper };
    const align = look.centered ? 'center' : 'left';
    const rule = (x: number, y: number, w: number, h: number) =>
      slide.addShape(deck.ShapeType.rect, {
        x,
        y,
        w,
        h,
        fill: { color: look.accent },
        line: { transparency: 100 },
      });
    if (cover) {
      rule(0, 0, 0.19, 7.5);
      // A restrained motif above the text keeps the whole cover editable.
      for (let ring = 0; ring < 3; ring++) {
        const diameter = 1.46 - 0.38 * ring;
        slide.addShape(deck.ShapeType.ellipse, {
          x: width - 1.42 - diameter / 2 + ring * 0.24,
          y: 1 - diameter / 2,
          w: diameter,
          h: diameter,
          fill: { color: look.accent, transparency: 88 - ring * 14 },
          line: { transparency: 100 },
          objectName: 'Décor ' + (ring + 1),
        });
      }
    }
    rule(look.centered ? (width - 1.15) / 2 : 0.72, cover ? 1.95 : 0.48, 1.15, 0.065);
    slide.addText(title, {
      x: 0.71,
      y: cover ? 2.16 : 0.66,
      w: textWidth,
      h: cover ? 1.85 : 1.04,
      align,
      fontFace: look.headingFont,
      fontSize: look.titleSize,
      bold: true,
      color: look.accent,
      margin: 0,
      fit: 'shrink',
      valign: 'middle',
      objectName: 'Titre',
    });
    if (body)
      slide.addText(body, {
        x: 0.71,
        y: cover ? 4.26 : 1.95,
        w: textWidth,
        h: cover ? 1.68 : 4.7,
        fontFace: look.font,
        fontSize: look.bodySize,
        color: look.ink,
        align: cover ? align : 'left',
        margin: 0,
        fit: 'shrink',
        valign: 'top',
        paraSpaceAfter: 5,
        objectName: 'Contenu',
      });
    if (!cover && scope === 'full') {
      rule(0.71, 6.97, textWidth, 0.015);
      slide.addText(`${i + 1} / ${pages.length}`, {
        x: width - 2.6,
        y: 7.03,
        w: 1.88,
        h: 0.25,
        fontFace: look.font,
        fontSize: 10,
        color: look.ink,
        align: 'right',
        margin: 0,
        objectName: 'Pagination',
      });
    }
  });
  return Buffer.from((await deck.write({ outputType: 'nodebuffer', compression: true })) as Buffer);
}
