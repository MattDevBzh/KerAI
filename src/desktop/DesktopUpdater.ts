import { autoUpdater } from 'electron-updater';
import { app } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';

export class DesktopUpdater {
  private readonly configured =
    app.isPackaged && existsSync(path.join(process.resourcesPath, 'app-update.yml'));
  private checking?: Promise<string>;
  private downloaded = false;
  status = this.configured
    ? 'Vérification disponible.'
    : 'Canal de mise à jour absent de cette installation.';

  constructor(private readonly report: (message: string) => void) {
    if (!this.configured) return;
    autoUpdater.channel = 'desktop';
    autoUpdater.allowPrerelease = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    // Keep diagnostic output behind the application's bounded, redacted log.
    autoUpdater.logger = {
      error: (message: unknown) => this.report(String(message)),
      warn: (message: unknown) => this.report(String(message)),
      info: () => undefined,
    };
    autoUpdater.on('error', (error) => this.report(error.message));
    autoUpdater.on('update-downloaded', ({ version }) => {
      this.downloaded = true;
      this.status = `Version ${version} prête à installer.`;
    });
  }

  check(): Promise<string> {
    if (!this.configured || this.downloaded) return Promise.resolve(this.status);
    this.checking ??= (async () => {
      try {
        this.status = 'Recherche des mises à jour…';
        const update = await autoUpdater.checkForUpdates();
        if (!update?.isUpdateAvailable) return (this.status = 'KerAI est à jour.');
        this.status = 'Téléchargement de la mise à jour…';
        await autoUpdater.downloadUpdate();
        return this.status;
      } catch (error) {
        this.report(String(error));
        return (this.status = 'La vérification de mise à jour a échoué. Consulte le journal.');
      }
    })().finally(() => {
      this.checking = undefined;
    });
    return this.checking;
  }

  canInstall() {
    return this.downloaded;
  }

  install() {
    autoUpdater.quitAndInstall(false, true);
  }
}
