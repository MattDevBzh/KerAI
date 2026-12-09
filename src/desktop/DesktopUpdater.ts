import { autoUpdater, type NsisUpdater } from 'electron-updater';
import { app, shell } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { UpdateSnapshot } from '../shared/desktopTabs';

export class DesktopUpdater {
  private readonly configured: boolean;
  private readonly canApply: boolean;
  private readonly networkEnabled: boolean;
  private checking?: Promise<string>;
  private downloaded = false;
  private interval?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private disposed = false;
  private state: UpdateSnapshot;
  constructor(
    private readonly report: (message: string) => void,
    private readonly changed: () => void = () => {},
    options: { automatic?: boolean; isolatedTest?: boolean; testFeed?: string } = {},
  ) {
    this.networkEnabled = !options.isolatedTest || Boolean(options.testFeed);
    this.configured =
      app.isPackaged && existsSync(path.join(process.resourcesPath, 'app-update.yml'));
    let macSigned = false;
    try {
      macSigned =
        JSON.parse(readFileSync(path.join(app.getAppPath(), 'update-policy.json'), 'utf8'))
          .macSigned === true;
    } catch {
      /* Older or development package. */
    }
    this.canApply = process.platform === 'win32' || (process.platform === 'darwin' && macSigned);
    this.state = {
      phase: this.configured ? 'idle' : 'disabled',
      currentVersion: app.getVersion(),
      message: this.configured
        ? 'Recherche automatique des versions stables.'
        : 'Mise à jour disponible dans la version installée de KerAI.',
      automatic: options.automatic !== false,
    };
    if (!this.configured) return;
    autoUpdater.channel = 'latest';
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = this.canApply;
    autoUpdater.autoRunAppAfterInstall = true;
    autoUpdater.disableWebInstaller = true;
    autoUpdater.logger = {
      error: (message: unknown) => this.report(String(message)),
      warn: (message: unknown) => this.report(String(message)),
      info: () => undefined,
    };
    if (options.isolatedTest && options.testFeed) {
      const url = new URL(options.testFeed);
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password)
        throw Error('Canal de test invalide.');
      autoUpdater.setFeedURL({ provider: 'generic', url: url.href });
      // Test installations never target the user's application directory.
      if (process.platform === 'win32')
        (autoUpdater as NsisUpdater).installDirectory = path.join(
          app.getPath('userData'),
          'test-installation',
        );
      autoUpdater.disableDifferentialDownload = true;
      autoUpdater.autoInstallOnAppQuit = false;
    }
    autoUpdater.on('error', (error) => {
      this.report(error.message);
      if (!this.downloaded)
        this.set({
          phase: 'error',
          message: 'Mise à jour indisponible pour le moment. Réessaie depuis les réglages.',
        });
    });
    autoUpdater.on('download-progress', (progress) => {
      this.set({
        phase: 'downloading',
        percent: Math.min(100, Math.max(0, progress.percent)),
        message: `Téléchargement de la version ${this.state.version ?? ''}… ${Math.round(progress.percent)} %`,
      });
    });
    autoUpdater.on('update-downloaded', ({ version }) => {
      this.downloaded = true;
      this.set({
        phase: 'ready',
        version,
        percent: 100,
        message: `Version ${version} prête. Installation à la fermeture ou avec « Installer et redémarrer ».`,
      });
    });
    if (!options.isolatedTest || options.testFeed) this.schedule();
  }
  private set(patch: Partial<UpdateSnapshot>) {
    this.state = { ...this.state, ...patch };
    if (!this.disposed) this.changed();
  }
  get status() {
    return this.state.message;
  }
  snapshot() {
    return { ...this.state };
  }
  automatic(enabled: boolean) {
    this.set({ automatic: enabled });
    clearTimeout(this.initial);
    clearInterval(this.interval);
    this.schedule();
  }
  private schedule() {
    if (!this.configured || !this.networkEnabled || !this.state.automatic || this.disposed) return;
    this.initial = setTimeout(() => {
      void this.check();
    }, 8_000);
    this.initial.unref();
    this.interval = setInterval(
      () => {
        void this.check();
      },
      6 * 60 * 60 * 1000,
    );
    this.interval.unref();
  }
  resume() {
    if (
      !this.networkEnabled ||
      !this.state.automatic ||
      Date.now() - Date.parse(this.state.checkedAt ?? '') < 15 * 60 * 1000
    )
      return;
    void this.check();
  }
  check(): Promise<string> {
    if (!this.configured || !this.networkEnabled || this.downloaded || this.disposed)
      return Promise.resolve(this.status);
    this.checking ??= (async () => {
      try {
        this.set({
          phase: 'checking',
          message: 'Recherche des mises à jour…',
          checkedAt: new Date().toISOString(),
          percent: undefined,
        });
        const update = await autoUpdater.checkForUpdates();
        if (!update?.isUpdateAvailable) {
          this.set({
            phase: 'current',
            message: `KerAI ${app.getVersion()} est à jour.`,
            version: undefined,
          });
          return this.status;
        }
        this.set({ version: update.updateInfo.version });
        if (!this.canApply) {
          this.set({
            phase: 'manual',
            message: `Version ${update.updateInfo.version} disponible. Sur ce Mac, l’installation reste manuelle tant que KerAI ne possède pas de certificat Apple de distribution.`,
          });
          return this.status;
        }
        this.set({
          phase: 'downloading',
          percent: 0,
          message: `Téléchargement de la version ${update.updateInfo.version}…`,
        });
        await autoUpdater.downloadUpdate();
        return this.status;
      } catch (error) {
        this.report(String(error));
        this.set({
          phase: 'error',
          message:
            'La mise à jour n’a pas abouti. Tes données sont conservées ; tu peux réessayer depuis les réglages.',
        });
        return this.status;
      }
    })().finally(() => {
      this.checking = undefined;
    });
    return this.checking;
  }
  canInstall() {
    return this.downloaded && this.canApply;
  }
  async manualRelease() {
    if (this.state.phase !== 'manual') return false;
    await shell.openExternal('https://github.com/MattDevBzh/KerAI/releases/latest');
    return true;
  }
  install() {
    if (!this.canInstall()) throw Error('Aucune mise à jour vérifiée à installer.');
    autoUpdater.quitAndInstall(true, true);
  }
  dispose() {
    this.disposed = true;
    clearTimeout(this.initial);
    clearInterval(this.interval);
  }
}
