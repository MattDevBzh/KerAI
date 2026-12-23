import type { DesktopBridge } from '../src/desktop/bridge';

declare global {
  interface Window {
    keraiDesktop?: DesktopBridge;
  }
}

export const isDesktop = typeof window !== 'undefined' && Boolean(window.keraiDesktop);
export const hostName = isDesktop ? 'KerAI' : 'VS Code';
export const productName = isDesktop ? 'KerAI' : 'Feature Studio';
export const hostText = (extension: string, desktop: string) => (isDesktop ? desktop : extension);

/** Keep the existing theme tokens while sourcing the native palette from the OS. */
export function installDesktopAppearance(): void {
  if (!isDesktop) return;
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const contrast = window.matchMedia('(forced-colors: active)');
  const update = () => {
    document.documentElement.dataset.studioHost = 'desktop';
    for (const kind of ['light', 'dark', 'high-contrast', 'high-contrast-light'])
      document.body.classList.remove(`vscode-${kind}`);
    document.body.classList.add(
      `vscode-${contrast.matches ? (dark.matches ? 'high-contrast' : 'high-contrast-light') : dark.matches ? 'dark' : 'light'}`,
    );
  };
  update();
  dark.addEventListener('change', update);
  contrast.addEventListener('change', update);
}
