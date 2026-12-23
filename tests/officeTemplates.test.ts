import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped } from 'fflate';
import { brandDeck, brandWord, exampleSlides, exampleWord, logo } from './office-template-fixtures';
import { exportPresentation } from '../src/host/DocumentExport';
import { parseMessage } from '../src/host/messages';
import { parseXml, readTemplate } from '../src/host/OfficePackage';
import { presentationPrompt } from '../src/host/CopilotPresentation';
import { defaultLook, type OfficeOutput } from '../src/shared/presentation';
import { layoutHints, planSlides, readPowerPoint } from '../src/shared/powerPointLayouts';
import { all, attr, first, partFilter, TemplateError } from '../src/shared/officeArchive';

const ref = (source: Buffer | Uint8Array) => ({
  data: Buffer.from(source).toString('base64'),
  artwork: true,
  choices: [],
  changes: [],
});
const ppt = { look: defaultLook('pptx'), content: exampleSlides };
const word = { look: defaultLook('docx'), content: exampleWord };
const xml = (files: Unzipped, name: string) => strFromU8(files[name]);
function inspect(buffer: Buffer, images = true) {
  const files = unzipSync(buffer);
  const names = Object.keys(files);
  expect(names.join(' ')).not.toMatch(
    /notes|comments|customXml|embeddings|docProps|externalLinks|chart|macros/i,
  );
  expect(names.some((f) => f.includes('/media/'))).toBe(images);
  for (const name of names) {
    if (name.includes('/media/')) {
      expect(Buffer.from(files[name])).toEqual(logo);
      continue;
    }
    const text = xml(files, name);
    expect(text).not.toMatch(/CONFIDENTIEL|example\.invalid|secret-secret|>750<|>751<|>752</);
    const root = parseXml(text);
    if (name.endsWith('.rels')) {
      for (const rel of all(root, 'Relationship')) {
        if (attr(rel, 'TargetMode') === 'External') continue;
        const dest = posix.join(
          posix.dirname(posix.dirname(name)),
          decodeURI(attr(rel, 'Target')!),
        );
        expect(names, name).toContain(dest);
      }
    }
  }
  return files;
}
describe('Office template composition', () => {
  it('selects branded masters, fills editable paired shapes and keeps source data out of the result', async () => {
    const source = await brandDeck();
    const reference = ref(source);
    const book = readPowerPoint(readTemplate(reference.data));
    const pages = planSlides(ppt, 'full', book);
    expect(pages.map((page) => page.design.kind)).toEqual(['cover', 'metrics', 'split', 'story']);
    expect(pages.map((page) => page.design.source)).toEqual([1, 2, 3, 4]);
    expect([...pages[1].values.values()].slice(1)).toEqual([
      '42',
      'volontaires',
      '6',
      'ateliers organisés',
      '91 %',
      'de retours favorables',
    ]);
    expect([...pages[3].values.values()][1]).toContain('formation avant la fin juin');
    const parts = inspect(await exportPresentation('pptx', ppt, { scope: 'full', reference }));
    expect(parts['ppt/slideMasters/slideMaster1.xml']).toBeTruthy();
    const dimensions = (files: Unzipped) =>
      all(parseXml(xml(files, 'ppt/slides/slide2.xml')), 'off').map((el) => [
        attr(el, 'x'),
        attr(el, 'y'),
      ]);
    expect(dimensions(parts)).toEqual(dimensions(unzipSync(source)));
    const values = all(parseXml(xml(parts, 'ppt/slides/slide2.xml')), 't').map(
      (t) => t.textContent,
    );
    expect(values.filter(Boolean)).toEqual([...pages[1].values.values()]);
    expect(xml(parts, 'ppt/slides/slide1.xml')).toContain('122642');
    expect(xml(parts, 'ppt/slides/slide3.xml')).toContain('Déploiement');
    expect(xml(parts, 'ppt/slides/slide3.xml')).toContain('Formation');
  });
  it('keeps the complete metric label below each value when Copilot separates a qualifier', async () => {
    const book = readPowerPoint(readTemplate(ref(await brandDeck()).data));
    const values = (content: string) =>
      [
        ...planSlides(
          { ...ppt, content: '## Bilan\n' + content },
          'insert',
          book,
        )[0].values.values(),
      ].slice(1);
    expect(
      values('- 16 volontaires — inscrits\n- 8 entretiens — menés\n- 4 idées — retenues'),
    ).toEqual(['16', 'volontaires inscrits', '8', 'entretiens menés', '4', 'idées retenues']);
    expect(values('- 19 kWh — énergie économisée\n- 2,7 % — de progression')).toEqual([
      '19 kWh',
      'énergie économisée',
      '2,7 %',
      'de progression',
    ]);
  });
  it('exports reusable slides without a cover, applies per-slide choices and respects artwork and style edits', async () => {
    const reference = ref(await brandDeck());
    const draft = {
      ...ppt,
      content: '# Titre superflu\n\n## Arbitrage\n\n- Un — Pilote\n- Deux — Lancement',
    };
    const office: OfficeOutput = {
      scope: 'insert',
      reference: { ...reference, choices: [3], artwork: false, changes: ['accent', 'font'] },
    };
    const parts = inspect(await exportPresentation('pptx', draft, office), false);
    const page = xml(parts, 'ppt/slides/slide1.xml');
    expect(page).not.toContain('superflu');
    expect(page).toContain('Arbitrage');
    expect(page).toContain('Lancement');
    expect(page).toContain(ppt.look.accent);
    expect(page).toContain(ppt.look.font);
    expect(parts['ppt/slides/slide2.xml']).toBeUndefined();
    expect(all(parseXml(page), 'sp')).toHaveLength(4);
  });
  it('creates columns inside a real body placeholder when a POTX only defines layouts', async () => {
    const files = unzipSync(await brandDeck());
    const source = xml(files, 'ppt/slides/slide4.xml');
    const path = 'ppt/slideLayouts/slideLayout2.xml';
    const original = xml(files, path);
    const shapes = [...source.matchAll(/<p:sp>[\s\S]+?<\/p:sp>/g)]
      .filter(([s]) => s.includes('<a:t>'))
      .map(([s], i) =>
        s.replace(
          /<p:nvPr\s*\/>|<p:nvPr>.*?<\/p:nvPr>/,
          '<p:nvPr><p:ph type="' + (i ? 'body' : 'title') + '" idx="' + i + '"/></p:nvPr>',
        ),
      );
    files[path] = strToU8(original.replace('</p:spTree>', shapes.join('') + '</p:spTree>'));
    files['ppt/presentation.xml'] = strToU8(
      xml(files, 'ppt/presentation.xml').replace(/<p:sldIdLst>.*?<\/p:sldIdLst>/s, '<p:sldIdLst/>'),
    );
    const reference = ref(zipSync(files));
    const book = readPowerPoint(readTemplate(reference.data));
    expect(book.designs.every((d) => d.fromLayout)).toBe(true);
    const draft = {
      ...ppt,
      content: '## Résultats\n- 1 800 — comptes\n- 12 — ateliers\n- 45 % — progression',
    };
    expect(planSlides(draft, 'insert', book)[0].design.adapted).toBeDefined();
    const output = inspect(await exportPresentation('pptx', draft, { scope: 'insert', reference }));
    const slide = xml(output, 'ppt/slides/slide1.xml');
    expect(slide).toContain('1 800');
    expect(slide).toContain('progression');
    expect(slide).toContain('45 %');
    expect(slide).not.toContain('• •');
  });
  it('uses custom Word styles, table formatting, paper, logo and page fields, and separates fragments', async () => {
    const reference = ref(await brandWord());
    const parts = inspect(await exportPresentation('docx', word, { scope: 'full', reference }));
    const main = xml(parts, 'word/document.xml');
    for (const expected of [
      'ReportTitle',
      'SectionLead',
      'LeadText',
      '1510',
      'F0F6F9',
      '122642',
      '91 %',
      'Décision proposée',
    ])
      expect(main).toContain(expected);
    const header = xml(parts, 'word/header1.xml'),
      footer = xml(parts, 'word/footer1.xml');
    expect(header).toContain('12BFA8');
    expect(header).toContain('w:drawing');
    expect(footer).toContain('PAGE');
    expect(footer).not.toContain('>23<');
    const insert = inspect(
      await exportPresentation('docx', word, { scope: 'insert', reference }),
      false,
    );
    expect(xml(insert, 'word/document.xml')).not.toMatch(
      /ReportTitle|headerReference|footerReference/,
    );
    expect(xml(insert, 'word/document.xml')).toContain('SectionLead');
    expect(insert['word/header1.xml']).toBeUndefined();
    expect(insert['word/footer1.xml']).toBeUndefined();
    const plain = inspect(
      await exportPresentation('docx', word, {
        scope: 'full',
        reference: { ...reference, artwork: false },
      }),
      false,
    );
    expect(xml(plain, 'word/header1.xml')).not.toContain('w:drawing');
  });
  it('sends only types and counts to Copilot and rejects extra fields on the bridge', async () => {
    const reference = ref(await brandDeck());
    const layouts = layoutHints(readPowerPoint(readTemplate(reference.data)));
    const input = {
      format: 'pptx',
      prompt: 'Crée trois diapositives',
      source: '42 volontaires',
      instructions: '',
      composition: { scope: 'insert', layouts },
    } as const;
    const text = presentationPrompt(input);
    expect(text).toContain('sans couverture');
    expect(text).toContain('"kind":"metrics","zones":3');
    expect(text).not.toMatch(/CONFIDENTIEL|122642|Direction|base64/);
    const parse = (patch: object) =>
      parseMessage({
        type: 'presentation',
        requestId: randomUUID(),
        command: { action: 'generate', input: { ...input, ...patch } },
      });
    expect(parse({})).toBeTruthy();
    expect(() => parse({ reference })).toThrow();
    expect(() =>
      parse({
        composition: { scope: 'full', layouts: [{ kind: 'story', zones: 2, source: 'privé' }] },
      }),
    ).toThrow();
  });
  it('refuses active content, oversized parts, XML entities and unrelated relationships', async () => {
    const filter = partFilter();
    for (const [name, originalSize] of [
      ['ppt/vbaProject.bin', 300],
      ['word/activeX/item.xml', 50],
      ['word/document.xml', 32 * 1024 * 1024],
    ] as const)
      expect(() => filter({ name, originalSize, size: 1, compression: 8 })).toThrow(TemplateError);
    const files = unzipSync(await brandWord());
    files['word/_rels/header1.xml.rels'] = strToU8(
      xml(files, 'word/_rels/header1.xml.rels').replace(
        /Target="[^"]+"/g,
        'Target="https://example.invalid/secret-secret" TargetMode="External"',
      ),
    );
    files['word/embeddings/file.bin'] = strToU8('secret-secret');
    const output = inspect(
      await exportPresentation('docx', word, { scope: 'full', reference: ref(zipSync(files)) }),
      false,
    );
    expect(first(parseXml(xml(output, 'word/header1.xml')), 'drawing')).toBeFalsy();
    files['word/document.xml'] = strToU8('<!DOCTYPE fake><test/>');
    await expect(
      exportPresentation('docx', word, { scope: 'full', reference: ref(zipSync(files)) }),
    ).rejects.toThrow(TemplateError);
  });
});
