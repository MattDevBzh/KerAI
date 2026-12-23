import { test, expect, type Page } from '@playwright/test';
import { demoState } from '../webview/demo';
import type { DevOpsState } from '../src/shared/devops';
import type { ClientMessage } from '../src/shared/types';
const now = '2026-12-09T10:00:00Z';
const state: DevOpsState = {
  config: { organization: 'org', project: 'project', repository: 'KerAI', remote: 'origin' },
  authenticated: true,
  busy: false,
  notices: [],
  tickets: [],
  pullRequests: [],
  links: [],
  history: [],
  backlog: {
    notices: ['Une dépendance se trouve hors de la vue chargée.'],
    fetchedAt: now,
    types: ['User Story', 'Task', 'Bug'],
    plans: [],
    items: [
      {
        id: 42,
        revision: 3,
        title: 'Une connexion simple et accessible',
        type: 'User Story',
        state: 'Active',
        description: 'Permettre de se connecter et de retrouver son espace de travail.',
        acceptanceCriteria:
          'Le formulaire est accessible au clavier.\nUn message explique les erreurs de saisie.',
        url: 'https://dev.azure.com/org/project/_workitems/edit/42',
        relations: [
          { id: 43, kind: 'child' },
          { id: 99, kind: 'predecessor' },
        ],
      },
      {
        id: 43,
        revision: 2,
        title: 'Construire le formulaire',
        type: 'Task',
        state: 'New',
        description: 'Champs et validations.',
        acceptanceCriteria: '',
        url: 'https://dev.azure.com/org/project/_workitems/edit/43',
        relations: [{ id: 42, kind: 'parent' }],
      },
    ],
    criteria: {
      ticketId: 42,
      digest: 'd'.repeat(64),
      fetchedAt: now,
      archived: [],
      rows: [
        {
          id: 'a'.repeat(64),
          text: 'Le formulaire est accessible au clavier.',
          status: 'missing',
          warnings: [],
        },
        {
          id: 'b'.repeat(64),
          text: 'Un message explique les erreurs de saisie.',
          status: 'stale',
          warnings: ['Preuve à revérifier : parcours de connexion'],
        },
      ],
      sources: [
        {
          featureId: demoState.features[0].id,
          featureTitle: 'Connexion au cockpit',
          proofId: 'test:a',
          title: 'Parcours de connexion au clavier',
          kind: 'test',
          state: 'observed',
          content: 'Test réussi sur le commit abc123.',
          fingerprint: 'f'.repeat(64),
        },
        {
          featureId: demoState.features[0].id,
          featureTitle: 'Connexion au cockpit',
          proofId: 'image:a',
          title: 'Capture du formulaire',
          kind: 'image',
          state: 'recheck',
          content: 'Ancienne version du formulaire.',
          reason: 'Le code a changé.',
          fingerprint: 'e'.repeat(64),
        },
      ],
    },
  },
};
async function hosted(page: Page, rejectReview = false) {
  await page.addInitScript(
    ({ devops, demo, rejectReview }) => {
      const messages: ClientMessage[] = [];
      Object.assign(window, {
        backlogMessages: messages,
        acquireVsCodeApi: () => ({
          getState: () => ({ view: 'devops-backlog', navigationVersion: 2 }),
          setState() {},
          postMessage(message: ClientMessage) {
            messages.push(message);
            if (message.type === 'ready')
              setTimeout(() => {
                window.postMessage({ type: 'state', state: demo }, '*');
                window.postMessage({ type: 'devopsState', state: devops }, '*');
              }, 0);
            const backlog = devops.backlog!;
            if (message.type === 'devopsBacklogPreview')
              backlog.plan = {
                id: crypto.randomUUID(),
                parentId: message.parentId,
                revision: message.revision,
                children: message.children,
                status: 'prepared',
                created: [],
                at: '2026-12-09',
              };
            if (message.type === 'devopsBacklogReview') {
              if (rejectReview)
                devops.error = 'Une preuve est périmée. Ouvre son dossier avant de valider.';
              else {
                const row = backlog.criteria!.rows.find((r) => r.id === message.criterionId)!;
                row.status = message.verdict;
                row.review = {
                  criterionId: row.id,
                  text: row.text,
                  criteriaDigest: message.digest,
                  verdict: message.verdict,
                  note: message.note,
                  at: '2026-12-09T11:00:00Z',
                  evidence: [],
                };
              }
            }
            if (message.type.startsWith('devopsBacklog'))
              window.postMessage({ type: 'devopsState', state: devops }, '*');
          },
        }),
      });
    },
    { devops: structuredClone(state), demo: structuredClone(demoState), rejectReview },
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Backlog', exact: true })).toBeVisible();
}
const chooseParent = (page: Page) =>
  page
    .getByRole('region', { name: 'Arborescence du backlog' })
    .getByRole('button', { name: /#42 · User Story/ })
    .click();
test('backlog : hiérarchie, repli et dépendances hors page', async ({ page }) => {
  await hosted(page);
  await chooseParent(page);
  await expect(page.getByRole('region', { name: 'Détail du backlog' })).toContainText('Dépend de');
  await page.getByRole('button', { name: 'Replier #42' }).click();
  await expect(page.locator('.backlog-tree-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Déplier #42' }).click();
  await expect(page.locator('.backlog-tree-row')).toHaveCount(2);
  await page.getByRole('button', { name: /Dépend de.*#99/ }).click();
  expect(await page.evaluate(() => Reflect.get(window, 'backlogMessages'))).toContainEqual({
    type: 'devopsBacklogLoad',
    rootId: 99,
  });
});
test('backlog : proposition modifiable et aperçu invalidé par une modification', async ({
  page,
}) => {
  await hosted(page);
  await chooseParent(page);
  await page.getByRole('button', { name: 'Découper', exact: true }).click();
  await page.getByRole('button', { name: 'Proposer depuis les critères' }).click();
  await expect(page.locator('.backlog-child')).toHaveCount(2);
  await page
    .getByRole('group', { name: 'Proposition 2', exact: true })
    .getByLabel('Dépend de')
    .selectOption('1');
  await page.getByRole('button', { name: 'Vérifier et préparer l’aperçu' }).click();
  const create = page.getByRole('button', { name: 'Confirmer la création dans Azure' });
  await expect(create).toBeVisible();
  expect(
    (await page.evaluate(() => Reflect.get(window, 'backlogMessages'))).some(
      (m: ClientMessage) => m.type === 'devopsBacklogApply',
    ),
  ).toBe(false);
  await page
    .getByRole('group', { name: 'Proposition 1', exact: true })
    .getByLabel('Titre', { exact: true })
    .fill('Titre relu');
  await expect(create).toHaveCount(0);
  await page.getByRole('button', { name: 'Vérifier et préparer l’aperçu' }).click();
  await create.click();
  expect(
    (await page.evaluate(() => Reflect.get(window, 'backlogMessages'))).some(
      (m: ClientMessage) => m.type === 'devopsBacklogApply',
    ),
  ).toBe(true);
});
test('critères : preuves, décision humaine et absence de validation automatique', async ({
  page,
}) => {
  await hosted(page);
  await chooseParent(page);
  await page.getByRole('button', { name: 'Critères & preuves' }).click();
  await expect(page.locator('.backlog-coverage')).toContainText('0/2 validés');
  await page.getByRole('button', { name: 'Relier les preuves et revoir' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').first().check();
  await expect(dialog.getByLabel('Décision')).toHaveValue('pending');
  await dialog.getByLabel('Décision').selectOption('accepted');
  await expect(dialog.getByRole('button', { name: 'Enregistrer la revue' })).toBeDisabled();
  await dialog.getByLabel('Constat de validation').fill('Navigation clavier vérifiée sur abc123.');
  await dialog.getByRole('button', { name: 'Enregistrer la revue' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.backlog-coverage')).toContainText('1/2 validés');
});
test('critères : une erreur de validation reste visible dans la fenêtre ouverte', async ({
  page,
}) => {
  await hosted(page, true);
  await chooseParent(page);
  await page.getByRole('button', { name: 'Critères & preuves' }).click();
  await page.getByRole('button', { name: 'Relier les preuves et revoir' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Constat de validation').fill('Mon constat');
  await dialog.getByRole('button', { name: 'Enregistrer la revue' }).click();
  await expect(dialog.getByRole('alert')).toContainText('périmée');
  await expect(dialog.getByLabel('Constat de validation')).toHaveValue('Mon constat');
});
for (const width of [1440, 520])
  test(`backlog : contraste clair et sombre, largeur ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await hosted(page);
    await chooseParent(page);
    await page.getByRole('button', { name: 'Critères & preuves' }).click();
    await page.evaluate(() =>
      window.postMessage({ type: 'themeState', theme: 'jardin-clair' }, '*'),
    );
    await page.screenshot({ path: info.outputPath('backlog-light.png'), fullPage: true });
    await page.evaluate(() =>
      window.postMessage({ type: 'themeState', theme: 'jardin-sombre' }, '*'),
    );
    await page.screenshot({ path: info.outputPath('backlog-dark.png'), fullPage: true });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    ).toBe(true);
  });
