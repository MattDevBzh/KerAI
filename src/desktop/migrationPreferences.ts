import { parse, type ParseError } from 'jsonc-parser';
import { z } from 'zod';
import { DRAGON_BALL_UNLOCK_KEY } from '../shared/dragonBall';
import { normalizeSessionLayout } from '../shared/sessionLayout';
import { normalizeNavigationLayout } from '../shared/navigationLayout';
import { normalizeTheme } from '../shared/themes';
import { normalizeZoom } from '../shared/zoom';

type Settings = Record<string, unknown>;
export type MigrationViews = { cockpit?: Settings; dashboard?: Settings };

export interface MigratedPreferences {
  version: 1;
  settings: Settings;
  globalState: Settings;
  views?: MigrationViews;
}

export const IMPORTABLE_SETTING_KEYS = [
  'appearance.theme',
  'appearance.zoom',
  'appearance.sessionLayout',
  'appearance.navigation',
  'appearance.livingHq',
  'favoriteAgentIds',
  'defaultModel',
  'timeoutMinutes',
  'debugCli',
  'cliPath',
] as const;

const viewKeys = [
  'sessionGitDefaults',
  'sessionViews',
  'taskDraft',
  'taskDrafts',
  'sessionStarter',
  'deliveryDrafts',
  'hqFeatureId',
  'statistics',
  'reviewList',
  'sessionList',
  'navigationVersion',
  'view',
  'featureId',
  'stepId',
  'discussionId',
  'pairOpen',
  'pairAttachments',
  'pairDrafts',
  'celebrationEnabled',
  'featureProposal',
];
const secretField =
  /^(?:api[_-]?key|authorization|(?:access|refresh|bearer|session)[_-]?token|password|credential[s]?|secret[s]?|cookie[s]?|pat|token|__proto__|constructor|prototype)$/i;

function filterViewValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(filterViewValue);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !secretField.test(key))
        .map(([key, item]) => [key, filterViewValue(item)]),
    );
  return value;
}

const transitionSchema = z.object({
  version: z.literal(1),
  settings: z.record(z.string(), z.unknown()).optional(),
  globalState: z.record(z.string(), z.unknown()).optional(),
  views: z
    .object({
      cockpit: z.record(z.string(), z.unknown()).optional(),
      dashboard: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});

/** Export format for state available only through the extension and webview APIs. */
export function readMigrationPreferences(
  settings: string[],
  stateExport: string | undefined,
  warnings: string[],
): MigratedPreferences {
  const result: MigratedPreferences = { version: 1, settings: {}, globalState: {} };
  for (const jsonc of settings) {
    const errors: ParseError[] = [];
    const value = parse(jsonc.replace(/^\uFEFF/, ''), errors, {
      allowTrailingComma: true,
      allowEmptyContent: true,
    }) as Record<string, unknown> | undefined;
    if (
      errors.length ||
      (value !== undefined && (!value || Array.isArray(value) || typeof value !== 'object'))
    )
      throw new Error('Le fichier de réglages VS Code sélectionné est illisible.');
    for (const key of IMPORTABLE_SETTING_KEYS)
      if (value && Object.hasOwn(value, `featureStudio.${key}`))
        result.settings[key] = value[`featureStudio.${key}`];
  }
  if (stateExport === undefined) {
    warnings.push(
      'Un export de transition est nécessaire pour reprendre le déblocage Dragon Ball et les brouillons ou sélections propres aux vues VS Code.',
    );
  } else {
    let data: z.infer<typeof transitionSchema>;
    try {
      data = transitionSchema.parse(JSON.parse(stateExport.replace(/^\uFEFF/, '')));
    } catch {
      throw new Error('L’export de transition VS Code est invalide.');
    }
    for (const key of IMPORTABLE_SETTING_KEYS)
      if (data.settings && Object.hasOwn(data.settings, key))
        result.settings[key] = data.settings[key];
    const unlock = data.globalState?.[DRAGON_BALL_UNLOCK_KEY];
    if (typeof unlock === 'boolean') result.globalState[DRAGON_BALL_UNLOCK_KEY] = unlock;
    for (const name of ['cockpit', 'dashboard'] as const) {
      const view = data.views?.[name];
      if (!view) continue;
      (result.views ??= {})[name] = Object.fromEntries(
        viewKeys
          .filter((key) => Object.hasOwn(view, key))
          .map((key) => [key, filterViewValue(view[key])]),
      );
    }
    if (!result.views?.cockpit || !result.views.dashboard)
      warnings.push(
        'Les brouillons et sélections des vues absentes de cet export restent dans VS Code.',
      );
  }
  result.settings = filterSettings(result.settings, warnings);
  return result;
}

function filterSettings(values: Settings, warnings: string[]): Settings {
  const settings: Settings = {};
  const read = (key: string) => values[key];
  const theme = read('appearance.theme');
  const zoom = read('appearance.zoom');
  const layout = read('appearance.sessionLayout');
  const navigation = read('appearance.navigation');
  const livingHq = read('appearance.livingHq');
  const favorites = read('favoriteAgentIds');
  const model = read('defaultModel');
  const timeout = read('timeoutMinutes');
  const debugCli = read('debugCli');
  const cliPath = read('cliPath');
  if (typeof theme === 'string') settings['appearance.theme'] = normalizeTheme(theme);
  if (typeof zoom === 'string' || typeof zoom === 'number')
    settings['appearance.zoom'] = normalizeZoom(zoom);
  if (layout && typeof layout === 'object' && !Array.isArray(layout))
    settings['appearance.sessionLayout'] = normalizeSessionLayout(layout);
  if (typeof livingHq === 'boolean') settings['appearance.livingHq'] = livingHq;
  if (navigation && typeof navigation === 'object' && !Array.isArray(navigation))
    settings['appearance.navigation'] = normalizeNavigationLayout(navigation);
  if (Array.isArray(favorites))
    settings.favoriteAgentIds = favorites.filter(
      (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 500,
    );
  if (typeof model === 'string' && model.length <= 500) settings.defaultModel = model;
  if (typeof timeout === 'number' && timeout >= 1 && timeout <= 120)
    settings.timeoutMinutes = timeout;
  if (typeof debugCli === 'boolean') settings.debugCli = debugCli;
  if (cliPath === '' || cliPath === 'auto') settings.cliPath = cliPath;
  else if (typeof cliPath === 'string')
    warnings.push('Configure le chemin personnalisé de Copilot CLI dans les réglages de KerAI.');
  return settings;
}
