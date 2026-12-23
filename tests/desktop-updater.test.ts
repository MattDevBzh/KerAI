import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  packaged: true,
  configured: true,
  signed: false,
  listeners: new Map<string, (...args: any[]) => void>(),
  updater: {
    on: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    setFeedURL: vi.fn(),
    installDirectory: '',
  } as any,
  external: vi.fn(),
}));
vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return mock.packaged;
    },
    getAppPath: () => '/app',
    getVersion: () => '2.7.0',
    getPath: () => '/test-profile',
  },
  shell: { openExternal: mock.external },
}));
vi.mock('electron-updater', () => ({ autoUpdater: mock.updater }));
vi.mock('node:fs', () => ({
  existsSync: () => mock.configured,
  readFileSync: () => JSON.stringify({ macSigned: mock.signed }),
}));
import { DesktopUpdater } from '../src/desktop/DesktopUpdater';
const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
const originalResources = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mock.listeners.clear();
  mock.packaged = true;
  mock.configured = true;
  mock.signed = false;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  Object.defineProperty(process, 'resourcesPath', { value: '/resources', configurable: true });
  mock.updater.on.mockImplementation((name: string, handler: (...args: any[]) => void) =>
    mock.listeners.set(name, handler),
  );
  mock.updater.checkForUpdates.mockResolvedValue({ isUpdateAvailable: false });
  mock.updater.downloadUpdate.mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(process, 'platform', originalPlatform);
  if (originalResources) Object.defineProperty(process, 'resourcesPath', originalResources);
  else Reflect.deleteProperty(process, 'resourcesPath');
});

it('checks stable versions automatically, downloads once and requires a verified download before installing', async () => {
  mock.updater.checkForUpdates.mockResolvedValue({
    isUpdateAvailable: true,
    updateInfo: { version: '2.8.0' },
  });
  mock.updater.downloadUpdate.mockImplementation(async () => {
    mock.listeners.get('download-progress')!({ percent: 45 });
    mock.listeners.get('update-downloaded')!({ version: '2.8.0' });
  });
  const changed = vi.fn();
  const updater = new DesktopUpdater(vi.fn(), changed);
  expect(() => updater.install()).toThrow('Aucune mise à jour');
  expect(mock.updater).toMatchObject({
    channel: 'latest',
    allowPrerelease: false,
    allowDowngrade: false,
    autoInstallOnAppQuit: true,
    autoDownload: false,
    disableWebInstaller: true,
  });
  const a = updater.check(),
    b = updater.check();
  expect(a).toBe(b);
  await a;
  expect(mock.updater.downloadUpdate).toHaveBeenCalledTimes(1);
  expect(updater.snapshot()).toMatchObject({ phase: 'ready', version: '2.8.0', percent: 100 });
  await updater.check();
  expect(mock.updater.checkForUpdates).toHaveBeenCalledTimes(1);
  updater.install();
  expect(mock.updater.quitAndInstall).toHaveBeenCalledWith(true, true);
  expect(changed).toHaveBeenCalled();
  updater.dispose();
});

it('honours automatic opt-out, periodic checks and resume throttling without polling after disposal', async () => {
  const updater = new DesktopUpdater(vi.fn(), undefined, { automatic: false });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(mock.updater.checkForUpdates).not.toHaveBeenCalled();
  updater.automatic(true);
  await vi.advanceTimersByTimeAsync(8_000);
  expect(mock.updater.checkForUpdates).toHaveBeenCalledTimes(1);
  updater.resume();
  expect(mock.updater.checkForUpdates).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
  expect(mock.updater.checkForUpdates).toHaveBeenCalledTimes(2);
  updater.dispose();
  await vi.advanceTimersByTimeAsync(7 * 60 * 60 * 1000);
  expect(mock.updater.checkForUpdates).toHaveBeenCalledTimes(2);
});

it('keeps unsigned Mac installation manual and explains the available version', async () => {
  Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
  mock.updater.checkForUpdates.mockResolvedValue({
    isUpdateAvailable: true,
    updateInfo: { version: '2.8.0' },
  });
  const updater = new DesktopUpdater(vi.fn());
  await updater.check();
  expect(updater.snapshot().phase).toBe('manual');
  expect(mock.updater.autoInstallOnAppQuit).toBe(false);
  expect(mock.updater.downloadUpdate).not.toHaveBeenCalled();
  expect(await updater.manualRelease()).toBe(true);
  expect(mock.external).toHaveBeenCalledWith('https://github.com/MattDevBzh/KerAI/releases/latest');
  updater.dispose();
});

it('retries a failed download without exposing technical errors in the interface', async () => {
  mock.updater.checkForUpdates.mockRejectedValueOnce(Error('private-server-detail'));
  const updater = new DesktopUpdater(vi.fn());
  await updater.check();
  expect(updater.snapshot().phase).toBe('error');
  expect(updater.status).not.toContain('private-server-detail');
  await updater.check();
  expect(updater.snapshot().phase).toBe('current');
  updater.dispose();
});

it('does not contact GitHub from an isolated smoke and rejects remote test feeds', async () => {
  const updater = new DesktopUpdater(vi.fn(), undefined, { isolatedTest: true });
  updater.automatic(true);
  updater.resume();
  await updater.check();
  await vi.advanceTimersByTimeAsync(8_000);
  expect(mock.updater.checkForUpdates).not.toHaveBeenCalled();
  updater.dispose();
  expect(
    () =>
      new DesktopUpdater(vi.fn(), undefined, {
        isolatedTest: true,
        testFeed: 'https://example.test',
      }),
  ).toThrow('Canal de test invalide');
});
