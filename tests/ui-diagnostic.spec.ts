import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { DiagnosticService } from '../src/host/DiagnosticService';
import { parseMessage } from '../src/host/messages';
import { demoState } from '../webview/demo';
import { THEME_IDS, type ThemeId } from '../src/shared/themes';
import { navigate } from './ui-navigation-helpers';

let app: string;
test.beforeAll(async () => {
  app = await mkdtemp(path.join(tmpdir(), 'kerai-diagnostic-ui-app-'));
  await build({
    entryPoints: ['src/host/diagnostic/worker.ts'],
    outfile: path.join(app, 'dist/diagnostic-worker.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
  });
});
test.afterAll(async () => {
  if (app) await rm(app, { recursive: true, force: true });
});
type Fixture = { source: string[]; root: string; messages: unknown[] };

const roots: string[] = [],
  services: DiagnosticService[] = [];
test.afterEach(async () => {
  for (const service of services.splice(0)) await service.dispose();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function setup(page: Page, theme: ThemeId = 'azure-clair', pickedPaths?: string[]) {
  const root = await mkdtemp(path.join(tmpdir(), 'kerai-diagnostic-ui-'));
  roots.push(root);
  const source = [path.join(root, 'api-08-dec.jsonl'), path.join(root, 'worker-09-dec.log')];
  await writeFile(
    source[0],
    Array.from({ length: 123 }, (_, i) =>
      JSON.stringify({
        timestamp: '2026-12-08T' + (i % 2 ? '09' : '10') + ':10:00Z',
        level: i % 3 ? 'info' : 'error',
        message: i % 3 ? 'Commande enregistrée ' + i : 'Échec de paiement commande ' + i,
        server: 'api-01',
        service: 'Orders',
        SourceContext: 'Payments',
        traceId: 'order-' + i,
        duration: i,
      }),
    ).join('\n'),
  );
  await writeFile(
    source[1],
    JSON.stringify({
      timestamp: '2026-12-09T14:26:15+01:00',
      level: 'critical',
      message: 'Connexion SQL refusée',
      server: 'worker-02',
      service: 'Billing',
      traceId: 'order-2',
      token: 'abc-secret',
    }) + '\n2026-12-09T13:26:16Z ERROR Nouvelle tentative\n    at Billing.Process()\n',
  );
  const messages: unknown[] = [];
  const service = new DiagnosticService(
    {
      appPath: app,
      storagePath: path.join(root, 'data'),
      showOpenDialog: async () => pickedPaths ?? source,
      showSaveDialog: async (options) => path.join(root, options.defaultPath!),
    },
    (result) => {
      void page.evaluate((value) => window.postMessage(value, '*'), result).catch(() => undefined);
    },
  );
  services.push(service);
  await page.exposeFunction('diagnosticRequest', async (raw: unknown) => {
    messages.push(raw);
    try {
      const message = parseMessage(raw);
      if (message.type === 'diagnostic') await service.handle(message);
    } catch {
      const requestId = (raw as { requestId: string }).requestId;
      await page.evaluate(
        (id) =>
          window.postMessage(
            {
              type: 'diagnosticResult',
              requestId: id,
              error: 'Requête invalide : vérifie la période.',
            },
            '*',
          ),
        requestId,
      );
    }
  });
  await page.addInitScript(
    ({ state, theme }) => {
      Object.assign(window, {
        acquireVsCodeApi: () => ({
          getState: () =>
            JSON.parse(
              localStorage.getItem('diagnostic-view') ??
                '{"view":"diagnostic-explorer","navigationVersion":3}',
            ),
          setState: (value: unknown) =>
            localStorage.setItem('diagnostic-view', JSON.stringify(value)),
          postMessage: (message: { type: string }) => {
            if (message.type === 'ready') {
              setTimeout(() => {
                window.postMessage({ type: 'state', state }, '*');
                window.postMessage({ type: 'themeState', theme }, '*');
              }, 0);
            } else if (message.type === 'diagnostic')
              void (window as any).diagnosticRequest(message);
            else if (message.type === 'createFeature')
              (window as any).createdDiagnosticSession = message;
          },
        }),
      });
    },
    {
      state: {
        ...demoState,
        projectCatalog: {
          dedicated: false,
          windows: false,
          activeProjectId: 'B',
          selectedProjectIds: ['A', 'B'],
          projects: [
            { id: 'A', name: 'A', path: '/demo/a' },
            { id: 'B', name: 'B', path: demoState.workspace.path },
          ],
        },
      },
      theme,
    },
  );
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Diagnostic', level: 1, exact: true }),
  ).toBeVisible();
  return { source, root, messages };
}
async function addSources(page: Page, count = 125) {
  await page.getByRole('button', { name: 'Ajouter mes premiers logs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter des sources de logs' });
  await dialog.getByRole('button', { name: 'Choisir des fichiers' }).click();
  await expect(dialog.getByLabel('Fichier ou dossier 2')).not.toBeEmpty();
  await dialog.getByLabel('Nom de l’analyse').fill('Production · 8–9 décembre');
  await dialog.getByLabel('Serveur 2', { exact: true }).fill('worker-02');
  await dialog.getByRole('button', { name: 'Indexer les logs' }).click();
  await expect(page.locator('.diagnostic-chart-stats')).toContainText(String(count));
  if (count > 100)
    await expect(page.getByRole('button', { name: 'Suivant', exact: true })).toBeEnabled();
}
test('signale une sélection trop grande et conserve les chemins déjà renseignés', async ({
  page,
}) => {
  const { source } = await setup(
    page,
    'azure-clair',
    Array.from({ length: 100 }, (_, i) => '/logs/day-' + i + '.log'),
  );
  await page.getByRole('button', { name: 'Ajouter mes premiers logs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter des sources de logs' });
  await dialog.getByRole('button', { name: 'Saisir un chemin' }).click();
  await dialog.getByLabel('Fichier ou dossier 1').fill(source[0]);
  await dialog.getByRole('button', { name: 'Choisir des fichiers' }).click();
  await expect(dialog.getByRole('alert')).toContainText('dépasse 100 chemins');
  await expect(dialog.getByLabel('Fichier ou dossier 1')).toHaveValue(source[0]);
  await expect(dialog.getByLabel('Fichier ou dossier 2')).toHaveCount(0);
});
test('garde la configuration après un chemin invalide pour corriger et relancer l’import', async ({
  page,
}) => {
  const { source } = await setup(page);
  await page.getByRole('button', { name: 'Ajouter mes premiers logs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter des sources de logs' });
  await dialog.getByRole('button', { name: 'Saisir un chemin' }).click();
  await dialog.getByLabel('Nom de l’analyse').fill('Reprise');
  await dialog.getByLabel('Fichier ou dossier 1').fill(source[0] + '.absent');
  await dialog.getByLabel('Serveur 1', { exact: true }).fill('api-01');
  await dialog.getByRole('button', { name: 'Indexer les logs' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter mes premiers logs' }).click();
  await expect(dialog.getByLabel('Nom de l’analyse')).toHaveValue('Reprise');
  await expect(dialog.getByLabel('Serveur 1', { exact: true })).toHaveValue('api-01');
  await dialog.getByLabel('Fichier ou dossier 1').fill(source[0]);
  await dialog.getByRole('button', { name: 'Indexer les logs' }).click();
  await expect(page.locator('.diagnostic-chart-stats')).toContainText('123');
});
test('importe deux journées et serveurs, recherche tout l’index, corrèle et prépare une analyse sans lancer d’agent', async ({
  page,
}) => {
  await setup(page);
  await addSources(page);
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await expect(page.locator('.diagnostic-pagination')).toContainText('101–125');
  await page.getByRole('textbox', { name: 'Rechercher dans les logs' }).fill('Connexion SQL');
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await expect(page.locator('.diagnostic-pagination')).toContainText('1–1 sur 1');
  await page.getByRole('button', { name: /Connexion SQL refusée/ }).click();
  const detail = page.getByRole('dialog', { name: 'Détail de l’événement' });
  await expect(detail).toContainText('worker-02');
  await expect(detail).toContainText('2026-12-09T13:26:15.000Z');
  await detail.getByRole('tab', { name: 'Champs structurés' }).click();
  await expect(detail).toContainText('abc-secret');
  await detail.getByRole('button', { name: 'Marquer ce log' }).click();
  await expect(detail.getByRole('button', { name: 'Retirer le favori' })).toBeVisible();
  await detail.getByRole('button', { name: 'Préparer une analyse' }).click();
  const draft = page.getByRole('textbox', { name: 'Demande et extraits à transmettre' });
  await expect(draft).toContainText('[MASQUÉ]');
  expect(await draft.inputValue()).not.toContain('abc-secret');
  await expect(page.getByText('Projet destinataire :')).toBeVisible();
  expect(await page.evaluate(() => (window as any).createdDiagnosticSession)).toBeUndefined();
  await page.getByRole('button', { name: 'Créer la session d’analyse' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).createdDiagnosticSession?.description))
    .toContain('hypothèses');
  const sent = await page.evaluate(() => (window as any).createdDiagnosticSession);
  expect(sent).toMatchObject({
    projectIds: ['B'],
    missionTarget: { projectId: 'B', path: demoState.workspace.path, branch: 'main' },
  });
  expect(parseMessage(sent)).toMatchObject({ requestId: sent.requestId });
  const create = page.getByRole('button', { name: 'Créer la session d’analyse' });
  await expect(create).toBeDisabled();
  await page.evaluate(() =>
    window.postMessage({ type: 'featureCreateResult', requestId: 'old', featureId: 'late' }, '*'),
  );
  await expect(create).toBeDisabled();
  await page.evaluate(
    (id) =>
      window.postMessage(
        { type: 'featureCreateResult', requestId: id, error: 'Révision indisponible' },
        '*',
      ),
    sent.requestId,
  );
  await expect(page.getByText('Révision indisponible')).toBeVisible();
  expect(await draft.inputValue()).not.toContain('abc-secret');
  await draft.fill('Nouvel extrait [MASQUÉ]');
  await create.click();
  expect(await page.evaluate(() => (window as any).createdDiagnosticSession)).toMatchObject({
    requestId: sent.requestId,
    description: 'Nouvel extrait [MASQUÉ]',
  });
});
test('export de deux lignes sur cent, avec masquage par défaut et périmètre visible', async ({
  page,
}) => {
  const { root, source } = await setup(page);
  await writeFile(
    source[0],
    Array.from({ length: 98 }, (_, i) =>
      JSON.stringify({ message: 'Diagnostic ' + i + ' token=secret-' + i, level: 'info' }),
    ).join('\n') + '\n',
  );
  await addSources(page, 100);
  const items = page.locator('tbody input[aria-label^="Sélectionner "]');
  await items.nth(1).check();
  await items.nth(2).check();
  await page.locator('.diagnostic-result-toolbar').getByText('Exporter', { exact: true }).click();
  const popover = page.locator('.diagnostic-export');
  await expect(popover).toContainText('100 résultats filtrés');
  await expect(popover.getByRole('checkbox')).not.toBeChecked();
  await popover.getByRole('button', { name: 'Sélection (2) · JSONL' }).click();
  await expect(page.getByRole('status')).toContainText('2 événements exportés');
  const data = await readFile(path.join(root, 'diagnostic.jsonl'), 'utf8');
  expect(data.trim().split('\n')).toHaveLength(2);
  expect(data).not.toContain('secret-');
  expect(data).not.toContain('"raw"');
});
test('filtres composés, période invalide, favoris, recherches enregistrées et export complet', async ({
  page,
}) => {
  const { root } = await setup(page);
  await addSources(page);
  await page.getByText('Filtres précis', { exact: false }).first().click();
  await page.getByLabel('api-01', { exact: true }).check();
  await page.getByRole('button', { name: 'Ajouter une condition' }).click();
  await page.getByLabel('Champ du filtre 1').selectOption('field.duration');
  await page.getByLabel('Condition du filtre 1').selectOption('gt');
  await page.getByLabel('Valeur du filtre 1').fill('100');
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await expect(page.locator('.diagnostic-pagination')).toContainText('22 sur 22');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nom de la recherche' }).fill('API lente');
  await page.getByRole('button', { name: 'Enregistrer les filtres' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Réinitialiser' }).click();
  await expect(page.locator('.diagnostic-pagination')).toContainText('sur 125');
  await page.getByLabel('Recherches enregistrées').selectOption({ label: 'API lente' });
  await expect(page.locator('.diagnostic-pagination')).toContainText('22 sur 22');
  await page.locator('.diagnostic-result-toolbar').getByText('Exporter', { exact: true }).click();
  await page.getByRole('button', { name: 'Tous les résultats · JSONL' }).click();
  await expect(page.getByRole('status')).toContainText('22 événements exportés');
  expect(
    (await readFile(path.join(root, 'diagnostic.jsonl'), 'utf8')).trim().split('\n'),
  ).toHaveLength(22);
  await page.getByLabel('Début de période').fill('2026-12-10T00:00');
  await page.getByLabel('Fin de période').fill('2026-12-01T00:00');
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('période');
  await expect(page.getByRole('button', { name: 'Rechercher', exact: true })).toBeEnabled();
});
test('lie un chemin, actualise un fichier, conserve les filtres et retire uniquement l’index', async ({
  page,
}) => {
  const { source } = await setup(page);
  await page.getByRole('button', { name: 'Ajouter mes premiers logs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter des sources de logs' });
  await dialog.getByLabel('Nom de l’analyse').fill('Worker production');
  await dialog.getByText('Lier un chemin', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Saisir un chemin' }).click();
  await dialog.getByLabel('Fichier ou dossier 1').fill(source[1]);
  await dialog.getByLabel('Serveur 1', { exact: true }).fill('worker-02');
  await dialog.getByRole('button', { name: 'Indexer les logs' }).click();
  await expect(page.locator('.diagnostic-pagination')).toContainText('sur 2');
  await writeFile(
    source[1],
    JSON.stringify({
      timestamp: '2026-12-10T13:00:00Z',
      level: 'info',
      message: 'Service rétabli',
    }),
  );
  await page
    .getByRole('navigation', { name: 'Espace Diagnostic' })
    .getByRole('button', { name: 'Sources', exact: false })
    .click();
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('1 événements indexés');
  await page.getByRole('button', { name: 'Explorer', exact: true }).last().click();
  await expect(page.getByRole('button', { name: /Service rétabli/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /Service rétabli/ })).toBeVisible();
  await navigate(page, 'Sources de logs');
  await page.getByRole('button', { name: 'Retirer Worker production' }).click();
  await page.getByRole('button', { name: 'Retirer l’index' }).click();
  await expect(page.getByRole('heading', { name: /Plusieurs serveurs/ })).toBeVisible();
  expect(await readFile(source[1], 'utf8')).toContain('Service rétabli');
});
test('les erreurs regroupées ouvrent les événements et les corrélations traversent les serveurs', async ({
  page,
}) => {
  await setup(page);
  await addSources(page);
  await navigate(page, 'Incidents');
  await expect(page.locator('.diagnostic-incident')).toHaveCount(3);
  await page.locator('.diagnostic-incident').filter({ hasText: 'Échec de paiement' }).click();
  await expect(page.locator('.diagnostic-pagination')).toContainText('41 sur 41');
  await page.getByRole('button', { name: 'Toutes les erreurs', exact: true }).click();
  await page.getByRole('button', { name: /Connexion SQL refusée/ }).click();
  await page.getByRole('button', { name: 'Suivre la corrélation' }).click();
  await expect(page.locator('.diagnostic-pagination')).toContainText('2 sur 2');
  await expect(page.locator('.diagnostic-results')).toContainText('api-01');
  await expect(page.locator('.diagnostic-results')).toContainText('worker-02');
});
for (const theme of THEME_IDS)
  test(theme + ' : Diagnostic lisible et utilisable', async ({ page }) => {
    await setup(page, theme);
    await addSources(page);
    await expect(page.locator('.diagnostic-results')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    if (theme === 'azure-clair' || theme === 'papier-sombre') {
      await mkdir('artifacts/design/diagnostic', { recursive: true });
      await page.screenshot({
        path: 'artifacts/design/diagnostic/' + theme + '.png',
        fullPage: true,
      });
    }
  });
test('petite fenêtre : ajout de chemin et détail accessibles, table défilante sans débordement de page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await setup(page);
  await addSources(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('button', { name: /Connexion SQL refusée/ }).click();
  await expect(page.getByRole('dialog', { name: 'Détail de l’événement' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fermer', exact: true })).toBeVisible();
  await page.screenshot({ path: 'artifacts/design/diagnostic/mobile.png', fullPage: true });
});

test('configures and previews custom log levels, reclassifying the imported source', async ({
  page,
}) => {
  await setup(page);
  await addSources(page);
  await navigate(page, 'Sources de logs');
  await page.getByRole('button', { name: 'Reconnaître les niveaux', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Reconnaître les niveaux' });
  await dialog.getByRole('button', { name: 'Ajouter une correspondance' }).click();
  await dialog.getByLabel('Marqueur 1', { exact: true }).fill('error');
  await dialog.getByLabel('Niveau 1', { exact: true }).selectOption('warning');
  await dialog.getByLabel('Exemple de log').fill('2026-12-10 10:00:00 [ERR] failed');
  await dialog.getByRole('button', { name: 'Tester la reconnaissance' }).click();
  await expect(dialog.locator('output')).toContainText('Erreur');
  await dialog.getByLabel('Exemple de log').fill('2026-12-10 10:00:00 [ERROR] failed');
  await dialog.getByRole('button', { name: 'Tester la reconnaissance' }).click();
  await expect(dialog.locator('output')).toContainText('Avertissement');
  await page.screenshot({ path: 'artifacts/design/diagnostic/level-rules.png', fullPage: true });
  await dialog.getByRole('button', { name: 'Appliquer aux logs existants' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Reconnaître les niveaux', exact: true }).click();
  await expect(dialog.getByLabel('Marqueur 1', { exact: true })).toHaveValue('error');
  await expect(dialog.getByLabel('Niveau 1', { exact: true })).toHaveValue('warning');
});

test('imports good files from a mixed directory and exposes rejected file details', async ({
  page,
}) => {
  const { root } = await setup(page);
  const batch = path.join(root, 'batch');
  await mkdir(batch);
  await writeFile(
    path.join(batch, 'good.log'),
    '2026-12-10 10:00:00 [INF] user=42\n2026-12-10 10:00:01 [WRN] Slow',
  );
  await writeFile(path.join(batch, 'broken.log'), Buffer.from([0, 1, 2]));
  await page.getByRole('button', { name: 'Ajouter mes premiers logs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter des sources de logs' });
  await dialog.getByRole('button', { name: 'Saisir un chemin' }).click();
  await dialog.getByLabel('Fichier ou dossier 1').fill(batch);
  await dialog.getByLabel('Nom de l’analyse').fill('Lecture partielle');
  await dialog.getByRole('button', { name: 'Indexer les logs' }).click();
  await expect(page.locator('.diagnostic-chart-stats')).toContainText('2');
  await navigate(page, 'Sources de logs');
  await page.getByText(/Bilan de lecture/).click();
  await expect(page.getByText(/Fichier ignoré :.*broken.log/)).toBeVisible();
});
