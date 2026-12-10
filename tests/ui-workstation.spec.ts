import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { demoState } from '../webview/demo';
import { THEME_IDS, type ThemeId } from '../src/shared/themes';
import {
  defaultDevProject,
  emptyWorkstationConfig,
  type WorkstationSnapshot,
} from '../src/shared/workstation';
import { navigate } from './ui-navigation-helpers';
const ids = [
  '01000000-0000-4000-8000-000000000001',
  '01000000-0000-4000-8000-000000000002',
  '01000000-0000-4000-8000-000000000003',
];
function fixture(): WorkstationSnapshot {
  const config = structuredClone(emptyWorkstationConfig);
  config.projects[ids[0]] = {
    ...defaultDevProject,
    favorite: true,
    tags: ['Backend', '.NET'],
    editor: 'visualStudio',
    target: 'Kerytics.sln',
    url: 'http://localhost:5000',
    swagger: 'http://localhost:5000/swagger',
  };
  config.projects[ids[1]] = {
    ...defaultDevProject,
    tags: ['Frontend', 'React'],
    editor: 'code',
    url: 'http://localhost:3000',
  };
  config.services = [
    {
      id: 'api',
      projectId: ids[0],
      name: 'API Kerytics',
      executable: 'dotnet',
      args: ['run', '--project', 'src/Api'],
      directory: '',
      port: 5000,
      healthUrl: 'http://localhost:5000/health',
      dependencies: [],
    },
    {
      id: 'web',
      projectId: ids[1],
      name: 'Interface web',
      executable: 'npm',
      args: ['run', 'dev'],
      directory: '',
      port: 3000,
      healthUrl: '',
      dependencies: ['api'],
    },
  ];
  config.profiles = [
    { id: 'full', name: 'Kerytics · environnement complet', serviceIds: ['api', 'web'] },
  ];
  return {
    config,
    projects: ids.map((id, i) => ({
      id,
      name: ['Kerytics API', 'Portail client', 'KerAI'][i],
      path: ['C:\\Dev\\Kerytics', 'C:\\Dev\\Portail', 'C:\\Dev\\KerAI'][i],
      available: true,
      trusted: i !== 2,
      branch: ['feature/catalogue', 'main', 'main'][i],
      changes: [4, 0, 2][i],
      editorState: i === 1 ? 'confirmed' : 'unknown',
      editorDetail: 'Présence vérifiée par l’extension KerAI dans VS Code.',
      settings: config.projects[id] || structuredClone(defaultDevProject),
    })),
    services: config.services.map((s) => ({
      id: s.id,
      status: 'running',
      pid: s.id === 'api' ? 17640 : 18230,
      portState: 'open',
      health: s.id === 'api' ? 'healthy' : 'unchecked',
      owners: ['profile:full'],
    })),
    tools: [
      {
        id: 'code',
        path: 'C:\\Program Files\\Microsoft VS Code\\Code.exe',
        available: true,
        detail: 'VS Code détecté',
      },
      { id: 'visualStudio', available: true, detail: 'Visual Studio détecté' },
      { id: 'gitExtensions', available: true, detail: 'Git Extensions détecté' },
    ],
    docker: {
      engine: 'docker',
      target: 'docker-endpoint',
      available: true,
      local: true,
      context: 'desktop-linux',
      containers: [
        {
          id: 'a'.repeat(64),
          name: 'kerytics-postgres-1',
          image: 'postgres:17',
          state: 'running',
          status: 'Up 2 hours (healthy)',
          ports: '127.0.0.1:5432 → 5432/tcp',
          composeProject: 'kerytics',
          composeService: 'postgres',
        },
        {
          id: 'b'.repeat(64),
          name: 'kerytics-redis-1',
          image: 'redis:7-alpine',
          state: 'running',
          status: 'Up 2 hours',
          ports: '127.0.0.1:6379 → 6379/tcp',
          composeProject: 'kerytics',
          composeService: 'redis',
        },
        {
          id: 'c'.repeat(64),
          name: 'mailpit',
          image: 'axllent/mailpit',
          state: 'exited',
          status: 'Exited (0) 3 days ago',
          ports: '',
          composeProject: '',
          composeService: '',
        },
      ],
    },
    refreshedAt: '2026-12-09T15:40:00Z',
  };
}
async function setup(page: Page, theme: ThemeId = 'azure-clair') {
  await page.addInitScript(
    ({ snapshot, state, theme }) => {
      const requests: unknown[] = [];
      (window as any).wsRequests = requests;
      (window as any).acquireVsCodeApi = () => ({
        getState: () => ({ view: 'workstation', navigationVersion: 2 }),
        setState: () => {},
        postMessage: (message: any) => {
          if (message.type === 'ready')
            setTimeout(() => {
              window.postMessage({ type: 'state', state }, '*');
              window.postMessage({ type: 'themeState', theme }, '*');
            }, 0);
          if (message.type === 'workstation') {
            requests.push(message);
            const c = message.command;
            let result: any = { type: 'workstationResult', requestId: message.requestId };
            if (c.action === 'save') {
              snapshot.config = c.config;
              snapshot.docker.engine = c.config.containerEngine === 'podman' ? 'podman' : 'docker';
              snapshot.docker.target = snapshot.docker.engine + '-endpoint';
              for (const p of snapshot.projects) p.settings = c.config.projects[p.id] || p.settings;
              snapshot.services = snapshot.config.services.map(
                (s: any) =>
                  snapshot.services.find((old: any) => old.id === s.id) || {
                    id: s.id,
                    status: 'stopped',
                    portState: 'unknown',
                    health: 'unchecked',
                    owners: [],
                  },
              );
            }
            if (c.action === 'discover')
              result.discovery = {
                targets: ['Kerytics.sln'],
                suggestions: [
                  {
                    id: 'detected',
                    projectId: c.projectId,
                    name: 'Dev npm détecté',
                    executable: 'npm',
                    args: ['run', 'dev'],
                    directory: '',
                    healthUrl: '',
                    dependencies: [],
                  },
                ],
                notes: ['Node attendu : >=22'],
              };
            else if (c.action === 'logs') {
              if (c.diagnostic) result.logPath = '/tmp/kerai-snapshot.log';
              else
                result.logs =
                  '2026-12-09T10:00:00Z INFO Service démarré\n2026-12-09T10:02:12Z ERROR Connexion base indisponible';
            } else if (
              c.action === 'open' &&
              c.target === 'gitExtensions' &&
              (window as any).wsFail
            )
              result.error = 'Git Extensions introuvable. Indique son chemin dans Outils.';
            else result.snapshot = snapshot;
            setTimeout(() => window.postMessage(result, '*'), 5);
          }
          if (message.type === 'diagnostic')
            setTimeout(
              () =>
                window.postMessage(
                  {
                    type: 'diagnosticResult',
                    requestId: message.requestId,
                    library: { sources: [], queries: [] },
                  },
                  '*',
                ),
              0,
            );
        },
      });
    },
    { snapshot: fixture(), state: demoState, theme },
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Poste de dev', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kerytics API', exact: true })).toBeVisible();
}
for (const theme of THEME_IDS)
  test(`${theme} : Poste de dev global et lisible`, async ({ page }) => {
    await setup(page, theme);
    await expect(page.locator('.ws-project')).toHaveCount(3);
    await expect(page.getByText('VS Code ouvert', { exact: true })).toBeVisible();
    await expect(page.getByText('Éditeur non confirmé', { exact: true })).toHaveCount(2);
    await page.getByRole('button', { name: 'Services & profils' }).click();
    await expect(page.getByRole('heading', { name: 'API Kerytics', exact: true })).toBeVisible();
    await expect(
      page.locator('.ws-service').first().getByRole('button', { name: 'Arrêter', exact: true }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Conteneurs', exact: false }).click();
    await expect(page.getByRole('heading', { name: 'kerytics-postgres-1' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    if (theme === 'azure-clair' || theme === 'papier-sombre') {
      await mkdir('artifacts/design/workstation', { recursive: true });
      await page.screenshot({
        path: `artifacts/design/workstation/${theme}-docker.png`,
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Mes projets' }).click();
      await page.screenshot({ path: `artifacts/design/workstation/${theme}.png`, fullPage: true });
    }
  });
test('filters projects, saves favorites and routes Git Extensions to the correct project', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'Favoris', exact: true }).click();
  await expect(page.locator('.ws-project')).toHaveCount(1);
  await page.getByRole('button', { name: 'Git Extensions', exact: true }).click();
  expect(await page.evaluate(() => (window as any).wsRequests.at(-1).command)).toEqual({
    action: 'open',
    projectId: ids[0],
    target: 'gitExtensions',
  });
  await page.evaluate(() => {
    (window as any).wsFail = true;
  });
  await page.getByRole('button', { name: 'Git Extensions', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Git Extensions introuvable');
  await expect(page.locator('.ws-project .ws-alert')).toContainText('Git Extensions introuvable');
  await page.screenshot({
    path: 'artifacts/design/workstation/git-extensions-feedback.png',
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Favoris', exact: true }).click();
  await page.getByRole('textbox', { name: 'Rechercher un projet' }).fill('frontend');
  await expect(page.locator('.ws-project')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Portail client' })).toBeVisible();
});
test('edits project targets, chooses detected scripts and creates a service', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Configurer Kerytics API', exact: true }).click();
  await page.getByLabel('Tags, séparés par des virgules').fill('');
  await page.getByLabel('Tags, séparés par des virgules').pressSequentially('API, local');
  await expect(page.getByLabel('Tags, séparés par des virgules')).toHaveValue('API, local');
  await page.getByRole('button', { name: 'Rechercher les commandes' }).click();
  await page.getByRole('checkbox', { name: 'Dev npm détecté' }).check();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Services & profils' }).click();
  await expect(page.getByRole('heading', { name: 'Dev npm détecté' })).toBeVisible();
  await page.getByRole('button', { name: 'Nouveau service' }).click();
  await page.getByLabel('Nom du service').fill('Worker facturation');
  await page.getByLabel('Exécutable', { exact: true }).fill('dotnet');
  await page.getByLabel('Arguments, un par ligne').fill('run\n--project\nWorker');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Worker facturation' })).toBeVisible();
});
test('opens logs and prepares an import into Diagnostic', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Services & profils' }).click();
  await page
    .locator('.ws-service')
    .first()
    .getByRole('button', { name: 'Logs', exact: true })
    .click();
  await expect(page.locator('.ws-log-output')).toContainText('Connexion base indisponible');
  await page.getByRole('button', { name: 'Analyser dans Diagnostic' }).click();
  await expect(page.getByRole('dialog', { name: 'Ajouter des sources de logs' })).toBeVisible();
  await expect(page.locator('input[value="/tmp/kerai-snapshot.log"]')).toBeVisible();
});
test('small screens keep projects, forms and Docker accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await expect(page.getByRole('heading', { name: 'Kerytics API' })).toBeVisible();
  await page.getByRole('button', { name: 'Configurer Kerytics API', exact: true }).click();
  await expect(page.getByLabel('Éditeur préféré')).toBeVisible();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await page.getByRole('button', { name: 'Conteneurs', exact: false }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await mkdir('artifacts/design/workstation', { recursive: true });
  await page.screenshot({ path: 'artifacts/design/workstation/mobile.png', fullPage: true });
});

test('remembers Podman selection and pins controls and Diagnostic logs to that engine', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'Conteneurs', exact: false }).click();
  await page.getByLabel('Moteur de conteneurs', { exact: true }).selectOption('podman');
  await expect(page.getByLabel('Moteur de conteneurs', { exact: true })).toHaveValue('podman');
  await page.getByRole('button', { name: 'Redémarrer kerytics-postgres-1' }).click();
  expect(await page.evaluate(() => (window as any).wsRequests.at(-1).command)).toMatchObject({
    action: 'container',
    engine: 'podman',
    target: 'podman-endpoint',
  });
  await page.getByRole('button', { name: 'Logs', exact: true }).first().click();
  expect(await page.evaluate(() => (window as any).wsRequests.at(-1).command)).toMatchObject({
    action: 'logs',
    engine: 'podman',
    target: 'podman-endpoint',
  });
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await page.screenshot({ path: 'artifacts/design/workstation/podman.png', fullPage: true });
});
