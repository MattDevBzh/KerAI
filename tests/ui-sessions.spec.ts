import { test, expect, type Page } from '@playwright/test';
import { demoState } from '../webview/demo';
import type { ClientMessage } from '../src/shared/types';

async function sessions(page: Page, count = 25) {
  const state = structuredClone(demoState);
  const projects = [
    { id: 'catalog', name: 'Catalogue', path: '/dev/catalog' },
    { id: 'portal', name: 'Portail', path: '/dev/portal' },
  ];
  state.projectCatalog = {
    projects,
    selectedProjectIds: ['catalog'],
    activeProjectId: 'catalog',
    dedicated: true,
    windows: false,
  };
  state.features = Array.from({ length: count }, (_, i) => ({
    ...structuredClone(demoState.features[0]),
    id: `session-${i}`,
    title: `Session ${String(i + 1).padStart(2, '0')}`,
    branch: `feature/${i}`,
    status: 'draft' as const,
    projects: (i === 2 ? projects : [projects[i % 2]]).map((p) => ({
      ...p,
      branch: `feature/${i}`,
    })),
    archived: i === 24,
    autopilot: undefined,
    steps: structuredClone(demoState.features[0].steps).map((step) => ({
      ...step,
      status: 'approved' as const,
    })),
  }));
  await page.addInitScript((data) => {
    const messages: unknown[] = [];
    let saved = { view: 'sessions', navigationVersion: 2 };
    Object.assign(window, {
      sessionMessages: messages,
      sessionState: data,
      acquireVsCodeApi: () => ({
        getState: () => saved,
        setState: (value: typeof saved) => {
          saved = value;
        },
        postMessage: (message: { type: string }) => {
          messages.push(message);
          if (message.type === 'ready')
            setTimeout(() => window.postMessage({ type: 'state', state: data }, '*'), 0);
        },
      }),
    });
  }, state);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: `Sessions ${count}`, exact: true })).toBeVisible();
  await page.getByLabel('Trier les sessions').selectOption('title');
}
async function lastBatch(page: Page) {
  return page.evaluate(
    () =>
      (Reflect.get(window, 'sessionMessages') as ClientMessage[])
        .filter((m) => m.type === 'manageSessions')
        .at(-1) as Extract<ClientMessage, { type: 'manageSessions' }>,
  );
}

test('compact list shows many sessions and range selection follows the visible order', async ({
  page,
}) => {
  await sessions(page);
  const rows = page.locator('.session-row');
  await expect(rows).toHaveCount(24);
  await page.screenshot({ path: test.info().outputPath('sessions-desktop.png') });
  expect(
    await rows.evaluateAll(
      (items) => items.filter((row) => row.getBoundingClientRect().bottom <= innerHeight).length,
    ),
  ).toBeGreaterThanOrEqual(8);
  await rows.nth(1).getByRole('checkbox').click();
  await rows
    .nth(5)
    .getByRole('checkbox')
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('.session-row.is-selected')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Supprimer (5)', exact: true })).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Sélectionner les 24 sessions trouvées' }),
  ).toHaveJSProperty('indeterminate', true);
  await rows
    .nth(0)
    .getByRole('checkbox')
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('.session-row.is-selected')).toHaveCount(6);
  expect(await lastBatch(page)).toBeUndefined();
});

test('multi-project filter, search and sort clear hidden selection and persist on returning', async ({
  page,
}) => {
  await sessions(page);
  await page.getByLabel('Filtrer par projet').selectOption('portal');
  await expect(page.locator('.session-row')).toHaveCount(13);
  await expect(page.locator('.session-row').filter({ hasText: 'Session 03' })).toContainText(
    'Catalogue',
  );
  await page.getByRole('checkbox', { name: 'Sélectionner les 13 sessions trouvées' }).check();
  await expect(page.locator('.session-row.is-selected')).toHaveCount(13);
  await page.getByLabel('Rechercher une session').fill('Session 03');
  await expect(page.locator('.session-row.is-selected')).toHaveCount(0);
  await expect(page.locator('.session-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Ouvrir Session 03', exact: true }).click();
  await page.getByRole('button', { name: 'Vos sessions', exact: true }).click();
  await expect(page.getByLabel('Filtrer par projet')).toHaveValue('portal');
  await expect(page.getByLabel('Rechercher une session')).toHaveValue('Session 03');
  await expect(page.locator('.session-row')).toHaveCount(1);
});

test('bulk deletion sends one frozen request, cancellation retains selection', async ({ page }) => {
  await sessions(page);
  await page.locator('.session-row').nth(1).getByRole('checkbox').click();
  await page
    .locator('.session-row')
    .nth(3)
    .getByRole('checkbox')
    .click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Supprimer (3)', exact: true }).click();
  const batch = await lastBatch(page);
  expect(batch).toMatchObject({
    action: 'delete',
    featureIds: ['session-1', 'session-2', 'session-3'],
  });
  await expect(page.getByLabel('Filtrer par projet')).toBeDisabled();
  await page.evaluate(
    (request) =>
      window.postMessage(
        {
          type: 'sessionBatchResult',
          ...request,
          succeeded: [],
          failed: [],
          freedBytes: 0,
          cancelled: true,
        },
        '*',
      ),
    { requestId: batch.requestId, action: batch.action },
  );
  await expect(page.getByText('Suppression annulée. La sélection est conservée.')).toBeVisible();
  await expect(page.locator('.session-row.is-selected')).toHaveCount(3);
  await expect(page.getByLabel('Filtrer par projet')).toBeEnabled();
});

test('archive and restore are directly available and partial results retain failed rows', async ({
  page,
}) => {
  await sessions(page);
  await page.locator('.session-row').nth(0).getByRole('checkbox').click();
  await page.locator('.session-row').nth(1).getByRole('checkbox').click();
  await page.getByRole('button', { name: 'Archiver (2)', exact: true }).click();
  const batch = await lastBatch(page);
  await page.evaluate(
    (request) => {
      const state = Reflect.get(window, 'sessionState');
      state.features[0].archived = true;
      window.postMessage({ type: 'state', state }, '*');
      window.postMessage(
        {
          type: 'sessionBatchResult',
          ...request,
          succeeded: ['session-0'],
          failed: [{ featureId: 'session-1', title: 'Session 02', error: 'Projet indisponible' }],
          freedBytes: 0,
        },
        '*',
      );
    },
    { requestId: batch.requestId, action: batch.action },
  );
  await expect(page.locator('.session-row.is-selected')).toHaveCount(1);
  await expect(page.getByText('Projet indisponible')).toBeVisible();
  await page.getByRole('button', { name: 'Archives 2', exact: true }).click();
  await expect(page.locator('.session-row')).toHaveCount(2);
  await expect(page.locator('.session-row.is-selected')).toHaveCount(0);
  await page.getByRole('button', { name: 'Restaurer Session 01', exact: true }).click();
  expect(await lastBatch(page)).toMatchObject({ action: 'restore', featureIds: ['session-0'] });
});

test('390px keeps selection, project badges and actions within the window', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sessions(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('button', { name: 'Ouvrir Session 01', exact: true })).toBeVisible();
  await expect(page.locator('.session-row').first().locator('.session-project-tag')).toHaveText(
    'Catalogue',
  );
  await page.getByRole('checkbox', { name: 'Sélectionner Session 01', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('checkbox', { name: 'Sélectionner Session 03', exact: true }).focus();
  await page.keyboard.press('Shift+Space');
  await expect(page.locator('.session-row.is-selected')).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath('sessions-mobile.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('session titles open directly while selection survives bounded pages', async ({ page }) => {
  await sessions(page, 1000);
  await expect(page.locator('.session-row')).toHaveCount(50);
  await page.locator('.session-row').first().getByRole('checkbox').check();
  await page
    .getByRole('navigation', { name: 'Pages des sessions' })
    .getByRole('button', { name: 'Suivantes', exact: true })
    .click();
  await expect(page.locator('.session-row')).toHaveCount(50);
  await page.locator('.session-row').first().getByRole('checkbox').check();
  await expect(page.getByRole('button', { name: 'Supprimer (2)', exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Pages des sessions' })
    .getByRole('button', { name: 'Précédentes', exact: true })
    .click();
  await expect(page.locator('.session-row').first().getByRole('checkbox')).toBeChecked();
  const title = await page.locator('.session-title-open').first().innerText();
  await page.locator('.session-title-open').first().click();
  await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible();
});

test('the active work stays in view at 1280 by 720 before secondary session controls', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await sessions(page);
  await page.evaluate(() => {
    const state = Reflect.get(window, 'sessionState') as typeof demoState;
    const feature = state.features[0];
    feature.status = 'draft';
    feature.steps.forEach((step) => {
      step.status = 'pending';
      step.attempts = [];
    });
    window.postMessage({ type: 'state', state }, '*');
  });
  await page.locator('.session-title-open').first().click();
  await expect(page.locator('.feature-step-detail')).toBeVisible();
  expect(
    await page
      .locator('.feature-step-detail')
      .evaluate((element) => element.getBoundingClientRect().top),
  ).toBeLessThan(500);
  await expect(
    page.getByRole('button', { name: 'Aller à l’étape en cours', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('active-work-1280x720.png') });
});

test('the report title and first paragraph are visible at 1280 by 720', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?demo=1');
  await page
    .locator('.session-row')
    .filter({ hasText: 'Une palette de commandes, enfin fluide' })
    .first()
    .getByRole('button', { name: /^Ouvrir / })
    .click();
  const report = page.locator('.workbench-content > article.markdown');
  await expect(report).toBeVisible();
  const heading = report.getByRole('heading', { name: 'Une recherche qui suit votre rythme' });
  await page.screenshot({ path: info.outputPath('report-visible-1280x720.png') });
  expect((await heading.boundingBox())!.y).toBeLessThan(540);
  await expect(
    report.getByText(
      'Permettre de retrouver une commande en quelques secondes, sans quitter le contexte de travail.',
    ),
  ).toBeInViewport();
});

test('la recherche ouvre la bonne étape et ses contrôles sans lancer une action', async ({
  page,
}, info) => {
  await sessions(page, 2);
  await page.evaluate(() => {
    const state = Reflect.get(window, 'sessionState') as typeof demoState;
    const f = state.features[1],
      step = f.steps[0];
    f.status = 'attention';
    step.status = 'awaiting_review';
    const a = step.attempts[0];
    a.status = 'awaiting_review';
    a.artifact = {
      name: 'rapport.md',
      content: '# Conformité du formulaire\nVérifier la navigation au clavier.',
      updatedAt: f.updatedAt,
    };
    f.criteria = [{ id: 'one', text: 'Critère clavier', evidence: '', status: 'pending' }];
    window.postMessage({ type: 'state', state }, '*');
  });
  const search = page.getByLabel('Rechercher un écran');
  await search.fill('conformite du formulaire');
  const hits = page.getByRole('region', { name: 'Sessions trouvées' });
  await hits.getByRole('button', { name: /Session 02/ }).click();
  await expect(page.getByRole('heading', { name: 'Conformité du formulaire' })).toBeVisible();
  const panel = page.getByRole('group', { name: 'Contrôles avant validation' });
  await expect(panel).toBeVisible();
  await panel.getByText('Critères de la session', { exact: false }).click();
  await expect(panel).toContainText('À vérifier · Critère clavier');
  await page.screenshot({ path: info.outputPath('preuves.png') });
  await panel.getByRole('button', { name: /Tests de cette tentative/ }).click();
  await expect(page.locator('#tab-evidence')).toHaveAttribute('aria-selected', 'true');
  expect(
    await page.evaluate(() =>
      Reflect.get(window, 'sessionMessages').some((m: ClientMessage) =>
        ['approveStep', 'runStep', 'createFeature'].includes(m.type),
      ),
    ),
  ).toBe(false);
});

test('la recherche aboutit pendant une réponse continue et retire les résultats archivés', async ({
  page,
}) => {
  await sessions(page, 2);
  await page.evaluate(() => {
    const state = Reflect.get(window, 'sessionState') as typeof demoState;
    const publish = () => {
      state.features[0].description += '.';
      window.postMessage({ type: 'state', state }, '*');
    };
    Reflect.set(window, 'streamTimer', window.setInterval(publish, 60));
  });
  const search = page.getByLabel('Rechercher un écran');
  await search.fill('session 02');
  const hits = page.getByRole('region', { name: 'Sessions trouvées' });
  try {
    await expect(hits.getByRole('button', { name: /Session 02/ })).toBeVisible();
    await page.evaluate(() => {
      const state = Reflect.get(window, 'sessionState') as typeof demoState;
      state.features[1].archived = true;
    });
    await expect(hits).toHaveCount(0);
    await search.fill('session 01');
    await expect(hits.getByRole('button', { name: /Session 01/ })).toBeVisible();
  } finally {
    await page.evaluate(() => window.clearInterval(Reflect.get(window, 'streamTimer')));
  }
});
