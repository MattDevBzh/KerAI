import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm, writeFile, stat, rename, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, defaultSettings } from '../src/core/store';
import { WorkflowEngine } from '../src/core/workflow';
import { sessionDirectory } from '../src/host/SessionFiles';
import { reviewApprovalRequest, acceptedReviewRemarks } from '../src/shared/reviewApproval';
import { finalValidationReady } from '../src/shared/collaboration';
import type { MemoryEntry, FeatureCheckpoint } from '../src/shared/types';

const roots: string[] = [];
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'studio-store-'));
  roots.push(root);
  return { root, store: new Store(root) };
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
function feature() {
  const engine = new WorkflowEngine();
  const item = engine.createFeature(
    {
      id: 'single',
      name: 'Single',
      description: '',
      icon: '',
      steps: [
        {
          id: 'run',
          name: 'Run',
          description: '',
          agentId: 'agent',
          skills: [],
          policy: 'read-only',
          artifact: 'run.md',
          maxAttempts: 3,
          dependsOn: [],
        },
      ],
    },
    { title: 'Title', description: '' },
  );
  return { engine, item };
}
describe('durable versioned store', () => {
  it('inspects active sessions without recovery, migration, cache mutation or races with saves', async () => {
    const { store, root } = await setup();
    const { engine, item } = feature();
    engine.beginRun(item.id, 'run');
    await store.save([item], defaultSettings);
    const before = await readFile(store.path, 'utf8');
    const changedAt = (await stat(store.path)).mtimeMs;
    const file = join(
      root,
      sessionDirectory(item.id),
      'state-' + JSON.parse(before).entries[0].hash + '.json',
    );
    const saved = await readFile(file, 'utf8');
    expect((await store.inspectFeatures())[0].steps[0].status).toBe('running');
    expect((await stat(store.path)).mtimeMs).toBe(changedAt);
    expect(await readFile(store.path, 'utf8')).toBe(before);
    expect(await readFile(file, 'utf8')).toBe(saved);
    const pending = store.inspectFeatures();
    item.title = 'Nouveau';
    const writing = store.save([item], defaultSettings);
    expect((await pending)[0].title).toBe('Title');
    await writing;
    const restarted = new Store(root);
    expect((await restarted.load()).features[0].steps[0].status).toBe('interrupted');
    const after = await readFile(store.path, 'utf8');
    await restarted.load();
    expect(await readFile(store.path, 'utf8')).toBe(after);
    await writeFile(store.path, JSON.stringify({ ...JSON.parse(after), schemaVersion: 16 }));
    await expect(store.inspectFeatures()).rejects.toThrow();
    expect(JSON.parse(await readFile(store.path, 'utf8')).schemaVersion).toBe(16);
  });
  it('refuses a cached session directory replaced by a link, without committing its index', async () => {
    const { store, root } = await setup();
    const { item } = feature();
    await store.save([item], defaultSettings);
    const path = join(root, sessionDirectory(item.id));
    const moved = `${path}-moved`;
    const index = await readFile(store.path, 'utf8');
    await rename(path, moved);
    await symlink(moved, path, 'junction');
    await expect(store.save([item], defaultSettings, [], new Set())).rejects.toThrow(/privé/);
    expect(await readFile(store.path, 'utf8')).toBe(index);
  });
  it('saves dirty sessions without rewriting unchanged versions and still detects cached corruption', async () => {
    const { store, root } = await setup();
    const first = feature().item,
      second = feature().item;
    await store.save([first, second], defaultSettings);
    const index = JSON.parse(await readFile(store.path, 'utf8'));
    const entry = index.entries.find((entry: { id: string }) => entry.id === second.id);
    const path = join(root, sessionDirectory(second.id), `state-${entry.hash}.json`);
    const previous = await stat(path);
    first.description = 'Streamed edit without updatedAt mutation';
    await store.save([first, second], defaultSettings, [], new Set([first.id]));
    expect((await stat(path)).mtimeMs).toBe(previous.mtimeMs);
    expect((await new Store(root).load()).features[0].description).toBe(first.description);
    const committed = await readFile(store.path, 'utf8');
    await writeFile(path, '{"corruption":true}');
    first.description = 'Must not commit';
    await expect(
      store.save([first, second], defaultSettings, [], new Set([first.id])),
    ).rejects.toThrow(/altéré/);
    expect(await readFile(store.path, 'utf8')).toBe(committed);
    await expect(new Store(root).load()).rejects.toThrow();
  });
  it('validates changed sessions, metadata and nested mutations without trusting timestamps', async () => {
    const { store } = await setup();
    const { item } = feature();
    await store.save([item], defaultSettings);
    item.steps[0].description = 'Changed in place';
    await store.save([item], { ...defaultSettings, timeoutMinutes: 21 });
    const restored = await store.load();
    expect(restored.features[0].steps[0].description).toBe('Changed in place');
    expect(restored.settings.timeoutMinutes).toBe(21);
    expect(() =>
      store.save([{ ...item, activeStepId: 'ghost' }], defaultSettings, [], new Set([item.id])),
    ).toThrow();
  });
  it('preserves human acceptance of unchanged open review remarks after reopening', async () => {
    const { store } = await setup(),
      { engine, item } = feature();
    const attempt = engine.beginRun(item.id, 'run');
    engine.finishRun(item.id, 'run', { content: 'Review', questions: [], changedFiles: [] });
    attempt.review = {
      verdict: 'changes_requested',
      summary: 'Bug',
      findings: [
        { id: 'finding', severity: 'blocking', message: 'Review this', file: 'src/a.ts', line: 3 },
      ],
    };
    item.reviewComments = [
      {
        id: 'comment',
        stepId: 'run',
        attemptId: attempt.id,
        text: 'Open remark',
        blocking: true,
        resolved: false,
        createdAt: new Date().toISOString(),
      },
    ];
    attempt.proofClaims = [
      {
        id: '01c76d50-412c-4f26-83db-98a533d997f3',
        text: 'Conclusion contredite',
        proofIds: [],
        verdict: 'contradicted',
        author: 'agent',
        at: attempt.startedAt,
        reportRevision: attempt.revision ?? 0,
      },
    ];
    const key = reviewApprovalRequest(item, item.steps[0])!.key;
    await store.save(engine.features, defaultSettings);
    const pending = (await store.load()).features[0];
    expect(reviewApprovalRequest(pending, pending.steps[0])!.key).toBe(key);
    engine.approveStep(item.id, 'run', 'human', attempt.id, attempt.revision, key);
    await store.save(engine.features, defaultSettings);
    const restored = (await new Store(store.rootPath).load()).features[0];
    expect(acceptedReviewRemarks(restored.steps[0])).toEqual(attempt.reviewAcceptance);
    expect(restored.reviewComments![0].resolved).toBe(false);
    expect(finalValidationReady(restored)).toBe(true);
  });
  it('retains native permissions and interrupts unfinished native activity after reopening', async () => {
    const { store } = await setup();
    const { engine, item } = feature();
    item.execution = { mode: 'copilot-native', permissionMode: 'manual' };
    const attempt = engine.beginRun(item.id, 'run');
    attempt.nativeActivity = [
      {
        id: 'session:command',
        source: 'copilot',
        sessionId: 'session',
        tool: 'bash',
        startedAt: attempt.startedAt,
        status: 'running',
        directory: '/project',
        arguments: '{"command":"node --version"}',
        command: 'node --version',
      },
    ];
    await store.save(engine.features, defaultSettings);
    const reopened = await new Store(store.rootPath).load();
    expect(reopened.schemaVersion).toBe(17);
    expect(reopened.features[0].execution).toEqual(item.execution);
    const restored = reopened.features[0].steps[0].attempts[0];
    expect(restored.status).toBe('interrupted');
    expect(restored.nativeActivity?.[0]).toMatchObject({
      tool: 'bash',
      command: 'node --version',
      status: 'interrupted',
    });
    expect(restored.nativeActivity?.[0].finishedAt).toBeTruthy();
  });
  it('round trips an empty draft without treating it as a completed workflow', async () => {
    const { store } = await setup();
    const item = new WorkflowEngine().createFeature(undefined, { title: 'Draft', description: '' });
    await store.save([item], defaultSettings);
    expect((await store.load()).features[0]).toEqual(item);
    expect(() => store.save([{ ...item, status: 'completed' }], defaultSettings)).toThrow();
    expect(() => store.save([{ ...item, activeStepId: 'ghost' }], defaultSettings)).toThrow();
  });
  it('migrates 1.5 multi-project teams without losing roots, team revision or settings', async () => {
    const { store } = await setup(),
      { item } = feature();
    item.projects = [
      { id: 'primary', name: 'API', path: '/projects/api', branch: 'main' },
      { id: 'secondary', name: 'Web', path: '/projects/web', branch: 'feature/ui' },
    ];
    item.teamRevision = 3;
    item.teamLockedAt = '2026-10-15T12:00:00Z';
    const settings = { ...defaultSettings, defaultModel: 'project-model' };
    await writeFile(
      store.path,
      JSON.stringify({ schemaVersion: 4, features: [item], settings, memory: [] }),
    );
    expect((await store.load()).features[0]).toEqual(item);
    const reopened = await new Store(store.rootPath).load();
    expect(reopened.features[0]).toEqual(item);
    expect(reopened.settings.defaultModel).toBe('project-model');
    expect(reopened.schemaVersion).toBe(17);
  });
  it('persists exact question provenance across a replay and reload', async () => {
    const { store } = await setup();
    const { engine, item } = feature();
    const first = engine.beginRun(item.id, 'run');
    const question = { id: 'audience', text: 'Qui utilise ceci ?', choices: ['Nora', 'Équipe'] };
    engine.finishRun(item.id, 'run', {
      content: 'Partial',
      questions: [question],
      changedFiles: [],
    });
    engine.answerQuestions(item.id, 'run', { audience: 'Nora' });
    const next = engine.beginRun(item.id, 'run');
    await store.save(engine.features, defaultSettings);
    const restored = (await store.load()).features[0].steps[0].attempts.at(-1)!;
    expect(restored.answerBindings?.audience).toEqual({
      question,
      answer: 'Nora',
      origin: { stepId: 'run', attemptId: first.id },
    });
    expect(restored.id).toBe(next.id);
    expect(restored.questions).toEqual([]);
  });
  it.each([13, 14, 15])(
    'migrates a v%s index and preserves an explicitly applied context summary in v16',
    async (version) => {
      const { store } = await setup(),
        { engine, item } = feature();
      await store.save(engine.features, defaultSettings);
      const index = JSON.parse(await readFile(store.path, 'utf8'));
      index.schemaVersion = version;
      await writeFile(store.path, JSON.stringify(index));
      const migrated = await store.load();
      expect(migrated.schemaVersion).toBe(17);
      expect(migrated.features).toEqual(engine.features);
      const attempt = engine.beginRun(item.id, 'run');
      attempt.launch = {
        initialContext: '',
        mcpServerIds: [],
        memoryIds: [],
        useProjectMemory: false,
        contextSummary: {
          content: 'Décision conservée',
          sources: [{ id: 'previous', digest: 'a'.repeat(64) }],
          discussionId: 'summary-1',
        },
      };
      engine.cancelRun(item.id);
      await store.save(engine.features, defaultSettings);
      expect(
        (await new Store(store.rootPath).load()).features[0].steps[0].attempts[0].launch
          ?.contextSummary,
      ).toEqual(attempt.launch.contextSummary);
    },
  );
  it('migrates v2 without inventing an execution root, retaining contexts and budgets', async () => {
    const { store } = await setup(),
      { engine, item } = feature();
    item.steps[0].initialContext = 'US-208: keep the existing behavior';
    item.budget = { maxRuns: 4, maxPromptChars: 25000, modelProfile: 'current' };
    await writeFile(
      store.path,
      JSON.stringify({
        schemaVersion: 2,
        features: engine.features,
        settings: defaultSettings,
        memory: [],
      }),
    );
    const migrated = await store.load();
    expect(migrated.features).toEqual(engine.features);
    expect(migrated.features[0].worktree).toBeUndefined();
    expect(JSON.parse(await readFile(store.path, 'utf8')).schemaVersion).toBe(17);
  });
  it('retains worktree identity, per-attempt checkpoints and restored ownership across reload', async () => {
    const { store } = await setup(),
      { engine, item } = feature();
    item.branch = 'codex/feature-studio-fixture';
    item.worktree = {
      path: '/private/tmp/worktree',
      branch: item.branch,
      baseBranch: 'main',
      baseCommit: 'a'.repeat(40),
      createdAt: 'now',
    };
    const point: FeatureCheckpoint = {
      id: '66090868-36d2-4c18-bf11-25baef0fbe13',
      label: 'Before run',
      kind: 'before-run',
      createdAt: 'now',
      branch: item.branch,
      head: 'a'.repeat(40),
      fileCount: 1,
      totalBytes: 5,
      excludedCount: 1,
      excludedPaths: ['.env: protected'],
    };
    const attempt = engine.beginRun(item.id, 'run');
    engine.finishRun(item.id, 'run', { content: 'Artifact', questions: [], changedFiles: [] });
    attempt.checkpointBeforeId = point.id;
    attempt.checkpointAfterId = '783bc489-7531-477e-aa4f-0e09529eacbc';
    item.checkpoints = [point, { ...point, id: attempt.checkpointAfterId, kind: 'after-run' }];
    item.workspaceFileHashes = { 'restored.txt': 'a'.repeat(64), 'deleted.txt': '<missing>' };
    await store.save(engine.features, defaultSettings);
    const restored = await store.load();
    expect(restored.schemaVersion).toBe(17);
    expect(restored.features).toEqual(engine.features);
    const invalid = { ...item, worktree: { ...item.worktree, branch: 'wrong-branch' } };
    const original = await readFile(store.path, 'utf8');
    expect(() => store.save([invalid], defaultSettings)).toThrow();
    expect(await readFile(store.path, 'utf8')).toBe(original);
  });
  it('uses independent empty defaults and recovers running attempts as interrupted on load', async () => {
    const { store } = await setup();
    const blank = await store.load();
    expect(blank.features).toEqual([]);
    blank.settings.testPaths.push('tests');
    expect((await store.load()).settings.testPaths).toEqual(['tests', 'test', '__tests__']);
    const { engine, item } = feature();
    engine.beginRun(item.id, 'run');
    engine.setSession(item.id, 'run', 'cli-session');
    await store.save(engine.features, defaultSettings);
    const restored = await store.load();
    expect(restored.features[0].status).toBe('attention');
    expect(restored.features[0].steps[0].status).toBe('interrupted');
    expect(restored.features[0].steps[0].attempts[0].sessionId).toBe('cli-session');
    expect((await store.load()).features[0].steps[0].status).toBe('interrupted');
  });
  it('serializes competing writes across Store instances and captures snapshots before async IO', async () => {
    const { store, root } = await setup();
    const second = new Store(root),
      { engine, item } = feature();
    item.title = 'first';
    const firstSave = store.save(engine.features, defaultSettings);
    item.title = 'last';
    const lastSave = second.save(engine.features, defaultSettings);
    item.title = 'mutated after save';
    await Promise.all([firstSave, lastSave]);
    expect((await store.load()).features[0].title).toBe('last');
    expect((await readdir(root)).sort()).toEqual(['sessions', 'state.json']);
  });
  it('migrates a v11 index without losing session history or pilot counters', async () => {
    const { store } = await setup();
    const { engine, item } = feature();
    item.autopilot = {
      status: 'paused',
      checkpoints: ['run'],
      maxRuns: 10,
      maxCorrectionCycles: 2,
      runs: 4,
      correctionCycles: 1,
      stepInputs: {},
      updatedAt: 'then',
    };
    await store.save(engine.features, defaultSettings);
    const previous = JSON.parse(await readFile(store.path, 'utf8'));
    previous.schemaVersion = 11;
    await writeFile(store.path, JSON.stringify(previous));
    const restored = await store.load();
    expect(restored.schemaVersion).toBe(17);
    expect(restored.features).toEqual(engine.features);
    expect(JSON.parse(await readFile(store.path, 'utf8')).schemaVersion).toBe(17);
  });
  it('migrates v0 settings omissions, persisting v12', async () => {
    const { store } = await setup();
    await writeFile(
      store.path,
      JSON.stringify({ schemaVersion: 0, features: [], settings: { defaultModel: '' } }),
    );
    const state = await store.load();
    expect(state.schemaVersion).toBe(17);
    expect(state.settings.timeoutMinutes).toBe(20);
    expect(JSON.parse(await readFile(store.path, 'utf8')).schemaVersion).toBe(17);
  });
  it('rejects unknown versions and corruption without changing the original file', async () => {
    const { store } = await setup();
    const unknown = '{"schemaVersion":99,"valuable":"keep me"}';
    await writeFile(store.path, unknown);
    await expect(store.load()).rejects.toThrow(/inconnue/);
    expect(await readFile(store.path, 'utf8')).toBe(unknown);
    const corrupt = '{';
    await writeFile(store.path, corrupt);
    await expect(store.load()).rejects.toThrow(/conservé/);
    expect(await readFile(store.path, 'utf8')).toBe(corrupt);
  });
  it('retains measured usage, changed file hashes and the full artifact after reload', async () => {
    const { store } = await setup();
    const { engine, item } = feature();
    engine.beginRun(item.id, 'run');
    engine.finishRun(item.id, 'run', {
      content: '# Artifact',
      questions: [],
      changedFiles: ['src/a.ts'],
      fileHashes: { 'src/a.ts': 'sha256' },
      usage: {
        source: 'measured',
        inputTokens: 12,
        outputTokens: 8,
        cacheReadTokens: 5,
        cacheWriteTokens: 3,
        waitingForHumanMs: 1200,
        context: {
          currentTokens: 128,
          tokenLimit: 8192,
          messagesLength: 4,
          systemTokens: 40,
          conversationTokens: 80,
          toolDefinitionsTokens: 8,
          updatedAt: '2026-12-07T10:00:00Z',
        },
      },
    });
    const attempt = item.steps[0].attempts[0];
    attempt.citations = [
      {
        sourceId: 'native-source',
        url: 'https://example.invalid/source',
        citedText: 'Artifact',
        startIndex: 2,
        endIndex: 10,
      },
    ];
    item.smallChange = true;
    item.budget!.maxToolTurns = 12;
    await store.save(engine.features, defaultSettings);
    const restored = (await store.load()).features[0].steps[0].attempts[0];
    expect(restored.fileHashes).toEqual({ 'src/a.ts': 'sha256' });
    expect(restored.artifact?.content).toBe('# Artifact');
    expect(restored.usage).toEqual(attempt.usage);
    expect(restored.citations).toEqual(attempt.citations);
    const session = (await store.load()).features[0];
    expect(session.smallChange).toBe(true);
    expect(session.budget?.maxToolTurns).toBe(12);
  });
  it('migrates v1 preserving historical artifacts, answers, logs and outcomes', async () => {
    const { store } = await setup(),
      { engine, item } = feature();
    const attempt = engine.beginRun(item.id, 'run');
    engine.appendEvent(item.id, 'run', {
      id: 'event',
      at: 'then',
      kind: 'message',
      message: 'History',
    });
    engine.finishRun(item.id, 'run', {
      content: 'Historical artifact',
      questions: [{ id: 'q', text: 'Question' }],
      changedFiles: ['src/a.ts'],
      fileHashes: { 'src/a.ts': 'hash' },
      usage: { source: 'measured', inputTokens: 11, outputTokens: 22 },
    });
    engine.answerQuestions(item.id, 'run', { q: 'Historical answer' });
    const historical = structuredClone(engine.features);
    await writeFile(
      store.path,
      JSON.stringify({
        schemaVersion: 1,
        features: historical,
        settings: {
          defaultModel: '',
          timeoutMinutes: 20,
          testCommands: [],
          testPaths: ['tests'],
          hooks: [],
        },
      }),
    );
    const migrated = await store.load();
    expect(migrated.schemaVersion).toBe(17);
    expect(migrated.features).toEqual(historical);
    expect(migrated.memory).toEqual([]);
    expect(migrated.features[0].autopilot).toBeUndefined();
    expect(migrated.features[0].steps[0].attempts[0].id).toBe(attempt.id);
  });
  it('persists local memory, launch/evidence/review and pauses a running pilot after reboot', async () => {
    const { store } = await setup(),
      { engine, item } = feature();
    item.autopilot = {
      checkpoints: ['run'],
      maxRuns: 10,
      maxCorrectionCycles: 1,
      stepInputs: {
        run: {
          initialContext: 'Human context',
          mcpServerIds: [],
          memoryIds: ['memory'],
          useProjectMemory: true,
        },
      },
      status: 'running',
      runs: 1,
      correctionCycles: 0,
      updatedAt: 'now',
    };
    const memory: MemoryEntry = {
      id: 'memory',
      title: 'Convention',
      content: '  Preserve whitespace\n',
      category: 'convention',
      enabled: true,
      agentIds: [],
      updatedAt: 'now',
    };
    const attempt = engine.beginRun(item.id, 'run');
    attempt.launch = item.autopilot.stepInputs.run;
    attempt.memorySnapshot = [memory];
    attempt.promptFingerprint = 'fingerprint';
    attempt.promptCharacters = 120;
    attempt.evidence = [
      {
        id: 'proof',
        source: 'host',
        commandId: 'unit',
        name: 'Unit',
        command: 'node',
        args: [],
        startedAt: 'now',
        finishedAt: 'then',
        exitCode: 0,
        stdout: 'Passed',
        stderr: '',
        truncated: false,
        fileHashes: {},
      },
    ];
    attempt.review = { verdict: 'pass', summary: 'Observed', findings: [] };
    attempt.usage = {
      source: 'measured',
      inputTokens: 10,
      outputTokens: 5,
      cost: 12,
      unit: 'nano-AIU',
      incompleteTokens: true,
      incompleteCost: true,
    };
    await store.save(engine.features, defaultSettings, [memory]);
    const restored = await store.load();
    expect(restored.memory).toEqual([memory]);
    expect(restored.features[0].autopilot).toMatchObject({
      status: 'paused',
      runs: 1,
      correctionCycles: 0,
      reason: expect.stringMatching(/reprise humaine/),
    });
    const saved = restored.features[0].steps[0].attempts[0];
    expect(saved.status).toBe('interrupted');
    expect(saved.memorySnapshot).toEqual([memory]);
    expect(saved.evidence).toEqual(attempt.evidence);
    expect(saved.review).toEqual(attempt.review);
    expect(saved.launch).toEqual(attempt.launch);
    expect(saved.usage).toEqual(attempt.usage);
    expect(JSON.parse(await readFile(store.path, 'utf8')).memory).toEqual([memory]);
  });
});

it('isolates a corrupt fragment in a read-only archive without committing a partial index', async () => {
  const { store, root } = await setup();
  const items = Array.from({ length: 100 }, () => feature().item);
  await store.save(items, defaultSettings);
  const index = await readFile(store.path, 'utf8');
  const { id, hash } = JSON.parse(index).entries[45];
  const file = join(root, sessionDirectory(id), 'state-' + hash + '.json');
  await writeFile(file, '{}');
  await expect(store.load()).rejects.toThrow('empreinte');
  const list = await store.inspectArchive();
  expect(list.readable.map((f) => f.id)).toEqual(items.filter((f) => f.id !== id).map((f) => f.id));
  expect(list.unreadable).toEqual([id]);
  expect((await store.inspectArchive(id)).preview).toBeUndefined();
  expect((await store.inspectArchive(items[0].id)).preview).toContain('Title');
  expect((await store.inspectArchive('../state.json')).readable).toEqual([]);
  expect(await readFile(store.path, 'utf8')).toBe(index);
  expect(await readFile(file, 'utf8')).toBe('{}');
  await expect(store.load()).rejects.toThrow('empreinte');
});
