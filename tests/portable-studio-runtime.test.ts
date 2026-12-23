import { missionTarget, deliveryTarget } from '../src/shared/operationTarget';
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markDeletion, pendingDeletions } from '../src/host/SessionCleanup';
import { createStudioRuntime } from '../src/application/StudioRuntime';
import type { HostServices, HostPanel, Surface } from '../src/platform/HostServices';
import type { HostMessage } from '../src/shared/types';

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
});

function event<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    add(listener: (value: T) => void) {
      listeners.add(listener);
      return {
        dispose: () => {
          listeners.delete(listener);
        },
      };
    },
    emit(value: T) {
      for (const listener of listeners) listener(value);
    },
  };
}

function panel() {
  const inbound = event<unknown>(),
    close = event<void>(),
    visibility = event<void>();
  const messages: HostMessage[] = [];
  return {
    visible: false,
    messages,
    inbound,
    reveal: vi.fn(),
    dispose: () => close.emit(),
    postMessage: async (message: HostMessage) => {
      messages.push(message);
      return true;
    },
    onMessage: inbound.add,
    onClose: close.add,
    onVisibility: visibility.add,
    load: vi.fn(async () => {}),
  } satisfies HostPanel & { inbound: typeof inbound; messages: HostMessage[] };
}

async function fixture(multiplePanels = false) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'kerai-portable-')));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  vi.stubEnv('COPILOT_HOME', join(root, 'personal'));
  const projects = [join(root, 'api'), join(root, 'web')];
  await Promise.all(projects.map((p) => mkdir(p)));
  const trusted = new Set<string>();
  const trustChanged = event<void>();
  const surfaces: Partial<Record<Surface, ReturnType<typeof panel>>> = {};
  const data = new Map<string, unknown>();
  const preferences = {
    get<T>(key: string, fallback?: T) {
      return (data.get(key) as T) ?? fallback;
    },
    async update(key: string, value: unknown) {
      data.set(key, value);
    },
  };
  const host: HostServices = {
    appPath: resolve('.'),
    storagePath: join(root, 'state'),
    workspaceFolders: projects,
    settings: preferences,
    globalState: preferences,
    secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
    output: { appendLine: vi.fn(), show: vi.fn() },
    isTrusted: (root) => Boolean(root && trusted.has(root)),
    manageTrust: vi.fn(async () => {}),
    onTrustChanged: trustChanged.add,
    onSettingsChanged: event<string>().add,
    createPanel: (surface) => (surfaces[surface] = panel()),
    detach: vi.fn(async () => {}),
    fullscreen: async () => {},
    openDedicated: async () => {},
    createShortcut: async () => '',
    showSettings: async () => {},
    showInformationMessage: async () => undefined,
    showErrorMessage: vi.fn(),
    showWarningMessage: async () => undefined,
    showInputBox: async () => undefined,
    choose: async () => undefined,
    showOpenDialog: async () => undefined,
    showSaveDialog: async () => undefined,
    openFile: async () => {},
    openFolder: async () => {},
    openSourceControl: async () => {},
    openDiff: async () => {},
    editorSelection: async () => {
      throw Error('Aucune sélection');
    },
    ensureSaved: async () => {},
    runTask: async () => {},
  };
  const runtime = createStudioRuntime(host, { multiplePanels });
  cleanup.push(runtime.dispose);
  expect(await runtime.open()).toBe(true);
  await runtime.dispatch({ type: 'ready' });
  return { runtime, host, surfaces, trusted, projects, trustChanged };
}
describe('portable application runtime', () => {
  it('shares one notification center and task history across cockpit tabs', async () => {
    const { runtime, surfaces } = await fixture(true);
    const first = surfaces.cockpit!;
    const second = panel();
    await runtime.mount(second, 'cockpit');
    const latest = (target: ReturnType<typeof panel>) =>
      target.messages.filter((m) => m.type === 'notificationState').at(-1)?.state.entries;
    second.inbound.emit({ type: 'ready' });
    await vi.waitFor(() => expect(latest(second)).toBeDefined());
    second.inbound.emit({
      type: 'notificationCenter',
      command: { action: 'create', title: 'Vérifier le filtre', note: '', section: 'Recette' },
    });
    await vi.waitFor(() => expect(latest(first)?.at(-1)?.status).toBe('todo'));
    expect(latest(second)).toEqual(latest(first));
    first.inbound.emit({
      type: 'notificationCenter',
      command: { action: 'complete', id: latest(first)!.at(-1)!.id },
    });
    await vi.waitFor(() => expect(latest(second)?.at(-1)?.resolvedAt).toBeTruthy());
    expect(latest(second)).toEqual(latest(first));
  });

  it('returns editable drafts from getState without sharing the cached publication', async () => {
    const { runtime } = await fixture();
    const draft = runtime.getState()!;
    const original = draft.navigation!.focusedJourneyId;
    draft.navigation!.focusedJourneyId = 'local-draft';
    draft.settings.testPaths.push('local-only');
    const fresh = runtime.getState()!;
    expect(fresh.navigation!.focusedJourneyId).toBe(original);
    expect(fresh.settings.testPaths).not.toContain('local-only');
  });
  it('uses the same project-owned engine for the cockpit and control window and restricts control commands', async () => {
    const { runtime, host, surfaces } = await fixture();
    const cockpit = surfaces.cockpit!;
    expect(runtime.getUiReady()).toBe(true);
    await runtime.openDashboard();
    const control = surfaces.control!;
    control.inbound.emit({ type: 'ready' });
    expect(control.messages.some((message) => message.type === 'state')).toBe(true);
    expect(host.detach).toHaveBeenCalledWith('control');
    control.inbound.emit({ type: 'manageWorkspaceTrust' });
    expect(host.manageTrust).not.toHaveBeenCalled();
    cockpit.inbound.emit({ type: 'manageWorkspaceTrust' });
    await vi.waitFor(() =>
      expect(host.manageTrust).toHaveBeenCalledWith(runtime.getState()?.workspace.path),
    );
    control.inbound.emit({ type: 'resyncState' });
    expect(control.messages.at(-1)?.type).toBe('state');
    const before = runtime.getState()?.projectCatalog;
    cockpit.dispose();
    await runtime.open();
    await runtime.dispatch({ type: 'ready' });
    expect(runtime.getState()?.projectCatalog?.selectedProjectIds).toEqual(
      before?.selectedProjectIds,
    );
    expect(surfaces.cockpit).not.toBe(cockpit);
    await runtime.dispose();
    await expect(runtime.dispatch({ type: 'listTaskDrafts' })).rejects.toThrow('fermé');
  });

  it('routes tab replies to their origin while sharing state and keeping the engine alive after close', async () => {
    const { runtime, surfaces } = await fixture(true);
    const first = surfaces.cockpit!;
    const second = panel();
    await runtime.mount(second, 'cockpit');
    second.inbound.emit({ type: 'ready' });
    await vi.waitFor(() => expect(second.messages.some((m) => m.type === 'state')).toBe(true));
    const old = first.messages.length;
    second.inbound.emit({ type: 'listTaskDrafts' });
    await vi.waitFor(() => expect(second.messages.some((m) => m.type === 'taskDrafts')).toBe(true));
    expect(first.messages.slice(old).some((m) => m.type === 'taskDrafts')).toBe(false);
    first.dispose();
    const beforeResync = second.messages.length;
    second.inbound.emit({ type: 'resyncState' });
    await vi.waitFor(() =>
      expect(second.messages.slice(beforeResync).some((message) => message.type === 'state')).toBe(
        true,
      ),
    );
    const ids = runtime.getState()!.projectCatalog!.projects.map((p) => p.id);
    second.dispose();
    const third = panel();
    await runtime.mount(third, 'cockpit');
    third.inbound.emit({ type: 'ready' });
    await vi.waitFor(() => expect(third.messages.some((m) => m.type === 'state')).toBe(true));
    expect(runtime.getState()!.projectCatalog!.projects.map((p) => p.id)).toEqual(ids);
  });

  it('pins missions to the active root despite a different selection and only acknowledges the requesting tab', async () => {
    const { runtime, surfaces, trusted } = await fixture(true);
    const [a, b] = runtime.getState()!.projectCatalog!.projects;
    trusted.add(a.path);
    trusted.add(b.path);
    await runtime.dispatch({
      type: 'selectProjects',
      projectIds: [a.id, b.id],
      requestId: crypto.randomUUID(),
    });
    const old = missionTarget(runtime.getState()!);
    const oldDelivery = deliveryTarget(a.id, runtime.getDevOpsState()!);
    await runtime.dispatch({ type: 'activateProject', projectId: b.id });
    const second = panel();
    await runtime.mount(second, 'cockpit');
    const requestId = crypto.randomUUID();
    const command = {
      type: 'createFeature',
      projectIds: [b.id],
      missionTarget: missionTarget(runtime.getState()!),
      requestId,
      title: 'Diagnostic',
      description: 'Données masquées',
    };
    second.inbound.emit({ ...command, missionTarget: old, projectIds: [a.id] });
    await vi.waitFor(() =>
      expect(second.messages).toContainEqual(
        expect.objectContaining({
          type: 'featureCreateResult',
          requestId,
          error: expect.stringMatching(/cible/),
        }),
      ),
    );
    expect(runtime.getState()!.features).toHaveLength(0);
    await expect(
      runtime.dispatch({
        type: 'projectDevOps',
        target: oldDelivery,
        command: { type: 'deliveryExecute', kind: 'push', fingerprint: 'a'.repeat(64) },
      }),
    ).rejects.toThrow(/cible/);
    second.inbound.emit({
      ...command,
      missionTarget: { ...command.missionTarget, head: 'a'.repeat(40) },
    });
    // Resolving the revision starts real Git processes on the runner.
    const gitWait = { timeout: 5000 };
    await vi.waitFor(
      () =>
        expect(second.messages).toContainEqual(
          expect.objectContaining({
            type: 'featureCreateResult',
            requestId,
            error: expect.stringMatching(/révision/),
          }),
        ),
      gitWait,
    );
    expect(runtime.getState()!.features).toHaveLength(0);
    second.inbound.emit(command);
    second.inbound.emit(command);
    const results = () =>
      second.messages.filter(
        (m) => m.type === 'featureCreateResult' && m.requestId === requestId && m.featureId,
      );
    await vi.waitFor(() => expect(results()).toHaveLength(2), gitWait);
    second.inbound.emit(command);
    await vi.waitFor(() => expect(results()).toHaveLength(3), gitWait);
    expect(runtime.getState()!.features.map((f) => f.projects?.map((p) => p.id))).toEqual([[b.id]]);
    expect(runtime.getState()!.projectCatalog!.selectedProjectIds).toEqual([a.id, b.id]);
    expect(surfaces.cockpit!.messages.some((m) => m.type === 'featureCreateResult')).toBe(false);
  });
  it('keeps presentation requests, invalid inputs and trust errors scoped to the requesting tab', async () => {
    const { runtime, surfaces } = await fixture(true);
    const origin = surfaces.cockpit!;
    const second = panel();
    await runtime.mount(second, 'cockpit');
    const requestId = '70b4a853-7ac0-42da-bb66-68258b231eca';
    const base = { type: 'presentation', requestId };
    second.inbound.emit({ ...base, command: { action: 'save', format: 'md', path: '/ignored' } });
    await vi.waitFor(() =>
      expect(second.messages).toContainEqual(
        expect.objectContaining({
          type: 'presentationResult',
          requestId,
          error: expect.stringMatching(/invalides/),
        }),
      ),
    );
    second.inbound.emit({
      ...base,
      command: {
        action: 'generate',
        input: { format: 'docx', prompt: 'Test', instructions: '', source: 'Fictif' },
      },
    });
    await vi.waitFor(() =>
      expect(second.messages).toContainEqual(
        expect.objectContaining({
          type: 'presentationResult',
          requestId,
          error: expect.stringMatching(/Approuve/),
        }),
      ),
    );
    expect(origin.messages.some((m) => m.type === 'presentationResult')).toBe(false);
  });

  it('resumes imported deletion records only after granting trust for their repository', async () => {
    const { runtime, host, trusted, trustChanged } = await fixture();
    const [project] = runtime.getState()!.projectCatalog!.projects;
    trusted.add(project.path);
    await runtime.dispatch({
      type: 'createFeature',
      projectIds: [project.id],
      title: 'Imported session',
      description: '',
    });
    const feature = runtime.getState()!.features[0];
    const storage = join(host.storagePath, 'cockpit', 'sessions', project.id);
    await runtime.dispose();
    await markDeletion(storage, feature);
    trusted.clear();
    const restarted = createStudioRuntime(host);
    cleanup.push(restarted.dispose);
    await restarted.open();
    await restarted.dispatch({ type: 'ready' });
    expect(await pendingDeletions(storage)).toHaveLength(1);
    trusted.add(project.path);
    trustChanged.emit();
    await vi.waitFor(async () => expect(await pendingDeletions(storage)).toHaveLength(0));
  });
  it('requires trust for each repository in a shared session and rechecks the secondary root', async () => {
    const { runtime, host, trusted, surfaces } = await fixture();
    const projects = runtime.getState()!.projectCatalog!.projects;
    expect(projects).toHaveLength(2);
    const [primary, secondary] = projects;
    trusted.add(primary.path);
    const command = {
      type: 'createFeature' as const,
      title: 'Coupled change',
      description: '',
      projectIds: projects.map((p) => p.id),
    };
    await expect(runtime.dispatch(command)).rejects.toThrow(secondary.path);
    expect(runtime.getState()?.features).toHaveLength(0);
    trusted.add(secondary.path);
    await runtime.dispatch(command);
    const feature = runtime.getState()!.features[0];
    expect(feature.projects?.map((p) => p.id)).toEqual(command.projectIds);
    trusted.delete(secondary.path);
    await expect(
      runtime.dispatch({
        type: 'openFeatureWorkspace',
        featureId: feature.id,
        projectId: secondary.id,
      }),
    ).rejects.toThrow(secondary.path);
    const cockpit = surfaces.cockpit!;
    const beforeRequest = cockpit.messages.length;
    cockpit.inbound.emit({ type: 'manageWorkspaceTrust', trusted: true });
    await vi.waitFor(() =>
      expect(cockpit.messages.slice(beforeRequest)).toContainEqual(
        expect.objectContaining({ type: 'error', message: expect.stringContaining('trusted') }),
      ),
    );
    expect(host.manageTrust).not.toHaveBeenCalled();
  });
});
