import { app, BrowserWindow, dialog, Menu, screen, WebContentsView } from 'electron';
import { randomUUID } from 'node:crypto';
import type { HostPanel } from '../platform/HostServices';
import {
  parseDesktopTarget,
  tabSeed,
  type TabMetadata,
  type TabsCommand,
  type TabsSnapshot,
  type UpdateSnapshot,
} from '../shared/desktopTabs';
import { channel, type ViewState } from './bridge';
import { DesktopPanel, type DesktopWindows, type WindowEntry } from './DesktopWindows';
import {
  savedTab,
  TabSession,
  tabLimit,
  validViewState,
  type SavedTab,
  type SavedTabWindow,
} from './TabSession';

const stripHeight = 44;
interface TabWindow {
  entry: WindowEntry;
  saved: SavedTabWindow;
  loaded?: Promise<void>;
  approved?: boolean;
}
export class DesktopTabs {
  private session?: TabSession;
  private shells = new Map<number, TabWindow>();
  private mount?: (panel: HostPanel) => Promise<void>;
  private legacy?: ViewState;
  private restored = false;
  private freezing = false;
  private approval?: Promise<boolean>;
  private update?: () => UpdateSnapshot;
  private globalAction?: (action: string) => Promise<unknown>;
  constructor(private readonly windows: DesktopWindows) {}
  configure(options: {
    session: TabSession;
    legacy?: ViewState;
    mount: (panel: HostPanel) => Promise<void>;
    update: () => UpdateSnapshot;
    action: (action: string) => Promise<unknown>;
  }) {
    this.session = options.session;
    this.legacy = options.legacy;
    this.mount = options.mount;
    this.update = options.update;
    this.globalAction = options.action;
  }
  private shell(saved: SavedTabWindow) {
    const b = saved.bounds;
    const intersects =
      b &&
      screen
        .getAllDisplays()
        .some(
          ({ workArea: a }) =>
            b.x + 80 < a.x + a.width &&
            b.x + b.width - 80 > a.x &&
            b.y + 40 < a.y + a.height &&
            b.y + b.height - 40 > a.y,
        );
    const entry = this.windows.create(
      'tabs',
      b ? { width: b.width, height: b.height, ...(intersects ? { x: b.x, y: b.y } : {}) } : {},
    );
    const shell: TabWindow = { entry, saved };
    this.shells.set(entry.window.id, shell);
    this.shortcuts(entry.contents);
    const layout = () => {
      if (entry.window.isDestroyed()) return;
      const [width, height] = entry.window.getContentSize();
      for (const tab of this.entries(shell)) {
        tab.view!.setBounds({
          x: 0,
          y: stripHeight,
          width,
          height: Math.max(0, height - stripHeight),
        });
        tab.view!.setVisible(tab.tab!.id === saved.activeId);
        tab.panel?.publishVisibility();
      }
      if (!entry.window.isMaximized() && !entry.window.isFullScreen())
        saved.bounds = entry.window.getBounds();
      this.session!.changed();
    };
    entry.window.on('resize', layout);
    entry.window.on('move', layout);
    entry.window.on('show', layout);
    entry.window.on('hide', layout);
    entry.window.on('minimize', layout);
    entry.window.on('restore', layout);
    entry.window.on('focus', layout);
    entry.window.on('close', (event) => {
      if (this.freezing || shell.approved) return;
      event.preventDefault();
      if (process.platform !== 'darwin' && BrowserWindow.getAllWindows().length === 1) {
        app.quit();
        return;
      }
      void this.confirmClose(this.entries(shell))
        .then((ok) => {
          if (ok && !entry.window.isDestroyed()) {
            shell.approved = true;
            entry.window.close();
          }
        })
        .catch(this.windows.report);
    });
    entry.window.once('closed', () => {
      for (const tab of this.entries(shell)) this.destroy(tab, false);
      this.shells.delete(entry.window.id);
      if (!this.freezing) {
        this.session!.windows = this.session!.windows.filter((w) => w !== saved);
        this.session!.changed();
      }
      this.publish();
    });
    return shell;
  }
  private entries(shell: TabWindow) {
    return [...this.windows.entries.values()].filter(
      (e) => e.tab && e.window === shell.entry.window,
    );
  }
  private createView(shell: TabWindow, saved: SavedTab) {
    const view = new WebContentsView({ webPreferences: this.windows.webPreferences() });
    const entry: WindowEntry = {
      kind: 'cockpit',
      window: shell.entry.window,
      contents: view.webContents,
      view,
      tab: saved,
    };
    entry.panel = new DesktopPanel(entry, this.windows);
    this.windows.register(entry);
    shell.entry.window.contentView.addChildView(view);
    const [width, height] = shell.entry.window.getContentSize();
    view.setBounds({ x: 0, y: stripHeight, width, height: Math.max(0, height - stripHeight) });
    view.setVisible(saved.id === shell.saved.activeId);
    this.shortcuts(view.webContents);
    return entry;
  }
  private shortcuts(contents: Electron.WebContents) {
    contents.on('before-input-event', (event, input) => {
      const entry = this.windows.entries.get(contents.id);
      const shell = entry && this.shells.get(entry.window.id);
      if (!shell) return;
      if (input.type !== 'keyDown') return;
      const control = process.platform === 'darwin' ? input.meta : input.control;
      const key = input.key.toLowerCase();
      if ((!control && !(input.control && key === 'tab')) || input.alt) return;
      let action: (() => unknown) | undefined;
      if (key === 't')
        action = () =>
          input.shift ? this.reopen(shell) : this.open(this.byId(shell.saved.activeId), {});
      else if (key === 'w' && !input.shift) action = () => this.close(shell.saved.activeId);
      else if (key === 'tab' || key === 'pagedown' || key === 'pageup')
        action = () => this.cycle(shell, input.shift || key === 'pageup' ? -1 : 1);
      else if (/^[1-9]$/.test(key))
        action = () =>
          this.activate(
            shell.saved.tabs[key === '9' ? shell.saved.tabs.length - 1 : Number(key) - 1]?.id,
          );
      if (action) {
        event.preventDefault();
        void Promise.resolve(action()).catch(this.windows.report);
      }
    });
  }
  initialPanel() {
    if (!this.session) throw Error('Les onglets ne sont pas initialisés.');
    if (this.foreground()) return this.foreground()!.panel!;
    let saved = this.session.windows[0];
    if (!saved) {
      const tab = savedTab(this.legacy ?? { view: 'sessions', navigationVersion: 3 });
      saved = { id: randomUUID(), activeId: tab.id, tabs: [tab] };
      this.session.windows.push(saved);
    }
    const shell = this.shell(saved);
    const first = saved.tabs.find((t) => t.id === saved.activeId) ?? saved.tabs[0];
    return this.createView(shell, first).panel!;
  }
  async restore() {
    if (this.restored || !this.session || !this.mount) return;
    this.restored = true;
    for (const saved of [...this.session.windows]) {
      const shell = [...this.shells.values()].find((s) => s.saved === saved) ?? this.shell(saved);
      for (const tab of [...saved.tabs]) {
        if ([...this.windows.entries.values()].some((e) => e.tab?.id === tab.id)) continue;
        await this.mount(this.createView(shell, tab).panel!);
      }
      this.activate(saved.activeId, false);
    }
    this.publish();
  }
  async showShell(entry: WindowEntry) {
    const shell = this.shells.get(entry.window.id);
    if (!shell) return;
    shell.loaded ??= this.windows.load(shell.entry);
    await shell.loaded;
    this.publish();
  }
  foreground() {
    const focused = BrowserWindow.getFocusedWindow();
    const shell = (focused && this.shells.get(focused.id)) || [...this.shells.values()][0];
    return shell ? this.entries(shell).find((e) => e.tab!.id === shell.saved.activeId) : undefined;
  }
  isTabbed(window: BrowserWindow) {
    return this.shells.has(window.id);
  }
  private byId(id?: string) {
    return [...this.windows.entries.values()].find((e) => e.tab?.id === id);
  }
  activate(id?: string, focus = true) {
    const entry = this.byId(id);
    if (!entry) return;
    const shell = this.shells.get(entry.window.id)!;
    shell.saved.activeId = entry.tab!.id;
    for (const e of this.entries(shell)) {
      e.view!.setVisible(e === entry);
      e.panel?.publishVisibility();
    }
    if (focus) {
      this.windows.reveal(entry.window);
      entry.contents.focus();
    }
    this.session!.changed();
    this.publish();
  }
  cycle(shell: TabWindow, direction: number) {
    const tabs = shell.saved.tabs;
    const i = tabs.findIndex((t) => t.id === shell.saved.activeId);
    this.activate(tabs[(i + direction + tabs.length) % tabs.length]?.id);
  }
  async open(
    origin: WindowEntry | undefined,
    options: {
      target?: unknown;
      background?: boolean;
      newWindow?: boolean;
      duplicate?: SavedTab;
    } = {},
  ) {
    if (this.freezing || !this.mount || !this.session) return;
    if (this.session.windows.flatMap((w) => w.tabs).length >= tabLimit)
      throw Error(`Ferme un onglet avant d’en ouvrir un autre (maximum ${tabLimit}).`);
    const target = options.target === undefined ? undefined : parseDesktopTarget(options.target);
    if (options.target !== undefined && !target) throw Error('Destination d’onglet invalide.');
    const source = origin?.tab
      ? origin
      : origin
        ? this.byId(this.shells.get(origin.window.id)?.saved.activeId)
        : this.foreground();
    const saved = options.duplicate
      ? { ...structuredClone(options.duplicate), id: randomUUID(), revision: 0, pinned: false }
      : savedTab(tabSeed(source?.tab?.state, target));
    let shell = !options.newWindow && source ? this.shells.get(source.window.id) : undefined;
    if (!shell) {
      if (this.session.windows.length >= 8) throw Error('Huit fenêtres KerAI sont déjà ouvertes.');
      const window = { id: randomUUID(), activeId: saved.id, tabs: [] as SavedTab[] };
      this.session.windows.push(window);
      shell = this.shell(window);
    }
    const index =
      source && source.window === shell.entry.window
        ? shell.saved.tabs.findIndex((t) => t.id === source.tab?.id) + 1
        : shell.saved.tabs.length;
    shell.saved.tabs.splice(
      Math.max(index, shell.saved.tabs.filter((t) => t.pinned).length),
      0,
      saved,
    );
    const entry = this.createView(shell, saved);
    try {
      await this.mount(entry.panel!);
    } catch (error) {
      this.destroy(entry);
      if (!shell.saved.tabs.length) {
        shell.approved = true;
        shell.entry.window.close();
      }
      throw error;
    }
    if (!options.background || shell.saved.tabs.length === 1) this.activate(saved.id);
    this.session.changed();
    this.publish();
  }
  private confirmClose(entries: WindowEntry[]) {
    const dirty = entries.filter((e) => e.dirty);
    if (!dirty.length || this.freezing) return Promise.resolve(true);
    if (this.approval) return Promise.resolve(false);
    this.approval = dialog
      .showMessageBox(dirty[0].window, {
        type: 'question',
        buttons: ['Rester', 'Fermer sans enregistrer'],
        defaultId: 0,
        cancelId: 0,
        message: 'Des modifications ne sont pas enregistrées.',
        detail: dirty.map((e) => e.tab?.title).join('\n'),
      })
      .then((result) => result.response === 1)
      .finally(() => {
        this.approval = undefined;
      });
    return this.approval;
  }
  confirmAllClose() {
    return this.confirmClose([...this.windows.entries.values()].filter((e) => e.tab));
  }
  async close(id: string) {
    const entry = this.byId(id);
    if (!entry) return;
    const shell = this.shells.get(entry.window.id)!;
    if (shell.saved.tabs.length === 1) {
      entry.window.close();
      return;
    }
    if (!(await this.confirmClose([entry]))) return;
    this.destroy(entry);
  }
  destroy(entry: WindowEntry, editModel = true) {
    if (!entry.tab || !this.windows.entries.has(entry.contents.id)) return;
    const shell = this.shells.get(entry.window.id);
    if (!this.freezing && editModel && shell) {
      const index = shell.saved.tabs.findIndex((t) => t.id === entry.tab!.id);
      if (index >= 0) shell.saved.tabs.splice(index, 1);
      this.session!.closed.unshift(structuredClone(entry.tab));
      this.session!.closed.splice(12);
      if (shell.saved.activeId === entry.tab.id)
        shell.saved.activeId =
          shell.saved.tabs[Math.min(index, shell.saved.tabs.length - 1)]?.id ?? '';
      this.session!.changed();
    }
    this.windows.entries.delete(entry.contents.id);
    if (!entry.window.isDestroyed() && entry.view)
      entry.window.contentView.removeChildView(entry.view);
    if (!entry.contents.isDestroyed()) entry.contents.close();
    entry.panel?.closed();
    if (shell && !entry.window.isDestroyed() && !this.freezing)
      this.activate(shell.saved.activeId, false);
    this.publish();
  }
  crashed(entry: WindowEntry) {
    if (this.freezing || !entry.tab) return;
    entry.tab.title = 'Onglet interrompu';
    entry.dirty = false;
    this.publish();
    void dialog
      .showMessageBox(entry.window, {
        type: 'warning',
        message: 'Cet onglet a été interrompu.',
        detail:
          'Les sessions continuent. Recharge l’onglet pour retrouver sa dernière vue enregistrée.',
        buttons: ['Recharger', 'Fermer'],
      })
      .then(({ response }) => {
        if (entry.contents.isDestroyed()) return;
        if (response === 0) entry.contents.reload();
        else void this.close(entry.tab!.id);
      })
      .catch(this.windows.report);
  }
  async detach(id: string) {
    const entry = this.byId(id);
    if (!entry || !this.session) return;
    if (this.shells.size >= 8) throw Error('Huit fenêtres KerAI sont déjà ouvertes.');
    const saved = { id: randomUUID(), activeId: id, tabs: [] as SavedTab[] };
    this.session.windows.push(saved);
    const target = this.shell(saved);
    this.move(id, target.entry.window.id);
    await this.showShell(entry);
    this.activate(id);
  }
  move(id: string, windowId: number, beforeId?: string) {
    const entry = this.byId(id),
      target = this.shells.get(windowId);
    if (!entry || !target || this.freezing || id === beforeId) return;
    const source = this.shells.get(entry.window.id)!;
    if (beforeId && !target.saved.tabs.some((t) => t.id === beforeId)) return;
    source.saved.tabs = source.saved.tabs.filter((t) => t.id !== id);
    let index = beforeId
      ? target.saved.tabs.findIndex((t) => t.id === beforeId)
      : target.saved.tabs.length;
    const pinned = target.saved.tabs.filter((t) => t.pinned).length;
    index = entry.tab!.pinned ? Math.min(index, pinned) : Math.max(index, pinned);
    target.saved.tabs.splice(index, 0, entry.tab!);
    if (source !== target) {
      source.entry.window.contentView.removeChildView(entry.view!);
      target.entry.window.contentView.addChildView(entry.view!);
      entry.window = target.entry.window;
      const [width, height] = entry.window.getContentSize();
      entry.view!.setBounds({ x: 0, y: stripHeight, width, height: height - stripHeight });
      if (source.saved.activeId === id) source.saved.activeId = source.saved.tabs[0]?.id ?? '';
      if (!source.saved.tabs.length) {
        source.approved = true;
        source.entry.window.close();
      } else this.activate(source.saved.activeId, false);
    }
    this.activate(id);
    this.session!.changed();
    this.publish();
  }
  async reopen(shell?: TabWindow) {
    const last = this.session?.closed.shift();
    if (!last) return;
    try {
      await this.open(
        shell
          ? this.entries(shell).find((e) => e.tab?.id === shell.saved.activeId)
          : this.foreground(),
        { duplicate: last },
      );
    } catch (error) {
      this.session!.closed.unshift(last);
      throw error;
    }
  }
  persist(entry: WindowEntry, input: unknown) {
    if (!entry.tab || this.freezing || !input || typeof input !== 'object') return;
    const { revision, state } = input as { revision?: unknown; state?: unknown };
    const copy = validViewState(state);
    if (!copy || !Number.isSafeInteger(revision) || (revision as number) <= entry.tab.revision)
      return;
    entry.tab.revision = revision as number;
    entry.tab.state = copy;
    this.session!.changed();
  }
  metadata(entry: WindowEntry, input: unknown) {
    if (!entry.tab || !input || typeof input !== 'object') return;
    const value = input as TabMetadata;
    if (typeof value.title !== 'string' || value.title.length > 200) return;
    entry.tab.title = value.title.replace(/[\u0000-\u001f]/g, '').slice(0, 120) || 'KerAI';
    entry.dirty = value.dirty === true;
    if (value.palette && typeof value.palette === 'object') {
      const palette: NonNullable<TabMetadata['palette']> = {};
      for (const key of ['bg', 'side', 'panel', 'fg', 'muted', 'border', 'accent'] as const) {
        const color = value.palette[key];
        if (typeof color === 'string' && /^(#[\da-f]{3,8}|rgba?\([\d.,%\s]+\))$/i.test(color))
          palette[key] = color;
      }
      entry.palette = palette;
    }
    this.session!.changed();
    this.publish();
  }
  snapshot(windowId: number): TabsSnapshot {
    const shell = this.shells.get(windowId);
    if (!shell) throw Error('Fenêtre d’onglets inconnue.');
    return {
      tabs: shell.saved.tabs.map((t) => ({
        id: t.id,
        title: t.title,
        pinned: t.pinned,
        dirty: Boolean(this.byId(t.id)?.dirty),
      })),
      activeId: shell.saved.activeId,
      windowId,
      windows: [...this.shells.values()].map((s) => ({
        id: s.entry.window.id,
        title: s.saved.tabs.find((t) => t.id === s.saved.activeId)?.title ?? 'KerAI',
      })),
      canReopen: Boolean(this.session?.closed.length),
      palette: this.byId(shell.saved.activeId)?.palette,
      update: this.update?.(),
    };
  }
  publish() {
    for (const [id, shell] of this.shells) {
      if (!shell.entry.contents.isDestroyed() && shell.entry.contents.getURL()) {
        shell.entry.contents.send(channel.tabsState, this.snapshot(id));
        const title = shell.saved.tabs.find((t) => t.id === shell.saved.activeId)?.title;
        shell.entry.window.setTitle(title ? `${title} · KerAI` : 'KerAI');
      }
    }
  }
  async command(owner: WindowEntry, raw: unknown) {
    if (this.freezing || !raw || typeof raw !== 'object' || Array.isArray(raw))
      throw Error('Action d’onglet invalide.');
    const command = raw as TabsCommand;
    const shell = this.shells.get(owner.window.id);
    if (!shell) throw Error('Fenêtre d’onglets inconnue.');
    if ('id' in command && (typeof command.id !== 'string' || !this.byId(command.id)))
      throw Error('Onglet inconnu.');
    if (owner.kind !== 'tabs' && command.action !== 'new')
      throw Error('Action réservée à la barre d’onglets.');
    switch (command.action) {
      case 'new':
        return this.open(owner, command);
      case 'activate':
        return this.activate(command.id);
      case 'close':
        return this.close(command.id);
      case 'duplicate':
        return this.open(this.byId(command.id), { duplicate: this.byId(command.id)!.tab });
      case 'detach':
        return this.detach(command.id);
      case 'pin': {
        const entry = this.byId(command.id)!;
        entry.tab!.pinned = !entry.tab!.pinned;
        this.move(
          command.id,
          entry.window.id,
          this.shells.get(entry.window.id)!.saved.tabs.find((t) => t.id !== command.id && !t.pinned)
            ?.id,
        );
        return;
      }
      case 'move':
        return this.move(command.id, command.windowId ?? owner.window.id, command.beforeId);
      case 'reopen':
        return this.reopen(shell);
      case 'closeOthers':
        for (const tab of [...shell.saved.tabs])
          if (tab.id !== shell.saved.activeId && !tab.pinned) await this.close(tab.id);
        return;
      case 'settings':
      case 'checkUpdates':
      case 'installUpdate':
        await this.globalAction?.(command.action);
        return;
      case 'menu': {
        const entry = this.byId(command.id)!;
        const action = (action: TabsCommand) => () => {
          void this.command(owner, action).catch(this.windows.report);
        };
        Menu.buildFromTemplate([
          { label: 'Dupliquer l’onglet', click: action({ action: 'duplicate', id: command.id }) },
          {
            label: entry.tab!.pinned ? 'Désépingler' : 'Épingler',
            click: action({ action: 'pin', id: command.id }),
          },
          {
            label: 'Détacher dans une fenêtre',
            click: action({ action: 'detach', id: command.id }),
          },
          ...[...this.shells.values()]
            .filter((s) => s.entry.window !== entry.window)
            .map((s) => ({
              label: `Déplacer vers ${this.snapshot(s.entry.window.id).tabs.find((t) => t.id === s.saved.activeId)?.title ?? 'KerAI'}`,
              click: action({ action: 'move', id: command.id, windowId: s.entry.window.id }),
            })),
          { type: 'separator' },
          {
            label: 'Rouvrir l’onglet fermé',
            enabled: Boolean(this.session?.closed.length),
            click: action({ action: 'reopen' }),
          },
          { label: 'Fermer l’onglet', click: action({ action: 'close', id: command.id }) },
        ]).popup({ window: owner.window });
        return;
      }
      default:
        throw Error('Action d’onglet inconnue.');
    }
  }
  async prepareShutdown() {
    if (this.freezing) return;
    this.freezing = true;
    try {
      await this.session?.freeze();
    } catch (error) {
      this.freezing = false;
      throw error;
    }
  }
}
