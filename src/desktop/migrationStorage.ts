import { readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { dashboardConfigSchema } from '../core/dashboardSchemas';
import { discussionStoreSchema } from '../core/discussionSchemas';
import { navigationCaptureSchema } from '../core/navigationSchemas';
import { taskDraftSchema } from '../core/taskDrafts';
import { Store } from '../core/store';
import { FeatureWorkspace } from '../host/FeatureWorkspace';
import { NavigationStore } from '../host/NavigationStore';
import { isSensitivePath } from '../host/PolicyEngine';
import { QuestService } from '../host/QuestService';
import { RewardService } from '../host/RewardService';
import { digest, sessionDirectory } from '../host/SessionFiles';
import { allFeatures } from '../shared/subplans';
import {
  describeFile,
  inspectEntry,
  readSnapshot,
  scopedEntry,
  within,
  writeSnapshot,
  type SnapshotFile,
} from './migrationFiles';

const hash = '[a-f0-9]{64}';
const id = '[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}';
const hashedSession = `sessions/${hash}`;
const qualityDirectory = new RegExp(`^quality(?:/${id})?$`);
const projectFiles = [
  '^state\\.json$',
  `^${hashedSession}/(?:state-${hash}\\.json|pair-${hash}\\.json|traces\\.jsonl|trace-recovery/${hash}\\.json)$`,
  `^${hashedSession}/(?:preview/(?:manifest|part-\\d+)\\.json|observations/${id}/(?:dossier/(?:manifest|part-\\d+)\\.json|calls/${id}\\.(?:input|output)\\.json))$`,
  `^deletions/${hash}\\.json$`,
  `^workspaces/(?:${id}/)?(?:manifests/${id}\\.json|objects/${hash})$`,
  `^(?:projects/${id}/)?existing-changes/${id}/(?:manifest\\.json|\\d+\\.bin)$`,
  `^quality/(?:${id}/)?${hash}\\.(?:png|jpg|zip)$`,
  '^devops/devops\\.json$',
  '^navigation/(?:captures|evaluation|index/anchors)\\.json$',
  '^navigation/browser/navigation/browser-recovery\\.json$',
  `^navigation/browser/navigation/objects/${hash}\\.png$`,
  `^navigation/library/navigation/(?:catalog\\.json|indexes/search\\.json|revisions/${hash}\\.json|contributions/${id}\\.json|runs/${id}/manifest\\.json)$`,
].map((pattern) => new RegExp(pattern));
const projectDirectories = [
  '^sessions$',
  `^${hashedSession}$`,
  `^${hashedSession}/(?:preview|trace-recovery|observations(?:/${id}(?:/(?:dossier|calls))?)?)$`,
  '^deletions$',
  `^workspaces(?:/${id})?(?:/(?:manifests|objects))?$`,
  `^(?:projects(?:/${id}(?:/existing-changes(?:/${id})?)?)|existing-changes(?:/${id})?)$`,
  `^quality(?:/${id})?$`,
  '^devops$',
  '^navigation(?:/index|/browser(?:/navigation(?:/objects)?)?)?$',
  `^navigation/library(?:/navigation(?:/(?:indexes|revisions|contributions|runs(?:/${id})?))?)?$`,
].map((pattern) => new RegExp(pattern));

export interface ProjectSnapshot {
  source: string;
  destination: string;
  target: string;
  files: Map<string, SnapshotFile>;
  repository?: string;
}

export async function collectProjectFiles(source: string): Promise<Map<string, SnapshotFile>> {
  const files = new Map<string, SnapshotFile>();
  const walk = async (directory: string, prefix: string) => {
    for (const name of (await readdir(directory)).sort()) {
      const relative = prefix + name;
      const eligibleFile = projectFiles.some((pattern) => pattern.test(relative));
      const eligibleDirectory = projectDirectories.some((pattern) => pattern.test(relative));
      if (!eligibleFile && !eligibleDirectory) continue;
      const file = path.join(directory, name);
      const info = await inspectEntry(file);
      if (eligibleDirectory && info?.isDirectory()) await walk(file, relative + '/');
      else if (eligibleFile && info?.isFile()) files.set(relative, { path: file, info });
      else if (eligibleFile) throw new Error(`Fichier KerAI irrégulier : ${name}.`);
    }
  };
  await walk(source, '');
  return files;
}

export async function jsonSnapshot(file: SnapshotFile): Promise<unknown> {
  const bytes = await readSnapshot(file, 512 * 1024 * 1024);
  return parseStoredJson(bytes, path.basename(file.path));
}

function parseStoredJson(bytes: Buffer, name: string): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error(`Fichier KerAI illisible : ${name}.`);
  }
}

const stateSchema = z
  .object({
    schemaVersion: z.number().int().min(0).max(17),
    entries: z
      .array(z.object({ id: z.string(), hash: z.string().regex(/^[a-f0-9]{64}$/) }))
      .optional(),
  })
  .passthrough();
const checkpointManifestSchema = z.object({
  files: z.record(
    z.string(),
    z.object({
      hash: z.string().regex(/^[a-f0-9]{64}$/),
      size: z.number().int().nonnegative(),
      git: z.object({ oid: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/) }).optional(),
    }),
  ),
});
const existingChangesManifest = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      backup: z.string().regex(/^\d+\.bin$/),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  ),
});

function assertSafeCheckoutFile(file: string) {
  if (
    /[\\:\0]/.test(file) ||
    isSensitivePath(file) ||
    file.split('/').some((component) => !component || component === '..' || component === '.')
  )
    throw new Error('Une sauvegarde KerAI référence un fichier protégé ou un chemin invalide.');
}

function validateJson<T>(schema: z.ZodType<T>, value: unknown, name: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Fichier KerAI invalide : ${name}.`);
  return result.data;
}

export async function validateCockpitFile(relative: string, file: SnapshotFile) {
  const schemas: Record<string, z.ZodType> = {
    'cockpit/dashboard.json': z.object({ config: dashboardConfigSchema }),
    'cockpit/discussions.json': discussionStoreSchema,
    'task-drafts/drafts.json': z.array(taskDraftSchema).max(100),
  };
  const decoded = await jsonSnapshot(file);
  if (schemas[relative]) validateJson(schemas[relative], decoded, path.basename(relative));
}

const secretField =
  /^(?:api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|bearer[_-]?token|password|credential[s]?|secret[s]?|pat|token|cookie[s]?)$/i;

function assertUncredentialedDevOps(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(assertUncredentialedDevOps);
  } else if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      if (secretField.test(key))
        throw new Error(
          'Un champ de connexion inattendu a été trouvé dans le fichier Azure DevOps. Original conservé.',
        );
      assertUncredentialedDevOps(nested);
    }
  }
}

const isCaptureObject = (value: Record<string, unknown>) =>
  typeof value.path === 'string' &&
  typeof value.sha256 === 'string' &&
  typeof value.bytes === 'number' &&
  typeof value.applicationId === 'string';

function locateReference(
  projects: ProjectSnapshot[],
  value: string,
  family: RegExp,
  acceptTarget = false,
) {
  if (!path.isAbsolute(value)) throw new Error('Une référence interne KerAI doit être absolue.');
  for (const candidate of projects) {
    const root = within(candidate.source, value)
      ? candidate.source
      : acceptTarget && within(candidate.target, value)
        ? candidate.target
        : undefined;
    if (!root) continue;
    const relative = path.relative(root, value).split(path.sep).join('/');
    if (!family.test(relative)) break;
    return { relative, file: path.join(candidate.target, relative), files: candidate.files };
  }
  throw new Error('Une référence interne KerAI pointe hors du stockage sélectionné.');
}

export async function checkProjectSnapshot(
  project: ProjectSnapshot,
  projects: ProjectSnapshot[],
  options: { output?: string; checkWorktreePath?: (worktree: string) => Promise<void> } = {},
): Promise<void> {
  const { output, checkWorktreePath } = options;
  const { files } = project;
  let state: z.infer<typeof stateSchema> | undefined;
  const activeFragments = new Map<string, string>();
  const moveFragments = new Map<string, string>();
  const verified = new Map<SnapshotFile, { bytes: number; sha256: string }>();

  const verify = async (file: SnapshotFile | undefined, sha256: string, length?: number) => {
    if (!file) throw new Error('Objet référencé par KerAI introuvable. Original conservé.');
    const descriptor = verified.get(file) ?? (await describeFile(file));
    verified.set(file, descriptor);
    if (descriptor.sha256 !== sha256 || (length !== undefined && descriptor.bytes !== length))
      throw new Error('Objet KerAI altéré : empreinte invalide. Original conservé.');
  };

  const stateFile = files.get('state.json');
  if (stateFile) {
    state = validateJson(stateSchema, await jsonSnapshot(stateFile), 'state.json');
    if (state.schemaVersion >= 5) {
      if (
        !state.entries ||
        new Set(state.entries.map((entry) => entry.id)).size !== state.entries.length
      )
        throw new Error('Index des sessions KerAI invalide.');
      const deleted = new Set<string>();
      for (const [relative, file] of files)
        if (relative.startsWith('deletions/')) {
          const value = validateJson(
            z.object({
              featureId: z.string(),
              children: z.array(z.object({ featureId: z.string() })).optional(),
            }),
            await jsonSnapshot(file),
            'suppressions de sessions',
          );
          deleted.add(value.featureId);
          for (const child of value.children ?? []) deleted.add(child.featureId);
        }
      for (const entry of state.entries) {
        const relative = `${sessionDirectory(entry.id)}/state-${entry.hash}.json`;
        if (deleted.has(entry.id)) continue;
        await verify(files.get(relative), entry.hash);
        activeFragments.set(relative, entry.id);
      }
    }
  } else if ([...files.keys()].some((relative) => /^sessions\/.*\/state-/.test(relative))) {
    throw new Error(
      'Index state.json introuvable pour les sessions enregistrées. Original conservé.',
    );
  }

  const relocate = async (value: unknown): Promise<boolean> => {
    if (Array.isArray(value)) {
      let changed = false;
      for (const item of value) changed = (await relocate(item)) || changed;
      return changed;
    }
    if (!value || typeof value !== 'object') return false;
    const record = value as Record<string, unknown>;
    let changed = false;
    if (isCaptureObject(record)) {
      const receipt = validateJson(navigationCaptureSchema, record, 'capture de navigation');
      const media = locateReference(
        projects,
        receipt.path,
        new RegExp(`^navigation/browser/navigation/objects/${hash}\\.png$`),
      );
      if (path.basename(media.relative) !== receipt.sha256 + '.png')
        throw new Error('Nom de capture KerAI incompatible avec son empreinte.');
      await verify(media.files.get(media.relative), receipt.sha256, receipt.bytes);
      record.path = media.file;
      changed = true;
    }
    if (typeof record.existingChangesBackup === 'string') {
      const backups = [];
      for (const file of record.existingChangesBackup.split('\n')) {
        const backup = locateReference(
          projects,
          file,
          new RegExp(`^(?:projects/${id}/)?existing-changes/${id}$`),
        );
        if (!backup.files.has(backup.relative + '/manifest.json'))
          throw new Error('Manifeste de sauvegarde des modifications introuvable.');
        backups.push(backup.file);
      }
      record.existingChangesBackup = backups.join('\n');
      changed = true;
    }
    if (typeof record.qualityStoragePath === 'string') {
      record.qualityStoragePath = locateReference(
        projects,
        record.qualityStoragePath,
        qualityDirectory,
      ).file;
      changed = true;
    }
    if (checkWorktreePath && record.worktree && typeof record.worktree === 'object') {
      const { path: root } = record.worktree as { path?: unknown };
      if (typeof root === 'string') await checkWorktreePath(root);
    }
    for (const nested of Object.values(record)) changed = (await relocate(nested)) || changed;
    return changed;
  };

  // Only runtime path fields move. Repository roots and historical prose keep their original provenance.
  for (const [relative, file] of files) {
    if (/^quality\//.test(relative)) await verify(file, path.basename(relative).slice(0, 64));
    if (relative === 'state.json' || !relative.endsWith('.json')) continue;
    const value = await jsonSnapshot(file);
    if (relative === 'devops/devops.json') assertUncredentialedDevOps(value);
    if (relative === 'navigation/captures.json') {
      validateJson(z.array(navigationCaptureSchema).max(1000), value, 'captures de navigation');
      if ((await relocate(value)) && output)
        await writeSnapshot(path.join(output, relative), JSON.stringify(value) + '\n', true);
    }
    const owner = activeFragments.get(relative);
    // Frozen pair inputs are checked byte for byte by Store.load for v5/v6.
    if (owner !== undefined) {
      if ((value as { id?: unknown } | null)?.id !== owner)
        throw new Error('Identité de session KerAI incohérente.');
      if ((await relocate(value)) && output) {
        const encoded = JSON.stringify(value) + '\n';
        const destination = path.join(output, relative);
        const nextHash = digest(encoded);
        moveFragments.set(relative, nextHash);
        const next = path.join(output, sessionDirectory(owner), `state-${nextHash}.json`);
        if (next !== destination) {
          const info = await inspectEntry(next);
          if (info) {
            if ((await describeFile({ path: next, info })).sha256 !== nextHash)
              throw new Error('Empreinte de session KerAI incohérente.');
            await rm(destination);
          } else {
            await writeSnapshot(destination, encoded, true);
            await rename(destination, next);
          }
        }
      }
    }
    if (/^workspaces\/(?:[^/]+\/)?manifests\//.test(relative)) {
      const manifest = validateJson(checkpointManifestSchema, value, 'manifeste de checkpoint');
      const prefix = relative.slice(0, relative.lastIndexOf('/manifests/'));
      for (const [name, object] of Object.entries(manifest.files)) {
        assertSafeCheckoutFile(name);
        if (!object.git)
          await verify(files.get(`${prefix}/objects/${object.hash}`), object.hash, object.size);
      }
    }
    if (/^(?:projects\/[^/]+\/)?existing-changes\/.+\/manifest\.json$/.test(relative)) {
      const manifest = validateJson(existingChangesManifest, value, 'manifeste de sauvegarde');
      const prefix = relative.slice(0, relative.lastIndexOf('/'));
      for (const backup of manifest.files) {
        assertSafeCheckoutFile(backup.path);
        await verify(files.get(`${prefix}/${backup.backup}`), backup.sha256);
      }
    }
  }
  if (state) {
    const changed = await relocate(state);
    for (const entry of state.entries ?? []) {
      const newHash = moveFragments.get(`${sessionDirectory(entry.id)}/state-${entry.hash}.json`);
      if (newHash) entry.hash = newHash;
    }
    if (output && (changed || moveFragments.size))
      await writeSnapshot(path.join(output, 'state.json'), JSON.stringify(state) + '\n', true);
  }
}

export async function validateStagedStorage(
  directory: string,
  projects: ProjectSnapshot[],
  options: {
    assertOutsideTarget: (root: string) => Promise<void>;
    onUnverifiedWorktree: (title: string) => void;
  },
) {
  const cockpit = path.join(directory, 'cockpit');
  const quests = new QuestService(cockpit);
  await quests.initialize();
  const rewards = new RewardService(cockpit, () => quests.snapshot());
  await rewards.initialize();
  if (quests.snapshot().error || rewards.snapshot().error)
    throw new Error('Le stockage des quêtes ou récompenses KerAI est invalide.');
  for (const project of projects) {
    const root = path.join(directory, project.destination);
    const store = new Store(root);
    const state = await store.load();
    const workspace = project.repository
      ? new FeatureWorkspace(project.repository, path.join(root, 'workspaces'))
      : undefined;
    const validations = new Map<string, boolean>();
    let relocated = false;
    for (const feature of allFeatures(state.features)) {
      // Loading v5/v6 builds the live pair snapshot from its immutable frozen input.
      for (const attempt of feature.steps.flatMap((step) => step.attempts)) {
        const snapshot = attempt.pair?.snapshot;
        if (!snapshot?.qualityStoragePath) continue;
        const reference = locateReference(
          projects,
          snapshot.qualityStoragePath,
          qualityDirectory,
          true,
        );
        if (reference.file === snapshot.qualityStoragePath) continue;
        snapshot.qualityStoragePath = reference.file;
        relocated = true;
      }
      for (const binding of feature.projects ?? []) await options.assertOutsideTarget(binding.path);
      if (!feature.worktree) continue;
      await options.assertOutsideTarget(feature.worktree.path);
      const key = JSON.stringify([
        feature.worktree.path,
        feature.branch,
        feature.worktree.ownerFeatureId ?? feature.id,
      ]);
      if (!validations.has(key))
        validations.set(
          key,
          !!workspace &&
            (await workspace.validate(feature).then(
              () => true,
              () => false,
            )),
        );
      if (!validations.get(key)) options.onUnverifiedWorktree(feature.title);
    }
    if (relocated) await store.save(state.features, state.settings, state.memory);
    if (await scopedEntry(root, 'navigation/library/navigation/catalog.json'))
      await new NavigationStore(path.join(root, 'navigation', 'library')).load();
  }
}
