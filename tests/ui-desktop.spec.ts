import { expect, test, type Page } from '@playwright/test';
import { demoState } from '../webview/demo';

async function desktop(page: Page, trusted = true, chat = false) {
  const state = structuredClone(demoState);
  state.workspace.trusted = trusted;
  if (chat) {
    state.features = [];
    state.settings.mcpServers = [
      {
        id: 'ado',
        name: 'Azure DevOps',
        transport: 'stdio',
        command: 'mock',
        args: [],
        envKeys: [],
        headers: {},
        tools: ['wit_work_item'],
        autoApproveReadOnly: false,
        enabled: true,
      },
    ];
  }
  await page.addInitScript((state) => {
    const listeners = new Set<(value: unknown) => void>();
    const messages: unknown[] = [];
    Object.assign(window, {
      desktopMessages: messages,
      desktopEmit: (message: unknown) => listeners.forEach((listener) => listener(message)),
      keraiDesktop: {
        windowKind: 'cockpit',
        openTab: async (target: unknown, options: unknown) => {
          messages.push({ type: 'tab-open', target, options });
        },
        tabMetadata: (value: unknown) => {
          Reflect.set(window, 'tabMetadata', value);
        },
        subscribe: (listener: (value: unknown) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        getState: () =>
          JSON.parse(
            localStorage.getItem('desktop-view') || '{"view":"sessions","navigationVersion":2}',
          ),
        setState: (value: unknown) => localStorage.setItem('desktop-view', JSON.stringify(value)),
        openSettings: async () => {
          messages.push({ type: 'native-settings' });
        },
        postMessage: (message: { type: string }) => {
          messages.push(message);
          if (message.type === 'ready')
            setTimeout(() => {
              listeners.forEach((listener) => listener({ type: 'state', state }));
            }, 0);
        },
      },
    });
  }, state);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'KerAI, accueil' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'KerAI, accueil' })).toHaveText('KerAI');
}

test('desktop bridge enables real host controls and ignores forged window state', async ({
  page,
}) => {
  await desktop(page, false);
  const trust = page.getByRole('button', { name: 'Gérer l’approbation dans KerAI' });
  await expect(trust).toBeVisible();
  await trust.click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (Reflect.get(window, 'desktopMessages') as { type: string }[]).some(
          (message) => message.type === 'manageWorkspaceTrust',
        ),
      ),
    )
    .toBe(true);
  await page.evaluate((state) => window.postMessage({ type: 'state', state }, '*'), demoState);
  await expect(trust).toBeVisible();
  await expect(page.getByText('Démonstration — aucune exécution Copilot')).toHaveCount(0);
});

test('desktop settings offer the editor, migration and native configuration', async ({ page }) => {
  await desktop(page);
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  const settings = page.getByRole('button', { name: 'Réglages de l’application' });
  await expect(settings).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Suivre le système — Automatique' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chemin du CLI dans KerAI' })).toBeVisible();
  await settings.click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (Reflect.get(window, 'desktopMessages') as { type: string }[]).some(
          (message) => message.type === 'openSettings',
        ),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(settings).toBeVisible();
});

test('desktop automatic palette follows the system while named themes retain their colors', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await desktop(page);
  await expect(page.locator('body')).toHaveClass(/vscode-light/);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      ),
    )
    .toBe('#ffffff');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveClass(/vscode-dark/);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      ),
    )
    .toBe('#1c1d20');
  await page.evaluate(() =>
    Reflect.get(window, 'desktopEmit')({ type: 'themeState', theme: 'jardin-clair' }),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      ),
    )
    .toBe('#f1f5ec');
});

test('navigation modifiers open isolated destinations while plain clicks keep the current tab', async ({
  page,
}) => {
  await desktop(page);
  const target = page
    .locator('button[data-kerai-target]')
    .filter({ hasText: demoState.features[0].title })
    .first();
  await expect(target).toBeVisible();
  const view = await page.evaluate(
    () => JSON.parse(localStorage.getItem('desktop-view') ?? '{}').view,
  );
  await target.click({ modifiers: ['ControlOrMeta'] });
  await target.click({ button: 'middle' });
  await target.click({ modifiers: ['Shift'] });
  const opens = await page.evaluate(() =>
    (Reflect.get(window, 'desktopMessages') as any[]).filter((m) => m.type === 'tab-open'),
  );
  expect(opens).toHaveLength(3);
  expect(opens[0]).toMatchObject({
    target: { view: 'sessions', featureId: demoState.features[0].id },
    options: { background: true, newWindow: false },
  });
  expect(opens[1].options.background).toBe(true);
  expect(opens[2].options).toMatchObject({ background: false, newWindow: true });
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('desktop-view') ?? '{}').view),
  ).toBe(view);
  await target.click();
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('desktop-view') ?? '{}').featureId),
    )
    .toBe(demoState.features[0].id);
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'tabMetadata')?.title))
    .toBe(demoState.features[0].title);
});

test('Fil expose le véritable Atelier, les outils et le retour à l’interface classique', async ({
  page,
}) => {
  await desktop(page);
  await expect(page.locator('html')).toHaveAttribute('data-interface', 'fil');
  await page.getByRole('button', { name: 'Atelier', exact: true }).click();
  const tabs = page.getByRole('navigation', { name: 'Atelier' });
  await expect(tabs.getByRole('button')).toHaveText([
    'Équipes',
    'Agents',
    'Skills',
    'Kits',
    'Canvas',
    'Mémoire',
  ]);
  await expect(page.getByRole('heading', { name: 'Mes équipes', exact: true })).toBeVisible();
  await tabs.getByRole('button', { name: 'Agents' }).click();
  await expect(tabs.getByRole('button', { name: 'Agents' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Rechercher' });
  await dialog.getByRole('searchbox').fill('Pipelines');
  await dialog.getByRole('button', { name: 'Pipelines' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'DevOps' }).getByRole('button', { name: 'Pipelines' }),
  ).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('button', { name: 'Classique', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Travail, navigation' })).toBeVisible();
  await page.getByRole('button', { name: 'Fil', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Atelier', exact: true })).toBeVisible();
});

test('Fil ouvre les interventions et épingle le parcours sans lancer d’agent', async ({ page }) => {
  await desktop(page);
  const recent = page
    .locator('.fil-library button')
    .filter({ hasText: demoState.features[0].title });
  await recent.click();
  const team = page.getByRole('button', { name: 'Équipe de la session' });
  await team.click();
  const steps = page.getByRole('navigation', { name: 'Parcours de l’équipe' });
  await expect(steps.getByRole('button')).toHaveCount(demoState.features[0].steps.length);
  await page.getByRole('button', { name: 'Épingler le parcours' }).click();
  await steps.getByRole('button').first().click();
  await expect(page.locator('.workbench-heading h2')).toHaveText(
    demoState.features[0].steps[0].name,
  );
  await page.keyboard.press('Escape');
  await expect(steps).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Parcours épinglé' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 780 });
  await team.click();
  await expect(page.getByRole('dialog', { name: 'Équipe' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(team).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  expect(
    await page.evaluate(() =>
      Reflect.get(window, 'desktopMessages').some((m: { type: string }) =>
        ['runStep', 'saveFeatureTeam', 'startAutopilot'].includes(m.type),
      ),
    ),
  ).toBe(false);
});

test('Fil démarre un chat avec un agent et des accès explicites', async ({ page }) => {
  await desktop(page, true, true);
  await page.getByRole('button', { name: 'Nouveau chat', exact: true }).click();
  const chat = page.getByRole('dialog', { name: 'Nouveau chat' });
  await chat.getByLabel('Agent principal').selectOption('builder');
  const input = chat.getByLabel('Message du nouveau chat');
  await input.fill('Ticket 123, corrige le filtre puis @Ada vérifie le clavier');
  await expect(chat.getByLabel('Déléguer à un agent')).toHaveValue('tester');
  await chat.getByRole('button', { name: 'Retirer le renfort' }).click();
  await expect(chat.getByLabel('Déléguer à un agent')).toHaveValue('');
  await chat.getByLabel('Déléguer à un agent').selectOption('tester');
  await chat.locator('.chat-tools summary').click();
  await chat.getByLabel('Azure DevOps').check();
  await chat.getByLabel('Cadrage produit').check();
  await chat.getByLabel('Rechercher une skill').press('Enter');
  await expect(chat.getByRole('button', { name: 'Envoyer puis Ada' })).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await chat.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
  await chat.locator('.chat-tools summary').click();
  await input.press('Enter');
  const messages = await page.evaluate(() =>
    (Reflect.get(window, 'desktopMessages') as any[]).filter((m) => m.type === 'createFeature'),
  );
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    agentId: 'builder',
    permissionMode: 'manual',
    workChat: { skillIds: ['product'], mcpServerIds: ['ado'] },
    start: { pair: false, progression: 'guided', delegateId: 'tester' },
  });
  await page.evaluate(
    (id) =>
      Reflect.get(
        window,
        'desktopEmit',
      )({ type: 'featureCreateResult', requestId: id, error: 'Projet indisponible' }),
    messages[0].requestId,
  );
  await expect(chat.getByRole('alert')).toHaveText('Projet indisponible');
  await expect(input).toHaveValue(/Ticket 123/);
});
