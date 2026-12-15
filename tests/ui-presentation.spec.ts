import { test, expect, type Page } from '@playwright/test';
import { demoState } from '../webview/demo';
import { exportPresentation } from '../src/host/DocumentExport';
import { parseMessage } from '../src/host/messages';
import {
  defaultLook,
  type PresentationRequest,
  type PresentationFormat,
} from '../src/shared/presentation';
import { navigate } from './ui-navigation-helpers';

async function open(
  page: Page,
  options: { hold?: boolean; trusted?: boolean; theme?: string } = {},
) {
  const messages: PresentationRequest[] = [];
  await page.exposeFunction('sendPresentation', async (raw: PresentationRequest) => {
    const parsed = parseMessage(raw);
    if (parsed.type !== 'presentation') throw Error('Unexpected request');
    messages.push(parsed);
    const { command, requestId } = parsed;
    if (command.action === 'generate' && options.hold) return;
    const result =
      command.action === 'generate'
        ? {
            draft: {
              content:
                '# Bilan du pilote\n\n## Retours\n\n- 9 avis\n- 3 actions\n\n## Suite\n\nLe 22 juin 2027.',
              look: defaultLook(command.input.format),
            },
          }
        : command.action === 'save'
          ? { saved: true }
          : { cancelled: true };
    await page.evaluate((data) => window.postMessage(data, '*'), {
      type: 'presentationResult',
      requestId,
      ...result,
    });
  });
  const state = structuredClone(demoState);
  state.workspace.trusted = options.trusted ?? true;
  state.runtime = { state: 'ready', models: [] };
  await page.addInitScript(
    ({ state, theme }) => {
      Object.assign(window, {
        acquireVsCodeApi: () => ({
          getState: () => ({ view: 'presentation', navigationVersion: 3 }),
          setState() {},
          postMessage(message: { type: string }) {
            if (message.type === 'ready') {
              window.postMessage({ type: 'state', state }, '*');
              if (theme) window.postMessage({ type: 'themeState', theme }, '*');
            }
            if (message.type === 'presentation')
              void Reflect.get(window, 'sendPresentation')(message);
          },
        }),
      });
    },
    { state, theme: options.theme },
  );
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Assistant Présentation', level: 1 }),
  ).toBeVisible();
  return messages;
}
const sampleSource = {
  name: 'relevé.txt',
  mimeType: 'text/plain',
  buffer: Buffer.from('9 retours. 3 actions. 22 juin 2027.'),
};
const choose = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();
const prompt = (page: Page) => page.getByLabel('Que doit retenir ton public ?');
const generate = (page: Page) =>
  page.getByRole('button', { name: 'Générer avec Copilot', exact: true });
const source = (page: Page) => page.getByLabel('Ajouter une source .txt ou .md');
const refInput = (page: Page, format: PresentationFormat) =>
  page.getByLabel('Choisir un modèle .' + format);
for (const [format, label] of [
  ['md', 'Markdown'],
  ['docx', 'Word'],
  ['pptx', 'PowerPoint'],
] as const) {
  test(`${label} sépare exemple local, source et texte modifié avant enregistrement`, async ({
    page,
  }) => {
    const messages = await open(page);
    await choose(page, label);
    await choose(page, 'Fichier exemple');
    await prompt(page).fill('Synthétiser les résultats.');
    await expect(generate(page)).toBeDisabled();
    const look = {
      ...defaultLook(format),
      accent: '7F2055',
      font: 'Georgia' as const,
      headingFont: 'Cambria' as const,
      centered: true,
      aspect: 'standard' as const,
    };
    const bytes = await exportPresentation(format, {
      content: '# INTERDIT\n\n## Confidentiel\n\n- Secret modèle\n\n> SECRET',
      look,
    });
    await refInput(page, format).setInputFiles({
      name: 'interdit.' + format,
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
    await expect(page.locator('.pres-extract')).toBeVisible();
    await source(page).setInputFiles({ ...sampleSource, name: 'source.md' });
    await expect(page.getByText('source.md', { exact: true })).toBeVisible();
    expect(messages).toEqual([]);
    await generate(page).click();
    await choose(page, 'Modifier le texte');
    const command = messages[0].command;
    expect(command).toMatchObject({
      action: 'generate',
      input: {
        format,
        prompt: 'Synthétiser les résultats.',
        source: sampleSource.buffer.toString(),
      },
    });
    if (format === 'md')
      expect(command).toMatchObject({
        input: { structure: ['titre', 'section', 'puces', 'citation'] },
      });
    expect(JSON.stringify(command)).not.toMatch(/secret|interdit|confidentiel|7F2055|source\.md/i);
    await page
      .getByLabel('Contenu du brouillon')
      .fill('# Version modifiée\n\n## Retours\n\n9 avis.');
    await choose(page, 'Aperçu');
    await choose(page, 'Enregistrer en .' + format);
    await expect(page.getByText('Fichier enregistré.', { exact: true })).toBeVisible();
    const saved = messages[1].command;
    expect(saved).toMatchObject({
      action: 'save',
      format,
      draft: { content: '# Version modifiée\n\n## Retours\n\n9 avis.' },
    });
    if (format !== 'md')
      expect(saved).toMatchObject({
        draft: {
          look: {
            accent: '7F2055',
            headingFont: 'Cambria',
            font: 'Georgia',
            centered: true,
            ...(format === 'pptx' ? { aspect: 'standard' } : {}),
          },
        },
      });
  });
}
test('le brouillon reste disponible en changeant de page et de format', async ({ page }) => {
  const messages = await open(page);
  await prompt(page).fill('Annonce les résultats');
  await page.getByLabel('Consignes visuelles').fill('Titres bleu marine.');
  await generate(page).click();
  await choose(page, 'Modifier le texte');
  await page.getByLabel('Contenu du brouillon').fill('# Mon brouillon');
  await navigate(page, 'Sessions');
  await navigate(page, 'Présentation');
  await expect(page.getByLabel('Contenu du brouillon')).toHaveValue('# Mon brouillon');
  await choose(page, 'PowerPoint');
  await generate(page).click();
  await choose(page, 'Diapositive suivante');
  await expect(page.getByText('Diapositive 2 sur 3')).toBeVisible();
  await choose(page, 'Word');
  await expect(page.locator('.pres-paper')).toContainText('Mon brouillon');
  await choose(page, 'Générer une nouvelle version');
  await choose(page, 'Intervertir les deux versions');
  await expect(page.locator('.pres-paper')).toContainText('Mon brouillon');
  expect(messages[0].command).toMatchObject({
    input: { instructions: 'Titres bleu marine.', source: '' },
  });
});
test('refuse les données invalides et conserve la demande après annulation', async ({ page }) => {
  const messages = await open(page, { hold: true });
  await choose(page, 'Fichier exemple');
  await refInput(page, 'docx').setInputFiles({
    name: 'damaged.docx',
    mimeType: 'application/zip',
    buffer: Buffer.from('invalid'),
  });
  await expect(page.locator('.pres-error')).toBeVisible();
  await choose(page, 'Décrire le style');
  await source(page).setInputFiles({ ...sampleSource, buffer: Buffer.from('a'.repeat(60001)) });
  await expect(page.locator('.pres-error')).toContainText('60 000');
  await prompt(page).fill('Écris un message');
  await generate(page).click();
  await choose(page, 'Arrêter la génération');
  await expect(page.getByText(/Opération annulée/)).toBeVisible();
  expect(messages[1]).toMatchObject({
    requestId: messages[0].requestId,
    command: { action: 'cancel' },
  });
  await expect(prompt(page)).toHaveValue('Écris un message');
  await page.evaluate(
    (id) =>
      window.postMessage(
        { type: 'presentationResult', requestId: id, error: 'Réponse périmée' },
        '*',
      ),
    messages[0].requestId,
  );
  await expect(page.getByText('Réponse périmée')).toHaveCount(0);
});
test('aucune transmission depuis un espace non approuvé', async ({ page }) => {
  const messages = await open(page, { trusted: false });
  await prompt(page).fill('Bilan');
  await expect(generate(page)).toBeDisabled();
  expect(messages).toEqual([]);
});
for (const width of [390, 1440]) {
  test(`présentation utilisable en largeur ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 920 });
    await open(page, { theme: width === 390 ? 'azure-clair' : 'guilde-sombre' });
    await expect(page.locator('.pres')).toBeVisible();
    await page.screenshot({
      path: info.outputPath('presentation-' + width + '.png'),
      fullPage: true,
    });
    await choose(page, 'PowerPoint');
    await prompt(page).fill('Propose les prochaines étapes');
    await generate(page).click();
    await choose(page, 'Ajuster le style');
    await expect(page.getByLabel('Police du texte')).toBeVisible();
    await page.screenshot({
      path: info.outputPath('powerpoint-' + width + '.png'),
      fullPage: true,
    });
    const box = await page
      .locator('.pres')
      .evaluate((el) => ({ width: el.clientWidth, scroll: el.scrollWidth }));
    expect(box.scroll).toBeLessThanOrEqual(box.width + 1);
  });
}
test('applique un autre style Word localement et signale les contrastes faibles', async ({
  page,
}) => {
  const messages = await open(page);
  await prompt(page).fill('Écris un bilan.');
  await generate(page).click();
  await choose(page, 'Ajuster le style');
  await choose(page, 'Fichier exemple');
  const bytes = await exportPresentation('docx', {
    content: '# Titre\n\nTexte.',
    look: { ...defaultLook('docx'), font: 'Cambria', accent: 'EEEEEE' },
  });
  await refInput(page, 'docx').setInputFiles({
    name: 'second.docx',
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await choose(page, 'Appliquer ce style au brouillon');
  await expect(page.getByText(/Le contraste est faible/)).toBeVisible();
  await expect(page.getByLabel('Police du texte')).toHaveValue('Cambria');
  expect(messages).toHaveLength(1);
  await choose(page, 'Enregistrer en .docx');
  expect(messages[1].command).toMatchObject({
    action: 'save',
    draft: { look: { font: 'Cambria', accent: 'EEEEEE' } },
  });
});
test('refuse un texte binaire et les extensions incompatibles sans transmettre de données', async ({
  page,
}) => {
  const messages = await open(page);
  await source(page).setInputFiles({ ...sampleSource, name: 'tableur.csv' });
  await expect(page.locator('.pres-error')).toContainText('.txt ou .md');
  await source(page).setInputFiles({ ...sampleSource, buffer: Buffer.from([0xff, 0xff]) });
  await expect(page.locator('.pres-error')).toContainText('UTF-8');
  await choose(page, 'Markdown');
  await choose(page, 'Fichier exemple');
  await refInput(page, 'md').setInputFiles(sampleSource);
  await expect(page.locator('.pres-error')).toContainText('modèle');
  expect(messages).toEqual([]);
});
