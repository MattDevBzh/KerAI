import type { DesktopTabsBridge } from './bridge';
import type { TabsCommand, TabsSnapshot } from '../shared/desktopTabs';
declare global {
  interface Window {
    keraiTabs: DesktopTabsBridge;
  }
}
const api = window.keraiTabs;
const list = document.getElementById('tabs')!;
const update = document.getElementById('update') as HTMLButtonElement;
const feedback = document.getElementById('feedback')!;
let state: TabsSnapshot;
let dragging: string | undefined;
let dropped = false;
let feedbackTimer: ReturnType<typeof setTimeout>;
const perform = async (command: TabsCommand) => {
  try {
    await api.command(command);
  } catch (error) {
    feedback.textContent = String(error instanceof Error ? error.message : error).replace(
      /^Error invoking remote method '[^']+': Error: /,
      '',
    );
    feedback.hidden = false;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      feedback.hidden = true;
    }, 7000);
  }
};
function render(next: TabsSnapshot) {
  const previousActive = state?.activeId;
  state = next;
  if (state.palette)
    for (const [key, value] of Object.entries(state.palette))
      document.documentElement.style.setProperty('--' + key, value);
  // Preserve focus and DOM nodes while progress or titles change.
  const existing = new Map(
    Array.from(list.children).map((element) => [
      (element as HTMLElement).dataset.id,
      element as HTMLElement,
    ]),
  );
  const activeElement = document.activeElement as HTMLElement | null;
  for (const [index, tab] of state.tabs.entries()) {
    let element = existing.get(tab.id);
    if (!element) {
      element = document.createElement('div');
      element.className = 'tab';
      element.role = 'tab';
      element.draggable = true;
      element.dataset.id = tab.id;
      const pin = document.createElement('span');
      pin.className = 'pin';
      pin.ariaHidden = 'true';
      const title = document.createElement('span');
      title.className = 'title';
      const dirty = document.createElement('span');
      dirty.className = 'dirty';
      dirty.textContent = '●';
      dirty.title = 'Modifications non enregistrées';
      const close = document.createElement('button');
      close.className = 'close';
      close.textContent = '×';
      close.addEventListener('click', (event) => {
        event.stopPropagation();
        void perform({ action: 'close', id: tab.id });
      });
      element.append(pin, title, dirty, close);
      element.addEventListener('click', () => {
        void perform({ action: 'activate', id: tab.id });
      });
      element.addEventListener('auxclick', (event) => {
        if (event.button === 1) {
          event.preventDefault();
          void perform({ action: 'close', id: tab.id });
        }
      });
      element.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        void perform({ action: 'menu', id: tab.id });
      });
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          void perform({ action: 'activate', id: tab.id });
        }
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          const index = state.tabs.findIndex((t) => t.id === tab.id);
          const target =
            state.tabs[
              (index + (event.key === 'ArrowRight' ? 1 : -1) + state.tabs.length) %
                state.tabs.length
            ];
          void perform({ action: 'activate', id: target.id });
          (list.querySelector(`[data-id="${target.id}"]`) as HTMLElement)?.focus();
        }
      });
      element.addEventListener('dragstart', (event) => {
        dragging = tab.id;
        dropped = false;
        element!.classList.add('dragging');
        event.dataTransfer!.effectAllowed = 'move';
        event.dataTransfer!.setData('application/x-kerai-tab', tab.id);
      });
      element.addEventListener('dragover', (event) => {
        if (event.dataTransfer?.types.includes('application/x-kerai-tab')) {
          event.preventDefault();
          element!.classList.add('drop-before');
        }
      });
      element.addEventListener('dragleave', () => element!.classList.remove('drop-before'));
      element.addEventListener('drop', (event) => {
        const id = event.dataTransfer?.getData('application/x-kerai-tab');
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        dropped = true;
        element!.classList.remove('drop-before');
        void perform({ action: 'move', id, beforeId: tab.id, windowId: state.windowId });
      });
      element.addEventListener('dragend', (event) => {
        element!.classList.remove('dragging');
        const outside =
          event.screenX < window.screenX ||
          event.screenX > window.screenX + window.outerWidth ||
          event.screenY < window.screenY ||
          event.screenY > window.screenY + window.outerHeight;
        if (!dropped && event.dataTransfer?.dropEffect === 'none' && outside && dragging)
          void perform({ action: 'detach', id: dragging });
        dragging = undefined;
      });
    }
    element.ariaSelected = String(tab.id === state.activeId);
    element.tabIndex = tab.id === state.activeId ? 0 : -1;
    element.dataset.pinned = String(tab.pinned);
    element.title = tab.title;
    element.querySelector('.title')!.textContent = tab.title;
    element.querySelector('.pin')!.textContent = tab.pinned ? '◆' : '';
    (element.querySelector('.dirty') as HTMLElement).hidden = !tab.dirty;
    element.querySelector('.close')!.setAttribute('aria-label', `Fermer ${tab.title}`);
    element.setAttribute('aria-label', tab.title + (tab.pinned ? ', épinglé' : ''));
    if (list.children[index] !== element) list.insertBefore(element, list.children[index] ?? null);
    existing.delete(tab.id);
  }
  for (const element of existing.values()) element.remove();
  if (previousActive !== state.activeId && !dragging)
    list
      .querySelector(`[data-id="${state.activeId}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (activeElement?.isConnected && document.activeElement !== activeElement)
    activeElement.focus({ preventScroll: true });
  (document.getElementById('reopen') as HTMLButtonElement).disabled = !state.canReopen;
  const info = state.update;
  update.hidden = !info || ['idle', 'disabled', 'current'].includes(info.phase);
  if (info) {
    update.dataset.phase = info.phase;
    update.title = info.message;
    update.textContent =
      info.phase === 'ready'
        ? `Installer ${info.version} et redémarrer`
        : info.phase === 'downloading'
          ? `Mise à jour · ${Math.round(info.percent ?? 0)} %`
          : info.phase === 'checking'
            ? 'Recherche de mise à jour…'
            : info.phase === 'manual'
              ? `Version ${info.version} disponible`
              : 'Mise à jour à vérifier';
  }
}
list.addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes('application/x-kerai-tab')) event.preventDefault();
});
list.addEventListener('drop', (event) => {
  const id = event.dataTransfer?.getData('application/x-kerai-tab');
  if (!id) return;
  event.preventDefault();
  dropped = true;
  void perform({ action: 'move', id, windowId: state.windowId });
});
document.getElementById('new')!.addEventListener('click', () => {
  void perform({ action: 'new' });
});
document.getElementById('detach')!.addEventListener('click', () => {
  void perform({ action: 'detach', id: state.activeId });
});
document.getElementById('reopen')!.addEventListener('click', () => {
  void perform({ action: 'reopen' });
});
document.getElementById('settings')!.addEventListener('click', () => {
  void perform({ action: 'settings' });
});
update.addEventListener('click', () => {
  void perform({
    action:
      state.update?.phase === 'ready' || state.update?.phase === 'manual'
        ? 'installUpdate'
        : 'checkUpdates',
  });
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') dragging = undefined;
});
api.subscribe(render);
void api.load().then(render);
