import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { WorkstationService } from '../src/host/WorkstationService';
import { ProjectCatalog } from '../src/host/ProjectCatalog';
import type { HostServices } from '../src/platform/HostServices';
import {
  emptyWorkstationConfig,
  type LocalServiceConfig,
  type WorkstationCommand,
  type WorkstationConfig,
  type WorkstationResult,
} from '../src/shared/workstation';
import { workstationConfigSchema } from '../src/core/workstationSchemas';
import {
  localHealthUrl,
  projectChild,
  portOpen,
  resolveTool,
} from '../src/host/workstation/system';
import { parseMessage } from '../src/host/messages';
vi.mock('../src/host/workstation/system', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/host/workstation/system')>()),
  resolveTool: vi.fn(async (): Promise<string | undefined> => undefined),
  gitSummary: async () => ({ branch: 'test', changes: 2 }),
  openCodeProjects: async () => new Set(),
}));
vi.mock('../src/host/workstation/containers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/host/workstation/containers')>()),
  containerSnapshot: async () => ({ available: false, context: '', local: false, containers: [] }),
}));
vi.mock('../src/desktop/tools', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/desktop/tools')>()),
  launchExternal: vi.fn(async () => {}),
}));
import { launchExternal } from '../src/desktop/tools';
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.clearAllMocks();
  for (const close of cleanups.splice(0).reverse()) await close();
});
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kerai-workstation-'));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const projectPath = path.join(root, 'code & spaces');
  await mkdir(projectPath);
  const catalog = new ProjectCatalog(path.join(root, 'catalog'));
  await catalog.load();
  const [project] = await catalog.add([projectPath]);
  let trusted = true;
  const host = {
    storagePath: root,
    workspaceFolders: [],
    isTrusted: () => trusted,
    manageTrust: async () => {
      trusted = true;
    },
    settings: { get: () => false },
    showOpenDialog: async () => [],
    showWarningMessage: async () => undefined,
  } as unknown as HostServices;
  const results: WorkstationResult[] = [];
  const service = new WorkstationService(host, catalog, (r) => results.push(r));
  cleanups.push(() => service.dispose());
  const call = async (command: WorkstationCommand) => {
    await service.handle({ type: 'workstation', requestId: 'test', command });
    return results.at(-1)!;
  };
  const make = (
    id: string,
    code = "console.log('service-ready');setInterval(()=>{},1000)",
  ): LocalServiceConfig => ({
    id,
    projectId: project.id,
    name: id,
    executable: process.execPath,
    args: ['-e', code],
    directory: '',
    healthUrl: '',
    dependencies: [],
  });
  const config = structuredClone(emptyWorkstationConfig);
  return {
    root,
    project,
    catalog,
    service,
    call,
    make,
    config,
    trust: (value: boolean) => (trusted = value),
  };
}
async function freePort() {
  const server = net.createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as net.AddressInfo).port;
  await new Promise<void>((r) => server.close(() => r()));
  return port;
}
describe('global workstation', () => {
  it('launches Git Extensions visibly in the selected project and reports launch failures', async () => {
    const f = await fixture();
    const command: WorkstationCommand = {
      action: 'open',
      projectId: f.project.id,
      target: 'gitExtensions',
    };
    vi.mocked(resolveTool).mockResolvedValueOnce(process.execPath);
    expect((await f.call(command)).notice).toContain('Ouverture demandée à Git Extensions');
    expect(launchExternal).toHaveBeenCalledWith(process.execPath, ['browse', f.project.path], {
      cwd: f.project.path,
      visible: true,
      observeMs: 2000,
    });
    vi.mocked(resolveTool).mockResolvedValueOnce(process.execPath);
    vi.mocked(launchExternal).mockRejectedValueOnce(Error('code 7'));
    expect((await f.call(command)).error).toMatch(/Impossible de lancer Git Extensions.*code 7/);
    expect((await f.call(command)).error).toContain('GitExtensions.exe');
  });

  it('persists global configuration and keeps it independent of the selected project', async () => {
    const f = await fixture();
    f.config.containerEngine = 'podman';
    f.config.services = [f.make('api')];
    expect((await f.call({ action: 'save', config: f.config })).error).toBeUndefined();
    const other = path.join(f.root, 'other');
    await mkdir(other);
    const [p] = await f.catalog.add([other]);
    await f.catalog.select([p.id]);
    const state = await f.service.snapshot();
    expect(state.projects).toHaveLength(2);
    expect(state.config.containerEngine).toBe('podman');
    expect(state.config.services[0].projectId).toBe(f.project.id);
    expect(
      JSON.parse(await readFile(path.join(f.catalog.directory, 'workstation.json'), 'utf8'))
        .version,
    ).toBe(1);
    expect(state.projects[0].editorState).toBe('unknown');
  });
  it('runs real processes with literal arguments, captures logs and stops only its process', async () => {
    const f = await fixture();
    const marker = path.join(f.root, 'literal marker');
    f.config.services = [f.make('api', 'console.log(process.argv[1]);setInterval(()=>{},1000)')];
    f.config.services[0].args.push(`$(touch ${marker}) ; & literal`);
    await f.call({ action: 'save', config: f.config });
    const started = await f.call({ action: 'service', id: 'api', operation: 'start' });
    expect(started.error).toBeUndefined();
    expect(started.snapshot?.services[0].status).toBe('running');
    await expect
      .poll(async () => (await f.call({ action: 'logs', id: 'api' })).logs, { timeout: 5000 })
      .toContain('$(touch ');
    const logs = await f.call({ action: 'logs', id: 'api', diagnostic: true });
    expect(await readFile(logs.logPath!, 'utf8')).toContain('$(touch ');
    await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    const stopped = await f.call({ action: 'service', id: 'api', operation: 'stop' });
    expect(stopped.snapshot?.services[0].status).toBe('stopped');
    expect(f.service.active).toBe(false);
  });
  it('preserves dependencies shared between profiles and prevents direct stop', async () => {
    const f = await fixture();
    const a = f.make('api'),
      b = f.make('web');
    b.dependencies = ['api'];
    f.config.services = [a, b];
    f.config.profiles = [
      { id: 'full', name: 'Full', serviceIds: ['web'] },
      { id: 'api-only', name: 'API', serviceIds: ['api'] },
    ];
    await f.call({ action: 'save', config: f.config });
    await f.call({ action: 'profile', id: 'full', operation: 'start' });
    await f.call({ action: 'profile', id: 'api-only', operation: 'start' });
    expect((await f.call({ action: 'service', id: 'api', operation: 'stop' })).error).toContain(
      'utilisé',
    );
    const partial = await f.call({ action: 'profile', id: 'full', operation: 'stop' });
    expect(partial.snapshot?.services.find((s) => s.id === 'api')?.status).toBe('running');
    expect(partial.snapshot?.services.find((s) => s.id === 'web')?.status).not.toBe('running');
    await f.call({ action: 'profile', id: 'api-only', operation: 'stop' });
    expect(f.service.active).toBe(false);
  });
  it('rolls back newly acquired services on launch failure without stopping earlier profiles', async () => {
    const f = await fixture();
    const a = f.make('api'),
      b = f.make('web');
    b.dependencies = ['api'];
    b.executable = path.join(f.root, 'missing');
    f.config.services = [a, b];
    f.config.profiles = [
      { id: 'api-only', name: 'API', serviceIds: ['api'] },
      { id: 'full', name: 'Full', serviceIds: ['web'] },
    ];
    await f.call({ action: 'save', config: f.config });
    await f.call({ action: 'profile', id: 'api-only', operation: 'start' });
    expect(
      (await f.call({ action: 'profile', id: 'full', operation: 'start' })).error,
    ).toBeTruthy();
    const s = (await f.service.snapshot()).services[0];
    expect(s.status).toBe('running');
    expect(s.owners).toEqual(['profile:api-only']);
  });
  it('does not execute commands for untrusted projects or overwrite running definitions', async () => {
    const f = await fixture();
    f.config.services = [f.make('api')];
    await f.call({ action: 'save', config: f.config });
    f.trust(false);
    expect((await f.call({ action: 'service', id: 'api', operation: 'start' })).error).toContain(
      'Approuve',
    );
    f.trust(true);
    await f.call({ action: 'service', id: 'api', operation: 'start' });
    f.config.services[0].args = ['different'];
    expect((await f.call({ action: 'save', config: f.config })).error).toContain(
      'Arrête le service',
    );
  });
  it('detects an external occupied port and refuses to start or kill it', async () => {
    const f = await fixture(),
      server = net.createServer();
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    cleanups.push(() => new Promise<void>((r) => server.close(() => r())));
    const port = (server.address() as net.AddressInfo).port;
    const service = f.make('api');
    service.port = port;
    f.config.services = [service];
    await f.call({ action: 'save', config: f.config });
    expect((await f.call({ action: 'service', id: 'api', operation: 'start' })).error).toContain(
      'déjà occupé',
    );
    await f.call({ action: 'service', id: 'api', operation: 'stop' });
    expect(await portOpen(port)).toBe('open');
  });
  it('waits for a real local health probe before starting the dependent service', async () => {
    const f = await fixture(),
      port = await freePort();
    const api = f.make(
      'api',
      `setTimeout(()=>require('http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1'),350)`,
    );
    api.port = port;
    api.healthUrl = `http://127.0.0.1:${port}/health`;
    const web = f.make('web');
    web.dependencies = ['api'];
    f.config.services = [api, web];
    await f.call({ action: 'save', config: f.config });
    const result = await f.call({ action: 'service', id: 'web', operation: 'start' });
    expect(result.error).toBeUndefined();
    expect(result.snapshot?.services[0].health).toBe('healthy');
    expect(result.snapshot?.services[1].status).toBe('running');
  });
  it('discovers npm scripts and solution files without running anything', async () => {
    const f = await fixture();
    await writeFile(
      path.join(f.project.path, 'package.json'),
      JSON.stringify({
        scripts: { dev: 'do not run', start: 'do not run' },
        engines: { node: '>=22' },
      }),
    );
    await writeFile(path.join(f.project.path, 'App.sln'), '');
    f.trust(false);
    const result = await f.call({ action: 'discover', projectId: f.project.id });
    expect(result.discovery?.suggestions).toHaveLength(2);
    expect(result.discovery?.targets).toContain('App.sln');
    expect(f.service.active).toBe(false);
  });
  it('detects stale concurrent saves and retains the other window’s changes', async () => {
    const f = await fixture();
    await f.call({ action: 'snapshot' });
    const changed = structuredClone(f.config);
    changed.tools.code = '/some/tool';
    await writeFile(path.join(f.catalog.directory, 'workstation.json'), JSON.stringify(changed));
    expect((await f.call({ action: 'save', config: f.config })).error).toContain('autre fenêtre');
    expect(
      JSON.parse(await readFile(path.join(f.catalog.directory, 'workstation.json'), 'utf8')).tools
        .code,
    ).toBe('/some/tool');
  });
});
describe('workstation input boundaries', () => {
  it('rejects dependency cycles, missing services, unexpected fields and remote health URLs', () => {
    const service: LocalServiceConfig = {
      id: 'a',
      projectId: 'p',
      name: 'api',
      executable: 'node',
      args: [],
      directory: '',
      healthUrl: '',
      dependencies: ['b'],
    };
    const config: WorkstationConfig = {
      ...structuredClone(emptyWorkstationConfig),
      services: [service, { ...service, id: 'b', dependencies: ['a'] }],
    };
    expect(workstationConfigSchema.safeParse(config).success).toBe(false);
    config.services[1].dependencies = ['missing'];
    expect(workstationConfigSchema.safeParse(config).success).toBe(false);
    expect(() =>
      parseMessage({
        type: 'workstation',
        requestId: 'one',
        command: { action: 'snapshot', inject: true },
      }),
    ).toThrow();
    for (const url of [
      'http://example.com',
      'http://127.0.0.1.evil.test',
      'http://user:pass@localhost',
      'file:///tmp/x',
    ])
      expect(() => localHealthUrl(url)).toThrow();
    expect(localHealthUrl('http://127.0.0.1:8000/health').hostname).toBe('127.0.0.1');
  });
  it('rejects traversal and symlinks outside the selected project', async () => {
    const f = await fixture();
    await expect(projectChild(f.project.path, '..', true)).rejects.toThrow('rester');
    if (process.platform !== 'win32') {
      await symlink(f.root, path.join(f.project.path, 'outside'));
      await expect(projectChild(f.project.path, 'outside', true)).rejects.toThrow('rester');
    }
  });
});
