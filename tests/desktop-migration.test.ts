import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyLaunch } from '../src/core/context';
import { AgentRegistry } from '../src/core/registry';
import { defaultSettings, Store } from '../src/core/store';
import { WorkflowEngine } from '../src/core/workflow';
import {
  discoverVsCodeSources,
  importVsCodeMigration,
  inspectVsCodeMigration,
  VS_CODE_MIGRATION_MANIFEST,
  VS_CODE_MIGRATION_PREFERENCES,
  type MigrationOptions,
} from '../src/desktop/migration';
import { ProjectCatalog } from '../src/host/ProjectCatalog';
import { FeatureWorkspace } from '../src/host/FeatureWorkspace';
import { QuestService } from '../src/host/QuestService';
import { digest, sessionDirectory } from '../src/host/SessionFiles';
import { TaskDraftStore } from '../src/host/TaskDraftStore';
import { WorkspaceLease } from '../src/host/WorkspaceLease';
import { defaultDashboardConfig } from '../src/shared/dashboard';
import { DRAGON_BALL_UNLOCK_KEY } from '../src/shared/dragonBall';

const tempDirectories: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});
const extensionFolder = 'MattDevBzh.feature-studio';
const now = '2026-12-02T10:00:00.000Z';
const execute = promisify(execFile);

async function put(file: string, value: string | Buffer) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, value);
}
async function putJson(file: string, value: unknown) {
  await put(file, JSON.stringify(value) + '\n');
}
async function readJson(file: string) {
  return JSON.parse(await readFile(file, 'utf8'));
}

async function fixture({ legacy = false } = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'kerai-migration-')));
  tempDirectories.push(directory);
  const user = path.join(directory, 'Code', 'User');
  const profile = path.join(user, 'profiles', 'work');
  const storagePath = path.join(profile, 'globalStorage', extensionFolder);
  const workspaceStoragePath = path.join(user, 'workspaceStorage');
  const repository = path.join(directory, 'project');
  const worktree = path.join(directory, 'worktree');
  const targetDirectory = path.join(directory, 'desktop', 'data');
  await Promise.all([mkdir(repository), mkdir(worktree)]);
  const id = randomUUID();
  const catalog = path.join(storagePath, 'cockpit', 'projects.json');
  const projectStoragePath = legacy
    ? path.join(
        workspaceStoragePath,
        '12345abcdef',
        extensionFolder,
        'studio',
        digest(repository).slice(0, 24),
      )
    : path.join(storagePath, 'cockpit', 'sessions', id);
  await putJson(catalog, {
    version: 1,
    projects: [
      {
        id,
        name: 'Mon projet',
        path: repository,
        ...(legacy ? { storagePath: projectStoragePath } : {}),
      },
    ],
    selectedProjectIds: [id],
  });
  await mkdir(projectStoragePath, { recursive: true });
  const source = { label: 'Code · travail', storagePath };
  const options: MigrationOptions = { source, targetDirectory };
  const run = (assertIdle: () => void | Promise<void> = () => {}) =>
    importVsCodeMigration({ ...options, assertIdle });
  return {
    directory,
    user,
    profile,
    repository,
    worktree,
    catalog,
    id,
    projectStoragePath,
    options,
    run,
  };
}

async function createSession(data: Awaited<ReturnType<typeof fixture>>) {
  const registry = new AgentRegistry(
    data.repository,
    path.resolve('defaults'),
    path.join(data.directory, 'personal'),
  );
  const workflow = (await registry.load()).workflows.find(({ id }) => id === 'single')!;
  return new WorkflowEngine().createFeature(workflow, {
    title: 'Une session',
    description: 'Un historique',
  });
}

async function addSession(data: Awaited<ReturnType<typeof fixture>>) {
  const feature = await createSession(data);
  feature.archived = true;
  feature.branch = 'isolated-test';
  feature.worktree = {
    path: data.worktree,
    branch: 'isolated-test',
    baseBranch: 'main',
    baseCommit: 'a'.repeat(40),
    createdAt: now,
  };
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const media = 'navigation/browser/navigation/objects/' + digest(bytes) + '.png';
  const capture = {
    id: 'capture-1',
    applicationId: 'application-1',
    path: path.join(data.projectStoragePath, media),
    sha256: digest(bytes),
    bytes: bytes.length,
    url: 'https://example.test',
    createdAt: now,
  };
  const attempt = randomUUID();
  const backupDirectory = `existing-changes/${attempt}`;
  const backup = path.join(data.projectStoragePath, backupDirectory);
  const previous = 'modification approuvée';
  await put(path.join(backup, '0.bin'), previous);
  await putJson(path.join(backup, 'manifest.json'), {
    workspace: data.worktree,
    attemptId: attempt,
    createdAt: now,
    files: [{ path: 'README.md', sha256: digest(previous), backup: '0.bin', mode: 0o644 }],
  });
  feature.steps[0].attempts.push({
    id: attempt,
    status: 'failed',
    startedAt: now,
    finishedAt: now,
    feedback: '',
    logs: [],
    questions: [],
    answers: {},
    changedFiles: [],
    existingChangesBackup: backup,
  });
  feature.navigationInitialCapture = capture;
  await put(path.join(data.projectStoragePath, media), bytes);
  await putJson(path.join(data.projectStoragePath, 'navigation', 'captures.json'), [capture]);
  await new Store(data.projectStoragePath).save([feature], defaultSettings);
  const trace = `${sessionDirectory(feature.id)}/traces.jsonl`;
  await putJson(path.join(data.projectStoragePath, trace), {
    id: 'event-1',
    at: now,
    type: 'text',
    data: 'Test',
  });
  const object = Buffer.alloc(240_000, 'point de contrôle privé');
  const checkpointBlob = `workspaces/objects/${digest(object)}`;
  await put(path.join(data.projectStoragePath, checkpointBlob), object);
  await putJson(
    path.join(data.projectStoragePath, 'workspaces', 'manifests', randomUUID() + '.json'),
    {
      version: 2,
      featureId: feature.id,
      root: data.worktree,
      files: {
        'README.md': { hash: digest(object), size: object.length, mode: 0o644, binary: false },
      },
    },
  );
  return { feature, media, trace, checkpointBlob, backupDirectory };
}

describe('migration du stockage KerAI depuis VS Code', () => {
  it('découvre le profil, restaure le stockage historique et conserve les dépôts et worktrees', async () => {
    const f = await fixture({ legacy: true });
    const session = await addSession(f);
    const source = f.options.source.storagePath;
    await mkdir(f.options.targetDirectory, { recursive: true });
    const repositoryFile = path.join(f.repository, 'README.md');
    await put(repositoryFile, 'Dépôt');
    await put(path.join(f.worktree, 'worktree.txt'), 'Worktree');
    await putJson(path.join(f.user, 'settings.json'), {
      'featureStudio.defaultModel': 'default-profile-model',
      'featureStudio.appearance.theme': 'auto',
    });
    await put(
      path.join(f.profile, 'settings.json'),
      `{
      // Les réglages de VS Code sont du JSONC.
      "featureStudio.appearance.theme": "minuit",
      "featureStudio.appearance.zoom": 125,
      "featureStudio.favoriteAgentIds": ["mon-agent"],
      "featureStudio.cliPath": "/ancien/cli",
      "featureStudio.password": "secret-settings",
      "someExtension.accessToken": "unknown-setting",
    }`,
    );
    const stateExportPath = path.join(f.directory, 'transition.json');
    f.options.source = { ...f.options.source, stateExportPath };
    await putJson(stateExportPath, {
      version: 1,
      settings: { 'appearance.livingHq': true, bearerToken: 'hidden' },
      globalState: { [DRAGON_BALL_UNLOCK_KEY]: true, 'azure.pat': 'secret-global' },
      views: {
        cockpit: {
          featureId: session.feature.id,
          pairDrafts: { demo: 'à reprendre' },
          password: 'secret-view',
        },
      },
    });
    await putJson(path.join(source, 'cockpit', 'dashboard.json'), {
      config: defaultDashboardConfig(),
      revision: 3,
    });
    await putJson(path.join(source, 'cockpit', 'discussions.json'), {
      version: 1,
      discussions: [],
    });
    await putJson(path.join(source, 'cockpit', 'quests.json'), {
      version: 1,
      seen: {},
      completed: {},
    });
    await putJson(path.join(source, 'cockpit', 'rewards.json'), {
      version: 1,
      title: null,
      celebration: null,
      mascot: null,
    });
    const draftId = randomUUID();
    await new TaskDraftStore(path.join(source, 'task-drafts')).change(draftId, 0, {
      id: draftId,
      title: 'À finir',
      description: '',
      isolated: false,
      projectIds: [f.id],
      permissionMode: 'manual',
      starter: 'custom',
      revision: 0,
      updatedAt: now,
      images: [],
    });
    const ignored = [
      path.join(source, 'state.vscdb'),
      path.join(source, 'copilot-runtime', 'launch-secret', 'config.json'),
      path.join(f.projectStoragePath, 'navigation/browser/browser-profiles/hash/Default/Cookies'),
      path.join(f.projectStoragePath, 'devops/credentials.json'),
      path.join(f.projectStoragePath, 'devops/.env'),
    ];
    for (const file of ignored) await put(file, 'should-not-be-imported');

    expect(await discoverVsCodeSources({ userDirectories: [f.user] })).toEqual([
      expect.objectContaining({
        label: 'Code · profil work',
        storagePath: source,
        settingsPath: path.join(f.profile, 'settings.json'),
      }),
    ]);
    const before = await readFile(f.catalog);
    const preview = await inspectVsCodeMigration(f.options);
    expect(preview).toMatchObject({
      status: 'ready',
      projects: [{ id: f.id, legacy: true, storageAvailable: true }],
      settings: {
        'appearance.theme': 'guilde-sombre',
        'appearance.zoom': 125,
        'appearance.livingHq': true,
        defaultModel: 'default-profile-model',
      },
      globalState: { [DRAGON_BALL_UNLOCK_KEY]: true },
    });
    expect(await readdir(f.options.targetDirectory)).toEqual([]);
    expect(JSON.stringify(preview)).not.toMatch(
      /secret-settings|secret-global|secret-view|unknown-setting|bearerToken/,
    );
    const idle = vi.fn();
    const result = await f.run(idle);
    expect(result.status).toBe('imported');
    expect(idle).toHaveBeenCalledTimes(2);
    expect(await readFile(f.catalog)).toEqual(before);
    const destination = f.options.targetDirectory;
    const catalog = new ProjectCatalog(path.join(destination, 'cockpit'));
    expect(await catalog.load()).toEqual({
      version: 1,
      projects: [{ id: f.id, name: 'Mon projet', path: f.repository }],
      selectedProjectIds: [f.id],
    });
    const targetProject = catalog.storage(catalog.state.projects[0]);
    const loaded = await new Store(targetProject).load();
    expect(loaded.features[0]).toMatchObject({
      id: session.feature.id,
      archived: true,
      worktree: { path: f.worktree },
      navigationInitialCapture: { path: path.join(targetProject, session.media) },
    });
    expect(loaded.features[0].steps[0].attempts[0].existingChangesBackup).toBe(
      path.join(targetProject, session.backupDirectory),
    );
    expect(await readFile(path.join(targetProject, session.backupDirectory, '0.bin'), 'utf8')).toBe(
      'modification approuvée',
    );
    expect((await readJson(path.join(targetProject, 'navigation', 'captures.json')))[0].path).toBe(
      path.join(targetProject, session.media),
    );
    for (const relative of [session.media, session.trace, session.checkpointBlob])
      expect(await readFile(path.join(targetProject, relative))).toEqual(
        await readFile(path.join(f.projectStoragePath, relative)),
      );
    expect(await readFile(repositoryFile, 'utf8')).toBe('Dépôt');
    expect(await readFile(path.join(f.worktree, 'worktree.txt'), 'utf8')).toBe('Worktree');
    expect(
      (await new Store(f.projectStoragePath).load()).features[0].navigationInitialCapture?.path,
    ).toBe(path.join(f.projectStoragePath, session.media));
    const quests = new QuestService(path.join(destination, 'cockpit'));
    await quests.initialize();
    expect(quests.snapshot().trophies).toBe(0);
    expect((await new TaskDraftStore(path.join(destination, 'task-drafts')).list())[0].id).toBe(
      draftId,
    );
    const preferences = await readJson(path.join(destination, VS_CODE_MIGRATION_PREFERENCES));
    expect(preferences.views.cockpit).toEqual({
      featureId: session.feature.id,
      pairDrafts: { demo: 'à reprendre' },
    });
    const manifest = await readJson(result.manifestPath);
    for (const entry of manifest.files) {
      const data = await readFile(path.join(destination, entry.path));
      expect(digest(data)).toBe(entry.sha256);
      expect(data.length).toBe(entry.bytes);
      expect(data.includes('should-not-be-imported')).toBe(false);
    }

    const personal = path.join(destination, 'desktop-personal.json');
    await put(personal, '{"addedAfterImport":true}');
    expect((await f.run()).status).toBe('already-imported');
    expect(await readFile(personal, 'utf8')).toContain('addedAfterImport');
    expect(await inspectVsCodeMigration(f.options)).toMatchObject({ status: 'already-imported' });
  });

  it('conserve un point de restauration utilisable dans un vrai worktree Git', async () => {
    const f = await fixture({ legacy: true });
    const git = (...args: string[]) => execute('git', args, { cwd: f.repository });
    const projectFile = path.join(f.repository, 'fichier.txt');
    await git('init', '-b', 'main');
    await git('config', 'core.autocrlf', 'false');
    await put(projectFile, 'version Git\n');
    await git('add', 'fichier.txt');
    await git(
      '-c',
      'user.name=KerAI Test',
      '-c',
      'user.email=kerai@example.invalid',
      'commit',
      '-m',
      'Initial',
    );
    const feature = await createSession(f);
    const source = new FeatureWorkspace(
      f.repository,
      path.join(f.projectStoragePath, 'workspaces'),
    );
    feature.worktree = await source.createWorktree(feature);
    feature.branch = feature.worktree.branch;
    const worktreeFile = path.join(feature.worktree.path, 'fichier.txt');
    await put(worktreeFile, 'version au point de contrôle\n');
    const checkpoint = await source.capture(feature, {
      kind: 'manual',
      label: 'Avant modification',
    });
    feature.checkpoints = [checkpoint];
    await new Store(f.projectStoragePath).save([feature], defaultSettings);
    await put(worktreeFile, 'version après le point de contrôle\n');

    const imported = await f.run();
    expect(imported.warnings).not.toContainEqual(expect.stringContaining('Vérifie sa présence'));
    const project = path.join(f.options.targetDirectory, 'cockpit', 'sessions', f.id);
    const desktop = new FeatureWorkspace(f.repository, path.join(project, 'workspaces'));
    const [session] = (await new Store(project).load()).features;
    expect(await desktop.validate(session)).toBe(feature.worktree.path);
    const comparison = await desktop.compare(session, checkpoint.id);
    await desktop.restore(
      session,
      checkpoint.id,
      ['fichier.txt'],
      comparison.fingerprint,
      async (backup) => {
        session.checkpoints!.push(backup);
      },
    );
    expect(await readFile(worktreeFile, 'utf8')).toBe('version au point de contrôle\n');
    expect(await readFile(projectFile, 'utf8')).toBe('version Git\n');
  }, 60000);

  it('convertit un stockage monolithique ancien sans modifier le fichier original', async () => {
    const f = await fixture();
    const statePath = path.join(f.projectStoragePath, 'state.json');
    const original = JSON.stringify({
      schemaVersion: 4,
      features: [],
      settings: { defaultModel: 'test-model' },
      memory: [],
    });
    await put(statePath, original);
    expect((await f.run()).status).toBe('imported');
    const project = path.join(f.options.targetDirectory, 'cockpit', 'sessions', f.id);
    expect(await new Store(project).load()).toMatchObject({
      schemaVersion: 17,
      settings: { defaultModel: 'test-model' },
    });
    expect(await readFile(statePath, 'utf8')).toBe(original);
  });

  it('préserve le contexte pair v6 et son empreinte, puis relocalise les chemins actifs', async () => {
    const f = await fixture({ legacy: true });
    const feature = await createSession(f);
    const step = feature.steps[0];
    const previousId = randomUUID();
    const backup = `existing-changes/${previousId}`;
    const sourceBackup = path.join(f.projectStoragePath, backup);
    const payload = 'fichiers humains approuvés';
    await put(path.join(sourceBackup, '0.bin'), payload);
    await putJson(path.join(sourceBackup, 'manifest.json'), {
      workspace: f.repository,
      attemptId: previousId,
      createdAt: now,
      files: [{ path: 'README.md', sha256: digest(payload), backup: '0.bin', mode: 0o644 }],
    });
    const attemptDetails = {
      startedAt: now,
      feedback: '',
      logs: [],
      questions: [],
      answers: {},
      changedFiles: [],
    };
    const previous = {
      ...attemptDetails,
      id: previousId,
      finishedAt: now,
      status: 'failed' as const,
      existingChangesBackup: sourceBackup,
    };
    const attempt = { ...attemptDetails, id: randomUUID(), status: 'waiting_input' as const };
    feature.status = 'attention';
    step.attempts = [previous, attempt];
    step.status = 'waiting_input';
    const launch = { ...emptyLaunch(), pairPace: 'batches' };
    const frozen = JSON.stringify({
      feature,
      step,
      attempt,
      agent: {
        id: step.agentId,
        name: 'Agent',
        description: '',
        instructions: '',
        tools: [],
        skills: [],
        source: 'bundled',
        path: '',
      },
      skills: [],
      settings: defaultSettings,
      launch,
      workspacePath: f.repository,
      qualityStoragePath: path.join(f.projectStoragePath, 'quality'),
      preparedPrompt: 'Contexte validé avant la migration',
    });
    const sidecar = `${sessionDirectory(feature.id)}/pair-${digest(attempt.id)}.json`;
    await put(path.join(f.projectStoragePath, sidecar), frozen);
    const pair = {
      pace: 'batches',
      phase: 'paused',
      revision: 1,
      turns: 2,
      organizationApproved: true,
      inputHash: digest(frozen),
      sourceKey: 'contexte-v6',
      sessionIds: ['session-copilot-v6'],
      messages: [{ id: 'm1', at: now, role: 'assistant', content: 'Échange précédent' }],
    };
    const encoded = JSON.stringify({
      ...feature,
      steps: [{ ...step, attempts: [previous, { ...attempt, pair, launch }] }],
    });
    const hash = digest(encoded);
    const fragment = `${sessionDirectory(feature.id)}/state-${hash}.json`;
    await put(path.join(f.projectStoragePath, fragment), encoded);
    await putJson(path.join(f.projectStoragePath, 'state.json'), {
      schemaVersion: 6,
      entries: [{ id: feature.id, hash }],
      settings: defaultSettings,
      memory: [],
    });

    expect(await f.run()).toMatchObject({ status: 'imported' });
    const project = path.join(f.options.targetDirectory, 'cockpit', 'sessions', f.id);
    expect(await readFile(path.join(project, sidecar), 'utf8')).toBe(frozen);
    expect(await readFile(path.join(f.projectStoragePath, sidecar), 'utf8')).toBe(frozen);
    expect(await readFile(path.join(f.projectStoragePath, fragment), 'utf8')).toBe(encoded);
    const loaded = await new Store(project).load();
    expect(loaded.schemaVersion).toBe(17);
    const attempts = loaded.features[0].steps[0].attempts;
    expect(attempts[0].existingChangesBackup).toBe(path.join(project, backup));
    expect(attempts[1].pair).toMatchObject({
      phase: 'interrupted',
      messages: [{ content: 'Échange précédent' }],
      snapshot: {
        prompt: 'Contexte validé avant la migration',
        workspacePath: f.repository,
        qualityStoragePath: path.join(project, 'quality'),
      },
    });
  });

  it('refuse une migration active et deux imports simultanés', async () => {
    const f = await fixture();
    const lease = new WorkspaceLease(path.join(f.options.source.storagePath, 'cockpit', 'home'));
    await lease.acquire();
    try {
      await expect(f.run()).rejects.toThrow(/déjà ouvert/);
    } finally {
      await lease.release();
    }
    let resume!: () => void;
    let acquired!: () => void;
    const paused = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const original = f.run(() => {
      acquired();
      return paused;
    });
    try {
      await reached;
      await expect(f.run()).rejects.toThrow(/déjà ouvert/);
    } finally {
      resume();
      await expect(original).resolves.toMatchObject({ status: 'imported' });
    }
  });

  it('conserve la source et permet de recommencer après un échec juste avant validation', async () => {
    const f = await fixture();
    const currentCatalog = await readFile(f.catalog);
    await mkdir(f.options.targetDirectory, { recursive: true });
    let calls = 0;
    await expect(
      f.run(() => {
        if (++calls === 2) throw new Error('Une opération desktop a commencé.');
      }),
    ).rejects.toThrow('Une opération desktop a commencé.');
    expect(await readdir(f.options.targetDirectory)).toEqual([]);
    expect(await readdir(path.dirname(f.options.targetDirectory))).toEqual(['data']);
    expect(await readFile(f.catalog)).toEqual(currentCatalog);
    expect((await f.run()).status).toBe('imported');
  });

  it('ne remplace jamais des données personnelles présentes', async () => {
    const f = await fixture();
    const existing = path.join(f.options.targetDirectory, 'cockpit', 'projects.json');
    await put(existing, 'projets personnels');
    expect((await inspectVsCodeMigration(f.options)).status).toBe('target-not-empty');
    await expect(f.run()).rejects.toThrow(/destination vide/);
    expect(await readFile(existing, 'utf8')).toBe('projets personnels');
  });

  it('refuse la validation si une donnée source apparaît ou change pendant la copie', async () => {
    const f = await fixture();
    const state = path.join(f.projectStoragePath, 'state.json');
    let checks = 0;
    await expect(
      f.run(async () => {
        if (++checks === 2) await putJson(state, { schemaVersion: 4, features: [], memory: [] });
      }),
    ).rejects.toThrow(/changé pendant la copie/);
    expect(await readJson(state)).toMatchObject({ schemaVersion: 4 });
    await expect(readdir(f.options.targetDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readdir(path.dirname(f.options.targetDirectory))).toEqual([]);
  });

  it('nettoie une copie abandonnée de cette destination au prochain import', async () => {
    const f = await fixture();
    const target = f.options.targetDirectory;
    const prefix = `.kerai-migration-${digest(target).slice(0, 24)}-`;
    const abandoned = path.join(path.dirname(target), prefix + 'interrupted');
    const unknown = path.join(path.dirname(target), prefix + 'unknown');
    await put(path.join(abandoned, 'destination'), target);
    await put(path.join(abandoned, 'data', 'partial.json'), 'copie interrompue');
    await put(path.join(unknown, 'data'), 'personnel');
    expect((await f.run()).status).toBe('imported');
    await expect(readdir(abandoned)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(path.join(unknown, 'data'), 'utf8')).toBe('personnel');
  });

  it('refuse le stockage historique hors périmètre et une destination dans un dépôt', async () => {
    const f = await fixture({ legacy: true });
    const catalog = await readJson(f.catalog);
    catalog.projects[0].storagePath = f.repository;
    await putJson(f.catalog, catalog);
    await expect(f.run()).rejects.toThrow(/hors du workspaceStorage/);
    await expect(
      importVsCodeMigration({
        ...f.options,
        targetDirectory: path.join(f.repository, 'desktop'),
        assertIdle() {},
      }),
    ).rejects.toThrow(/empiète sur un dépôt/);
    expect(await readdir(f.repository)).toEqual([]);
  });

  it('refuse les liens qui remplacent un fichier reconnu', async () => {
    const f = await fixture();
    const secret = path.join(f.directory, 'secret-externe.json');
    await putJson(secret, { token: 'un jeton externe' });
    await symlink(secret, path.join(f.projectStoragePath, 'state.json'), 'file');
    await expect(inspectVsCodeMigration(f.options)).rejects.toThrow(/Lien symbolique/);
    await expect(f.run()).rejects.toThrow(/Lien symbolique/);
    await expect(
      readFile(path.join(f.options.targetDirectory, VS_CODE_MIGRATION_MANIFEST)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('refuse un secret inattendu dans la configuration Azure DevOps sans afficher sa valeur', async () => {
    const f = await fixture();
    const azure = path.join(f.projectStoragePath, 'devops', 'devops.json');
    await putJson(azure, {
      version: 1,
      config: { accessToken: 'une-valeur-confidentielle' },
      links: [],
      history: [],
    });
    await expect(f.run()).rejects.toThrow(
      /^Un champ de connexion inattendu .* Original conservé\.$/,
    );
    expect(await readFile(azure, 'utf8')).toContain('une-valeur-confidentielle');
    await expect(readdir(f.options.targetDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('refuse un fragment de session absent ou altéré et une capture qui sort du stockage', async () => {
    const f = await fixture();
    const s = await addSession(f);
    const index = await readJson(path.join(f.projectStoragePath, 'state.json'));
    const fragment = path.join(
      f.projectStoragePath,
      sessionDirectory(s.feature.id),
      `state-${index.entries[0].hash}.json`,
    );
    const data = await readFile(fragment);
    await rm(fragment);
    await expect(inspectVsCodeMigration(f.options)).rejects.toThrow(/référencé.*introuvable/);
    await put(fragment, '{}');
    await expect(f.run()).rejects.toThrow(/empreinte invalide/);
    await put(fragment, data);
    const capturesPath = path.join(f.projectStoragePath, 'navigation', 'captures.json');
    const captures = await readJson(capturesPath);
    captures[0].path = path.join(f.repository, 'outside.png');
    await putJson(capturesPath, captures);
    await expect(inspectVsCodeMigration(f.options)).rejects.toThrow(/hors du stockage/);
    await expect(readdir(f.options.targetDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
