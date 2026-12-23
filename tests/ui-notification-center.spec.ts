import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoState } from '../webview/demo';
import { NotificationCenter } from '../src/host/NotificationCenter';
import {
  centerCommand,
  centerPreferences,
  type CenterEntry,
  type CenterState,
} from '../src/core/notificationCenter';

async function run(page: Page, flow: () => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'kerai-ui-center-'));
  const at = new Date().toISOString();
  const common = { at, status: 'pending' as const, project: 'Portail client' };
  const entries: CenterEntry[] = [
    {
      ...common,
      id: 'ticket',
      source: 'ticket',
      kind: 'mention',
      reference: '#1042',
      via: 'Équipe Catalogue',
      author: 'Louise Martin',
      title: 'Filtre de recherche sur les produits',
      detail:
        '@Équipe Catalogue Est-ce que le filtre doit rester visible quand le paramètre est désactivé ?',
      url: 'https://dev.azure.com/kerai/catalog/_workitems/edit/1042?commentId=12',
    },
    {
      ...common,
      id: 'pr',
      source: 'pr',
      kind: 'review',
      reference: 'PR #84',
      via: 'En direct',
      author: 'Arthur Dupont',
      title: 'Corriger la navigation au clavier',
      detail: 'Une relecture est demandée.',
      url: 'https://dev.azure.com/kerai/catalog/_git/catalog/pullrequest/84',
    },
    {
      ...common,
      id: 'internal',
      source: 'kerai',
      kind: 'session',
      featureId: demoState.features[0].id,
      title: 'Session terminée',
      detail: 'Mise à jour des traductions',
    },
    {
      ...common,
      id: 'task',
      source: 'personal',
      kind: 'task',
      title: 'Démo des filtres',
      taskTitle: 'Préparer la démo des filtres',
      detail: '',
      section: 'Équipe',
      note: 'Vérifier la démo avec les deux profils',
      status: 'todo',
    },
  ];
  await writeFile(
    join(directory, 'notifications.json'),
    JSON.stringify({ entries, version: 1, preferences: centerPreferences.parse({}), cursors: {} }),
  );
  const service = new NotificationCenter({
    directory,
    readers: () => [],
    publish: () => {},
    notify: undefined,
    activate: () => {},
    focused: () => false,
  });
  try {
    await service.initialize();
    await page.exposeFunction('centerCommand', async (command: unknown) => {
      await service.handle(centerCommand.parse(command));
      return service.snapshot();
    });
    await page.addInitScript(
      ({ state, initial }) => {
        localStorage.setItem('kerai.fil', 'true');
        const publish = (current: CenterState) =>
          window.postMessage({ type: 'notificationState', state: current }, '*');
        Object.assign(window, {
          acquireVsCodeApi: () => ({
            getState: () => ({ navigationVersion: 3, view: 'sessions' }),
            setState: () => {},
            postMessage: (msg: { type: string; command: unknown }) => {
              if (msg.type === 'ready')
                setTimeout(() => {
                  window.postMessage({ type: 'state', state }, '*');
                  window.postMessage({ type: 'themeState', theme: 'guilde-sombre' }, '*');
                  publish(initial);
                }, 0);
              if (
                msg.type === 'notificationCenter' &&
                (msg.command as { action: string }).action !== 'focus'
              )
                void Reflect.get(window, 'centerCommand')(msg.command).then(publish);
            },
          }),
        });
      },
      { state: demoState, initial: service.snapshot() },
    );
    await page.goto('/');
    await expect(
      page.getByRole('button', { name: 'Notifications et tâches · 3 à traiter' }),
    ).toBeVisible();
    await flow();
  } finally {
    await service.stop();
    await rm(directory, { force: true, recursive: true });
  }
}

test('notification opens a preview and becomes a categorized task, with reversible dated history', async ({
  page,
}) => {
  await run(page, async () => {
    await page.getByRole('button', { name: 'Notifications et tâches · 3 à traiter' }).click();
    const main = page.getByRole('main'),
      dialog = page.getByRole('dialog');
    await expect(main.getByRole('row')).toHaveCount(4);
    await page.screenshot({ path: test.info().outputPath('list.png') });
    await main.getByText('#1042').click();
    await expect(dialog.getByText(/Est-ce que le filtre/)).toBeVisible();
    await expect(dialog.getByRole('link')).toHaveAttribute('href', /edit\/1042\?commentId=12/);
    await expect(
      page.getByRole('button', { name: 'Notifications et tâches · 3 à traiter' }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Créer une tâche' }).click();
    await dialog.getByLabel('Intitulé').fill('Revoir la règle du filtre');
    await dialog.getByLabel('Rubrique').fill('Sprint 24');
    await dialog.getByRole('button', { name: 'Ajouter aux tâches' }).click();
    await expect(main.getByText('Revoir la règle du filtre')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Notifications et tâches · 2 à traiter' }),
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('tasks.png') });
    await main.getByLabel('Regrouper les tâches').selectOption('section');
    await expect(main.getByRole('heading', { name: /Sprint 24/ })).toBeVisible();
    await main.getByRole('button', { name: 'Terminer Revoir la règle du filtre' }).click();
    await main.getByRole('button', { name: 'Historique' }).click();
    await main.getByRole('button', { name: /Tâches terminées/ }).click();
    await expect(main.locator('time')).toHaveAttribute('datetime', /^\d{4}-/);
    await main.getByText('Revoir la règle du filtre').click();
    await expect(dialog.getByText(/Terminée le/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Rouvrir la tâche' }).click();
    await expect(main.getByRole('button', { name: /Mes tâches 2/ })).toBeVisible();
    await main.getByRole('button', { name: /À traiter/ }).click();
    await main.getByText('Corriger la navigation au clavier').click();
    await dialog.getByRole('button', { name: 'Ignorer' }).click();
    await main.getByText('Session terminée').click();
    await dialog.getByRole('button', { name: 'Valider' }).click();
    await expect(main.getByText('Rien à traiter')).toBeVisible();
    await main.getByRole('button', { name: 'Historique' }).click();
    await main.getByRole('button', { name: /Validées/ }).click();
    await expect(main.getByText('Session terminée')).toBeVisible();
    await main.getByRole('button', { name: /Ignorées/ }).click();
    await main.getByText('Corriger la navigation au clavier').click();
    await dialog.getByRole('button', { name: 'Remettre à traiter' }).click();
    await expect(
      page.getByRole('button', { name: 'Notifications et tâches · 1 à traiter' }),
    ).toBeVisible();
  });
});

test('desktop click selects only the alert, filters, settings and manual tasks work at 390px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await run(page, async () => {
    const main = page.getByRole('main'),
      dialog = page.getByRole('dialog');
    await page.evaluate(() => window.postMessage({ type: 'showNotifications', id: 'ticket' }, '*'));
    await expect(dialog.getByText(/Est-ce que le filtre/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('detail.png') });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(main.getByText('Session terminée')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('narrow.png') });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
    await main.getByLabel('Provenance').selectOption('pr');
    await expect(main.getByText('#1042')).toHaveCount(0);
    await main.getByRole('button', { name: 'Abonnements' }).click();
    await dialog.getByLabel('Destinataires').selectOption('subscriptions');
    await dialog.getByLabel(/Surveiller Azure DevOps/).uncheck();
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(main.getByText('Suivi Azure en pause')).toBeVisible();
    await main.getByRole('button', { name: 'Nouvelle tâche' }).click();
    await dialog.getByLabel('Intitulé').fill('Relire la procédure');
    await dialog.getByRole('button', { name: 'Ajouter aux tâches' }).click();
    await expect(main.getByText('Relire la procédure')).toBeVisible();
  });
});
