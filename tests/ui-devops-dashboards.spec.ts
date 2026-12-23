import { navigate } from './ui-navigation-helpers';
import { test, expect, type Page } from '@playwright/test';
import { demoState } from '../webview/demo';
import type { ClientMessage } from '../src/shared/types';
import type { DevOpsState } from '../src/shared/devops';

const config = { organization: 'org', project: 'Studio', repository: 'cockpit', remote: 'origin' };
const connected: DevOpsState = {
  config,
  authenticated: true,
  account: 'Nora',
  busy: false,
  notices: [],
  history: [],
  refreshedAt: '2026-10-13T10:00:00Z',
  tickets: [
    {
      id: 42,
      title: 'Un cockpit plus vivant',
      state: 'En atelier',
      url: 'https://dev.azure.com/org/Studio/_workitems/edit/42',
      description:
        '<p>Voir les prochaines étapes</p><img src=x onerror="window.injected=true"><script>window.injected=true</script>',
      acceptanceCriteria: '<ul><li>Menus au clavier</li></ul>',
      workItemType: 'User Story',
      assignedTo: 'Nora',
      tags: ['UX', 'navigation'],
      iterationPath: 'Studio\\Octobre',
      areaPath: 'Studio\\Cockpit',
      changedDate: '2026-10-13T09:00:00Z',
      comments: [],
    },
    {
      id: 12,
      title: 'Accessibilité du panneau',
      state: 'Validation maison',
      url: 'https://dev.azure.com/org/Studio/_workitems/edit/12',
      description: '',
      acceptanceCriteria: '',
      comments: [],
      commentsLoaded: true,
      tags: ['accessibilité'],
      changedDate: '2026-10-12T09:00:00Z',
    },
    {
      id: 65,
      title: 'Zéro date disponible',
      state: 'Closed',
      url: 'https://dev.azure.com/org/Studio/_workitems/edit/65',
      description: '',
      acceptanceCriteria: '',
      comments: [],
      commentsLoaded: true,
    },
  ],
  pullRequests: [
    {
      id: 7,
      title: 'Les tickets prennent vie',
      status: 'active',
      url: 'https://dev.azure.com/org/Studio/_git/cockpit/pullrequest/7',
      sourceBranch: 'refs/heads/feature/tickets',
      targetBranch: 'refs/heads/main',
      createdBy: 'Nora',
      creationDate: '2026-10-13T08:00:00Z',
      description: '<p>Des cartes plus lisibles</p><script>window.injected=true</script>',
      mergeStatus: 'succeeded',
      reviewers: [
        { id: '1', displayName: 'Camille', vote: 5, isRequired: true },
        { id: '2', displayName: 'Alex', vote: -5 },
        { id: '3', displayName: 'Vote futur', vote: 2 },
      ],
    },
    {
      id: 21,
      title: 'Le dashboard en préparation',
      status: 'active',
      isDraft: true,
      url: 'https://dev.azure.com/org/Studio/_git/cockpit/pullrequest/21',
      sourceBranch: 'refs/heads/feature/dashboard',
      targetBranch: 'refs/heads/main',
      creationDate: '2026-10-12T08:00:00Z',
    },
    {
      id: 31,
      title: 'Ancienne livraison',
      status: 'completed',
      url: 'https://dev.azure.com/org/Studio/_git/cockpit/pullrequest/31',
      sourceBranch: 'refs/heads/feature/old',
      targetBranch: 'refs/heads/main',
    },
  ],
  links: [
    {
      projectKey: 'org/studio/cockpit',
      featureId: demoState.features[0].id,
      ticketId: 42,
      ticketUrl: 'https://dev.azure.com/org/Studio/_workitems/edit/42',
      pullRequestIds: [7],
    },
    {
      projectKey: 'another/studio/cockpit',
      featureId: demoState.features[0].id,
      ticketId: 12,
      pullRequestIds: [21],
    },
  ],
};
async function hosted(
  page: Page,
  devops: DevOpsState = structuredClone(connected),
  view = 'dashboard',
) {
  if (!devops.ticketSearch && devops.authenticated && devops.refreshedAt)
    devops.ticketSearch = {
      filters: {
        query: '',
        types: [],
        states: [],
        assignment: 'all',
        identity: '',
        tags: [],
        areaPath: '',
        iterationPath: '',
      },
      tickets: devops.tickets,
      searchedAt: devops.refreshedAt,
      hasMore: false,
      limitReached: false,
      omitted: 0,
    };
  await page.addInitScript(
    ({ devops, state, view }) => {
      const messages: ClientMessage[] = [];
      const allPrs = structuredClone(devops.pullRequests);
      Object.assign(window, {
        dashboardMessages: messages,
        dashboardState: devops,
        acquireVsCodeApi: () => ({
          getState: () => ({ view }),
          setState() {},
          postMessage(message: ClientMessage) {
            // VS Code's view export mirror is handled before application commands.
            if (String(message.type) === 'persistViewForMigration') return;
            messages.push(message);
            if (message.type === 'devopsSearchPrs') {
              devops.prInbox = {
                scope: message.scope,
                page: message.page,
                status: message.status,
                hasMore: false,
              };
              devops.pullRequests = allPrs.filter(
                (pr) => message.status === 'all' || pr.status === message.status,
              );
              window.postMessage({ type: 'devopsState', state: devops }, '*');
            }
            if (message.type === 'devopsInspectPr') {
              const pr = allPrs.find((pr) => pr.id === message.id)!;
              devops.prInspection = {
                id: pr.id,
                head: 'a'.repeat(40),
                fetchedAt: '2026-12-08T10:00:00Z',
                description: pr.description ?? '',
                checks: [{ name: 'Tests', status: 'failed', head: 'a'.repeat(40) }],
                comments: [{ id: '1/1', author: 'Camille', text: 'Corriger le focus.' }],
                warnings: [],
              };
              window.postMessage({ type: 'devopsState', state: devops }, '*');
            }

            if (message.type === 'ready')
              setTimeout(() => {
                window.postMessage({ type: 'state', state }, '*');
                window.postMessage({ type: 'devopsState', state: devops }, '*');
              }, 0);
          },
        }),
      });
    },
    {
      devops,
      state: {
        ...structuredClone(demoState),
        projectCatalog: {
          activeProjectId: 'B',
          selectedProjectIds: ['A'],
          dedicated: true,
          windows: false,
          projects: [
            { id: 'A', name: 'A', path: '/demo/a' },
            { id: 'B', name: 'B', path: demoState.workspace.path },
          ],
        },
      },
      view,
    },
  );
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible();
}
const panel = (page: Page) => page.locator('.devops-dashboard:visible');
const messages = (page: Page) =>
  page.evaluate(() => Reflect.get(window, 'dashboardMessages') as ClientMessage[]);
async function update(page: Page, changes: Partial<DevOpsState>) {
  await page.evaluate((changes) => {
    const state = Object.assign(Reflect.get(window, 'dashboardState') as DevOpsState, changes);
    window.postMessage({ type: 'devopsState', state }, '*');
  }, changes);
}

test('groupe DevOps, reprise de vue et configuration/livraison préservées', async ({ page }) => {
  await hosted(
    page,
    {
      ...structuredClone(connected),
      config: undefined,
      authenticated: false,
      tickets: [],
      pullRequests: [],
      refreshedAt: undefined,
    },
    'devops-prs',
  );
  await expect(panel(page).getByRole('heading', { name: 'Pull requests' })).toBeVisible();
  await expect(page.locator('[aria-current=page]')).toHaveCount(1);
  await page
    .getByRole('button', { name: 'Configurer Azure DevOps ou GitHub', exact: true })
    .click();
  await page.getByLabel('Organisation', { exact: true }).fill('configuration-en-cours');
  await navigate(page, 'Tickets');
  await expect(panel(page).getByText('Ton dashboard attend son projet')).toBeVisible();
  await navigate(page, 'Vue d’ensemble');
  await expect(page.getByLabel('Organisation', { exact: true })).toHaveValue(
    'configuration-en-cours',
  );
  await expect(
    page.getByRole('heading', { name: 'À traiter en premier', exact: true }),
  ).toBeVisible();
  await navigate(page, 'Livraison');
  await page.getByLabel('Intention du changement').fill('garder mon brouillon');
  await navigate(page, 'PR');
  await navigate(page, 'Livraison');
  await expect(page.getByLabel('Intention du changement')).toHaveValue('garder mon brouillon');
  await navigate(page, 'Réglages');
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('button', { name: 'DevOps, navigation', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'PR', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tickets', exact: true })).toBeVisible();
  expect(
    (await messages(page)).filter(
      (message) => !['ready', 'firstViewRendered', 'checkRuntime'].includes(message.type),
    ),
  ).toEqual([{ type: 'deliveryInspect' }]);
});

test('PR : branches, revue honnête, aperçu texte sûr et actions locales inchangées', async ({
  page,
}) => {
  await hosted(page);
  await navigate(page, 'PR');
  const dashboard = panel(page);
  await dashboard.getByLabel('Rechercher dans cette page').fill('feature/tickets');
  await expect(dashboard.getByRole('article')).toHaveCount(1);
  await dashboard
    .getByRole('article', { name: 'PR 7', exact: true })
    .getByRole('button', { name: 'Ouvrir', exact: true })
    .click();
  await page.getByText('Session associée et relecteurs', { exact: true }).click();
  const card = page.getByRole('dialog').getByRole('article', { name: 'PR 7', exact: true });
  await card.getByText('Aperçu de la description').click();
  await expect(card.getByText('Des cartes plus lisibles', { exact: true })).toBeVisible();
  await card.getByText('Relecteurs (3)', { exact: true }).click();
  await expect(
    card.getByText('Obligatoire · Approuvé avec réserves', { exact: true }),
  ).toBeVisible();
  await expect(card.getByText('En attente de l’auteur', { exact: true })).toBeVisible();
  await expect(card.getByText('Vote inconnu (2)', { exact: true })).toBeVisible();
  await expect(card.getByText(/politiques de validation/)).toBeVisible();
  await card.getByRole('button', { name: 'Modifier le lien', exact: true }).click();
  await card.getByLabel('Ticket facultatif pour la PR #7').selectOption('12');
  await card.getByRole('button', { name: 'Remplacer ce lien PR', exact: true }).click();
  expect(await messages(page)).toContainEqual({
    type: 'devopsLinkPullRequest',
    pullRequestId: 7,
    featureId: demoState.features[0].id,
    ticketId: 12,
    replaces: { featureId: demoState.features[0].id, ticketId: 42 },
  });
  await card.getByRole('button', { name: 'Retirer le lien PR', exact: true }).click();
  expect(await messages(page)).toContainEqual({
    type: 'devopsUnlinkPullRequest',
    pullRequestId: 7,
    featureId: demoState.features[0].id,
    ticketId: 42,
  });
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await dashboard.getByLabel('Rechercher dans cette page').fill('');
  await dashboard.getByLabel('État des PR', { exact: true }).selectOption('completed');
  await expect(dashboard.getByRole('article')).toHaveAttribute('aria-label', 'PR 31');
  expect(await page.evaluate(() => Reflect.get(window, 'injected'))).toBeUndefined();
  await dashboard.getByRole('button', { name: 'Actualiser', exact: true }).click();
  expect(await messages(page)).toContainEqual({
    type: 'devopsSearchPrs',
    scope: 'mine',
    page: 1,
    status: 'completed',
  });
});

for (const theme of ['vscode-light', 'vscode-high-contrast', 'vscode-high-contrast-light'])
  test(`390px et ${theme} : filtres et cartes accessibles sans débordement`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const state = structuredClone(connected);
    state.pullRequests[0].sourceBranch = 'refs/heads/' + 'branche-'.repeat(30);
    state.tickets[0].tags = ['tag-'.repeat(40)];
    await hosted(page, state);
    await page.evaluate((theme) => document.body.classList.add(theme), theme);
    for (const name of ['PR', 'Tickets']) {
      await navigate(page, name);
      await expect(panel(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390,
      );
      for (const input of await panel(page).locator('input, select, button').all()) {
        const bounds = await input.boundingBox();
        if (bounds) expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
      }
      await expect(page.locator('[aria-current=page]')).toHaveCount(1);
    }
  });

test('PR : périmètre distant, CI et correction préparée sans publication implicite', async ({
  page,
}) => {
  await hosted(page, structuredClone(connected), 'devops-prs');
  await page.getByRole('button', { name: 'À relire', exact: true }).click();
  expect(await messages(page)).toContainEqual({
    type: 'devopsSearchPrs',
    scope: 'review',
    page: 1,
    status: 'active',
  });
  await page.getByRole('button', { name: '#7 · Les tickets prennent vie', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('En échec', { exact: true })).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Camille Corriger le focus.' }).check();
  await dialog.getByRole('button', { name: 'Préparer la correction (1)', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByLabel('Demande', { exact: true })).toHaveValue(/Corriger le focus/);
  await page
    .getByLabel('Demande', { exact: true })
    .fill('Corriger le focus, après validation du plan.');
  await page.getByRole('button', { name: 'Créer la session préparée', exact: true }).click();
  expect((await messages(page)).filter((m) => m.type === 'createFeature')).toEqual([
    expect.objectContaining({ description: 'Corriger le focus, après validation du plan.' }),
  ]);
  expect((await messages(page)).some((m) => m.type === 'devopsReplyPr')).toBe(false);
});

test('PR : URL directe validée et réponse envoyée avec le commit consulté', async ({ page }) => {
  await hosted(page, structuredClone(connected), 'devops-prs');
  await page.getByText('Relire une PR depuis son lien', { exact: true }).click();
  await page.getByLabel('Lien de la pull request').fill('https://github.com/owner/repo/pull/42');
  await page.getByRole('button', { name: 'Préparer la relecture', exact: true }).click();
  await expect(page.getByLabel('Demande', { exact: true })).toHaveValue(/owner\/repo\/pull\/42/);
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer', exact: true }).click();
  await page
    .getByRole('article', { name: 'PR 7', exact: true })
    .getByRole('button', { name: 'Ouvrir', exact: true })
    .click();
  await page.getByText('Rédiger une réponse', { exact: true }).click();
  await page.getByLabel('Réponse à publier').fill('Réponse relue et vérifiée.');
  const publish = page.getByRole('button', { name: 'Publier cette réponse', exact: true });
  await update(page, { workspacePath: '/demo/another-repository' });
  await publish.click();
  await expect(page.getByText(/Le dépôt affiché ne correspond plus/)).toBeAttached();
  expect(
    (await messages(page)).some(
      (m) =>
        m.type === 'devopsReplyPr' ||
        (m.type === 'projectDevOps' && m.command.type === 'devopsReplyPr'),
    ),
  ).toBe(false);
  await update(page, { workspacePath: demoState.workspace.path });
  await publish.click();
  expect(await messages(page)).toContainEqual({
    type: 'projectDevOps',
    target: expect.objectContaining({
      projectId: 'B',
      path: demoState.workspace.path,
      worktree: demoState.workspace.path,
      repository: 'org/studio/cockpit',
    }),
    command: {
      type: 'devopsReplyPr',
      id: 7,
      head: 'a'.repeat(40),
      text: 'Réponse relue et vérifiée.',
    },
  });
});
