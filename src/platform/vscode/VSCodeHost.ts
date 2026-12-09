import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { sha256 } from '../../host/PolicyEngine';
import { setWebviewPage } from '../../host/WebviewPage';
import { handleViewMirror } from './ViewMigration';
import type { DiffSide, FileDialog, HostPanel, HostServices, Surface } from '../HostServices';

export function vscodePanel(
  panel: vscode.WebviewPanel,
  surface: Surface,
  context: vscode.ExtensionContext,
): HostPanel {
  return {
    get visible() {
      return panel.visible;
    },
    reveal: () => panel.reveal(),
    dispose: () => panel.dispose(),
    postMessage: (message) => panel.webview.postMessage(message),
    onMessage: (listener) =>
      panel.webview.onDidReceiveMessage((raw: unknown) => {
        if (!handleViewMirror(raw, surface, context.globalState)) listener(raw);
      }),
    onClose: (listener) => panel.onDidDispose(listener),
    onVisibility: (listener) => panel.onDidChangeViewState(listener),
    load: (appearance) => setWebviewPage(panel, context, surface, appearance),
  };
}
const asLocalFile = (uri: vscode.Uri) => {
  if (uri.scheme !== 'file') throw Error('Choisis un emplacement accessible sur ce poste.');
  return uri.fsPath;
};
const dialog = ({ defaultPath, ...rest }: FileDialog) => ({
  ...rest,
  ...(defaultPath ? { defaultUri: vscode.Uri.file(defaultPath) } : {}),
});
async function windowCommand(command: string) {
  if (!(await vscode.commands.getCommands(true)).includes(command))
    throw Error('Cette version de VS Code ne propose pas cette commande de fenêtre.');
  await vscode.commands.executeCommand(command);
}
export function vscodeHost(
  context: vscode.ExtensionContext,
  dedicated: boolean,
  actions: Pick<HostServices, 'openDedicated' | 'createShortcut'>,
): HostServices {
  const output = vscode.window.createOutputChannel('Feature Studio');
  const diffContents = new Map<string, string>();
  const diffUri = (side: DiffSide) => {
    if (side.text === undefined) return vscode.Uri.file(side.path);
    const uri = vscode.Uri.from({
      scheme: 'feature-studio-diff',
      path: side.path,
      query: randomUUID(),
    });
    diffContents.set(uri.toString(), side.text);
    return uri;
  };
  context.subscriptions.push(
    output,
    vscode.workspace.registerTextDocumentContentProvider('feature-studio-diff', {
      provideTextDocumentContent: (uri) => diffContents.get(uri.toString()) ?? '',
    }),
  );
  const config = () => vscode.workspace.getConfiguration('featureStudio');
  return {
    ...actions,
    appPath: context.extensionPath,
    storagePath: context.globalStorageUri.fsPath,
    legacyWorkspaceStoragePath: context.storageUri?.fsPath,
    get workspaceFolders() {
      return dedicated
        ? []
        : (vscode.workspace.workspaceFolders ?? [])
            .filter((f) => f.uri.scheme === 'file')
            .map((f) => f.uri.fsPath);
    },
    settings: {
      get: (key: string, fallback?: any) => config().get(key, fallback),
      update: (key, value) => config().update(key, value, vscode.ConfigurationTarget.Global),
    },
    globalState: context.globalState,
    secrets: context.secrets,
    output,
    isTrusted: () => vscode.workspace.isTrusted,
    manageTrust: async () => {
      await vscode.commands.executeCommand('workbench.trust.manage');
    },
    onTrustChanged: (listener) => vscode.workspace.onDidGrantWorkspaceTrust(listener),
    onSettingsChanged: (listener) =>
      vscode.workspace.onDidChangeConfiguration((event) => {
        for (const key of [
          'appearance.zoom',
          'appearance.livingHq',
          'appearance.sessionLayout',
          'appearance.navigation',
          'appearance.theme',
          'favoriteAgentIds',
        ]) {
          if (event.affectsConfiguration('featureStudio.' + key)) listener(key);
        }
      }),
    createPanel(surface) {
      const control = surface === 'control';
      const panel = vscode.window.createWebviewPanel(
        control ? 'featureStudio.dashboard' : 'featureStudio',
        control ? 'Feature Studio · Tour de contrôle' : 'Feature Studio',
        control ? vscode.ViewColumn.Active : vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true },
      );
      return vscodePanel(panel, surface, context);
    },
    detach: () => windowCommand('workbench.action.moveEditorToNewWindow'),
    fullscreen: () => windowCommand('workbench.action.toggleFullScreen'),
    showSettings: async () => {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'featureStudio');
    },
    showInformationMessage: (message, ...actions) =>
      vscode.window.showInformationMessage(message, ...actions),
    showErrorMessage: (message) => {
      void vscode.window.showErrorMessage(message);
    },
    showWarningMessage: (message, options, ...actions) =>
      vscode.window.showWarningMessage(message, options, ...actions),
    showInputBox: (options) => vscode.window.showInputBox(options),
    choose: async (items, options) => {
      const choices = items.map((item, index) => ({ ...item, index }));
      if (options.canPickMany)
        return (await vscode.window.showQuickPick(choices, { ...options, canPickMany: true }))?.map(
          (c) => c.index,
        );
      const entry = await vscode.window.showQuickPick(choices, { ...options, canPickMany: false });
      return entry ? [entry.index] : undefined;
    },
    showOpenDialog: async (options) =>
      (await vscode.window.showOpenDialog(dialog(options)))?.map(asLocalFile),
    showSaveDialog: async (options) => {
      const uri = await vscode.window.showSaveDialog(dialog(options));
      return uri ? asLocalFile(uri) : undefined;
    },
    openFile: async (file, options) => {
      const uri = vscode.Uri.file(file);
      if (options?.media)
        await vscode.commands.executeCommand('vscode.open', uri, { preview: options.preview });
      else await vscode.window.showTextDocument(uri, { preview: options?.preview });
    },
    get editorWorkspaceFolders() {
      return (
        vscode.workspace.workspaceFolders
          ?.filter((f) => f.uri.scheme === 'file')
          .map((f) => f.uri.fsPath) || []
      );
    },
    openExternal: async (url) => {
      await vscode.env.openExternal(vscode.Uri.parse(url));
    },
    revealFolder: async (directory) => {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(directory));
    },
    openTerminal: async (directory) => {
      vscode.window.createTerminal({ name: 'Poste de dev', cwd: directory }).show();
    },
    openFolder: async (directory) => {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(directory), {
        forceNewWindow: true,
      });
    },
    openSourceControl: async (directory) => {
      await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(directory));
      await vscode.commands.executeCommand('workbench.view.scm');
    },
    openDiff: async (left, right, title) => {
      await vscode.commands.executeCommand('vscode.diff', diffUri(left), diffUri(right), title);
    },
    editorSelection: async () => {
      const editors = vscode.window.visibleTextEditors.filter(
        (e) => !e.selection.isEmpty && e.document.uri.scheme === 'file',
      );
      if (editors.length !== 1)
        throw Error('Sélectionne un passage dans un seul éditeur visible, puis réessaie.');
      const { document, selection } = editors[0];
      return {
        path: document.uri.fsPath,
        startLine: selection.start.line + 1,
        endLine: selection.end.line + 1,
        text: document.getText(selection),
        hash: sha256(document.getText()),
      };
    },
    ensureSaved: async (root, files) => {
      const identity = (value: string) =>
        process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
      const selected = files ? new Set(files.map(identity)) : undefined;
      const verify = async () => {
        for (const doc of vscode.workspace.textDocuments) {
          if (!doc.isDirty || doc.uri.scheme !== 'file') continue;
          const actual = identity(await realpath(doc.uri.fsPath).catch(() => doc.uri.fsPath));
          const relative = path.relative(identity(root), actual);
          if (
            selected
              ? selected.has(actual)
              : relative !== '..' &&
                !relative.startsWith('..' + path.sep) &&
                !path.isAbsolute(relative)
          )
            throw Error(
              'Enregistre ou ferme les modifications non enregistrées de ' +
                path.basename(actual) +
                ' avant de continuer.',
            );
        }
      };
      await verify();
      return verify;
    },
    runTask: async (directory, name) => {
      const matches = (await vscode.tasks.fetchTasks()).filter(
        (t) =>
          t.name === name &&
          typeof t.scope === 'object' &&
          path.resolve(t.scope.uri.fsPath) === path.resolve(directory),
      );
      if (matches.length !== 1)
        throw Error(
          'Tâche VS Code introuvable ou ambiguë dans ce dépôt. Configure une tâche nommée dans le projet.',
        );
      await vscode.tasks.executeTask(matches[0]);
    },
  };
}
