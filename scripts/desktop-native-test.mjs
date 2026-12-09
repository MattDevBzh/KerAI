import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { expect } from '@playwright/test';

// Packaged Windows can omit the parent window from Playwright's Page inventory
// while exposing its child WebContentsViews. Address the real strip by native
// window ID; all evaluations still run in its sandboxed renderer and use its IPC.
export async function nativeTabStrip(application, excludedId) {
  const find = () =>
    application.evaluate(
      ({ BrowserWindow }, excludedId) =>
        BrowserWindow.getAllWindows().find(
          (w) => w.id !== excludedId && w.webContents.getURL() === 'kerai://app/tabs',
        )?.id,
      excludedId,
    );
  await expect.poll(find, { timeout: 35_000 }).toBeTruthy();
  const id = await find();
  const evaluate = (fn, value) =>
    application.evaluate(
      ({ BrowserWindow }, { id, source }) => {
        const window = BrowserWindow.fromId(id);
        if (!window || window.isDestroyed()) throw Error('Native tab window closed');
        return window.webContents.executeJavaScript(source);
      },
      { id, source: `(${fn.toString()})(${JSON.stringify(value) ?? 'undefined'})` },
    );
  await expect.poll(() => evaluate(() => typeof window.keraiTabs?.load === 'function')).toBe(true);
  await expect
    .poll(() =>
      evaluate(() => {
        const tab = document.querySelector('[role="tab"]');
        const bounds = tab?.getBoundingClientRect();
        return Boolean(bounds?.width && bounds.height && tab.textContent.trim());
      }),
    )
    .toBe(true);
  assert.equal(
    await application.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).isVisible(), id),
    true,
  );
  return {
    id,
    evaluate,
    isClosed: () => application.evaluate(({ BrowserWindow }, id) => !BrowserWindow.fromId(id), id),
    async click(selector) {
      const point = await evaluate((selector) => {
        const button = document.querySelector(selector);
        if (!button || button.disabled || button.hidden) throw Error('Unavailable strip control');
        const r = button.getBoundingClientRect();
        if (!r.width || !r.height) throw Error('Invisible strip control');
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
      }, selector);
      await application.evaluate(
        ({ BrowserWindow }, { id, point }) => {
          const window = BrowserWindow.fromId(id);
          window.focus();
          window.webContents.focus();
          for (const type of ['mouseMove', 'mouseDown', 'mouseUp'])
            window.webContents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
        },
        { id, point },
      );
    },
    async screenshot({ path }) {
      const png = await application.evaluate(async ({ BrowserWindow }, id) => {
        const window = BrowserWindow.fromId(id);
        const [width] = window.getContentSize();
        return (await window.webContents.capturePage({ x: 0, y: 0, width, height: 44 }))
          .toPNG()
          .toString('base64');
      }, id);
      await writeFile(path, Buffer.from(png, 'base64'));
    },
  };
}
