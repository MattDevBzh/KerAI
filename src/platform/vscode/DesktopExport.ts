import * as vscode from 'vscode';
import { homedir } from 'node:os';
import path from 'node:path';
import { DRAGON_BALL_UNLOCK_KEY } from '../../shared/dragonBall';
import {
  IMPORTABLE_SETTING_KEYS,
  readMigrationPreferences,
  type MigrationViews,
} from '../../desktop/migrationPreferences';
import { flushViewMirrors, viewMigrationKey } from './ViewMigration';

/** Export only the application-owned preferences available through VS Code's public API. */
export async function exportDesktopPreferences(
  context: vscode.ExtensionContext,
  views?: MigrationViews,
): Promise<void> {
  const file = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(path.join(homedir(), 'kerai-transition.json')),
    filters: { JSON: ['json'] },
    saveLabel: 'Exporter pour KerAI',
    title: 'Exporter les préférences pour KerAI desktop',
  });
  if (!file) return;
  const configuration = vscode.workspace.getConfiguration('featureStudio');
  const settings = Object.fromEntries(
    IMPORTABLE_SETTING_KEYS.map((key) => [key, configuration.inspect(key)?.globalValue]),
  );
  const warnings: string[] = [];
  try {
    await flushViewMirrors(context.globalState);
  } catch {
    warnings.push(
      'La dernière sauvegarde des vues a échoué. L’export reprend les vues déjà enregistrées.',
    );
  }
  const snapshot = views ?? {
    cockpit: context.globalState.get<Record<string, unknown>>(viewMigrationKey('cockpit')),
    dashboard: context.globalState.get<Record<string, unknown>>(viewMigrationKey('control')),
  };
  const preferences = readMigrationPreferences(
    [],
    JSON.stringify({
      version: 1,
      settings,
      globalState: { [DRAGON_BALL_UNLOCK_KEY]: context.globalState.get(DRAGON_BALL_UNLOCK_KEY) },
      views: snapshot,
    }),
    warnings,
  );
  await vscode.workspace.fs.writeFile(
    file,
    Buffer.from(JSON.stringify(preferences, null, 2) + '\n'),
  );
  void vscode.window.showInformationMessage(
    [
      'Les préférences de transition KerAI ont été exportées.',
      ...warnings,
      ...(!snapshot.cockpit || !snapshot.dashboard
        ? [
            'Pour reprendre les brouillons et sélections des vues manquantes, ouvre ces vues dans KerAI pour VS Code puis renouvelle l’export.',
          ]
        : []),
    ].join(' '),
  );
}
