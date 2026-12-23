import type { CopilotSession } from '@microsoft/copilot-sdk';
import { expect, it, describe } from 'vitest';
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate';
import { presentationInputSchema } from '../src/core/presentationSchemas';
import { presentationPrompt, writePresentation } from '../src/host/CopilotPresentation';
import { parseXml, readTemplate } from '../src/host/OfficePackage';
import { templatePowerPoint } from '../src/host/PowerPointTemplate';
import { all, attr, first } from '../src/shared/officeArchive';
import { nativeDesigns, slidePlan } from '../src/shared/powerPointFrames';
import { readPowerPoint, planSlides } from '../src/shared/powerPointLayouts';
import { reviewSource, reviewPages } from '../src/shared/slideReview';
import { defaultLook, type FilledSlide } from '../src/shared/presentation';
import { brandDeck } from './office-template-fixtures';

const source = '|Port|Budget|Écart|\n|---|---|---|\n|Brest|1 270 €|−2,4 %|\n|Lorient|920 €|+4,1 %|';
const cells = [
  'Budget',
  'Port',
  'Budget',
  'Écart',
  'Brest',
  '1 270 €',
  '−2,4 %',
  'Lorient',
  '920 €',
  '+4,1 %',
];
const session = (slides: (FilledSlide & { pairs?: { lead: string; detail: string }[] })[]) =>
  ({
    sendAndWait: async () => ({ slides: slides.map((s) => ({ pairs: [], ...s })) }),
  }) as unknown as CopilotSession;
const path = 'ppt/slides/slide5.xml';
async function setup() {
  const files = unzipSync(await brandDeck(true));
  const xml = strFromU8(files[path]);
  const frame = xml.match(/<p:graphicFrame>[\s\S]+?<\/p:graphicFrame>/)![0];
  const chart = frame
    .replace('drawingml/2006/table', 'drawingml/2006/chart')
    .replaceAll('INTERNE', 'EXCLUDED');
  files[path] = strToU8(xml.replace(frame, chart + frame));
  const ref = {
    data: Buffer.from(zipSync(files)).toString('base64'),
    artwork: true,
    choices: [],
    changes: [],
  };
  const book = readPowerPoint(readTemplate(ref.data));
  const plan = slidePlan(book, 'full', [0, 4, 4, 5])!;
  const input = presentationInputSchema.parse({
    format: 'pptx',
    instructions: '',
    composition: { scope: 'full', plan },
    source,
    prompt: 'Comité',
  });
  return { input, book, ref, plan, frame };
}
describe('PowerPoint faithful mode', () => {
  it('only transmits anonymous geometry, cell coordinates and the chosen order, including repeated pages', async () => {
    const { book, plan, input } = await setup();
    expect(nativeDesigns(book, 'insert')).toEqual([1, 2, 3, 4, 5]);
    expect(plan.frames.map((f) => f.page)).toEqual([1, 5, 6]);
    expect(plan.frames[1].slots[9]).toMatchObject({ role: 'cell', cell: [1, 3, 3] });
    expect(book.skipped).toBe(1);
    expect(presentationPrompt(input)).not.toMatch(
      /CONFIDENTIEL|PROVISOIRE|INTERNE|EXCLUDED|122642|base64|ppt\/|Arial/,
    );
    const metric = slidePlan(book, 'insert', [1])!.frames[0].slots;
    expect(metric[1]).toMatchObject({ role: 'value', group: 1 });
    expect(metric[4]).toMatchObject({ role: 'label', group: 1 });
    expect(slidePlan(book, 'insert', [0])).toBeUndefined();
    expect(slidePlan(book, 'full', Array(41).fill(1))).toBeUndefined();
    Object.assign(input.composition!.plan!.frames[0].slots[0], { text: 'PRIVATE' });
    expect(presentationInputSchema.safeParse(input).success).toBe(false);
  });
  it('preserves editable cells, row dimensions, original style and signs, without the sample text or unsupported frames', async () => {
    const { input, ref, book, frame } = await setup();
    const draft = await writePresentation(
      session([
        { id: 0, values: ['Ports', 'Budget'] },
        ...[4, 4, 5].map((id) => ({ id, values: cells })),
      ]),
      input,
    );
    const pages = planSlides(draft, 'insert', book);
    expect(pages.map((p) => p.index)).toEqual([4, 4, 5]);
    expect(reviewPages(pages, book, draft, [], source, 'Comité')).toMatchObject({
      unmatched: [],
      added: [],
      missing: [],
      omitted: ['1', '2'],
    });
    const result = unzipSync(templatePowerPoint(draft, 'insert', ref));
    const texts = Object.keys(result)
      .filter((k) => k.endsWith('.xml'))
      .map((k) => strFromU8(result[k]))
      .join('');
    expect(texts).not.toMatch(/CONFIDENTIEL|INTERNE|PROVISOIRE|EXCLUDED/);
    expect(result['ppt/slides/slide4.xml']).toBeUndefined();
    const slide = parseXml(strFromU8(result['ppt/slides/slide1.xml']));
    expect(all(slide, 'graphicFrame')).toHaveLength(1);
    expect(all(slide, 'tc').map((tc) => first(tc, 't')?.textContent)).toEqual(cells.slice(1));
    expect(all(slide, 'tr').map((tr) => attr(tr, 'h'))).toEqual(
      [...frame.matchAll(/<a:tr h="(\d+)"/g)].map(([, h]) => h),
    );
    expect(all(slide, 'gridCol').map((el) => attr(el, 'w'))).toEqual(
      [...frame.matchAll(/<a:gridCol w="(\d+)"/g)].map(([, w]) => w),
    );
    expect(all(slide, 'tcPr')).toHaveLength(9);
    expect(strFromU8(result['ppt/slides/slide1.xml'])).toContain('D4EFEA');
  });
  it('binds a heading to its own explanation even when PowerPoint stores both headings first', async () => {
    const { book, input, ref } = await setup();
    input.composition!.plan = slidePlan(book, 'full', [2]);
    const payload = JSON.parse(presentationPrompt(input).split('\n').at(-1)!);
    const frame = payload.composition.plan.frames[0];
    expect(frame.values).toHaveLength(1);
    expect(frame.pairs).toMatchObject([
      { lead: { role: 'heading', group: 1 }, detail: { role: 'text', group: 1 } },
      { lead: { role: 'heading', group: 2 }, detail: { role: 'text', group: 2 } },
    ]);
    const pairs = [
      { lead: 'Ouvrir', detail: 'Deux équipes supplémentaires' },
      { lead: 'Former', detail: 'Un atelier par équipe' },
    ];
    const draft = await writePresentation(
      session([{ id: 2, values: ['Décisions'], pairs }]),
      input,
    );
    expect(draft.slides![0].values).toEqual([
      'Décisions',
      'Ouvrir',
      'Former',
      'Deux équipes supplémentaires',
      'Un atelier par équipe',
    ]);
    const result = unzipSync(templatePowerPoint(draft, 'full', ref));
    const slide = parseXml(strFromU8(result['ppt/slides/slide1.xml']));
    const shapes = all(slide, 'sp').filter((s) => first(s, 't')?.textContent);
    expect(shapes.map((s) => first(s, 't')!.textContent)).toEqual([
      'Décisions',
      'Ouvrir',
      'Deux équipes supplémentaires',
      'Former',
      'Un atelier par équipe',
    ]);
    for (const [heading, body] of [
      [1, 2],
      [3, 4],
    ])
      expect(attr(first(shapes[heading], 'off'), 'x')).toEqual(
        attr(first(shapes[body], 'off'), 'x'),
      );
    await expect(
      writePresentation(
        session([
          {
            id: 2,
            values: [
              'Décisions',
              'Ouvrir',
              'Deux équipes supplémentaires',
              'Former',
              'Un atelier par équipe',
            ],
          },
        ]),
        input,
      ),
    ).rejects.toThrow(/incompatibles/);
  });
  it('keeps units in metric boxes, removing only the caption repeated below', async () => {
    const { book, input } = await setup();
    input.composition!.plan = slidePlan(book, 'full', [1]);
    const pairs = [
      { lead: '16 équipes', detail: 'Équipes engagées' },
      { lead: '−2,4 %', detail: 'Écart à la cible' },
      { lead: '8 jours', detail: 'Jours de formation' },
    ];
    const draft = await writePresentation(session([{ id: 1, values: ['Pilote'], pairs }]), input);
    expect(draft.slides![0].values).toEqual([
      'Pilote',
      '16',
      '−2,4 %',
      '8 jours',
      'Équipes engagées',
      'Écart à la cible',
      'Jours de formation',
    ]);
  });
  it('rejects unknown pages, mismatched counts, hidden substitutions and adapted frames', async () => {
    const { book, input, ref } = await setup();
    const invalid = [
      { id: 0, values: ['Titre', 'Texte'] },
      ...[4, 5, 4].map((id) => ({ id, values: cells })),
    ];
    await expect(writePresentation(session(invalid), input)).rejects.toThrow(/incompatibles/);
    for (const id of [4, 999, book.designs.findIndex((d) => d.adapted)]) {
      const draft = {
        slides: [{ id, values: ['abc'] }],
        content: 'abc',
        look: defaultLook('pptx'),
      };
      expect(() => templatePowerPoint(draft, 'full', ref)).toThrow(/disposition/);
    }
  });
  it('flags changed dates, sign, missing words and reassigned numbers even when all figures are present', () => {
    const rows = [
      cells.slice(1, 4),
      ['Brest', '920 €', '−2,4 %'],
      ['Lorient', '1 270 €', '+4,1 %'],
    ];
    const review = reviewSource(source, '', rows.flat().join('\n'), rows);
    expect(review.unmatched).toHaveLength(2);
    expect(review.missing).toEqual([]);
    const changed = reviewSource(
      'Le 12 juin 2027\n−2,4 %\nValidation juridique requise',
      '',
      'Le 13 juin 2027\n+2,4 %',
      [],
    );
    expect(changed.missing).toEqual(['12 juin 2027', '−2,4 %']);
    expect(changed.added).toEqual(['13 juin 2027', '+2,4 %']);
    expect(changed.unmatched).toContain('Validation juridique requise');
  });
});
