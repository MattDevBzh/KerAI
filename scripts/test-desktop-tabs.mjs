import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { nativeTabStrip } from './desktop-native-test.mjs';

export async function exerciseTabs(application, original, screenshot) {
  const pages = () =>
    application.windows().filter((p) => !p.isClosed() && p.url() === 'kerai://app/');
  const shell = await nativeTabStrip(application);
  const snapshot = () => shell.evaluate(() => window.keraiTabs.load());
  const command = (value) => shell.evaluate((value) => window.keraiTabs.command(value), value);
  const originalId = (await snapshot()).activeId;
  const originView = await original.evaluate(() => window.keraiDesktop.getState().view);
  const old = new Set(pages());
  await original.evaluate(() =>
    window.keraiDesktop.openTab({ view: 'discussion' }, { background: true }),
  );
  await expect.poll(() => pages().length).toBe(2);
  const discussion = pages().find((p) => !old.has(p));
  await expect.poll(async () => (await snapshot()).tabs.length).toBe(2);
  assert.equal((await snapshot()).activeId, originalId, 'Background open preserves focus');
  assert.equal(await original.evaluate(() => window.keraiDesktop.getState().view), originView);
  const secondId = (await snapshot()).tabs.find((t) => t.id !== originalId).id;
  await command({ action: 'activate', id: secondId });
  await expect(discussion.locator('.discussion-input-box textarea')).toBeVisible();
  await discussion
    .locator('.discussion-input-box textarea')
    .fill('Brouillon conservé pendant les déplacements');
  await expect
    .poll(() =>
      discussion.evaluate(() =>
        Object.values(window.keraiDesktop.getState().discussionDrafts ?? {}).join(''),
      ),
    )
    .toContain('Brouillon conservé');
  await discussion.evaluate(() => {
    window.tabIdentity = 'same-native-renderer';
  });
  await command({ action: 'pin', id: secondId });
  assert.equal((await snapshot()).tabs[0].id, secondId);
  assert.equal((await snapshot()).tabs[0].pinned, true);
  await expect
    .poll(() => shell.evaluate(() => document.querySelector('[aria-selected="true"]')?.dataset.id))
    .toBe(secondId);
  await shell.click('#detach');
  assert.equal(await discussion.evaluate(() => window.tabIdentity), 'same-native-renderer');
  await expect(discussion.locator('.discussion-input-box textarea')).toHaveValue(
    'Brouillon conservé pendant les déplacements',
  );
  const detached = await nativeTabStrip(application, shell.id);
  await discussion.evaluate(() => {
    document.title = 'Native shortcut fixture';
  });
  await application.evaluate(({ webContents, BrowserWindow }) => {
    const contents = webContents
      .getAllWebContents()
      .find((c) => c.getTitle() === 'Native shortcut fixture');
    const parent = BrowserWindow.getAllWindows().find((w) =>
      w.contentView.children.some((v) => v.webContents === contents),
    );
    parent.focus();
    contents.focus();
    const modifiers = [process.platform === 'darwin' ? 'meta' : 'control'];
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'T', modifiers });
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'T', modifiers });
  });
  await expect
    .poll(async () => (await detached.evaluate(() => window.keraiTabs.load())).tabs.length)
    .toBe(2);
  assert.equal(
    (await snapshot()).tabs.length,
    1,
    'Detached keyboard shortcuts act in the current window',
  );
  await expect
    .poll(async () => (await detached.evaluate(() => window.keraiTabs.load())).activeId)
    .not.toBe(secondId);
  const extraId = (await detached.evaluate(() => window.keraiTabs.load())).activeId;
  await detached.evaluate((id) => window.keraiTabs.command({ action: 'close', id }), extraId);
  await expect
    .poll(async () => (await detached.evaluate(() => window.keraiTabs.load())).tabs.length)
    .toBe(1);
  const windowId = (await snapshot()).windowId;
  await detached
    .evaluate(({ id, windowId }) => window.keraiTabs.command({ action: 'move', id, windowId }), {
      id: secondId,
      windowId,
    })
    .catch(async (error) => {
      // Moving the last tab can dispose the renderer before the native close event.
      // The poll below still requires the source window to close.
      if (!String(error).includes('Render frame was disposed') && !(await detached.isClosed()))
        throw error;
    });
  await expect.poll(() => detached.isClosed()).toBe(true);
  assert.equal(await discussion.evaluate(() => window.tabIdentity), 'same-native-renderer');
  await command({ action: 'duplicate', id: secondId });
  await expect.poll(() => pages().length).toBe(3);
  const duplicateId = (await snapshot()).activeId;
  assert.notEqual(duplicateId, secondId);
  await command({ action: 'close', id: duplicateId });
  await expect.poll(() => pages().length).toBe(2);
  await command({ action: 'reopen' });
  await expect.poll(() => pages().length).toBe(3);
  const reopenedId = (await snapshot()).activeId;
  await command({ action: 'close', id: reopenedId });

  // A real unsaved session form must block native tab close, including keyboard close.
  await command({ action: 'activate', id: originalId });
  await original.getByRole('button', { name: 'Nouvelle session', exact: true }).first().click();
  const form = original.getByRole('dialog');
  await expect(form).toBeVisible();
  const text = form.getByRole('textbox').first();
  await text.fill('Ne pas perdre cette saisie');
  await expect
    .poll(async () => (await snapshot()).tabs.find((t) => t.id === originalId).dirty)
    .toBe(true);
  await application.evaluate(({ dialog }) => {
    globalThis.tabClosePrompts = 0;
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      if (options.message === 'Des modifications ne sont pas enregistrées.')
        globalThis.tabClosePrompts++;
      return { response: options.cancelId ?? 0 };
    };
  });
  await command({ action: 'close', id: originalId });
  assert.equal(await application.evaluate(() => globalThis.tabClosePrompts), 1);
  assert.equal(pages().length, 2);
  await original.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect
    .poll(async () => (await snapshot()).tabs.find((t) => t.id === originalId).dirty)
    .toBe(false);

  await command({ action: 'activate', id: secondId });
  await expect
    .poll(() => shell.evaluate(() => document.querySelector('[aria-selected="true"]')?.dataset.id))
    .toBe(secondId);
  await screenshot(shell, 'native-tabs');
  await screenshot(discussion, 'tab-discussion');
  // Check child WebContents too, not only the parent BrowserWindow.
  const preferences = await application.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .filter((w) => w.getURL() === 'kerai://app/')
      .map((w) => {
        const p = w.getLastWebPreferences();
        return [p.sandbox, p.contextIsolation, p.nodeIntegration, p.webSecurity];
      }),
  );
  assert.equal(preferences.length, 2);
  for (const p of preferences) assert.deepEqual(p, [true, true, false, true]);
  return { activeId: secondId, count: 2 };
}

export async function checkRestoredTabs(application, expected) {
  // The tabs are separate renderer processes. Use the same startup budget as windowAt.
  await expect
    .poll(
      () => application.windows().filter((p) => !p.isClosed() && p.url() === 'kerai://app/').length,
      { timeout: 35_000, message: 'Restore all cockpit windows after restart' },
    )
    .toBe(expected.count);
  const shell = await nativeTabStrip(application);
  await expect
    .poll(async () => (await shell.evaluate(() => window.keraiTabs.load())).tabs.length)
    .toBe(expected.count);
  const saved = await shell.evaluate(() => window.keraiTabs.load());
  assert.equal(saved.activeId, expected.activeId);
  await expect
    .poll(() => shell.evaluate(() => document.querySelector('[aria-selected="true"]')?.dataset.id))
    .toBe(expected.activeId);
  assert.equal(saved.tabs[0].pinned, true);
  const discussion = application.windows().filter((p) => p.url() === 'kerai://app/');
  await expect
    .poll(async () => {
      const values = await Promise.all(
        discussion.map((p) => p.evaluate(() => window.keraiDesktop.getState())),
      );
      return values.some(
        (value) =>
          value.view === 'discussion' &&
          Object.values(value.discussionDrafts ?? {}).some((text) =>
            text.includes('Brouillon conservé'),
          ),
      );
    })
    .toBe(true);
}
