import { BrowserWindow, shell, type BrowserWindowConstructorOptions } from 'electron';
import path from 'node:path';
import type { HostPanel, Surface } from '../platform/HostServices';
import type { HostMessage } from '../shared/types';
import { channel, type AuxiliaryView, type WindowKind } from './bridge';
import { externalUrl, ownsIpcSender, windowUrl, type IpcSender } from './security';

const sizes: Record<WindowKind, [number, number, number, number]> = {
  cockpit: [1400, 960, 820, 560],
  dashboard: [1140, 780, 640, 480],
  settings: [820, 790, 560, 500],
  auxiliary: [980, 710, 440, 300],
};
const titles: Record<WindowKind, string> = {
  cockpit: 'KerAI',
  dashboard: 'KerAI · Tour de contrôle',
  settings: 'KerAI · Réglages',
  auxiliary: 'KerAI',
};

interface WindowEntry {
  kind: WindowKind;
  window: BrowserWindow;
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
  private entries = new Map<number, WindowEntry>();

  constructor(
    private readonly appPath: string,
    private readonly report: (error: unknown) => void,
    private readonly isCanvasPreview: (url: string) => boolean = () => false,
  ) {}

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
      webPreferences: {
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
      },
    });
    const id = window.webContents.id;
    const entry: WindowEntry = { kind, window };
    this.entries.set(id, entry);
    if (kind === 'settings' || kind === 'auxiliary') window.setMenuBarVisibility(false);
    window.once('closed', () => this.entries.delete(id));
    window.webContents.on('will-attach-webview', (event) => event.preventDefault());
    window.webContents.on('will-frame-navigate', (event) => {
      if (event.isMainFrame || kind !== 'cockpit' || !this.isCanvasPreview(event.url))
        event.preventDefault();
    });
    window.webContents.on('will-redirect', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(({ url, postBody }) => {
      const external = externalUrl(url);
      if (external && !postBody && kind !== 'auxiliary' && kind !== 'settings')
        void shell.openExternal(external).catch(this.report);
      return { action: 'deny' };
    });
    window.webContents.on('render-process-gone', (_event, details) => {
      this.report(`Fenêtre ${kind} fermée par Chromium (${details.reason}).`);
      if (!window.isDestroyed()) window.destroy();
    });
    window.on('page-title-updated', (event) => event.preventDefault());
    return entry;
  }

  owner(event: IpcSender): WindowEntry | undefined {
    const entry = this.entries.get(event.sender.id);
    if (
      entry &&
      !entry.window.isDestroyed() &&
      ownsIpcSender(event, entry.window.webContents, entry.kind)
    )
      return entry;
  }

  find(kind: WindowKind) {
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
    const entry = this.create(surface === 'control' ? 'dashboard' : 'cockpit');
    entry.panel = new DesktopPanel(entry);
    return entry.panel;
  }

  publishVisibility() {
    for (const entry of this.entries.values()) entry.panel?.publishVisibility();
  }

  async load(entry: WindowEntry) {
    await entry.window.loadURL(windowUrl(entry.kind));
    if (!entry.window.isDestroyed()) this.reveal(entry.window);
  }

  reveal(window: BrowserWindow) {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
}

class DesktopPanel implements HostPanel {
  private messages = new Set<(message: unknown) => void>();
  private visibility = new Set<() => void>();
  private loading?: Promise<void>;

  constructor(private readonly entry: WindowEntry) {
    const changed = () => this.publishVisibility();
    entry.window.on('show', changed);
    entry.window.on('hide', changed);
    entry.window.on('minimize', changed);
    entry.window.on('restore', changed);
  }

  get visible() {
    return (
      !this.entry.window.isDestroyed() &&
      this.entry.window.isVisible() &&
      !this.entry.window.isMinimized()
    );
  }

  reveal() {
    if (this.entry.window.isDestroyed()) return;
    if (this.entry.window.isMinimized()) this.entry.window.restore();
    this.entry.window.show();
    this.entry.window.focus();
  }

  dispose() {
    if (!this.entry.window.isDestroyed()) this.entry.window.destroy();
    this.messages.clear();
    this.visibility.clear();
  }

  async postMessage(message: HostMessage) {
    if (this.entry.window.isDestroyed() || !this.entry.window.webContents.getURL()) return false;
    try {
      this.entry.window.webContents.send(channel.hostMessage, message);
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
    this.entry.window.once('closed', listener);
    return {
      dispose: () => {
        this.entry.window.removeListener('closed', listener);
      },
    };
  }

  publishVisibility() {
    for (const listener of this.visibility) listener();
  }

  onVisibility(listener: () => void) {
    this.visibility.add(listener);
    return {
      dispose: () => {
        this.visibility.delete(listener);
      },
    };
  }

  load() {
    this.loading ??= this.entry.window
      .loadURL(windowUrl(this.entry.kind))
      .then(() => this.reveal());
    return this.loading;
  }
}
