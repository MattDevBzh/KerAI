import { trackEditorPresence } from './host/workstation/editorPresence';
import path from 'node:path';
import * as vscode from 'vscode';
import { createStudioRuntime } from './application/StudioRuntime';
import { CockpitLauncher } from './host/CockpitLauncher';
import { DedicatedWindow } from './host/DedicatedWindow';
import { vscodeHost, vscodePanel } from './platform/vscode/VSCodeHost';
import { exportDesktopPreferences } from './platform/vscode/DesktopExport';

let active: ReturnType<typeof createStudioRuntime> | undefined;
export async function activate(context: vscode.ExtensionContext) {
  if (context.extensionMode !== vscode.ExtensionMode.Test) {
    const presence = trackEditorPresence(
      () =>
        vscode.workspace.workspaceFolders
          ?.filter((f) => f.uri.scheme === 'file')
          .map((f) => f.uri.fsPath) || [],
    );
    context.subscriptions.push(
      presence,
      vscode.workspace.onDidChangeWorkspaceFolders(presence.refresh),
    );
  }
  const dedicatedWindow = new DedicatedWindow(
    path.join(context.globalStorageUri.fsPath, 'cockpit'),
  );
  const dedicated = dedicatedWindow.isDedicated(vscode.workspace.workspaceFile?.fsPath);
  const launcher = new CockpitLauncher();
  let draining = false;
  const drain = async () => {
    if (!dedicated || draining || !runtime.getUiReady()) return;
    draining = true;
    try {
      for (const request of await dedicatedWindow.takeRequests()) {
        try {
          if (request.projectId && request.action !== 'newFeature')
            await runtime.activateProject(request.projectId);
          if (request.action === 'newFeature') await runtime.newFeature();
          else if (request.action === 'analyzeSession') await runtime.analyzeSession();
          else await runtime.dispatch({ type: request.action });
        } catch (error) {
          runtime.report(error);
        }
      }
    } finally {
      draining = false;
    }
  };
  const host = vscodeHost(context, dedicated, {
    openDedicated: async () => {
      if (dedicated) {
        await runtime.open();
        return;
      }
      await dedicatedWindow.prepare();
      await runtime.registerWorkspaceProjects();
      await vscode.commands.executeCommand(
        'vscode.openFolder',
        vscode.Uri.file(dedicatedWindow.workspace),
        { forceNewWindow: true },
      );
    },
    createShortcut: () =>
      dedicatedWindow.shortcut(
        process.execPath,
        path.join(context.extensionPath, 'resources', 'feature-studio.ico'),
      ),
  });
  const runtime = createStudioRuntime(host, {
    dedicated,
    releaseOnWindowClose: true,
    testMode: context.extensionMode === vscode.ExtensionMode.Test,
    onCockpitReady: () => {
      void drain().catch(runtime.report);
    },
    focusCockpit: dedicated
      ? async () => {
          const available = new Set(await vscode.commands.getCommands(true));
          for (const command of [
            'workbench.action.closeSidebar',
            'workbench.action.closePanel',
            'workbench.action.closeAuxiliaryBar',
          ])
            if (available.has(command)) await vscode.commands.executeCommand(command);
        }
      : undefined,
  });
  active = runtime;
  const command = (name: string, run: () => unknown) =>
    vscode.commands.registerCommand('featureStudio.' + name, run);
  context.subscriptions.push(
    launcher,
    vscode.window.registerWebviewViewProvider('featureStudio.launcher', launcher),
    command('open', runtime.open),
    command('openDashboard', runtime.openDashboard),
    command('exportDesktopData', () => exportDesktopPreferences(context)),
    command('analyzeSession', runtime.analyzeSession),
    command('newFeature', runtime.newFeature),
    command('openDedicated', host.openDedicated),
    command('createWindowsShortcut', async () => {
      try {
        await host.showInformationMessage(
          'Raccourci Feature Studio créé : ' + (await host.createShortcut()),
        );
      } catch (error) {
        runtime.report(error);
      }
    }),
    ...(['installKit', 'migrateUserKit'] as const).map((type) =>
      command(type, async () => {
        if (await runtime.open()) await runtime.dispatch({ type }).catch(runtime.report);
      }),
    ),
    ...(['control', 'cockpit'] as const).map((surface) =>
      vscode.window.registerWebviewPanelSerializer(
        surface === 'control' ? 'featureStudio.dashboard' : 'featureStudio',
        {
          deserializeWebviewPanel: (panel) =>
            runtime.mount(vscodePanel(panel, surface, context), surface),
        },
      ),
    ),
    vscode.window.onDidChangeWindowState((state) => {
      if (dedicated && state.focused) void runtime.open();
    }),
  );
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 5);
  status.text = '$(circuit-board) Feature Studio';
  status.tooltip = 'Ouvrir le cockpit agentique';
  status.command = 'featureStudio.open';
  status.show();
  context.subscriptions.push(status);
  if (dedicated) {
    await dedicatedWindow.prepare();
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(dedicatedWindow.requests), '*.json'),
    );
    context.subscriptions.push(
      watcher,
      watcher.onDidCreate(() => {
        void drain().catch(runtime.report);
      }),
    );
    void runtime.open();
  }
  return {
    ...runtime,
    getLauncherVisible: () => launcher.visible,
    getLauncherReady: () => launcher.isReady,
  };
}
export async function deactivate() {
  const runtime = active;
  active = undefined;
  await runtime?.dispose();
}
