import { expect, test, type Page } from '@playwright/test';
import { demoState } from '../webview/demo';

async function desktop(page: Page, trusted = true) {
  const state = structuredClone(demoState);
  state.workspace.trusted = trusted;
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
    .toBe('#f5f6f3');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveClass(/vscode-dark/);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      ),
    )
    .toBe('#181b1c');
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
