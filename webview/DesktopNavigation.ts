import { useEffect } from 'react';
import { parseDesktopTarget, type DesktopTarget } from '../src/shared/desktopTabs';

export const tabTarget = (target: DesktopTarget) => ({
  'data-kerai-target': JSON.stringify(target),
});
let installed = false;
export function installTabNavigation() {
  if (installed || !window.keraiDesktop?.openTab) return;
  installed = true;
  const open = (event: MouseEvent) => {
    const modified = event.ctrlKey || event.metaKey;
    if (!(event.button === 1 || (event.button === 0 && (modified || event.shiftKey)))) return;
    const element =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-kerai-target]')
        : null;
    if (
      !element ||
      element.hasAttribute('disabled') ||
      element.getAttribute('aria-disabled') === 'true'
    )
      return;
    let target: DesktopTarget | undefined;
    try {
      target = parseDesktopTarget(JSON.parse(element.dataset.keraiTarget!));
    } catch {
      return;
    }
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void window.keraiDesktop!.openTab!(target, {
      background: (modified || event.button === 1) && !event.shiftKey,
      newWindow: event.shiftKey && !modified && event.button === 0,
    }).catch((error) =>
      window.dispatchEvent(
        new CustomEvent('kerai-tab-error', {
          detail: String(error instanceof Error ? error.message : error),
        }),
      ),
    );
  };
  document.addEventListener('click', open, true);
  document.addEventListener('auxclick', open, true);
  document.addEventListener(
    'mousedown',
    (event) => {
      if (
        event.button === 1 &&
        event.target instanceof Element &&
        event.target.closest('[data-kerai-target]')
      )
        event.preventDefault();
    },
    true,
  );
}

export function useDesktopTabMetadata(title: string, dirty: boolean) {
  useEffect(() => {
    const bridge = window.keraiDesktop;
    if (!bridge?.tabMetadata) return;
    const editedDialogs = new Set<HTMLElement>();
    let last = '';
    let scheduled = 0;
    const notify = () => {
      cancelAnimationFrame(scheduled);
      scheduled = requestAnimationFrame(() => {
        for (const element of editedDialogs)
          if (!element.isConnected) editedDialogs.delete(element);
        const probe = document.createElement('span');
        probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none';
        document.body.append(probe);
        const palette: Record<string, string> = {};
        for (const key of ['bg', 'side', 'panel', 'fg', 'muted', 'border', 'accent']) {
          probe.style.color = key === 'accent' ? 'var(--focus, var(--coral))' : `var(--${key})`;
          palette[key] = getComputedStyle(probe).color;
        }
        probe.remove();
        const value = { title, dirty: dirty || editedDialogs.size > 0, palette };
        const json = JSON.stringify(value);
        if (json !== last) {
          last = json;
          bridge.tabMetadata!(value);
        }
      });
    };
    const input = (event: Event) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        (target instanceof HTMLInputElement && target.type === 'search')
      )
        return;
      const dialog = target.closest<HTMLElement>('[role="dialog"]');
      if (dialog) {
        editedDialogs.add(dialog);
        notify();
      }
    };
    const theme = new MutationObserver(notify);
    theme.observe(document.documentElement, { attributes: true });
    theme.observe(document.body, { attributes: true });
    const removal = new MutationObserver(() => {
      if ([...editedDialogs].some((e) => !e.isConnected)) notify();
    });
    removal.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('input', input, true);
    notify();
    return () => {
      cancelAnimationFrame(scheduled);
      theme.disconnect();
      removal.disconnect();
      document.removeEventListener('input', input, true);
    };
  }, [title, dirty]);
}
