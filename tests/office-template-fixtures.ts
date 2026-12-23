import pptxgen from 'pptxgenjs';
import {
  Document,
  Paragraph,
  TextRun,
  ImageRun,
  Header,
  Footer,
  SimpleField,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  Packer,
} from 'docx';

export const logo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABICAYAAAAJZ/BjAAADIklEQVR4Ae3Bu63tNhBA0T2EK2Ab6kEAMylXwEJUhgphoJzKCKgHtcEWxg4cGLbpdz9zDo0LrsXQl/AmviTFQA1R+EEcQ1fCG/iSFAM1ROGHcQxdOYauhBfzJSkGaojCD+QYunIMXQkv5EtSDNQQhR/KMXQlvIgvSTFQQxQapiMrBp59FTpxDF05hq6EF/AlKQZqiELDdGTFwLOvQkeOoSvH0JVgzJekGKghCg3TkRUDz74KnTmGrgRDviTFQA1RaJiOrBh49lX4H3AMXf3G8A/zdikG7nMRfkEw4ktSDNQQhYbpyIqBZ1+Fhnm7FAP3uQgf4Bi6cgxdCQZ8SYqBGqLQMB1ZMfDsq9Awb5di4D4X4YMcQ1eOoSvhm3xJioEaotAwHVkx8Oyr0DBvl2LgPhfhExxDV8I3+JIUAzVEoWE6smLg2VehYd4uxcB9LsInOYauHENXwhf5khQDNUShYTqyYuDZV6Fh3i7FwH0uwhc4hq4cQ1fCF/iSFAM1RKFhOrJi4NlXoWHeLsXAfS7CFzmGroRP8iUpBmqIQsN0ZMXAs69Cw7xdioH7XIRvcAxdOYauhE/wJSkGaohCw3RkxcCzr0LDvF2KgftchG9yDF05hq6ED/IlKQZqiELDdGTFwLOvQsO8XYqB+1wEA46hK+EDfEmKgRqi0DAdWTHw7KvQMG+XYuA+F8GIY+jKMXQl/IIvSTFQQxQapiMrBp59FRrm7VIM3OciGHIMXTmGroT/4EtSDNQQhYbpyIqBZ1+Fhnm7FAP3uQjGHENXjqErocGXpBioIQoN05EVA8++Cg3zdikG7nMRXsAxdCX8C1+SYqCGKDRMR1YMPPsqNMzbpRi4z0V4EcfQlWPoSvgbX5JioIYoNExHVgw8+yo0zNulGLjPRXghx9CVY+hK+AtfkmKghig0TEdWDDz7KjTM26UYuM9FeDHH0JXwJ1+SYqCGKDRMR1YMPPsqNMzbpRi4z0V4A8fQlWPoSviDL0kxUEMUGqYjKwaefRUa5u1SDNznIryJY+jKMXQlviTFQA1RaJiOrBh49lVomLdLMXCfi/BGvwPl4xiFBNe9MQAAAABJRU5ErkJggg==',
  'base64',
);
const navy = '122642',
  mint = '12BFA8',
  blue = '285CA2',
  cream = 'F0F6F9',
  white = 'FFFFFF';
export async function brandDeck(tables = false) {
  const deck = new pptxgen();
  deck.layout = 'LAYOUT_WIDE';
  deck.author = 'CONFIDENTIEL';
  deck.defineSlideMaster({
    title: 'Direction',
    background: { color: white },
    objects: [
      {
        image: {
          data: 'image/png;base64,' + logo.toString('base64'),
          x: 12.06,
          y: 0.45,
          w: 0.58,
          h: 0.435,
        },
      },
      {
        rect: {
          x: 0.72,
          y: 7.01,
          w: 11.9,
          h: 0.022,
          fill: { color: mint },
          line: { transparency: 100 },
        },
      },
    ],
  });
  const box = (
    s: pptxgen.Slide,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    circle = false,
  ) =>
    s.addShape(circle ? deck.ShapeType.ellipse : deck.ShapeType.rect, {
      x,
      y,
      w,
      h,
      fill: { color },
      line: { transparency: 100 },
    });
  const label = (
    s: pptxgen.Slide,
    x: number,
    y: number,
    w: number,
    h: number,
    size: number,
    color: string,
    bold: boolean,
    value = 'CONFIDENTIEL',
  ) =>
    s.addText(value, {
      x,
      y,
      w,
      h,
      fontFace: 'Arial',
      color,
      fontSize: size,
      bold,
      margin: 0,
      align: 'left',
      valign: 'middle',
      objectName: 'CONFIDENTIEL',
    });
  const cover = deck.addSlide({ masterName: 'Direction' });
  cover.background = { color: navy };
  cover.addNotes('CONFIDENTIEL');
  box(cover, 8.52, 1.75, 4, 4, blue, true);
  box(cover, 9.52, 2.25, 3, 3, mint, true);
  box(cover, 10.52, 2.75, 2, 2, navy, true);
  box(cover, 0.76, 1.53, 0.84, 0.075, mint);
  label(cover, 0.74, 2.02, 7.4, 1.85, 43, white, true);
  label(cover, 0.77, 4.24, 7.4, 1, 21, '99F1E0', false);
  function page() {
    const slide = deck.addSlide({ masterName: 'Direction' });
    box(slide, 0.73, 0.47, 0.86, 0.066, mint);
    label(slide, 0.72, 0.74, 11, 1.2, 32, navy, true);
    return slide;
  }
  const metrics = page();
  for (let i = 0; i < 3; i++) {
    const x = 0.72 + i * 4.06;
    box(metrics, x, 2.28, 3.8, 3.99, i === 0 ? navy : cream);
    box(metrics, x + 0.28, 2.65, 0.53, 0.06, mint);
    label(metrics, x + 0.28, 3.06, 3.2, 1.25, 46, i === 0 ? '94F4D6' : blue, true, String(750 + i));
    label(metrics, x + 0.28, 4.32, 3.2, 1.28, 18, i === 0 ? white : navy, false);
  }
  const split = page();
  for (let i = 0; i < 2; i++) {
    const x = 0.72 + i * 6.13;
    box(split, x, 2.29, 5.75, 4.11, i ? navy : cream);
    box(split, x, 2.29, 5.75, 0.08, i ? mint : blue);
    label(split, x + 0.35, 2.81, 5.05, 0.88, 24, i ? '94F4D6' : blue, true);
    label(split, x + 0.35, 3.82, 5.05, 2.06, 19, i ? white : navy, false);
  }
  const story = page();
  box(story, 0.74, 2.5, 0.1, 3.5, mint);
  label(story, 1.31, 2.35, 10.48, 3.8, 26, navy, false);
  if (tables) {
    // Identical coordinates on two real pages must remain separately selectable.
    for (const text of ['INTERNE', 'PROVISOIRE']) {
      const slide = page();
      const rows = Array.from({ length: 3 }, (_, i) =>
        Array.from({ length: 3 }, (_, j) => ({
          text: text + ' ' + i + j,
          options: {
            bold: !i || !j,
            color: !i ? white : navy,
            fill: { color: !i ? navy : i === 1 ? cream : 'D4EFEA' },
          },
        })),
      );
      slide.addTable(rows, {
        x: 0.72,
        y: 2.35,
        w: 11.9,
        h: 3.85,
        rowH: 1.28,
        colW: [4.1, 4, 3.8],
        fontFace: 'Arial',
        fontSize: 21,
        margin: 0.22,
        border: { type: 'solid', pt: 1.5, color: white },
        valign: 'middle',
      });
    }
  }
  return Buffer.from((await deck.write({ outputType: 'nodebuffer', compression: true })) as Buffer);
}
export function brandWord() {
  const paragraph = (style: string) => new Paragraph({ style, text: 'CONFIDENTIEL' });
  return Packer.toBuffer(
    new Document({
      creator: 'CONFIDENTIEL',
      styles: {
        default: { document: { run: { font: 'Arial', color: navy, size: 23 } } },
        paragraphStyles: [
          {
            id: 'ReportTitle',
            name: 'Report title',
            run: { size: 60, bold: true, color: navy },
            paragraph: { spacing: { after: 320, before: 160 } },
          },
          {
            id: 'SectionLead',
            name: 'Section lead',
            run: { size: 32, bold: true, color: blue },
            paragraph: { outlineLevel: 0, keepNext: true, spacing: { before: 400, after: 180 } },
          },
          {
            id: 'LeadText',
            name: 'Lead',
            run: { size: 24 },
            paragraph: { spacing: { line: 360, after: 190 }, indent: { left: 100 } },
          },
        ],
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: {
                top: 1920,
                bottom: 1750,
                left: 1510,
                right: 1420,
                header: 670,
                footer: 800,
              },
            },
          },
          headers: {
            default: new Header({
              children: [
                new Paragraph({
                  border: {
                    bottom: { color: mint, style: BorderStyle.SINGLE, size: 20, space: 8 },
                  },
                  children: [
                    new ImageRun({
                      type: 'png',
                      data: logo,
                      transformation: { width: 52, height: 39 },
                    }),
                    new TextRun('CONFIDENTIEL'),
                  ],
                }),
              ],
            }),
          },
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  alignment: 'right',
                  border: { top: { color: blue, style: BorderStyle.SINGLE, size: 8, space: 7 } },
                  children: [new TextRun('CONFIDENTIEL'), new SimpleField('PAGE', '23')],
                }),
              ],
            }),
          },
          children: [
            paragraph('ReportTitle'),
            paragraph('SectionLead'),
            paragraph('LeadText'),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              margins: { top: 100, bottom: 100, left: 140, right: 140 },
              rows: [0, 1].map(
                (i) =>
                  new TableRow({
                    children: [0, 1].map(
                      () =>
                        new TableCell({
                          shading: { fill: i ? cream : navy },
                          children: [
                            new Paragraph({
                              children: [
                                new TextRun({
                                  text: 'CONFIDENTIEL',
                                  bold: !i,
                                  color: i ? navy : white,
                                }),
                              ],
                            }),
                          ],
                        }),
                    ),
                  }),
              ),
            }),
          ],
        },
      ],
    }),
  );
}
export const exampleSlides =
  '# Le pilote change d’échelle\n\nPoint de décision du 22 juin\n\n## Trois équipes ont testé le service\n\n- 42 — volontaires\n- 6 — ateliers organisés\n- 91 % — de retours favorables\n\n## Deux décisions pour la rentrée\n\n- Déploiement — Ouvrir le service à deux nouvelles équipes en septembre.\n- Formation — Prévoir un atelier de prise en main par équipe.\n\n## Le comité peut lancer la suite\n\nValider les deux prochaines équipes et réserver les créneaux de formation avant la fin juin.';
export const exampleWord =
  '# Le pilote change d’échelle\n\nLe service est prêt pour une deuxième phase. Le comité doit décider de son ouverture à deux nouvelles équipes en septembre.\n\n## Résultats du pilote\n\nTrois équipes ont participé à six ateliers. Sur les 42 volontaires, 91 % ont donné un avis favorable.\n\n| Indicateur | Résultat |\n| --- | --- |\n| Volontaires | 42 |\n| Ateliers | 6 |\n| Avis favorables | 91 % |\n\n## Décision proposée\n\nConfirmer les deux prochaines équipes et réserver les créneaux de formation avant la fin juin.';
