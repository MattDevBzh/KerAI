import { test, expect, type Page } from '@playwright/test';
import { demoState } from '../webview/demo';
import type { DevOpsState } from '../src/shared/devops';
import type { ClientMessage } from '../src/shared/types';
import { navigate } from './ui-navigation-helpers';
const head = 'a'.repeat(40),
  now = '2026-12-09T10:00:00Z';
const build = {
  id: 20,
  number: '20261209.1',
  pipelineId: 3,
  pipeline: 'Application · CI',
  branch: 'refs/heads/feature/devops',
  commit: head,
  status: 'completed',
  result: 'failed',
  reason: 'individualCI',
  queueTime: now,
  startTime: '2026-12-09T09:52:00Z',
  finishTime: now,
  url: 'https://dev.azure.com/org/project/_build/results?buildId=20',
};
const data: DevOpsState = {
  config: { organization: 'org', project: 'project', repository: 'repo', remote: 'origin' },
  authenticated: true,
  busy: false,
  notices: [],
  tickets: [],
  pullRequests: [],
  history: [],
  links: [
    {
      projectKey: 'org/project/repo',
      ticketId: 42,
      featureId: demoState.features[0].id,
      pullRequestIds: [7],
    },
  ],
  operations: {
    probes: [
      {
        environmentId: 9,
        url: 'https://app.example/build.json',
        commitPath: 'sourceCommit',
        versionPath: 'version',
      },
    ],
    pipelines: {
      items: [{ id: 3, name: 'Application · CI', path: '', url: build.url, latestBuild: build }],
      fetchedAt: now,
      notices: [],
    },
    builds: {
      items: [
        build,
        {
          ...build,
          id: 21,
          number: '20261209.2',
          result: '',
          status: 'inProgress',
          branch: 'refs/heads/main',
          finishTime: undefined,
        },
      ],
      fetchedAt: now,
      notices: [],
    },
    build: {
      build,
      fetchedAt: now,
      steps: [
        {
          id: 'one',
          name: 'Compiler l’application',
          type: 'Stage',
          state: 'completed',
          result: 'succeeded',
          issues: [],
          startTime: '2026-12-09T09:52:00Z',
          finishTime: '2026-12-09T09:54:00Z',
        },
        {
          id: 'two',
          name: 'Tests du parcours de connexion',
          type: 'Task',
          state: 'completed',
          result: 'failed',
          logId: 4,
          issues: ['Le bouton de validation reste désactivé.'],
          startTime: '2026-12-09T09:54:00Z',
          finishTime: now,
        },
      ],
      failures: [
        {
          id: 1,
          runId: 8,
          name: 'Connexion avec un compte existant',
          outcome: 'Failed',
          message: 'Expected enabled, received disabled',
          url: build.url,
        },
      ],
      testSummary: { total: 1421, passed: 1420, failed: 1, other: 0, runs: 1 },
      artifacts: ['application'],
      ticketIds: [42],
      baseline: {
        ...build,
        id: 19,
        number: '20261208.3',
        result: 'succeeded',
        commit: 'b'.repeat(40),
      },
      changes: [{ id: head, message: 'Simplifier le formulaire de connexion' }],
      notices: [],
    },
    environments: {
      items: [
        {
          id: 8,
          name: 'Recette',
          description: 'Validation avant ouverture',
          url: 'https://dev.azure.com/org/project/_environments/8',
        },
        {
          id: 9,
          name: 'Production',
          description: 'Application utilisée par les équipes',
          url: 'https://dev.azure.com/org/project/_environments/9',
        },
      ],
      fetchedAt: now,
      notices: ['Environnements YAML du projet.'],
    },
    deployments: {
      environmentId: 9,
      items: [
        {
          id: 5,
          environmentId: 9,
          stage: 'Publier l’application',
          job: 'Production',
          result: 'succeeded',
          finishTime: now,
          build: { ...build, result: 'succeeded' },
          ticketIds: [42],
        },
      ],
      fetchedAt: now,
      notices: [],
    },
    trace: {
      ticketId: 42,
      title: 'Simplifier la connexion',
      url: 'https://dev.azure.com/org/project/_workitems/edit/42',
      prs: [
        {
          id: 7,
          title: 'Connexion plus accessible',
          status: 'completed',
          url: 'https://dev.azure.com/org/project/_git/repo/pullrequest/7',
          mergeCommit: head,
        },
      ],
      builds: [build],
      fetchedAt: now,
      notices: ['Recherche dans les 20 dernières exécutions.'],
    },
    inbox: {
      items: [
        {
          id: 'build:20',
          revision: 'v1',
          kind: 'build',
          title: 'Application · CI en échec',
          detail: '20261209.1 · feature/devops',
          buildId: 20,
          url: build.url,
          observedAt: now,
          read: false,
        },
        {
          id: 'changes:7',
          revision: 'v1',
          kind: 'changes',
          title: 'PR #7 · modifications demandées',
          detail: 'Camille demande de préciser la validation du formulaire.',
          prId: 7,
          url: 'https://dev.azure.com/org/project/_git/repo/pullrequest/7',
          observedAt: now,
          read: false,
        },
      ],
      fetchedAt: now,
      notices: ['Suivi limité au dépôt sélectionné.'],
    },
  },
};
async function hosted(page: Page, view: string, patch: Partial<DevOpsState> = {}) {
  await page.addInitScript(
    ({ devops, state, view }) => {
      const messages: ClientMessage[] = [];
      Object.assign(window, {
        operationsMessages: messages,
        operationsState: devops,
        acquireVsCodeApi: () => ({
          getState: () => ({ view, navigationVersion: 2 }),
          setState() {},
          postMessage(message: ClientMessage) {
            if (String(message.type) === 'persistViewForMigration') return;
            messages.push(message);
            const ops = devops.operations!;
            if (message.type === 'ready')
              setTimeout(() => {
                window.postMessage({ type: 'state', state }, '*');
                window.postMessage({ type: 'devopsState', state: devops }, '*');
              }, 0);
            if (message.type === 'devopsOperationsLog')
              ops.log = {
                buildId: message.buildId,
                logId: message.logId,
                startLine: 700,
                text: 'Tests: 1 failed. Expected enabled, received disabled.',
                fetchedAt: '2026-12-09T10:00:00Z',
              };
            if (message.type === 'devopsOperationsBuilds' && ops.builds)
              ops.builds.pipelineId = message.pipelineId;
            if (message.type === 'devopsOperationsReceipt') {
              const item = ops.inbox!.items.find((i) => i.id === message.id)!;
              if (message.action === 'read') item.read = true;
              if (message.action === 'unread') item.read = false;
              item.snoozedUntil =
                message.action === 'snooze'
                  ? new Date(Date.now() + 3600000).toISOString()
                  : undefined;
            }
            if (message.type === 'devopsOperationsReadiness')
              ops.readiness = {
                id: message.prId,
                head: 'a'.repeat(40),
                targetHead: 'b'.repeat(40),
                fetchedAt: '2026-12-09T10:00:00Z',
                status: 'blocked',
                notices: [],
                blockers: [
                  {
                    id: 'policy',
                    name: 'Validation obligatoire',
                    status: 'blocked',
                    detail: 'Un test est en échec sur le commit consulté.',
                    action: 'Voir la validation',
                    url: 'https://dev.azure.com/org/project/_build/results?buildId=20',
                  },
                ],
              };
            if (message.type === 'devopsOperationsVerify')
              ops.production = {
                environmentId: 9,
                buildId: 20,
                url: 'https://app.example/build.json',
                expectedCommit: 'a'.repeat(40),
                reportedCommit: 'b'.repeat(40),
                version: '2.0.0',
                status: 'differs',
                detail: 'Le point de contrôle annonce un autre commit.',
                fetchedAt: '2026-12-09T10:00:00Z',
              };
            if (message.type === 'devopsOperationsSaveProbe') ops.probes = [message.probe];
            if (message.type.startsWith('devopsOperations'))
              window.postMessage({ type: 'devopsState', state: devops }, '*');
          },
        }),
      });
    },
    {
      devops: { ...structuredClone(data), ...patch },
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
const messages = (page: Page) =>
  page.evaluate(() => Reflect.get(window, 'operationsMessages') as ClientMessage[]);
test('pipelines : détails, journaux et diagnostic éditable sans lancement automatique', async ({
  page,
}) => {
  await hosted(page, 'devops-pipelines');
  await expect(page.getByRole('heading', { name: 'Pipelines', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Détail de l’étape.*Test/ }).click();
  await expect(page.getByRole('region', { name: 'Journal consulté' })).toContainText(
    'Expected enabled',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.getByRole('button', { name: 'Préparer un diagnostic', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Préparer le diagnostic' });
  await dialog.getByLabel('Titre', { exact: true }).fill('Corriger le formulaire');
  await expect(dialog.getByLabel('Demande', { exact: true })).toHaveValue(/Commit du build/);
  await dialog.getByRole('button', { name: 'Créer la session de diagnostic' }).click();
  expect((await messages(page)).find((m) => m.type === 'createFeature')).toMatchObject({
    title: 'Corriger le formulaire',
    projectIds: ['B'],
    missionTarget: expect.objectContaining({ projectId: 'B', path: demoState.workspace.path }),
    description: expect.stringContaining(head),
  });
  expect((await messages(page)).some((m) => String(m.type).startsWith('run'))).toBe(false);
  await expect(dialog).toBeVisible();
  const id = (await messages(page)).find((m) => m.type === 'createFeature')!.requestId;
  await page.evaluate(
    (requestId) =>
      window.postMessage({ type: 'featureCreateResult', requestId, error: 'Dépôt modifié' }, '*'),
    id,
  );
  await expect(dialog.getByRole('alert')).toContainText('Dépôt modifié');
  await expect(dialog.getByLabel('Titre', { exact: true })).toHaveValue('Corriger le formulaire');
  await dialog.getByRole('button', { name: 'Créer la session de diagnostic' }).click();
  expect(
    (await messages(page)).filter((m) => m.type === 'createFeature').map((m) => m.requestId),
  ).toEqual([id, id]);
  await page.evaluate(
    (requestId) =>
      window.postMessage({ type: 'featureCreateResult', requestId, featureId: 'created' }, '*'),
    id,
  );
  await expect(dialog).toBeHidden();
});
test('pipelines : recherche locale et filtre des échecs', async ({ page }) => {
  await hosted(page, 'devops-pipelines');
  await page.getByLabel('Rechercher une exécution').fill('feature/devops');
  await expect(page.locator('.operations-build')).toHaveCount(1);
  await page.getByLabel('Rechercher une exécution').fill('absent');
  await expect(
    page.getByRole('heading', { name: 'Aucune exécution dans cette vue' }),
  ).toBeVisible();
});
test('pipelines : vue exécutions par défaut, catalogue et historique sur demande', async ({
  page,
}, info) => {
  await hosted(page, 'devops-pipelines');
  await expect(page.getByRole('button', { name: 'Exécutions', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Par pipeline', exact: true }).click();
  const catalogue = page.getByRole('region', { name: 'Liste des pipelines' });
  await expect(catalogue).toContainText('Application · CI');
  await expect(catalogue).toContainText('Échec');
  await page.evaluate(() => window.postMessage({ type: 'themeState', theme: 'jardin-clair' }, '*'));
  await page.screenshot({ path: info.outputPath('pipeline-catalogue-light.png'), fullPage: true });
  await catalogue.getByRole('button').click();
  expect((await messages(page)).find((m) => m.type === 'devopsOperationsBuilds')).toMatchObject({
    pipelineId: 3,
  });
  await expect(page.getByRole('heading', { name: 'Application · CI · Historique' })).toBeVisible();
  await page.getByRole('button', { name: '← Tous les pipelines' }).click();
  await expect(catalogue).toBeVisible();
  await page.setViewportSize({ width: 520, height: 900 });
  await page.evaluate(() =>
    window.postMessage({ type: 'themeState', theme: 'jardin-sombre' }, '*'),
  );
  await page.screenshot({
    path: info.outputPath('pipeline-catalogue-narrow-dark.png'),
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
  ).toBe(true);
});
test('pipelines : une étape sans journal ouvre son détail et ne réaffiche pas un autre log', async ({
  page,
}, info) => {
  const ops = structuredClone(data.operations!);
  ops.build!.steps[1].parentId = 'one';
  await hosted(page, 'devops-pipelines', { operations: ops });
  await page.getByRole('button', { name: /Détail de l’étape.*Test/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Expected enabled');
  await page.getByRole('dialog').getByRole('button', { name: '← Compiler l’application' }).click();
  const stage = page.getByRole('dialog', { name: 'Compiler l’application' });
  await expect(stage).toContainText('Aucun journal associé');
  await expect(stage).not.toContainText('Expected enabled');
  await expect(stage.getByRole('region', { name: 'Sous-étapes' })).toContainText(
    'Tests du parcours',
  );
  await stage.getByRole('region', { name: 'Sous-étapes' }).getByRole('button').click();
  await page.screenshot({ path: info.outputPath('pipeline-step-log.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('production : une étape réussie reste distincte d’une version servie différente', async ({
  page,
}) => {
  await hosted(page, 'devops-production');
  await expect(page.getByRole('region', { name: 'Parcours du ticket' })).toContainText('Fusionnée');
  await expect(
    page.getByRole('region', { name: 'Version annoncée par l’application' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Comparer à l’application' }).click();
  const observation = page.getByRole('region', { name: 'Version annoncée par l’application' });
  await expect(observation).toContainText('Autre commit annoncé');
  await expect(observation).toContainText('2.0.0');
  await expect(observation).not.toContainText('Commit annoncé conforme');
});
test('production : configuration HTTPS validée et brouillon conservé en cas de saisie invalide', async ({
  page,
}) => {
  await hosted(page, 'devops-production');
  await page.getByRole('button', { name: 'Configurer la vérification' }).click();
  const dialog = page.getByRole('dialog', { name: 'Vérifier la version de l’application' });
  await dialog.getByLabel('URL de version').fill('http://app.example/version');
  await dialog.getByRole('button', { name: 'Enregistrer le point de contrôle' }).click();
  await expect(dialog.getByRole('alert')).toContainText('HTTPS');
  expect((await messages(page)).some((m) => m.type === 'devopsOperationsSaveProbe')).toBe(false);
  await dialog.getByLabel('URL de version').fill('https://app.example/version');
  await dialog.getByRole('button', { name: 'Enregistrer le point de contrôle' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await messages(page)).find((m) => m.type === 'devopsOperationsSaveProbe')).toMatchObject({
    probe: { url: 'https://app.example/version' },
  });
});
test('réception : lire, reporter, réafficher et consulter les blocages', async ({ page }) => {
  await hosted(page, 'devops-inbox');
  await expect(page.locator('.operations-inbox-item')).toHaveCount(2);
  await page
    .locator('.operations-inbox-item')
    .first()
    .getByRole('button', { name: 'Marquer lu', exact: true })
    .click();
  await expect(page.locator('.operations-inbox-item')).toHaveCount(1);
  await page.getByRole('button', { name: 'Reporter 1 h' }).click();
  await expect(page.locator('.operations-inbox-item')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reportés', exact: true }).click();
  await page.getByRole('button', { name: 'Réafficher', exact: true }).click();
  await page.getByRole('button', { name: 'Non lus', exact: true }).click();
  await page.getByRole('button', { name: 'Voir les blocages', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Blocages de la PR' })).toContainText(
    'Validation obligatoire',
  );
  await page.getByRole('button', { name: 'Tous', exact: true }).click();
  await page.getByRole('button', { name: 'Examiner le build', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pipelines', exact: true })).toBeVisible();
});
test('réception : la collecte automatique ne continue pas après avoir quitté l’écran', async ({
  page,
}) => {
  await page.clock.install();
  await hosted(page, 'devops-inbox');
  await expect(page.getByRole('heading', { name: 'À ton attention', exact: true })).toBeVisible();
  await page.clock.fastForward(61000);
  const before = (await messages(page)).filter((m) => m.type === 'devopsOperationsInbox').length;
  expect(before).toBe(1);
  await navigate(page, 'Pipelines');
  await page.clock.fastForward(120000);
  expect((await messages(page)).filter((m) => m.type === 'devopsOperationsInbox')).toHaveLength(
    before,
  );
});
test('les écrans Azure expliquent la connexion manquante sans déclencher de lecture', async ({
  page,
}) => {
  await hosted(page, 'devops-pipelines', { authenticated: false });
  await expect(
    page.getByRole('heading', { name: 'Connecte ton projet Azure DevOps' }),
  ).toBeVisible();
  expect((await messages(page)).some((m) => String(m.type).startsWith('devopsOperations'))).toBe(
    false,
  );
});
for (const view of ['devops-pipelines', 'devops-production', 'devops-inbox'])
  for (const width of [1440, 390])
    test(`${view} : présentation lisible à ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await hosted(page, view);
      await page.evaluate(() =>
        window.postMessage({ type: 'themeState', theme: 'jardin-clair' }, '*'),
      );
      await expect(page.locator('.devops-operations')).toBeVisible();
      await page.screenshot({
        path: info.outputPath(`${view}-${width}-light.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
      ).toBe(true);
      await page.evaluate(() =>
        window.postMessage({ type: 'themeState', theme: 'jardin-sombre' }, '*'),
      );
      await page.screenshot({ path: info.outputPath(`${view}-${width}-dark.png`), fullPage: true });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
      ).toBe(true);
    });
