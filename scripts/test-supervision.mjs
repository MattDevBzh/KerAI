import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
export async function testSupervision(page, state, screenshot) {
  const button = (name) => page.getByRole('button', { name, exact: true }).first();
  await button('Supervision').click();
  const panel = page.locator('.sv-root');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.sv-desk')).toHaveCount(5);
  await expect(panel.locator('.sv-card').first()).toBeVisible();
  await screenshot(page, 'supervision');
  await panel.locator('.sv-card').first().click();
  await expect(page.locator('.hq-cinema')).toBeVisible();
  await page.locator('.notebook-pin').selectOption({ index: 1 });
  await screenshot(page, 'bureau');
  await button('Revenir au suivi automatique').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hq-cinema')).toHaveCount(0);
  const a = (await state(page)).supervisor;
  await panel.getByText('À suivre', { exact: true }).click();
  await expect(panel.locator('.sv-side')).toContainText('Aucun départ réservé');
  assert.equal((await state(page)).supervisor.revision, a.revision);
  await button('Tableau').click();
  await button('Préparer un lot').click();
  await page.getByLabel('Nom du lot').fill('Fiabilité');
  for (const text of ['Arrondis de TVA', 'Retour en stock']) {
    await page.getByLabel('Besoin', { exact: true }).fill(text);
    await panel.getByText('Ajouter', { exact: true }).click();
  }
  await panel.getByText(/Vérifier et prévisualiser/).click();
  await panel.getByText('Confirmer les sessions sans démarrer').click();
  await expect(panel.locator('.sv-card')).toHaveCount(2);
  await expect(panel.locator('.sv-lots [aria-pressed=true]')).toContainText('Fiabilité');
  const latest = await state(page);
  assert.equal(latest.supervisor.missions.filter((m) => m.phase === 'ready').length, 2);
  assert.equal(latest.features.filter((f) => f.autopilot?.status === 'running').length, 0);
  await screenshot(page, 'lot');
  const top = panel.locator('.sv-card strong').first();
  const firstTitle = await top.innerText();
  const firstDesk = panel.locator('.sv-desk').first();
  await expect(firstDesk).toHaveAccessibleName(new RegExp(firstTitle));
  await firstDesk.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cinema-session strong')).toHaveText(firstTitle);
  await page.keyboard.press('Escape');
  await expect(panel.locator('.sv-lots [aria-pressed=true]')).toContainText('Fiabilité');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 835, height: 740 });
  await expect(panel.locator('.sv-jump')).toBeVisible();
  await panel.locator('.sv-jump button').last().click();
  await expect(panel.locator('.sv-desk').last()).toBeInViewport();
  await expect(panel.locator('.sv-lots [aria-pressed=true]')).toBeInViewport();
  await screenshot(page, 'etroit');
  await button('Fermer la supervision').click();
  await button('Supervision').click();
  await expect(panel.locator('.sv-lots [aria-pressed=true]')).toContainText('Fiabilité');
  await expect(panel.locator('.sv-card')).toHaveCount(2);
  await page.setViewportSize({ width: 1390, height: 875 });
  await panel.getByRole('button', { name: 'Superviseur', exact: true }).click();
  await page.getByLabel('Parler au superviseur').fill('Retour en stock');
  await page.getByLabel('Parler au superviseur').press('Enter');
  await expect(panel.locator('.sv-result')).toHaveCount(1);
  await panel.locator('.sv-result').click();
  await expect(panel.locator('.sv-side')).toContainText('Autoriser le pilote local');
  await button('Fermer la supervision').click();
  await expect(panel).toHaveCount(0);
  // The desktop tabs host publishes its dirty state on the next animation frame.
  await page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}
