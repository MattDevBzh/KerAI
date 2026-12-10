import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { WorkstationService } from '../src/host/WorkstationService';
import { ProjectCatalog } from '../src/host/ProjectCatalog';
import type { HostServices } from '../src/platform/HostServices';
import type { WorkstationCommand, WorkstationResult } from '../src/shared/workstation';
const mock = vi.hoisted(() => ({
  context: 'local',
  engine: 'docker' as 'docker' | 'podman',
  target: 'endpoint',
  local: true,
  approved: true,
  switchAfterConfirm: false,
  calls: [] as string[][],
}));
vi.mock('../src/host/workstation/system', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/host/workstation/system')>()),
  resolveTool: async () => undefined,
  gitSummary: async () => ({}),
  openCodeProjects: async () => new Set(),
  run: async (_exe: string, args: string[]) => {
    mock.calls.push(args);
    return '2026-12-09T12:00:00Z INFO docker fixture';
  },
}));
vi.mock('../src/host/workstation/containers', async (importOriginal) => {
  const snapshot = () => ({
    engine: mock.engine,
    target: mock.target,
    available: true,
    local: mock.local,
    context: mock.context,
    containers: [
      {
        id: 'a'.repeat(64),
        name: 'fixture-db',
        image: 'fixture',
        state: 'running',
        status: 'Up',
        ports: '',
        composeProject: 'fixture',
        composeService: 'db',
      },
    ],
  });
  return {
    ...(await importOriginal<typeof import('../src/host/workstation/containers')>()),
    containerSnapshot: async () => snapshot(),
    probeContainers: async () => ({
      snapshot: snapshot(),
      executable: mock.engine,
      args:
        mock.engine === 'podman' ? ['--url', 'unix:///podman.sock'] : ['--context', mock.context],
    }),
  };
});
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  mock.context = 'local';
  mock.engine = 'docker';
  mock.target = 'endpoint';
  mock.local = true;
  mock.approved = true;
  mock.switchAfterConfirm = false;
  mock.calls = [];
});
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kerai-docker-control-'));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const catalog = new ProjectCatalog(root);
  await catalog.load();
  const host = {
    storagePath: root,
    workspaceFolders: [],
    isTrusted: () => true,
    showWarningMessage: async () => {
      if (mock.switchAfterConfirm) mock.context = 'changed';
      return mock.approved ? 'Confirmer' : undefined;
    },
  } as unknown as HostServices;
  let result: WorkstationResult | undefined;
  const service = new WorkstationService(host, catalog, (r) => {
    result = r;
  });
  cleanups.push(() => service.dispose());
  return async (command: WorkstationCommand) => {
    await service.handle({ type: 'workstation', requestId: 'request', command });
    return result!;
  };
}
it('pins container mutations to the verified local context and full identifier', async () => {
  const call = await fixture();
  const result = await call({
    action: 'container',
    id: 'a'.repeat(64),
    context: 'local',
    operation: 'restart',
  });
  expect(result.error).toBeUndefined();
  expect(mock.calls).toEqual([['--context', 'local', 'restart', 'a'.repeat(64)]]);
});
it('does not act when the user cancels or the context changes during confirmation', async () => {
  const call = await fixture();
  mock.approved = false;
  expect(
    (await call({ action: 'container', id: 'a'.repeat(64), context: 'local', operation: 'stop' }))
      .notice,
  ).toContain('annulée');
  expect(mock.calls).toEqual([]);
  mock.approved = true;
  mock.switchAfterConfirm = true;
  expect(
    (await call({ action: 'container', id: 'a'.repeat(64), context: 'local', operation: 'stop' }))
      .error,
  ).toContain('changé');
  expect(mock.calls).toEqual([]);
});
it('rejects remote engines, stale context selections and unknown containers', async () => {
  const call = await fixture();
  mock.local = false;
  expect(
    (await call({ action: 'container', id: 'a'.repeat(64), context: 'local', operation: 'stop' }))
      .error,
  ).toBeTruthy();
  mock.local = true;
  expect(
    (await call({ action: 'container', id: 'a'.repeat(64), context: 'old', operation: 'stop' }))
      .error,
  ).toBeTruthy();
  expect(
    (await call({ action: 'container', id: 'b'.repeat(64), context: 'local', operation: 'stop' }))
      .error,
  ).toBeTruthy();
  expect(mock.calls).toEqual([]);
});
it('bounds Docker logs and preserves the selected context through the Diagnostic bridge', async () => {
  const call = await fixture();
  expect(
    (await call({ action: 'logs', id: 'a'.repeat(64), container: true, context: 'local' })).logs,
  ).toContain('docker fixture');
  expect(mock.calls[0]).toEqual([
    '--context',
    'local',
    'logs',
    '--tail',
    '1500',
    '--timestamps',
    'a'.repeat(64),
  ]);
  mock.context = 'changed';
  expect(
    (await call({ action: 'logs', id: 'a'.repeat(64), container: true, context: 'local' })).error,
  ).toBeTruthy();
  expect(mock.calls).toHaveLength(1);
});
it('routes Podman control and Diagnostic logs to the same pinned engine and rejects stale endpoints', async () => {
  const call = await fixture();
  mock.engine = 'podman';
  const selection = { engine: 'podman' as const, context: 'local', target: 'endpoint' };
  expect(
    (await call({ action: 'container', id: 'a'.repeat(64), operation: 'restart', ...selection }))
      .error,
  ).toBeUndefined();
  expect(mock.calls[0]).toEqual(['--url', 'unix:///podman.sock', 'restart', 'a'.repeat(64)]);
  expect(
    (
      await call({
        action: 'logs',
        id: 'a'.repeat(64),
        container: true,
        diagnostic: true,
        ...selection,
      })
    ).logPath,
  ).toMatch(/\.log$/);
  mock.target = 'changed';
  expect(
    (await call({ action: 'container', id: 'a'.repeat(64), operation: 'stop', ...selection }))
      .error,
  ).toBeTruthy();
  expect(mock.calls).toHaveLength(2);
});
