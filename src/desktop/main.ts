import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  Notification,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
  type MenuItemConstructorOptions,
} from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { createStudioRuntime } from '../application/StudioRuntime';
import { CopilotCliAdapter } from '../host/CopilotCliAdapter';
import { resolveCopilotExecutable } from '../host/CopilotLaunch';
import type { HostServices, Surface } from '../platform/HostServices';
import { ApplicationCommands } from './ApplicationCommands';
import {
  channel,
  type ApplicationCommand,
  type DesktopView,
  type EditorSettings,
  type ToolStatus,
} from './bridge';
import { DesktopDialogs } from './DesktopDialogs';
import { DesktopLog } from './DesktopLog';
import { DesktopSecretStore } from './SecretStore';
import { DesktopUpdater } from './DesktopUpdater';
import { TabSession } from './TabSession';
import { DesktopWindows } from './DesktopWindows';
import { CanvasPreviews } from './CanvasPreviews';
import {
  discoverVsCodeSources,
  importVsCodeMigration,
  inspectVsCodeMigration,
  type MigrationSource,
} from './migration';
import { canonicalDirectory, DesktopPreferences, DesktopTrust, DesktopViews } from './persistence';
import { dashboardActions, desktopResponse, desktopScheme } from './security';
import { augmentGuiPath, defaultEditor, executableOnPath, validateSetup } from './tools';

app.setName('KerAI');
if (process.platform === 'win32') {
  app.setAppUserModelId('fr.mattdevbzh.kerai');
  process.env.NoDefaultCurrentDirectoryInExePath = '1';
}
const override = process.env.KERAI_USER_DATA_DIR;
const userData =
  override && path.isAbsolute(override)
    ? path.resolve(override)
    : path.join(app.getPath('appData'), app.isPackaged ? 'KerAI' : 'KerAI Desktop Dev');
mkdirSync(userData, { recursive: true, mode: 0o700 });
app.setPath('userData', userData);
const isolatedTest = Boolean(
  override && path.isAbsolute(override) && process.env.KERAI_TEST_MODE === '1',
);
if (isolatedTest) process.env.COPILOT_HOME = path.join(userData, 'copilot-home');
protocol.registerSchemesAsPrivileged([
  { scheme: desktopScheme, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

if (app.requestSingleInstanceLock()) {
  void app
    .whenReady()
    .then(startDesktop)
    .catch((error: unknown) => {
      dialog.showErrorBox(
        'Démarrage de KerAI',
        error instanceof Error ? error.message : 'Démarrage impossible.',
      );
      app.exit(1);
    });
} else app.quit();

async function startDesktop() {
  const appPath = app.getAppPath();
  const dataDirectory = path.join(userData, 'data');
  const preferences = new DesktopPreferences(userData, dataDirectory);
  const trust = new DesktopTrust(userData);
  const encryptionAvailable = () =>
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
  const vault = new DesktopSecretStore(path.join(userData, 'secrets'), {
    isEncryptionAvailable: encryptionAvailable,
    encryptString: (value) => safeStorage.encryptString(value),
    decryptString: (value) => safeStorage.decryptString(value),
  });
  const log = new DesktopLog(userData, vault);
  const explain = (error: unknown) =>
    log.filter(error instanceof Error ? error.message : String(error));
  const report = (error: unknown) => log.appendLine(explain(error));
  const views = new DesktopViews(userData, preferences, report);
  const canvasPreviews = new CanvasPreviews();
  const windows = new DesktopWindows(appPath, report, (url) => canvasPreviews.has(url));
  const editor = () => preferences.settings.get<EditorSettings>('desktop.editor', defaultEditor);
  const commands = () => preferences.settings.get<ApplicationCommand[]>('desktop.commands', []);
  const cliPath = () => preferences.settings.get<string>('cliPath', 'auto');
  const dialogs = new DesktopDialogs(windows, log, userData, editor);
  const processes = new ApplicationCommands((line) => log.appendLine(line));
  const tabs = new TabSession(userData, report);
  let updater: DesktopUpdater;
  const sources = new Map<string, MigrationSource>();
  const sourceIds = new Map<string, string>();
  let runtime: ReturnType<typeof createStudioRuntime> | undefined;
  let starting: Promise<boolean> | undefined;
  let diagnostics: Promise<ToolStatus[]> | undefined;
  let diagnosticAdapter: CopilotCliAdapter | undefined;
  let migrating = false;
  let shuttingDown = false;
  let shutdownApproved = false;
  let handlingQuit = false;

  await Promise.all([
    preferences.load(),
    trust.load(),
    views.load(),
    tabs.load(),
    augmentGuiPath(),
    log.load(),
  ]);
  updater = new DesktopUpdater(
    (line) => log.appendLine(line),
    () => windows.tabs.publish(),
    {
      automatic: preferences.settings.get('desktop.automaticUpdates', true),
      isolatedTest,
      testFeed: isolatedTest ? process.env.KERAI_TEST_UPDATE_FEED : undefined,
    },
  );
  // Temporary comparisons reference only this app instance's exports.
  await rm(path.join(userData, 'comparisons'), { recursive: true, force: true }).catch(report);
  protocol.handle(desktopScheme, (request) =>
    new URL(request.url).hostname === 'canvas'
      ? canvasPreviews.response(request)
      : desktopResponse(request, {
          webview: path.join(appPath, 'dist', 'webview'),
          native: path.join(appPath, 'dist', 'desktop', 'pages'),
        }),
  );
  const browserSession = session.defaultSession;
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browserSession.on('will-download', (event) => event.preventDefault());

  function busy() {
    return Boolean(starting || runtime?.isBusy() || processes.active || diagnostics || migrating);
  }

  async function manageTrust(directory?: string) {
    const root = directory === undefined ? undefined : canonicalDirectory(directory);
    if (trust.has(root)) return;
    const confirmation = await dialogs.message({
      type: 'warning',
      title: 'Confiance',
      buttons: ['Annuler', 'Autoriser'],
      defaultId: 0,
      cancelId: 0,
      message: root
        ? 'Autoriser les outils dans ce projet ?'
        : 'Autoriser les outils du cockpit personnel ?',
      detail: root
        ? `${root}\n\nKerAI pourra lancer les outils et les commandes que tu approuves dans ce projet.`
        : 'KerAI pourra démarrer Copilot CLI pour tes discussions et diagnostics.',
    });
    if (confirmation.response === 1 && !shuttingDown) {
      if (root && canonicalDirectory(directory!) !== root)
        throw new Error('Le dossier a changé pendant la confirmation.');
      await trust.change(true, root);
    }
  }

  async function showSettings() {
    if (shuttingDown) return;
    const existing = windows.find('settings');
    if (existing) return windows.reveal(existing);
    const entry = windows.create('settings');
    try {
      await windows.load(entry);
    } catch (error) {
      if (!entry.window.isDestroyed()) entry.window.destroy();
      throw error;
    }
  }

  async function createShortcut() {
    if (process.platform !== 'win32' || !app.isPackaged)
      throw new Error('Le raccourci Bureau est disponible sur l’installation Windows.');
    const destination = await dialogs.showSaveDialog({
      title: 'Créer un raccourci KerAI',
      defaultPath: path.join(app.getPath('desktop'), 'KerAI.lnk'),
      saveLabel: 'Créer',
      filters: { Raccourci: ['lnk'] },
    });
    if (!destination) throw new Error('Création du raccourci annulée.');
    if (
      path.extname(destination).toLowerCase() !== '.lnk' ||
      !shell.writeShortcutLink(destination, {
        target: process.execPath,
        cwd: path.dirname(process.execPath),
        description: 'Ouvrir KerAI',
      })
    )
      throw new Error('Le système n’a pas créé le raccourci.');
    return destination;
  }

  const surfaceKind = (surface: Surface) => (surface === 'cockpit' ? 'cockpit' : 'dashboard');
  const attentionNotifications = new Set<Notification>();
  const host: HostServices = {
    isForeground: () => Boolean(BrowserWindow.getFocusedWindow()),
    notifyAttention: ({ title, body, onActivate }) => {
      if (!Notification.isSupported()) return;
      const notification = new Notification({ title: `KerAI · ${title}`, body });
      attentionNotifications.add(notification);
      notification.once('click', onActivate);
      notification.once('close', () => attentionNotifications.delete(notification));
      notification.once('failed', () => attentionNotifications.delete(notification));
      if (attentionNotifications.size > 10) {
        const oldest = attentionNotifications.values().next().value!;
        oldest.close();
        attentionNotifications.delete(oldest);
      }
      notification.show();
      return {
        dispose: () => {
          if (attentionNotifications.delete(notification)) notification.close();
        },
      };
    },
    canvasPreview: (key, html) => canvasPreviews.create(key, html),
    appPath,
    storagePath: dataDirectory,
    workspaceFolders: [],
    settings: preferences.settings,
    globalState: preferences.globalState,
    secrets: vault,
    output: {
      appendLine: (line) => log.appendLine(line),
      show: (preserveFocus) => {
        void dialogs.openLog(preserveFocus).catch(report);
      },
    },
    isTrusted: (root) => trust.has(root),
    manageTrust,
    onTrustChanged: (listener) => trust.subscribe(listener),
    onSettingsChanged: (listener) => preferences.onSettingsChanged(listener),
    createPanel: (surface) => windows.createPanel(surface),
    detach: async (surface) => {
      const window = windows.find(surfaceKind(surface));
      if (window) windows.reveal(window);
    },
    fullscreen: async (surface) => {
      const window = windows.find(surfaceKind(surface));
      if (window) window.setFullScreen(!window.isFullScreen());
    },
    openDedicated: async () => {
      await runtime?.open();
    },
    createShortcut,
    showSettings,
    showInformationMessage: (...args) => dialogs.showInformationMessage(...args),
    showErrorMessage: (message) => dialogs.showErrorMessage(message),
    showWarningMessage: (...args) => dialogs.showWarningMessage(...args),
    showInputBox: (options) => dialogs.showInputBox(options),
    choose: (...args) => dialogs.choose(...args),
    showOpenDialog: (options) => dialogs.showOpenDialog(options),
    showSaveDialog: (options) => dialogs.showSaveDialog(options),
    openFile: (...args) => dialogs.openFile(...args),
    openFolder: (directory) => dialogs.openFolder(directory),
    openExternal: (url) => shell.openExternal(url),
    revealFolder: async (directory) => {
      const error = await shell.openPath(directory);
      if (error) throw Error(error);
    },
    openSourceControl: (directory) => dialogs.openFolder(directory),
    openDiff: (...args) => dialogs.openDiff(...args),
    editorSelection: (roots) => dialogs.editorSelection(roots),
    ensureSaved: (...args) => dialogs.ensureSaved(...args),
    runTask: async (directory, name) => {
      const root = canonicalDirectory(directory);
      const command = commands().find((item) => item.directory === root && item.name === name);
      if (!command)
        throw new Error(
          `Enregistre la commande « ${name} » pour ce projet dans les réglages KerAI.`,
        );
      if (shuttingDown) throw new Error('KerAI est en cours de fermeture.');
      await processes.start(command, (dir) => !shuttingDown && trust.has(dir));
    },
  };

  windows.tabs.configure({
    session: tabs,
    legacy: tabs.recovery ? { view: 'sessions', navigationVersion: 3 } : views.get('cockpit').state,
    mount: async (panel) => {
      runtime ??= createStudioRuntime(host, {
        dedicated: true,
        multiplePanels: true,
        testMode: isolatedTest,
      });
      await runtime.mount(panel, 'cockpit');
    },
    update: () => updater.snapshot(),
    action: async (action) => {
      if (action === 'settings') return showSettings();
      if (action === 'checkUpdates') return updater.check();
      if (action === 'installUpdate') {
        const result = await installUpdate();
        if (result && !shutdownApproved) await dialogs.showInformationMessage(result);
      }
    },
  });
  const firstLaunch = () => preferences.settings.get('desktop.setupCompleted') !== true;

  async function canImport() {
    if (runtime || starting || migrating || shuttingDown) return false;
    try {
      return (await readdir(dataDirectory)).length === 0;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
      throw error;
    }
  }

  async function openCockpit() {
    if (migrating || shuttingDown) return false;
    if (starting) return starting;
    runtime ??= createStudioRuntime(host, {
      dedicated: true,
      multiplePanels: true,
      testMode: isolatedTest,
    });
    starting = runtime
      .open()
      .then(async (opened) => {
        if (opened) await windows.tabs.restore();
        return opened;
      })
      .finally(() => {
        starting = undefined;
      });
    return starting;
  }

  async function openPrimary() {
    if (firstLaunch() || migrating) return showSettings();
    await openCockpit();
  }

  function assertMigrationIdle() {
    if (runtime || starting || shuttingDown)
      throw new Error('L’import doit précéder le premier démarrage du cockpit.');
  }

  function saveSource(source: MigrationSource) {
    const id = sourceIds.get(source.storagePath) ?? randomUUID();
    sourceIds.set(source.storagePath, id);
    const previous = sources.get(id);
    sources.set(id, {
      ...source,
      stateExportPath: previous?.stateExportPath ?? source.stateExportPath,
    });
    return { id, label: source.label, path: source.storagePath };
  }

  function sourceFor(id: unknown) {
    const source = typeof id === 'string' ? sources.get(id) : undefined;
    if (!source) throw new Error('Sélectionne un stockage VS Code.');
    return source;
  }

  async function previewImport(id: unknown) {
    const preview = await inspectVsCodeMigration({
      source: sourceFor(id),
      targetDirectory: dataDirectory,
    });
    const projects = preview.projects
      .map((project) => project.name)
      .slice(0, 12)
      .join(', ');
    const information = [
      `${preview.projects.length} projet(s), ${preview.fileCount} fichier(s), ${(preview.totalBytes / 1024 / 1024).toFixed(1)} Mio.`,
      ...(projects ? [projects] : []),
      ...(preview.status === 'already-imported' ? ['Ces données ont déjà été importées.'] : []),
      ...(preview.status === 'target-not-empty' ? ['Ce stockage KerAI est déjà utilisé.'] : []),
    ];
    return {
      summary: information.join('\n'),
      warnings: preview.warnings,
      ready: preview.status === 'ready',
    };
  }

  async function applyImport(id: unknown) {
    assertMigrationIdle();
    if (migrating) throw new Error('Un import est déjà en cours.');
    migrating = true;
    try {
      const source = sourceFor(id);
      const confirmed = await dialogs.showWarningMessage(
        'Importer une copie des données de VS Code ?',
        {
          modal: true,
          detail: `${source.storagePath}\n\nFerme les fenêtres Feature Studio et arrête leurs exécutions. Tu pourras ressaisir les jetons Azure DevOps et les secrets MCP après l’import.`,
        },
        'Importer',
      );
      if (!confirmed) return { summary: 'Import annulé.', warnings: [], ready: true };
      const result = await importVsCodeMigration({
        source,
        targetDirectory: dataDirectory,
        assertIdle: assertMigrationIdle,
      });
      await preferences.reloadImported();
      return {
        summary:
          result.status === 'already-imported'
            ? 'Ces données ont déjà été importées.'
            : `Import terminé. ${result.projects.length} projet(s) retrouvé(s).`,
        warnings: result.warnings,
        ready: false,
      };
    } finally {
      migrating = false;
    }
  }

  function diagnose() {
    diagnostics ??= (async () => {
      const [git, gh, node, cli] = await Promise.all([
        executableOnPath('git'),
        executableOnPath('gh'),
        executableOnPath('node'),
        resolveCopilotExecutable(cliPath()).catch(() => undefined),
      ]);
      const find = (label: string, value: string | undefined) => ({
        label,
        status: value ?? 'Introuvable dans les emplacements du système.',
      });
      const items = [
        find('Git', git),
        find('GitHub CLI (gh)', gh),
        find('Node.js', node),
        find('Copilot CLI', cli?.cliPath),
      ];
      const selectedEditor = editor().executable;
      items.push({ label: 'Éditeur', status: selectedEditor || 'Associations du système.' });
      items.push({
        label: 'Coffre système',
        status: encryptionAvailable()
          ? 'Disponible.'
          : 'Indisponible. Déverrouille le coffre du système.',
      });
      if (!cli)
        items.push({
          label: 'Compte Copilot',
          status:
            cliPath() && !['auto', 'copilot'].includes(cliPath())
              ? 'Chemin personnalisé introuvable. Corrige-le ou sélectionne la détection automatique.'
              : 'Installe Copilot CLI puis relance le diagnostic.',
        });
      else if (!trust.has())
        items.push({
          label: 'Compte Copilot',
          status: 'Autorise le cockpit personnel pour vérifier la connexion.',
        });
      else if (!shuttingDown) {
        const adapter = new CopilotCliAdapter({
          cliPath: cliPath(),
          launcherPath: path.join(appPath, 'dist', 'copilot-launcher.js'),
          storagePath: path.join(dataDirectory, 'copilot-runtime'),
          getTools: async () => [],
        });
        diagnosticAdapter = adapter;
        try {
          const status = await adapter.check();
          items.push({
            label: 'Processus Copilot',
            status: [
              status.cliSource === 'kerai'
                ? 'Installation KerAI'
                : status.cliSource === 'configured'
                  ? 'Chemin personnalisé'
                  : 'Détection automatique',
              status.version && 'CLI ' + status.version,
              status.protocolVersion !== undefined && 'protocole ' + status.protocolVersion,
              status.physicalPath && status.physicalPath !== status.cliPath && status.physicalPath,
            ]
              .filter(Boolean)
              .join(' · '),
          });
          if (status.profilePath)
            items.push({ label: 'Profil Copilot · COPILOT_HOME', status: status.profilePath });
          items.push({
            label: 'Compte Copilot',
            status: status.authenticated
              ? `Connecté${status.account ? ` (${status.account})` : ''}.`
              : status.authenticated === false
                ? 'Connexion requise. Dans un terminal dédié, affecte le profil affiché à COPILOT_HOME puis lance copilot login avec le binaire indiqué.'
                : status.protocolMismatch && status.error
                  ? status.error
                  : 'Démarrage du CLI impossible. Vérifie le chemin puis consulte le journal.',
          });
          if (status.error) log.appendLine(status.error);
        } finally {
          await adapter.dispose();
          if (diagnosticAdapter === adapter) diagnosticAdapter = undefined;
        }
      }
      return items;
    })().finally(() => {
      diagnostics = undefined;
    });
    return diagnostics;
  }

  async function settingsAction(method: unknown, argument: unknown) {
    if (shuttingDown) throw new Error('KerAI ferme ses processus.');
    switch (method) {
      case 'load':
        return {
          firstLaunch: firstLaunch(),
          values: { cliPath: cliPath(), editor: editor(), commands: commands() },
          trustedProjects: trust.list(),
          personalAccess: trust.has(),
          canImport: await canImport(),
          updateStatus: updater.status,
          canInstallUpdate: updater.canInstall(),
          update: updater.snapshot(),
          runningCommands: processes.list(),
        };
      case 'save': {
        if (busy())
          throw new Error('Attends la fin des opérations en cours pour modifier les réglages.');
        const setup = await validateSetup(argument);
        if (busy()) throw new Error('Une opération a démarré. Réessaie après sa fin.');
        await preferences.update('settings', {
          cliPath: setup.cliPath,
          'desktop.editor': setup.editor,
          'desktop.commands': setup.commands,
        });
        return;
      }
      case 'pickExecutable': {
        if (argument !== 'editor' && argument !== 'copilot' && argument !== 'command') break;
        const [file] =
          (await dialogs.showOpenDialog({
            title: argument === 'editor' ? 'Choisir un éditeur' : 'Choisir un exécutable',
            ...(process.platform === 'win32'
              ? {
                  filters: {
                    Exécutables: argument === 'copilot' ? ['exe', 'cmd', 'bat', 'js'] : ['exe'],
                  },
                }
              : {}),
          })) ?? [];
        return file;
      }
      case 'pickCommandDirectory': {
        const [directory] =
          (await dialogs.showOpenDialog({
            title: 'Choisir le projet de la commande',
            canSelectFolders: true,
          })) ?? [];
        return directory;
      }
      case 'diagnose':
        return diagnose();
      case 'togglePersonalAccess':
        if (trust.has()) {
          if (busy()) throw new Error('Arrête les opérations actives avant de retirer cet accès.');
          await trust.change(false);
        } else await manageTrust();
        return;
      case 'removeProjectTrust':
        if (typeof argument !== 'string' || !trust.list().includes(argument)) break;
        if (busy()) throw new Error('Arrête les opérations actives avant de retirer la confiance.');
        await trust.change(false, argument);
        return;
      case 'stopCommand':
        if (typeof argument !== 'string' || !processes.list().some(({ id }) => id === argument))
          break;
        return processes.stop(argument);
      case 'findImportSources':
        assertMigrationIdle();
        if (isolatedTest) return [];
        return (await discoverVsCodeSources()).map(saveSource);
      case 'addImportSource': {
        assertMigrationIdle();
        const [storagePath] =
          (await dialogs.showOpenDialog({
            title: 'Choisir le dossier de stockage de Feature Studio',
            canSelectFolders: true,
          })) ?? [];
        if (storagePath) return saveSource({ label: path.basename(storagePath), storagePath });
        return;
      }
      case 'chooseImportState': {
        assertMigrationIdle();
        const source = sourceFor(argument);
        const [file] =
          (await dialogs.showOpenDialog({
            title: 'Choisir l’export de transition',
            filters: { JSON: ['json'] },
          })) ?? [];
        if (file) source.stateExportPath = file;
        return;
      }
      case 'previewImport':
        assertMigrationIdle();
        return previewImport(argument);
      case 'applyImport':
        return applyImport(argument);
      case 'continueToCockpit':
        if (migrating) throw new Error('Attends la fin de l’import.');
        if (await openCockpit()) {
          await preferences.settings.update('desktop.setupCompleted', true);
          setTimeout(() => windows.find('settings')?.close(), 100);
        } else throw new Error('Le cockpit n’a pas pu démarrer. Consulte le journal.');
        return;
      case 'automaticUpdates':
        if (typeof argument !== 'boolean') break;
        await preferences.settings.update('desktop.automaticUpdates', argument);
        updater.automatic(argument);
        return;
      case 'checkUpdates':
        return updater.check();
      case 'installUpdate':
        return installUpdate();
    }
    throw new Error('Action KerAI invalide.');
  }

  function viewKind(kind?: string): DesktopView | undefined {
    return kind === 'cockpit' || kind === 'dashboard' ? kind : undefined;
  }

  ipcMain.on(channel.bootstrap, (event) => {
    const owner = windows.owner(event);
    const kind = viewKind(owner?.kind);
    event.returnValue =
      kind && !shuttingDown
        ? {
            windowKind: kind,
            ...(owner?.tab
              ? { revision: owner.tab.revision, state: owner.tab.state }
              : views.get(kind)),
          }
        : undefined;
  });
  ipcMain.on(channel.viewState, (event, state: unknown) => {
    const owner = windows.owner(event);
    const kind = viewKind(owner?.kind);
    if (kind && !shutdownApproved) {
      if (owner?.tab) windows.tabs.persist(owner, state);
      else views.set(kind, state);
    }
  });
  ipcMain.on(channel.message, (event, message: unknown) => {
    const owner = windows.owner(event);
    if (!owner?.panel || shuttingDown || typeof message !== 'object' || message === null) return;
    if (
      owner.kind === 'dashboard' &&
      (!('type' in message) ||
        typeof message.type !== 'string' ||
        !dashboardActions.has(message.type))
    )
      return;
    owner.panel.receive(message);
  });
  ipcMain.handle(channel.tabs, (event, value: unknown) => {
    const owner = windows.owner(event);
    if (!owner || shuttingDown || (owner.kind !== 'tabs' && !owner.tab))
      throw Error('Fenêtre KerAI non autorisée.');
    if (
      owner.kind === 'tabs' &&
      value &&
      typeof value === 'object' &&
      'action' in value &&
      value.action === 'snapshot'
    )
      return windows.tabs.snapshot(owner.window.id);
    return windows.tabs.command(owner, value);
  });
  ipcMain.on(channel.tabMetadata, (event, value: unknown) => {
    const owner = windows.owner(event);
    if (owner?.tab && !shuttingDown) windows.tabs.metadata(owner, value);
  });
  ipcMain.handle(channel.openSettings, (event) => {
    if (!viewKind(windows.owner(event)?.kind)) throw new Error('Fenêtre KerAI non autorisée.');
    return showSettings();
  });
  ipcMain.handle(channel.settings, async (event, method: unknown, argument: unknown) => {
    if (windows.owner(event)?.kind !== 'settings') throw new Error('Fenêtre KerAI non autorisée.');
    try {
      return await settingsAction(method, argument);
    } catch (error) {
      report(error);
      throw new Error(explain(error));
    }
  });
  ipcMain.handle(channel.auxiliary, async (event, method: unknown, argument: unknown) => {
    const owner = windows.owner(event);
    if (owner?.kind !== 'auxiliary' || !owner.auxiliary || shuttingDown)
      throw new Error('Fenêtre KerAI non autorisée.');
    const data = owner.auxiliary;
    switch (method) {
      case 'load':
        return data.view.kind === 'log' && data.logLines
          ? { ...data.view, lines: data.logLines() }
          : data.view;
      case 'close':
        owner.window.close();
        return;
      case 'submit':
        if (data.submit) return data.submit(argument);
        break;
      case 'openComparisonInEditor':
        if (data.openComparisonInEditor) return data.openComparisonInEditor();
        break;
      case 'exportLog':
        if (data.exportLog) return data.exportLog();
        break;
    }
    throw new Error('Action KerAI invalide.');
  });

  async function finishShutdown() {
    shuttingDown = true;
    try {
      await processes.dispose();
      await windows.tabs.prepareShutdown();
      updater.dispose();
    } catch (error) {
      shuttingDown = false;
      throw error;
    }
    const result = await Promise.allSettled([diagnosticAdapter?.dispose(), runtime?.dispose()]);
    for (const outcome of result) if (outcome.status === 'rejected') report(outcome.reason);
    await Promise.all([preferences.flush(), trust.flush(), views.flush()]);
    await log.flush();
    shutdownApproved = true;
  }

  async function installUpdate() {
    if (await updater.manualRelease()) return '';
    if (!updater.canInstall()) return 'Aucune mise à jour à installer.';
    if (busy()) return 'Termine les opérations en cours avant de relancer l’installation.';
    const confirmation = await dialogs.showWarningMessage(
      'Installer la mise à jour maintenant ?',
      {
        modal: true,
        detail: 'KerAI enregistrera l’état des fenêtres avant de redémarrer.',
      },
      'Installer et redémarrer',
    );
    if (!confirmation) return updater.status;
    if (busy()) return 'Une opération a démarré. Relance l’installation après sa fin.';
    if (!(await windows.tabs.confirmAllClose())) return 'Installation reportée.';
    await finishShutdown();
    updater.install();
    return updater.status;
  }

  app.on('before-quit', (event) => {
    if (shutdownApproved) return;
    event.preventDefault();
    if (handlingQuit || shuttingDown) return;
    handlingQuit = true;
    const sequence = async () => {
      if (migrating) {
        await dialogs.showInformationMessage('Attends la fin de l’import avant de fermer KerAI.');
        return;
      }
      if (
        busy() &&
        !(await dialogs.showWarningMessage(
          'Interrompre les opérations et quitter KerAI ?',
          {
            modal: true,
            detail: 'Les commandes et les exécutions actives seront arrêtées.',
          },
          'Arrêter et quitter',
        ))
      )
        return;
      if (!(await windows.tabs.confirmAllClose())) return;
      await finishShutdown();
      app.quit();
    };
    void sequence()
      .catch((error) => {
        report(error);
        dialogs.showErrorMessage(explain(error));
      })
      .finally(() => {
        handlingQuit = false;
        if (!shutdownApproved && !BrowserWindow.getAllWindows().length)
          void openPrimary().catch(report);
      });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  if (process.platform !== 'darwin') {
    app.on('browser-window-created', (_event, window) => {
      window.on('close', (event) => {
        if (
          shutdownApproved ||
          windows.tabs.isTabbed(window) ||
          BrowserWindow.getAllWindows().length !== 1
        )
          return;
        // Keep the last window available while asking whether to stop active work.
        event.preventDefault();
        app.quit();
      });
    });
  }
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) void openPrimary().catch(report);
  });
  app.on('second-instance', () => {
    void openPrimary().catch(report);
  });
  powerMonitor.on('resume', () => {
    windows.publishVisibility();
    updater.resume();
  });

  const menuAction = (action: () => Promise<unknown>) => () => {
    void action().catch((error) => {
      report(error);
      dialogs.showErrorMessage(explain(error));
    });
  };
  const settingsMenu = {
    label: 'Réglages…',
    accelerator: 'CmdOrCtrl+,',
    click: menuAction(showSettings),
  } satisfies MenuItemConstructorOptions;
  const menu: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: 'KerAI',
            submenu: [
              { role: 'about' as const },
              settingsMenu,
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'Fichier',
      submenu: [
        { label: 'Ouvrir le cockpit', click: menuAction(openPrimary) },
        {
          label: 'Nouvel onglet',
          accelerator: 'CmdOrCtrl+T',
          click: menuAction(async () => {
            if (await openCockpit()) await windows.tabs.open(windows.tabs.foreground());
          }),
        },
        {
          label: 'Nouvelle fenêtre',
          accelerator: 'CmdOrCtrl+N',
          click: menuAction(async () => {
            if (await openCockpit())
              await windows.tabs.open(windows.tabs.foreground(), { newWindow: true });
          }),
        },
        {
          label: 'Rouvrir l’onglet fermé',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: menuAction(async () => {
            if (await openCockpit()) await windows.tabs.reopen();
          }),
        },
        {
          label: 'Nouvelle session',
          click: menuAction(async () => {
            if (firstLaunch()) return showSettings();
            if (await openCockpit()) await runtime?.newFeature();
          }),
        },
        ...(process.platform !== 'darwin' ? [settingsMenu, { role: 'quit' as const }] : []),
      ],
    },
    { role: 'editMenu', label: 'Édition' },
    {
      label: 'Fenêtre',
      submenu: [
        {
          label: 'Tour de contrôle',
          click: menuAction(async () => {
            if (firstLaunch()) return showSettings();
            if (await openCockpit()) await runtime?.openDashboard();
          }),
        },
        { label: 'Journal de KerAI', click: menuAction(() => dialogs.openLog()) },
        { role: 'minimize', label: 'Réduire' },
        { role: 'close', label: 'Fermer' },
      ],
    },
    {
      label: 'Aide',
      submenu: [{ label: 'Mises à jour…', click: menuAction(showSettings) }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
  await openPrimary();
  const recovery = tabs.recovery;
  if (recovery) {
    const message = recovery.index
      ? 'Index des onglets illisible. KerAI a ouvert une session de secours.'
      : recovery.lost + ' onglet(s) indisponible(s). Les autres onglets ont été restaurés.';
    const detail = recovery.readOnly
      ? 'Sauvegarde de secours impossible. Les originaux sont protégés, la sauvegarde des onglets est suspendue. Copie tes brouillons avant de fermer.'
      : 'Les fichiers récupérables sont conservés dans le dossier de secours. Tu peux y retrouver les brouillons dans les fichiers de vue. Aucun agent n’a été relancé.';
    report(message + ' ' + detail);
    if (!isolatedTest)
      void dialog
        .showMessageBox({
          type: 'warning',
          message,
          detail,
          buttons: ['Continuer', 'Ouvrir le dossier'],
          cancelId: 0,
        })
        .then(async ({ response }) => {
          if (response === 1)
            await shell.openPath(recovery.readOnly ? userData : recovery.directory);
        })
        .catch(report);
  }
}
