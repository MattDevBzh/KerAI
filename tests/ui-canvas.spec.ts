import { expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoState } from '../webview/demo';
import { CanvasLibrary } from '../src/host/CanvasLibrary';
import { mutateCanvases } from '../src/core/canvas';
import type { ClientMessage, HostMessage } from '../src/shared/types';

const roots: string[] = [];
test.afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { force: true, recursive: true })));
});
async function fixture(page: Page) {
  const root = await mkdtemp(join(tmpdir(), 'canvas-ui-'));
  roots.push(root);
  const library = new CanvasLibrary(root);
  const state = structuredClone(demoState);
  state.features = [
    state.features[0],
    { ...structuredClone(state.features[0]), id: 'other', title: 'Deuxième session' },
  ];
  state.features.forEach((f) => {
    f.canvases = [];
    f.archived = false;
  });
  state.workspace.trusted = true;
  await page.exposeFunction(
    'canvasFixtureRequest',
    async (message: ClientMessage): Promise<HostMessage[]> => {
      if (message.type === 'ready') return [{ type: 'state', state }];
      if (!message.type.startsWith('canvas')) return [];
      const requestId = 'requestId' in message ? message.requestId! : '';
      try {
        if (message.type === 'canvasLibrary')
          return [{ type: 'canvasResult', requestId, templates: await library.list() }];
        if (message.type === 'canvasTemplateSave')
          return [
            {
              type: 'canvasResult',
              requestId,
              templates: await library.save(
                message.id,
                message.expectedRevision,
                message.value,
                message.description,
              ),
            },
          ];
        if (message.type === 'canvasTemplateDelete')
          return [
            {
              type: 'canvasResult',
              requestId,
              templates: await library.save(message.id, message.expectedRevision),
            },
          ];
        if (message.type === 'canvas' || message.type === 'canvasFromTemplate') {
          const feature = state.features.find((f) => f.id === message.featureId)!;
          let command;
          if (message.type === 'canvasFromTemplate') {
            const template = (await library.list()).find((t) => t.id === message.templateId)!;
            command = {
              action: 'create' as const,
              id: message.canvasId,
              templateId: template.id,
              value: {
                title: template.title,
                kind: template.kind,
                content: template.content,
                cards: template.cards,
              },
            };
          } else command = message.command;
          feature.canvases = mutateCanvases(feature.canvases ?? [], command, 'human');
          return [
            { type: 'state', state },
            {
              type: 'canvasResult',
              requestId,
              canvas: feature.canvases.find((c) => c.id === command.id),
            },
          ];
        }
        return [{ type: 'canvasResult', requestId, message: 'Action reçue' }];
      } catch (error) {
        return [{ type: 'canvasResult', requestId, error: (error as Error).message }];
      }
    },
  );
  await page.addInitScript(() => {
    const listeners = new Set<(value: unknown) => void>();
    const emit = (message: unknown) => listeners.forEach((l) => l(message));
    Object.assign(window, {
      canvasFixtureEmit: emit,
      keraiDesktop: {
        windowKind: 'cockpit',
        subscribe: (l: (value: unknown) => void) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        getState: () =>
          JSON.parse(
            localStorage.getItem('canvasView') ?? '{"view":"canvases","navigationVersion":2}',
          ),
        setState: (value: unknown) => localStorage.setItem('canvasView', JSON.stringify(value)),
        openSettings: async () => {},
        postMessage: (message: unknown) => {
          void Reflect.get(
            window,
            'canvasFixtureRequest',
          )(message).then((messages: unknown[]) => messages.forEach(emit));
        },
      },
    });
  });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'De bonnes idées, prêtes à repartir.' }),
  ).toBeVisible();
  return {
    state,
    library,
    emit: () =>
      page.evaluate(
        (state) => Reflect.get(window, 'canvasFixtureEmit')({ type: 'state', state }),
        state,
      ),
  };
}
async function usePlan(page: Page, target?: string) {
  await page.getByRole('button', { name: /Plan de travail.*Utiliser ce modèle/ }).click();
  if (target) await page.getByLabel('Session de destination').selectOption(target);
  await page.getByRole('button', { name: 'Ouvrir une copie dans la session' }).click();
  // FeatureDetail is lazy; wait for its first load before checking the Canvas itself.
  await expect(page.locator('.feature-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('complementary', { name: 'Canvas de la session' })).toBeVisible();
}

test('Canvas ouvert à 1400px garde le titre, le statut et les onglets lisibles dans le panneau de travail', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1400, height: 840 });
  const f = await fixture(page);
  const feature = f.state.features[0];
  const step = feature.steps.find((item) => item.name === 'Développement')!;
  feature.steps = [{ ...step, status: 'pending', attempts: [] }];
  feature.activeStepId = step.id;
  feature.status = 'draft';
  feature.execution = { mode: 'copilot-native', permissionMode: 'manual' };
  await f.emit();
  await usePlan(page, feature.id);
  await page.evaluate(() => document.fonts.ready);
  const workbench = page.locator('.session-workspace-main .workbench');
  const title = await workbench
    .getByRole('heading', { name: 'Développement', exact: true })
    .boundingBox();
  const badge = await workbench.locator('.workbench-heading > .badge').boundingBox();
  expect(title).not.toBeNull();
  expect(badge).not.toBeNull();
  expect(
    title!.x < badge!.x + badge!.width &&
      title!.x + title!.width > badge!.x &&
      title!.y < badge!.y + badge!.height &&
      title!.y + title!.height > badge!.y,
  ).toBe(false);
  const pane = await workbench.boundingBox();
  const actions = await page.locator('.session-workspace-main .step-aside').boundingBox();
  expect(actions!.y).toBeGreaterThanOrEqual(pane!.y + pane!.height);
  const tabs = workbench.getByRole('tablist', { name: 'Contenu de l’étape' });
  expect(await tabs.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
    true,
  );
  const tabBounds = await tabs.boundingBox();
  for (const name of ['Conversation', 'Résultat', 'Modifications']) {
    const tab = tabs.getByRole('tab', { name: new RegExp(name) });
    await expect(tab).toBeVisible();
    const bounds = await tab.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(tabBounds!.x);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(tabBounds!.x + tabBounds!.width + 1);
  }
  await tabs.getByRole('tab', { name: /Modifications/ }).click();
  await expect(tabs.getByRole('tab', { name: /Modifications/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.screenshot({ path: info.outputPath('canvas-workbench-1400x840.png') });
});

test('Atelier to session, human editing, persistence, revision history and reusable model', async ({
  page,
}, info) => {
  const f = await fixture(page);
  await page.screenshot({ path: info.outputPath('atelier-canvas.png'), fullPage: true });
  await usePlan(page);
  const canvas = page.getByRole('complementary', { name: 'Canvas de la session' });
  await canvas.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page
    .getByLabel('Texte du Canvas')
    .fill('# Un plan partagé\n\nUne décision prise par Matt.');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(canvas.getByRole('heading', { name: 'Un plan partagé' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Un plan partagé' })).toBeVisible();
  await canvas.getByRole('button', { name: 'Historique' }).click();
  await expect(canvas.getByText('Version 1 · Plan de travail')).toBeVisible();
  await canvas.getByRole('button', { name: 'Aperçu', exact: true }).click();
  await canvas.getByText('Actions', { exact: true }).click();
  await canvas.getByRole('button', { name: 'Enregistrer dans l’Atelier' }).click();
  await page.getByLabel('Nom du modèle').fill('Mon plan réutilisable');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(
    (await f.library.list()).find((t) => t.title === 'Mon plan réutilisable')?.content,
  ).toContain('Matt');
  expect(f.state.features[0].finalValidation).toEqual(demoState.features[0].finalValidation);
  await canvas.getByRole('button', { name: 'Agrandir le Canvas' }).click();
  await page.screenshot({ path: info.outputPath('session-canvas.png'), fullPage: true });
});

test('the same Atelier model produces independent session copies', async ({ page }) => {
  const f = await fixture(page);
  await usePlan(page);
  const first = f.state.features[0].canvases![0];
  f.state.features[0].canvases = mutateCanvases(
    [first],
    {
      action: 'update',
      id: first.id,
      expectedRevision: 1,
      value: { title: first.title, kind: first.kind, content: 'Uniquement session 1', cards: [] },
    },
    'agent',
  );
  await f.emit();
  await page.getByRole('button', { name: 'Bibliothèque, navigation', exact: true }).click();
  await page.getByRole('button', { name: 'Canvas', exact: true }).click();
  await usePlan(page, 'other');
  expect(f.state.features[1].canvases![0].id).not.toBe(first.id);
  expect(f.state.features[1].canvases![0].content).not.toContain('Uniquement session 1');
  expect(f.state.features[0].canvases![0].content).toBe('Uniquement session 1');
});

test('an agent update never replaces an unsaved human draft', async ({ page }) => {
  const f = await fixture(page);
  await usePlan(page);
  const canvas = page.getByRole('complementary', { name: 'Canvas de la session' });
  await canvas.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByLabel('Texte du Canvas').fill('Mon texte non enregistré');
  const previous = f.state.features[0].canvases![0];
  f.state.features[0].canvases = mutateCanvases(
    [previous],
    {
      action: 'update',
      id: previous.id,
      expectedRevision: 1,
      value: {
        title: previous.title,
        kind: previous.kind,
        content: 'Proposition de Copilot',
        cards: [],
      },
    },
    'agent',
  );
  await f.emit();
  await expect(page.getByText('Une nouvelle version est disponible.')).toBeVisible();
  await expect(page.getByLabel('Texte du Canvas')).toHaveValue('Mon texte non enregistré');
  await expect(canvas.getByRole('button', { name: 'Enregistrer', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Comparer les versions' }).click();
  await expect(page.getByText('Proposition de Copilot', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Abandonner ma saisie' }).click();
  await expect(page.getByLabel('Texte du Canvas')).toHaveValue('Proposition de Copilot');
});

test('board cards move without approving work and the library fits a narrow screen', async ({
  page,
}, info) => {
  const f = await fixture(page);
  await page.getByRole('button', { name: /Tableau de travail.*Utiliser ce modèle/ }).click();
  await page.getByRole('button', { name: 'Ouvrir une copie dans la session' }).click();
  await page.getByLabel('Statut de Fixer le résultat et les critères').selectOption('done');
  await expect(page.getByLabel('Statut de Fixer le résultat et les critères')).toHaveValue('done');
  expect(f.state.features[0].status).toBe(demoState.features[0].status);
  await page.getByRole('button', { name: 'Agrandir le Canvas' }).click();
  await page.screenshot({ path: info.outputPath('tableau-canvas.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.screenshot({ path: info.outputPath('canvas-mobile.png'), fullPage: true });
});

test('bundled prototype works in the script-only sandbox with keyboard, retained input and mobile layout', async ({
  page,
}) => {
  const { bundledCanvasTemplates } = await import('../src/shared/canvas');
  const prototype = bundledCanvasTemplates.find((template) => template.id === 'preview')!;
  await page.setContent(
    '<iframe title="Prototype isolé" sandbox="allow-scripts" style="border:0;width:100%;height:800px"></iframe>',
  );
  await page.locator('iframe').evaluate((frame, html) => {
    (frame as HTMLIFrameElement).srcdoc = html;
  }, prototype.content);
  const frame = page.frameLocator('iframe');
  const input = frame.getByLabel('Nom de la tâche');
  await input.fill('Parcours au clic');
  await frame.getByRole('button', { name: 'Ajouter à l’aperçu' }).click();
  await expect(frame.getByRole('listitem')).toHaveText('Parcours au clic');
  await input.fill('Saisie à conserver');
  await frame.getByLabel('État à explorer').selectOption('error');
  await frame.getByRole('button', { name: 'Réessayer dans l’aperçu' }).click();
  await expect(input).toHaveValue('Saisie à conserver');
  await input.press('Enter');
  await expect(frame.getByRole('listitem')).toHaveText(['Parcours au clic', 'Saisie à conserver']);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await frame.locator('html').evaluate((html) => html.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await expect(frame.getByRole('button', { name: 'Ajouter à l’aperçu' })).toBeVisible();
});
