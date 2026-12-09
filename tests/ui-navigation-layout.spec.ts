import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { demoState } from '../webview/demo';
import { THEME_IDS, type ThemeId } from '../src/shared/themes';
import { navigate } from './ui-navigation-helpers';

async function hosted(page: Page, theme: ThemeId = 'azure-clair', zoom = 100) {
  await page.addInitScript(
    ({ state, theme, zoom }) => {
      Object.assign(window, {
        railMessages: [],
        acquireVsCodeApi: () => ({
          getState: () => ({ view: 'sessions', navigationVersion: 3 }),
          setState() {},
          postMessage(message: { type: string; layout?: unknown; requestId?: string }) {
            const emit = (value: unknown) => setTimeout(() => window.postMessage(value, '*'), 0);
            if (message.type === 'ready') {
              emit({ type: 'state', state });
              emit({ type: 'themeState', theme });
              emit({ type: 'zoomState', zoom });
              emit({
                type: 'navigationLayoutState',
                layout: JSON.parse(
                  localStorage.getItem('rail-layout') ?? '{"collapsed":false,"width":210}',
                ),
              });
            }
            if (message.type === 'setNavigationLayout') {
              (window as any).railMessages.push(message);
              if ((window as any).holdRailAck) return;
              localStorage.setItem('rail-layout', JSON.stringify(message.layout));
              emit({
                type: 'navigationLayoutState',
                layout: message.layout,
                requestId: message.requestId,
              });
            }
          },
        }),
      });
    },
    { state: demoState, theme, zoom },
  );
  await page.goto('/');
  await expect(page.getByRole('separator', { name: 'Largeur du menu' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-studio-theme-effective', theme);
}

for (const theme of THEME_IDS) {
  test(`${theme} : rail, largeur et repli mémorisés après changement de thème et réouverture`, async ({
    page,
  }) => {
    await hosted(page, theme);
    const sidebar = page.locator('.rail-sidebar');
    const separator = page.getByRole('separator', { name: 'Largeur du menu' });
    await separator.focus();
    await separator.press('Shift+ArrowRight');
    await expect(separator).toHaveAttribute('aria-valuenow', '240');
    await expect(sidebar).toHaveCSS('width', '318px');
    await page.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
    await expect(sidebar).toHaveCSS('width', '78px');
    await expect(page.getByRole('button', { name: 'Travail, navigation' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sessions', exact: true })).not.toBeVisible();
    await page.evaluate(() =>
      window.postMessage({ type: 'themeState', theme: 'papier-sombre' }, '*'),
    );
    await expect(sidebar).toHaveCSS('width', '78px');
    await page.reload();
    await expect(sidebar).toHaveCSS('width', '78px');
    await page.getByRole('button', { name: 'Agrandir le menu', exact: true }).click();
    await expect(sidebar).toHaveCSS('width', '318px');
    await page.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
    await navigate(page, 'Pipelines');
    await expect(sidebar).toHaveCSS('width', '318px');
    await expect(page.getByRole('button', { name: 'Pipelines', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
}

test('un refus de sauvegarde restaure le menu confirmé et ignore les anciennes réponses', async ({
  page,
}) => {
  await hosted(page);
  await page.evaluate(() => {
    (window as any).holdRailAck = true;
  });
  await page.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
  await expect(page.locator('.rail-sidebar')).toHaveCSS('width', '78px');
  await page.evaluate(() => {
    window.postMessage(
      {
        type: 'navigationLayoutState',
        requestId: 'stale-request',
        layout: { collapsed: false, width: 360 },
      },
      '*',
    );
  });
  await expect(page.locator('.rail-sidebar')).toHaveCSS('width', '78px');
  await page.evaluate(() => {
    const request = (window as any).railMessages.at(-1);
    window.postMessage(
      {
        type: 'navigationLayoutState',
        requestId: request.requestId,
        layout: { collapsed: false, width: 210 },
        error: 'Réglages en lecture seule.',
      },
      '*',
    );
  });
  await expect(page.locator('.rail-sidebar')).toHaveCSS('width', '288px');
  await expect(page.getByRole('alert')).toContainText('Réglages en lecture seule.');
  await page.evaluate(() => {
    (window as any).holdRailAck = false;
  });
  await page.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.rail-sidebar')).toHaveCSS('width', '78px');
});

test('la poignée suit le pointeur au zoom 150 %, respecte les limites et restaure la largeur par défaut', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 1100 });
  await hosted(page, 'azure-clair', 150);
  const separator = page.getByRole('separator', { name: 'Largeur du menu' });
  const bounds = await separator.boundingBox();
  await page.mouse.move(bounds!.x + bounds!.width / 2, 300);
  await page.mouse.down();
  await page.mouse.move(bounds!.x + bounds!.width / 2 + 120, 300, { steps: 8 });
  await page.mouse.up();
  await expect(separator).toHaveAttribute('aria-valuenow', '290');
  await separator.press('End');
  await separator.press('ArrowRight');
  await expect(separator).toHaveAttribute('aria-valuenow', '360');
  await separator.press('Home');
  await separator.press('ArrowLeft');
  await expect(separator).toHaveAttribute('aria-valuenow', '170');
  await separator.dblclick();
  await expect(separator).toHaveAttribute('aria-valuenow', '210');
  await page.reload();
  await expect(separator).toHaveAttribute('aria-valuenow', '210');
});

test('un menu replié reste utilisable dans une petite fenêtre puis retrouve son état', async ({
  page,
}) => {
  await hosted(page);
  await page.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 736 });
  await navigate(page, 'Agents');
  await expect(page.locator('.topbar-context')).toContainText('Agents');
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await expect(page.getByRole('dialog', { name: 'Navigation du cockpit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Agents', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Ouvrir le menu' })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('.rail-sidebar')).toHaveCSS('width', '78px');
});

test('Azure garde une couleur par groupe et des surfaces neutres, y compris les pipelines', async ({
  page,
}) => {
  await hosted(page);
  const groups = [
    ['Sessions', 'rgb(8, 120, 62)'],
    ['Consommation', 'rgb(116, 65, 184)'],
    ['Applications', 'rgb(173, 85, 0)'],
    ['Agents', 'rgb(0, 107, 117)'],
    ['Pipelines', 'rgb(0, 111, 196)'],
  ] as const;
  for (const [screen, color] of groups) {
    await navigate(page, screen);
    await expect(
      page
        .getByRole('navigation', { name: 'Navigation principale' })
        .getByRole('button', { name: screen, exact: true }),
    ).toHaveCSS('background-color', color);
  }
  const build = {
    id: 20,
    number: '20261209.1',
    pipelineId: 3,
    pipeline: 'KerAI · Intégration continue',
    branch: 'refs/heads/main',
    commit: 'a'.repeat(40),
    status: 'completed',
    result: 'succeeded',
    reason: 'individualCI',
    queueTime: '2026-12-09T10:00:00Z',
    startTime: '2026-12-09T10:00:00Z',
    finishTime: '2026-12-09T10:04:00Z',
    url: 'https://dev.azure.com/org/project/_build/results?buildId=20',
  };
  await page.evaluate(
    (build) =>
      window.postMessage(
        {
          type: 'devopsState',
          state: {
            authenticated: true,
            config: {
              organization: 'Kerytics',
              project: 'KerAI',
              repository: 'KerAI',
              remote: 'origin',
            },
            busy: false,
            notices: [],
            tickets: [],
            pullRequests: [],
            history: [],
            links: [],
            operations: {
              builds: {
                items: [
                  build,
                  {
                    ...build,
                    id: 21,
                    number: '20261209.2',
                    pipeline: 'Desktop · Windows',
                    result: 'failed',
                  },
                ],
                fetchedAt: '2026-12-09T10:04:00Z',
                notices: [],
              },
              pipelines: {
                items: [
                  { id: 3, name: build.pipeline, path: '', latestBuild: build, url: build.url },
                ],
                fetchedAt: '2026-12-09T10:04:00Z',
                notices: [],
              },
            },
          },
        },
        '*',
      ),
    build,
  );
  await expect(page.getByRole('heading', { name: 'Pipelines', exact: true })).toBeVisible();
  await expect(page.locator('.operations-build')).toHaveCount(2);
  await expect(page.locator('.ops-heading')).toHaveCSS('background-image', 'none');
  await expect(page.locator('.ops-heading')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('.theme-scenery')).toHaveCount(0);
  await mkdir('artifacts/design/azure-integrated', { recursive: true });
  await page.screenshot({
    path: 'artifacts/design/azure-integrated/pipelines.png',
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
  await page.screenshot({
    path: 'artifacts/design/azure-integrated/pipelines-collapsed.png',
    fullPage: true,
  });
});
