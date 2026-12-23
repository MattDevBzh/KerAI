import type { Page } from '@playwright/test';

/** Follow the visible navigation, including the compact-window menu. */
export async function navigate(page: Page, name: string) {
  await page.locator('.app-shell').waitFor({ state: 'visible' });
  if (name === 'Réglages') {
    const close = page.getByRole('button', { name: 'Fermer le menu', exact: true });
    if (await close.isVisible()) await close.click();
    await page.locator('.topbar').getByRole('button', { name, exact: true }).click();
    return;
  }
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  if (!(await nav.isVisible()))
    await page.getByRole('button', { name: 'Ouvrir le menu', exact: true }).click();
  const group = ['Explorer les logs', 'Sources de logs', 'Incidents', 'Analyses'].includes(name)
    ? 'Diagnostic'
    : ['Mes équipes', 'Agents', 'Skills', 'Kits', 'Canvas', 'Mémoire', 'Quêtes'].includes(name)
      ? 'Bibliothèque'
      : [
            'Vue d’ensemble',
            'Tickets',
            'Backlog',
            'PR',
            'Pipelines',
            'Production',
            'À ton attention',
            'Livraison',
          ].includes(name)
        ? 'DevOps'
        : ['Stats', 'Consommation', 'Validation'].includes(name)
          ? 'Décisions'
          : ['Poste de dev', 'Applications', 'Automatisations'].includes(name)
            ? 'Applications'
            : 'Travail';
  // Selecting a rail group is idempotent. Do not rely on a visibility snapshot taken
  // while a preceding navigation is still committing its new active group.
  await nav.getByRole('button', { name: `${group}, navigation`, exact: true }).click();
  await nav.getByRole('button', { name, exact: true }).click();
}

/** Open a secondary session section explicitly, preserving the default focused layout. */
export async function openSessionSection(page: Page, name: string) {
  const summary = page.locator('details.work-secondary > summary').filter({ hasText: name });
  await summary.waitFor({ state: 'visible' });
  if ((await summary.locator('..').getAttribute('open')) === null) await summary.click();
}
