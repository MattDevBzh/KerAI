import {
  BrowserWindow,
  shell,
  type BrowserWindowConstructorOptions,
  type WebContents,
  type WebContentsView,
} from 'electron';
import path from 'node:path';
import type { HostPanel, Surface } from '../platform/HostServices';
import type { HostMessage } from '../shared/types';
import { channel, type AuxiliaryView, type WindowKind } from './bridge';
import { externalUrl, ownsIpcSender, windowUrl, type IpcSender } from './security';
import { DesktopTabs } from './DesktopTabs';
import type { SavedTab } from './TabSession';

const sizes: Record<WindowKind, [number, number, number, number]> = {
  cockpit: [1400, 960, 820, 560],
  tabs: [1400, 960, 820, 560],
  dashboard: [1140, 780, 640, 480],
  settings: [820, 790, 560, 500],
  auxiliary: [980, 710, 440, 300],
};
const titles: Record<WindowKind, string> = {
  cockpit: 'KerAI',
  tabs: 'KerAI',
  dashboard: 'KerAI · Tour de contrôle',
  settings: 'KerAI · Réglages',
  auxiliary: 'KerAI',
};
export interface WindowEntry {
  kind: WindowKind;
  window: BrowserWindow;
  contents: WebContents;
  view?: WebContentsView;
  tab?: SavedTab;
  dirty?: boolean;
  palette?: import('../shared/desktopTabs').TabPalette;
  panel?: DesktopPanel;
  auxiliary?: {
    view: AuxiliaryView;
    submit?: (value: unknown) => string | undefined;
    openComparisonInEditor?: () => Promise<void>;
    logLines?: () => string[];
    exportLog?: () => Promise<boolean>;
  };
}
export class DesktopWindows {
  readonly entries = new Map<number, WindowEntry>();
  readonly tabs: DesktopTabs;
  constructor(
    private readonly appPath: string,
    readonly report: (error: unknown) => void,
    private readonly isCanvasPreview: (url: string) => boolean = () => false,
  ) {
    this.tabs = new DesktopTabs(this);
  }

  webPreferences() {
    return {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      backgroundThrottling: true,
    };
  }
  create(kind: WindowKind, options: BrowserWindowConstructorOptions = {}) {
    const [width, height, minWidth, minHeight] = sizes[kind];
    const window = new BrowserWindow({
      width,
      height,
      minWidth,
      minHeight,
      show: false,
      title: titles[kind],
      backgroundColor: '#18201f',
      ...(process.platform !== 'darwin'
        ? { icon: path.join(this.appPath, 'resources', 'icon.png') }
        : {}),
      ...options,
      webPreferences: this.webPreferences(),
    });
    const entry: WindowEntry = { kind, window, contents: window.webContents };
    this.register(entry);
    if (kind === 'settings' || kind === 'auxiliary') window.setMenuBarVisibility(false);
    window.once('closed', () => {
      this.entries.delete(entry.contents.id);
      entry.panel?.closed();
    });
    window.on('page-title-updated', (event) => event.preventDefault());
    return entry;
  }
  register(entry: WindowEntry) {
    const contents = entry.contents;
    this.entries.set(contents.id, entry);
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.on('will-frame-navigate', (event) => {
      if (event.isMainFrame || entry.kind !== 'cockpit' || !this.isCanvasPreview(event.url))
        event.preventDefault();
    });
    contents.on('will-redirect', (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url, postBody }) => {
      const external = externalUrl(url);
      if (external && !postBody && (entry.kind === 'cockpit' || entry.kind === 'dashboard'))
        void shell.openExternal(external).catch(this.report);
      return { action: 'deny' };
    });
    contents.on('render-process-gone', (_event, details) => {
      this.report(`Vue ${entry.kind} fermée par Chromium (${details.reason}).`);
      if (entry.tab) this.tabs.crashed(entry);
      else if (!entry.window.isDestroyed()) entry.window.destroy();
    });
  }
  owner(event: IpcSender): WindowEntry | undefined {
    const entry = this.entries.get(event.sender.id);
    if (entry && !entry.window.isDestroyed() && ownsIpcSender(event, entry.contents, entry.kind))
      return entry;
  }
  find(kind: WindowKind) {
    if (kind === 'cockpit') return this.tabs.foreground()?.window;
    return [...this.entries.values()].find((entry) => entry.kind === kind)?.window;
  }
  foreground() {
    return (
      BrowserWindow.getFocusedWindow() ??
      this.find('cockpit') ??
      this.find('settings') ??
      this.find('dashboard')
    );
  }
  createPanel(surface: Surface) {
    if (surface === 'cockpit') return this.tabs.initialPanel();
    const entry = this.create('dashboard');
    return (entry.panel = new DesktopPanel(entry, this));
  }
  publishVisibility() {
    for (const entry of this.entries.values()) entry.panel?.publishVisibility();
  }
  async load(entry: WindowEntry) {
    await entry.contents.loadURL(windowUrl(entry.kind));
    if (!entry.window.isDestroyed()) this.reveal(entry.window);
  }
  reveal(window: BrowserWindow) {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
}

export class DesktopPanel implements HostPanel {
  private messages = new Set<(message: unknown) => void>();
  private visibility = new Set<() => void>();
  private closers = new Set<() => void>();
  private loading?: Promise<void>;
  constructor(
    readonly entry: WindowEntry,
    private readonly owner: DesktopWindows,
  ) {
    if (!entry.tab) {
      const changed = () => this.publishVisibility();
      entry.window.on('show', changed);
      entry.window.on('hide', changed);
      entry.window.on('minimize', changed);
      entry.window.on('restore', changed);
    }
  }
  get visible() {
    return (
      !this.entry.window.isDestroyed() &&
      !this.entry.contents.isDestroyed() &&
      this.entry.window.isVisible() &&
      !this.entry.window.isMinimized() &&
      (!this.entry.view || this.entry.view.getVisible())
    );
  }
  get focused() {
    return this.visible && this.entry.window.isFocused();
  }
  reveal() {
    if (this.entry.tab) this.owner.tabs.activate(this.entry.tab.id);
    else this.owner.reveal(this.entry.window);
  }
  dispose() {
    if (this.entry.tab) this.owner.tabs.destroy(this.entry);
    else if (!this.entry.window.isDestroyed()) this.entry.window.destroy();
  }
  closed() {
    for (const listener of [...this.closers]) listener();
    this.closers.clear();
    this.messages.clear();
    this.visibility.clear();
  }
  async postMessage(message: HostMessage) {
    if (this.entry.contents.isDestroyed() || !this.entry.contents.getURL()) return false;
    try {
      this.entry.contents.send(channel.hostMessage, message);
      return true;
    } catch {
      return false;
    }
  }
  receive(message: unknown) {
    for (const listener of this.messages) listener(message);
  }
  onMessage(listener: (message: unknown) => void) {
    this.messages.add(listener);
    return {
      dispose: () => {
        this.messages.delete(listener);
      },
    };
  }
  onClose(listener: () => void) {
    this.closers.add(listener);
    return {
      dispose: () => {
        this.closers.delete(listener);
      },
    };
  }
  onVisibility(listener: () => void) {
    this.visibility.add(listener);
    return {
      dispose: () => {
        this.visibility.delete(listener);
      },
    };
  }
  publishVisibility() {
    for (const listener of this.visibility) listener();
  }
  load() {
    this.loading ??= this.entry.contents.loadURL(windowUrl(this.entry.kind)).then(async () => {
      if (this.entry.tab) await this.owner.tabs.showShell(this.entry);
      else this.reveal();
    });
    return this.loading;
  }
}
