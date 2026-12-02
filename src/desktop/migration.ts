import { homedir } from 'node:os';
import path from 'node:path';
import { mkdir, mkdtemp, readdir, realpath, rename, rm, rmdir, stat } from 'node:fs/promises';
import { z } from 'zod';
import { ProjectCatalog } from '../host/ProjectCatalog';
import { digest } from '../host/SessionFiles';
import { WorkspaceLease } from '../host/WorkspaceLease';
import {
  absent,
  canonicalPathIfMissing,
  describeFile,
  inspectEntry,
  overlaps,
  readSnapshot,
  sameFile,
  scopedEntry,
  writeSnapshot,
  type SnapshotFile,
} from './migrationFiles';
import { readMigrationPreferences, type MigratedPreferences } from './migrationPreferences';
import {
  checkProjectSnapshot,
  collectProjectFiles,
  jsonSnapshot,
  validateCockpitFile,
  validateStagedStorage,
  type ProjectSnapshot,
} from './migrationStorage';

export const VS_CODE_MIGRATION_MANIFEST = 'vscode-migration.json';
export const VS_CODE_MIGRATION_PREFERENCES = 'imported-preferences.json';
const extensionId = 'mattdevbzh.feature-studio';
const privateFiles = [
  'cockpit/projects.json',
  'cockpit/discussions.json',
  'cockpit/dashboard.json',
  'cockpit/quests.json',
  'cockpit/rewards.json',
  'task-drafts/drafts.json',
];

export interface MigrationSource {
  label: string;
  storagePath: string;
  settingsPath?: string;
  workspaceStoragePath?: string;
  stateExportPath?: string;
}

export interface MigrationOptions {
  source: MigrationSource;
  targetDirectory: string;
}

export interface MigrationImportOptions extends MigrationOptions {
  /** The caller must prevent the desktop runtime from starting until import resolves. */
  assertIdle: () => void | Promise<void>;
}

const projectSummary = z.object({
  id: z.string().uuid(),
  name: z.string(),
  path: z.string(),
  legacy: z.boolean(),
  storageAvailable: z.boolean(),
});
const summarySchema = z.object({
  projects: z.array(projectSummary),
  warnings: z.array(z.string()),
  fileCount: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
});

type Summary = z.infer<typeof summarySchema>;
interface MigrationSummary extends Summary, Omit<MigratedPreferences, 'version'> {
  source: MigrationSource;
  targetDirectory: string;
}

export interface MigrationPreview extends MigrationSummary {
  status: 'ready' | 'already-imported' | 'target-not-empty';
}

export interface MigrationResult extends MigrationSummary {
  status: 'imported' | 'already-imported';
  manifestPath: string;
}

const preferencesSchema = z.object({
  version: z.literal(1),
  settings: z.record(z.string(), z.unknown()),
  globalState: z.record(z.string(), z.unknown()),
  views: z
    .object({
      cockpit: z.record(z.string(), z.unknown()).optional(),
      dashboard: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});
const manifestSchema = z.object({
  version: z.literal(1),
  importedAt: z.iso.datetime(),
  sourceStoragePath: z.string(),
  summary: summarySchema,
  files: z.array(
    z.object({
      path: z.string(),
      bytes: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  ),
});

interface Snapshot {
  summary: MigrationSummary;
  files: Map<string, SnapshotFile>;
  inputs: Map<string, SnapshotFile>;
  missingInputs: Set<string>;
  projects: ProjectSnapshot[];
  catalog: Awaited<ReturnType<ProjectCatalog['load']>>;
  preferences: MigratedPreferences;
}

function defaultUserDirectories(): string[] {
  const products = ['Code', 'Code - Insiders', 'Code - OSS', 'VSCodium'];
  const configRoot =
    process.platform === 'win32'
      ? process.env.APPDATA || path.join(homedir(), 'AppData', 'Roaming')
      : process.platform === 'darwin'
        ? path.join(homedir(), 'Library', 'Application Support')
        : process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config');
  return products.map((product) => path.join(configRoot, product, 'User'));
}

function sourceProfile(storage: string): string | undefined {
  const global = path.dirname(storage);
  return path.basename(storage).toLowerCase() === extensionId &&
    path.basename(global) === 'globalStorage'
    ? path.dirname(global)
    : undefined;
}

function baseUser(profile: string): string {
  return path.basename(path.dirname(profile)) === 'profiles'
    ? path.dirname(path.dirname(profile))
    : profile;
}

/** Enumerate regular local VS Code profile storage without opening state.vscdb or touching data. */
export async function discoverVsCodeSources(
  options: { userDirectories?: string[] } = {},
): Promise<MigrationSource[]> {
  const result: MigrationSource[] = [];
  const seen = new Set<string>();
  const consider = async (label: string, root: string, user: string) => {
    try {
      if (!(await scopedEntry(root, 'globalStorage'))?.isDirectory()) return;
      const location = path.join(root, 'globalStorage');
      const name = (await readdir(location)).find(
        (candidate) => candidate.toLowerCase() === extensionId,
      );
      if (!name || !(await scopedEntry(root, `globalStorage/${name}`))?.isDirectory()) return;
      const storagePath = await realpath(path.join(location, name));
      if (seen.has(storagePath)) return;
      if (
        !(await scopedEntry(storagePath, 'cockpit')) &&
        !(await scopedEntry(storagePath, 'task-drafts'))
      )
        return;
      seen.add(storagePath);
      const settings = (await scopedEntry(root, 'settings.json'))?.isFile()
        ? path.join(root, 'settings.json')
        : (await scopedEntry(user, 'settings.json'))?.isFile()
          ? path.join(user, 'settings.json')
          : undefined;
      result.push({
        label,
        storagePath,
        ...(settings ? { settingsPath: settings } : {}),
        workspaceStoragePath: path.join(user, 'workspaceStorage'),
      });
    } catch (error) {
      // An unreadable profile can still be selected explicitly for an actionable error.
      if (!(error instanceof Error)) throw error;
    }
  };
  for (const candidate of options.userDirectories ?? defaultUserDirectories()) {
    try {
      if (!(await inspectEntry(candidate))?.isDirectory()) continue;
      const user = await realpath(candidate);
      const label = path.basename(path.dirname(user));
      await consider(label, user, user);
      if (!(await scopedEntry(user, 'profiles'))?.isDirectory()) continue;
      const directory = path.join(user, 'profiles');
      for (const profile of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
        a.name.localeCompare(b.name),
      )) {
        if (profile.isDirectory())
          await consider(
            `${label} · profil ${profile.name}`,
            path.join(directory, profile.name),
            user,
          );
      }
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
  }
  return result;
}

async function normalizeOptions(options: MigrationOptions): Promise<MigrationOptions> {
  const storagePath = await canonicalPathIfMissing(options.source.storagePath);
  const targetDirectory = await canonicalPathIfMissing(options.targetDirectory);
  if (overlaps(storagePath, targetDirectory))
    throw new Error('Choisis un dossier desktop distinct du stockage VS Code.');
  return { source: { ...options.source, storagePath }, targetDirectory };
}

async function approvedLegacyStore(source: MigrationSource, requested: string): Promise<string> {
  if (!path.isAbsolute(requested) || requested.includes('\0'))
    throw new Error('L’ancien chemin de stockage du projet doit être absolu.');
  const profile = sourceProfile(source.storagePath);
  const roots = new Set([
    ...(source.workspaceStoragePath ? [source.workspaceStoragePath] : []),
    ...(profile
      ? [path.join(profile, 'workspaceStorage'), path.join(baseUser(profile), 'workspaceStorage')]
      : []),
  ]);
  for (const input of roots) {
    if (path.basename(input) !== 'workspaceStorage') continue;
    const root = await canonicalPathIfMissing(input);
    for (const candidate of new Set([path.resolve(input), root])) {
      const parts = path.relative(candidate, requested).split(path.sep);
      if (
        parts.length !== 4 ||
        !/^[a-z0-9][a-z0-9_-]+$/i.test(parts[0]) ||
        parts[1].toLowerCase() !== extensionId ||
        parts[2] !== 'studio' ||
        !/^[a-f0-9]{24}$/.test(parts[3])
      )
        continue;
      const info = await scopedEntry(root, parts.join('/'));
      if (info && !info.isDirectory())
        throw new Error('Ancien dossier de stockage KerAI invalide.');
      return path.join(root, ...parts);
    }
  }
  throw new Error(
    'Le catalogue contient un ancien chemin de stockage hors du workspaceStorage KerAI.',
  );
}

async function targetStatus(
  options: MigrationOptions,
): Promise<{ status: MigrationPreview['status']; existing?: MigrationResult }> {
  const root = options.targetDirectory;
  const info = await inspectEntry(root);
  if (!info) return { status: 'ready' };
  if (!info.isDirectory()) throw new Error('La destination de migration doit être un dossier.');
  if (!(await readdir(root)).length) return { status: 'ready' };
  const file = path.join(root, VS_CODE_MIGRATION_MANIFEST);
  const marker = await scopedEntry(root, VS_CODE_MIGRATION_MANIFEST);
  if (marker?.isFile()) {
    const manifest = manifestSchema.safeParse(await jsonSnapshot({ path: file, info: marker }));
    if (
      manifest.success &&
      path.relative(manifest.data.sourceStoragePath, options.source.storagePath) === ''
    ) {
      const settingsPath = path.join(root, VS_CODE_MIGRATION_PREFERENCES);
      const settings = await scopedEntry(root, VS_CODE_MIGRATION_PREFERENCES);
      if (!settings?.isFile()) throw new Error('Préférences du précédent import introuvables.');
      const { version: _, ...preferences } = preferencesSchema.parse(
        await jsonSnapshot({ path: settingsPath, info: settings }),
      );
      return {
        status: 'already-imported',
        existing: {
          ...manifest.data.summary,
          ...preferences,
          ...options,
          status: 'already-imported',
          manifestPath: file,
        },
      };
    }
  }
  return { status: 'target-not-empty' };
}

async function assertOutsideRoot(root: string, target: string) {
  if (!path.isAbsolute(root))
    throw new Error('Un dépôt ou worktree possède un chemin relatif dans les données VS Code.');
  const canonical = await realpath(root).catch((error: unknown) => {
    if (absent(error)) return path.resolve(root);
    throw error;
  });
  if (overlaps(canonical, target))
    throw new Error('La destination de migration empiète sur un dépôt ou worktree.');
  return canonical;
}

async function collectSnapshot(options: MigrationOptions): Promise<Snapshot> {
  const { source, targetDirectory } = options;
  if (!(await inspectEntry(source.storagePath))?.isDirectory())
    throw new Error('Le stockage KerAI de la source VS Code sélectionnée est introuvable.');
  const files = new Map<string, SnapshotFile>();
  const inputs = new Map<string, SnapshotFile>();
  const missingInputs = new Set<string>();
  const warnings = [
    'Reconnecte Copilot CLI et ressaisis les jetons Azure DevOps et secrets MCP dans KerAI. L’historique des sessions est repris. La reprise d’une conversation native dépend de la disponibilité de son état dans le CLI.',
    'Reconnecte-toi aux applications web dans KerAI. Les profils Chromium et leurs données de connexion restent à leur emplacement d’origine, y compris les profils Windows associés au chemin VS Code.',
  ];
  for (const relative of privateFiles) {
    const info = await scopedEntry(source.storagePath, relative);
    if (!info) continue;
    if (!info.isFile()) throw new Error(`Fichier KerAI irrégulier : ${relative}.`);
    const file = { path: path.join(source.storagePath, relative), info };
    files.set(relative, file);
    if (relative !== 'cockpit/projects.json') await validateCockpitFile(relative, file);
  }

  const catalogDirectory = path.join(source.storagePath, 'cockpit');
  const catalog = new ProjectCatalog(catalogDirectory);
  try {
    await catalog.load();
  } catch {
    throw new Error('Le catalogue de projets VS Code est invalide. Original conservé.');
  }
  const selectedIds = catalog.state.selectedProjectIds;
  const registeredIds = new Set(catalog.state.projects.map((project) => project.id));
  if (
    registeredIds.size !== catalog.state.projects.length ||
    new Set(selectedIds).size !== selectedIds.length ||
    selectedIds.some(
      (id) => !catalog.state.projects.some((project) => project.id === id && !project.hidden),
    )
  )
    throw new Error('Le catalogue VS Code contient des projets ou sélections incohérents.');

  const sessionsDirectory = path.join(catalogDirectory, 'sessions');
  if ((await scopedEntry(source.storagePath, 'cockpit/sessions'))?.isDirectory()) {
    const unregistered = (await readdir(sessionsDirectory)).filter(
      (entry) => !registeredIds.has(entry),
    );
    if (unregistered.length && !files.has('cockpit/projects.json'))
      throw new Error(
        'Catalogue de projets manquant alors que des dossiers de sessions sont présents.',
      );
    if (unregistered.length)
      warnings.push(
        'Des dossiers de sessions sans projet dans le catalogue restent dans le stockage source.',
      );
  }

  const projects: ProjectSnapshot[] = [];
  const summaries: Summary['projects'] = [];
  const repositories = new Set<string>();
  const addStore = async (
    sourceDirectory: string,
    destination: string,
    info: Awaited<ReturnType<typeof inspectEntry>>,
    repository?: string,
  ) => {
    if (overlaps(sourceDirectory, targetDirectory))
      throw new Error('Choisis un dossier desktop distinct des anciens dossiers de sessions.');
    if (!info) {
      missingInputs.add(sourceDirectory);
      return;
    }
    if (!info.isDirectory()) throw new Error('Le stockage d’un projet KerAI doit être un dossier.');
    if (projects.some((project) => overlaps(project.source, sourceDirectory)))
      throw new Error('Plusieurs projets KerAI référencent le même dossier de stockage.');
    const projectFiles = await collectProjectFiles(sourceDirectory);
    const project = {
      source: sourceDirectory,
      destination,
      target: path.join(targetDirectory, destination),
      files: projectFiles,
      repository,
    };
    projects.push(project);
    for (const [relative, file] of projectFiles) files.set(`${destination}/${relative}`, file);
  };

  for (const project of catalog.state.projects) {
    const canonical = await assertOutsideRoot(project.path, targetDirectory);
    repositories.add(canonical);
    const repo = await stat(canonical).catch((error: unknown) => {
      if (absent(error)) return;
      throw error;
    });
    if (!repo?.isDirectory() || path.relative(project.path, canonical) !== '')
      warnings.push(
        `Retrouve le dépôt « ${project.name} » à son chemin d’origine avant d’y travailler.`,
      );
    const destination = `cockpit/sessions/${project.id}`;
    const root = catalog.storage(project);
    const legacy = project.storagePath !== undefined;
    const directory = legacy ? await approvedLegacyStore(source, root) : root;
    const info = legacy
      ? await inspectEntry(directory)
      : await scopedEntry(source.storagePath, destination);
    if (legacy && !info)
      warnings.push(
        `L’ancien stockage du projet « ${project.name} » est introuvable. Son entrée de catalogue sera reprise.`,
      );
    if (legacy && (await scopedEntry(source.storagePath, destination)))
      warnings.push(
        `Le projet « ${project.name} » utilise le stockage historique du catalogue. Son autre dossier de sessions reste dans VS Code.`,
      );
    await addStore(directory, destination, info, canonical);
    summaries.push({
      id: project.id,
      name: project.name,
      path: project.path,
      legacy,
      storageAvailable: !!info,
    });
  }
  await addStore(
    path.join(catalogDirectory, 'empty'),
    'cockpit/empty',
    await scopedEntry(source.storagePath, 'cockpit/empty'),
  );
  if (!files.size && !projects.length)
    throw new Error(
      'Aucun catalogue, historique ou brouillon KerAI reconnu dans le dossier sélectionné.',
    );
  for (const project of projects) {
    if ([...repositories].some((root) => overlaps(root, project.source)))
      throw new Error('Un dossier de stockage KerAI empiète sur un dépôt. Original conservé.');
    await checkProjectSnapshot(project, projects, {
      checkWorktreePath: async (worktree) => {
        await assertOutsideRoot(worktree, targetDirectory);
      },
    });
  }

  const readPreference = async (file: string | undefined, limit: number, required = false) => {
    if (!file) return;
    const canonical = await canonicalPathIfMissing(file);
    const info = await inspectEntry(canonical);
    if (!info) {
      if (required) throw new Error('Le fichier d’export de transition est introuvable.');
      missingInputs.add(canonical);
      return;
    }
    if (!info.isFile()) throw new Error('Les préférences de migration doivent être un fichier.');
    const snapshot = { path: canonical, info };
    inputs.set(canonical, snapshot);
    return (await readSnapshot(snapshot, limit)).toString('utf8');
  };
  const profile = sourceProfile(source.storagePath);
  const defaultSettingsPath = profile && path.join(baseUser(profile), 'settings.json');
  const profileSettingsPath =
    source.settingsPath ?? (profile && path.join(profile, 'settings.json'));
  const settings: string[] = [];
  for (const file of new Set([defaultSettingsPath, profileSettingsPath])) {
    const value = await readPreference(file, 8 * 1024 * 1024);
    if (value !== undefined) settings.push(value);
  }
  const stateExport = await readPreference(source.stateExportPath, 32 * 1024 * 1024, true);
  const preferences = readMigrationPreferences(settings, stateExport, warnings);
  const { version: _, ...retainedPreferences } = preferences;
  const summary: MigrationSummary = {
    ...options,
    ...retainedPreferences,
    projects: summaries,
    warnings,
    fileCount: files.size,
    totalBytes: [...files.values()].reduce((total, file) => total + file.info.size, 0),
  };
  return { summary, files, inputs, missingInputs, projects, catalog: catalog.state, preferences };
}

export async function inspectVsCodeMigration(
  unresolved: MigrationOptions,
): Promise<MigrationPreview> {
  const options = await normalizeOptions(unresolved);
  const state = await targetStatus(options);
  if (state.existing) return { ...state.existing, status: 'already-imported' };
  const { summary } = await collectSnapshot(options);
  return { ...summary, status: state.status };
}

async function verifySource(snapshot: Snapshot, options: MigrationOptions) {
  const current = new Map<string, SnapshotFile>();
  for (const relative of privateFiles) {
    const info = await scopedEntry(options.source.storagePath, relative);
    if (info?.isFile())
      current.set(relative, { path: path.join(options.source.storagePath, relative), info });
  }
  for (const project of snapshot.projects)
    for (const [relative, file] of await collectProjectFiles(project.source))
      current.set(`${project.destination}/${relative}`, file);
  const changed =
    current.size !== snapshot.files.size ||
    [...current].some(([relative, file]) => {
      const earlier = snapshot.files.get(relative);
      return !earlier || earlier.path !== file.path || !sameFile(earlier.info, file.info);
    });
  if (changed)
    throw new Error('Les données VS Code ont changé pendant la copie. Ferme VS Code et réessaie.');
  for (const file of snapshot.inputs.values()) {
    const info = await inspectEntry(file.path);
    if (!info?.isFile() || !sameFile(info, file.info))
      throw new Error('Les préférences VS Code ont changé pendant la copie.');
  }
  for (const file of snapshot.missingInputs)
    if (await inspectEntry(file))
      throw new Error('Les données VS Code ont changé pendant la copie.');
}

async function stageManifest(stage: string) {
  const files: z.infer<typeof manifestSchema>['files'] = [];
  const scan = async (root: string, prefix: string) => {
    for (const name of (await readdir(root)).sort()) {
      const relative = prefix + name;
      const file = path.join(root, name);
      const info = await inspectEntry(file);
      if (!info) throw new Error('La copie temporaire KerAI a changé pendant sa vérification.');
      if (info.isDirectory()) await scan(file, relative + '/');
      else files.push({ path: relative, ...(await describeFile({ path: file, info })) });
    }
  };
  await scan(stage, '');
  return files;
}

async function prepareStage(target: string): Promise<string> {
  const parent = path.dirname(target);
  const prefix = `.kerai-migration-${digest(target).slice(0, 24)}-`;
  // The target lease allows us to remove our own abandoned copies after a forced stop.
  for (const entry of await readdir(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
    const directory = path.join(parent, entry.name);
    const marker = path.join(directory, 'destination');
    let owner: string | undefined;
    try {
      const info = await scopedEntry(parent, `${entry.name}/destination`);
      if (info?.isFile())
        owner = (await readSnapshot({ path: marker, info }, 16 * 1024)).toString();
    } catch {
      // An unknown directory or damaged marker is left alone.
    }
    if (owner === target) await rm(directory, { recursive: true, force: true });
  }
  const container = await mkdtemp(path.join(parent, prefix));
  try {
    await writeSnapshot(path.join(container, 'destination'), target);
    return container;
  } catch (error) {
    await rm(container, { recursive: true, force: true });
    throw error;
  }
}

export async function importVsCodeMigration(
  unresolved: MigrationImportOptions,
): Promise<MigrationResult> {
  const options = await normalizeOptions(unresolved);
  const { source, targetDirectory } = options;
  const targetLease = new WorkspaceLease(
    process.platform === 'win32' ? targetDirectory.toLowerCase() : targetDirectory,
  );
  await targetLease.acquire();
  try {
    const status = await targetStatus(options);
    if (status.existing) return status.existing;
    if (status.status !== 'ready')
      throw new Error(
        'Les données desktop existantes seront conservées. Choisis une destination vide.',
      );
    await unresolved.assertIdle();
    const sourceRoots = new Set([source.storagePath, path.resolve(unresolved.source.storagePath)]);
    // VS Code's fsPath can spell the drive with a lowercase letter, unlike realpath().
    if (process.platform === 'win32')
      for (const root of [...sourceRoots])
        sourceRoots.add(root.replace(/^[A-Z]:/, (drive) => drive.toLowerCase()));
    const sourceLeases = [...sourceRoots].map(
      (root) => new WorkspaceLease(path.join(root, 'cockpit', 'home')),
    );
    try {
      for (const lease of sourceLeases) await lease.acquire();
      const snapshot = await collectSnapshot(options);
      const parent = path.dirname(targetDirectory);
      await mkdir(parent, { recursive: true, mode: 0o700 });
      if (path.relative(await realpath(parent), parent) !== '')
        throw new Error('La destination de la migration a changé.');
      const container = await prepareStage(targetDirectory);
      const stage = path.join(container, 'data');
      try {
        for (const [relative, file] of snapshot.files) {
          const output = path.join(stage, relative);
          const sourceFile = await describeFile(file, output);
          const info = (await inspectEntry(output))!;
          const copied = await describeFile({ path: output, info });
          if (copied.sha256 !== sourceFile.sha256 || copied.bytes !== sourceFile.bytes)
            throw new Error('La copie des données KerAI a échoué à la vérification.');
        }
        for (const project of snapshot.projects)
          await checkProjectSnapshot(project, snapshot.projects, {
            output: path.join(stage, project.destination),
          });
        if (snapshot.files.has('cockpit/projects.json')) {
          for (const project of snapshot.catalog.projects) delete project.storagePath;
          await writeSnapshot(
            path.join(stage, 'cockpit/projects.json'),
            JSON.stringify(snapshot.catalog, null, 2) + '\n',
            true,
          );
        }
        await validateStagedStorage(stage, snapshot.projects, {
          assertOutsideTarget: async (root) => {
            await assertOutsideRoot(root, targetDirectory);
          },
          onUnverifiedWorktree: (title) =>
            snapshot.summary.warnings.push(
              `Le worktree de la session « ${title} » reste à son chemin d’origine. Vérifie sa présence, sa branche et son rattachement au dépôt avant d’y travailler.`,
            ),
        });
        await writeSnapshot(
          path.join(stage, VS_CODE_MIGRATION_PREFERENCES),
          JSON.stringify(snapshot.preferences, null, 2) + '\n',
        );
        const files = await stageManifest(stage);
        const summary: Summary = {
          projects: snapshot.summary.projects,
          warnings: snapshot.summary.warnings,
          fileCount: files.length,
          totalBytes: files.reduce((total, file) => total + file.bytes, 0),
        };
        await writeSnapshot(
          path.join(stage, VS_CODE_MIGRATION_MANIFEST),
          JSON.stringify(
            {
              version: 1,
              importedAt: new Date().toISOString(),
              sourceStoragePath: source.storagePath,
              summary,
              files,
            },
            null,
            2,
          ) + '\n',
        );

        await unresolved.assertIdle();
        await verifySource(snapshot, options);
        if ((await targetStatus(options)).status !== 'ready')
          throw new Error(
            'La destination contient désormais des données. Elles ont été conservées.',
          );
        const wasEmpty = !!(await inspectEntry(targetDirectory));
        if (wasEmpty) await rmdir(targetDirectory);
        try {
          await rename(stage, targetDirectory);
        } catch (error) {
          if (wasEmpty) await mkdir(targetDirectory, { mode: 0o700 }).catch(() => undefined);
          throw error;
        }
        return {
          ...snapshot.summary,
          ...summary,
          status: 'imported',
          manifestPath: path.join(targetDirectory, VS_CODE_MIGRATION_MANIFEST),
        };
      } finally {
        await rm(container, { recursive: true, force: true });
      }
    } finally {
      await Promise.all(sourceLeases.map((lease) => lease.release()));
    }
  } finally {
    await targetLease.release();
  }
}
