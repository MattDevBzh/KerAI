import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationCommands } from '../src/desktop/ApplicationCommands';
import { DesktopLog } from '../src/desktop/DesktopLog';
import { DesktopSecretStore } from '../src/desktop/SecretStore';
import {
  canonicalDirectory,
  DesktopPreferences,
  DesktopTrust,
  DesktopViews,
} from '../src/desktop/persistence';
import {
  dashboardActions,
  desktopResponse,
  externalUrl,
  ownsIpcSender,
  resourceForUrl,
} from '../src/desktop/security';
import { editorInvocation, fillArguments, mergePath } from '../src/desktop/tools';

let temporary: string;
beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), 'kerai-shell-'));
});
afterEach(async () => {
  await rm(temporary, { recursive: true, force: true });
});

describe('isolated desktop windows', () => {
  it('only accepts the registered top frame at the expected local URL', () => {
    const mainFrame = {
      url: 'kerai://app/dashboard#filters',
      parent: null,
      detached: false,
      frameTreeNodeId: 13,
      processId: 30,
      routingId: 15,
    };
    const sender = { id: 2, isDestroyed: () => false, mainFrame };
    expect(ownsIpcSender({ sender, senderFrame: mainFrame }, sender, 'dashboard')).toBe(true);
    expect(ownsIpcSender({ sender, senderFrame: mainFrame }, sender, 'cockpit')).toBe(false);
    expect(
      ownsIpcSender({ sender: { ...sender }, senderFrame: mainFrame }, sender, 'dashboard'),
    ).toBe(false);
    for (const senderFrame of [
      null,
      { ...mainFrame, parent: {} },
      { ...mainFrame, detached: true },
      { ...mainFrame, processId: 51 },
      { ...mainFrame, url: 'https://app/dashboard' },
      { ...mainFrame, url: 'kerai://user@app/dashboard' },
    ])
      expect(ownsIpcSender({ sender, senderFrame }, sender, 'dashboard')).toBe(false);
    expect(dashboardActions.has('dashboardOpen')).toBe(true);
    expect(dashboardActions.has('openFile')).toBe(false);
  });

  it('resolves bundled assets by route and rejects traversal and unrelated paths', () => {
    expect(resourceForUrl('kerai://app/dashboard')).toEqual({
      area: 'webview',
      file: 'index.html',
    });
    expect(resourceForUrl('kerai://app/native/settings.js')).toEqual({
      area: 'native',
      file: 'settings.js',
    });
    expect(resourceForUrl('kerai://app/avatars/teacher/idle.png')).toEqual({
      area: 'webview',
      file: 'avatars/teacher/idle.png',
    });
    for (const input of [
      'kerai://app/assets/../../passwords.txt',
      'kerai://app/assets/%2e%2e/%2e%2e/passwords.txt',
      'kerai://app/assets/..%5cpasswords.txt',
      'kerai://app/assets/%2fetc/passwd',
      'kerai://app/assets/.git/config',
      'kerai://app/assets/document.html',
      'kerai://app/native/other.js',
      'kerai://app:44/assets/app.js',
      'kerai://host/assets/app.js',
      'file://app/assets/app.js',
    ])
      expect(resourceForUrl(input)).toBeUndefined();
  });

  it('serves assets with restrictive headers and blocks a symlink outside the bundle', async () => {
    const webview = path.join(temporary, 'webview');
    await mkdir(path.join(webview, 'assets'), { recursive: true });
    await writeFile(path.join(webview, 'index.html'), '<p>KerAI</p>');
    const outside = path.join(temporary, 'outside.js');
    await writeFile(outside, 'private');
    const roots = { webview, native: path.join(temporary, 'native') };
    const home = await desktopResponse(new Request('kerai://app/'), roots);
    expect(await home.text()).toContain('KerAI');
    expect(home.headers.get('Content-Type')).toMatch(/^text\/html/);
    expect(home.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(home.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(
      (await desktopResponse(new Request('kerai://app/', { method: 'POST' }), roots)).status,
    ).toBe(405);
    if (process.platform !== 'win32') {
      await symlink(outside, path.join(webview, 'assets', 'escape.js'));
      expect(
        (await desktopResponse(new Request('kerai://app/assets/escape.js'), roots)).status,
      ).toBe(404);
    }
  });

  it('opens only browser URLs with no embedded credentials', () => {
    expect(externalUrl('https://example.test/a?b=c')).toBe('https://example.test/a?b=c');
    for (const url of [
      'file:///secret',
      'vscode://host/workspace',
      'javascript:alert(1)',
      'https://x:y@example.test',
      'https://example.test/\n',
      'kerai://app/settings',
    ])
      expect(externalUrl(url)).toBeUndefined();
  });
});

describe('local desktop state', () => {
  it('prefers explicit desktop values with ordered writes and persists independent view revisions', async () => {
    const data = path.join(temporary, 'data');
    await mkdir(data);
    await writeFile(
      path.join(data, 'imported-preferences.json'),
      JSON.stringify({
        version: 1,
        settings: { 'appearance.zoom': 110 },
        globalState: { legacy: true },
        views: { cockpit: { page: 'sessions' } },
      }),
    );
    const preferences = new DesktopPreferences(temporary, data);
    await preferences.load();
    expect(preferences.settings.get('appearance.zoom')).toBe(110);
    expect(preferences.globalState.get('legacy')).toBe(true);
    await Promise.all([
      preferences.settings.update('appearance.zoom', 125),
      preferences.settings.update('appearance.zoom', 150),
      preferences.globalState.update('personal', true),
    ]);
    const reloaded = new DesktopPreferences(temporary, data);
    await reloaded.load();
    expect(reloaded.settings.get('appearance.zoom')).toBe(150);
    expect(reloaded.globalState.get('personal')).toBe(true);
    const report = vi.fn();
    const views = new DesktopViews(temporary, reloaded, report);
    await views.load();
    expect(views.get('cockpit')).toEqual({ revision: 0, state: { page: 'sessions' } });
    expect(views.set('cockpit', { revision: 2, state: { page: 'projects' } })).toBe(true);
    expect(views.set('cockpit', { revision: 1, state: { page: 'stale' } })).toBe(false);
    expect(views.set('dashboard', { revision: 1, state: { page: 'dashboard' } })).toBe(true);
    expect(views.set('dashboard', { revision: 2, state: ['not a record'] })).toBe(false);
    await views.flush();
    const after = new DesktopViews(temporary, reloaded, report);
    await after.load();
    expect(after.get('cockpit')).toEqual({ revision: 2, state: { page: 'projects' } });
    expect(after.get('dashboard')).toEqual({ revision: 1, state: { page: 'dashboard' } });
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps canonical project trust scoped and independent of personal access', async () => {
    const project = path.join(temporary, 'project');
    const other = path.join(temporary, 'project-other');
    await mkdir(project);
    await mkdir(other);
    const trust = new DesktopTrust(temporary);
    await trust.load();
    expect(trust.has()).toBe(false);
    await trust.change(true, project);
    expect(trust.has(project)).toBe(true);
    expect(trust.has(other)).toBe(false);
    expect(trust.has()).toBe(false);
    await trust.change(true);
    await trust.change(false, canonicalDirectory(project));
    const after = new DesktopTrust(temporary);
    await after.load();
    expect(after.has()).toBe(true);
    expect(after.has(project)).toBe(false);
  });

  it('requires OS encryption and filters vault values from logs', async () => {
    const directory = path.join(temporary, 'vault');
    let available = false;
    const vault = new DesktopSecretStore(directory, {
      isEncryptionAvailable: () => available,
      encryptString: (value) => Buffer.from([...Buffer.from(value)].map((byte) => byte ^ 0xac)),
      decryptString: (value) => Buffer.from([...value].map((byte) => byte ^ 0xac)).toString('utf8'),
    });
    await expect(vault.get('unknown')).resolves.toBeUndefined();
    await expect(vault.store('private-key-name', 'custom confidential value')).rejects.toThrow(
      'coffre',
    );
    await expect(readdir(directory)).rejects.toMatchObject({ code: 'ENOENT' });
    available = true;
    await vault.store('private-key-name', 'custom confidential value');
    const [file] = await readdir(directory);
    expect(file).toMatch(/^[a-f0-9]{64}\.bin$/);
    expect((await readFile(path.join(directory, file))).includes('custom confidential value')).toBe(
      false,
    );
    await expect(vault.get('private-key-name')).resolves.toBe('custom confidential value');
    const log = new DesktopLog(temporary, vault);
    log.appendLine(
      'CLI says custom confidential value and https://user:pass@example.test/?sig=credentials',
    );
    await log.flush();
    const persisted = await readFile(path.join(temporary, 'logs', 'kerai.log'), 'utf8');
    expect(persisted).toContain('[secret masqué]');
    expect(persisted).not.toMatch(/custom confidential value|credentials|user:pass/);
    available = false;
    await expect(vault.get('private-key-name')).rejects.toThrow('coffre');
    await vault.delete('private-key-name');
    await expect(vault.get('private-key-name')).resolves.toBeUndefined();
  });
});

describe('native commands', () => {
  it('uses only absolute PATH segments and keeps editor filenames in individual arguments', () => {
    expect(
      mergePath(['.', '/usr/bin', 'tmp', '"/opt/homebrew/bin"', '/usr/bin'], 'darwin'),
    ).toEqual(['/usr/bin', '/opt/homebrew/bin']);
    expect(mergePath(['C:\\Git\\bin', 'C:\\git\\bin', 'local'], 'win32')).toEqual(['C:\\Git\\bin']);
    expect(
      fillArguments(['--goto', '{path}:{line}'], { path: '/a b & name.ts', line: '37' }),
    ).toEqual(['--goto', '/a b & name.ts:37']);
  });

  it.runIf(process.platform === 'darwin')(
    'passes editor flags to the CLI in an application bundle',
    async () => {
      const application = path.join(temporary, 'External Editor.app');
      const cli = path.join(application, 'Contents', 'Resources', 'app', 'bin', 'code');
      await mkdir(path.dirname(cli), { recursive: true });
      await writeFile(cli, '#!/bin/sh\nexit 0\n', { mode: 0o700 });
      const target = path.join(temporary, 'with spaces.ts');
      expect(await editorInvocation(application, [target])).toEqual({
        command: '/usr/bin/open',
        argv: ['-a', await realpath(application), target],
        launchServices: true,
      });
      expect(await editorInvocation(application, ['--goto', target + ':12'])).toEqual({
        command: await realpath(cli),
        argv: ['--goto', target + ':12'],
        launchServices: false,
      });
    },
  );

  it('blocks untrusted commands and stops the running child', async () => {
    const processes = new ApplicationCommands(() => undefined);
    const command = {
      directory: temporary,
      executable: process.execPath,
      name: 'serve',
      arguments: ['-e', 'setInterval(() => {}, 1000)'],
    };
    try {
      await expect(processes.start(command, () => false)).rejects.toThrow('Approuve');
      await processes.start(command, () => true);
      expect(processes.active).toBe(true);
      await expect(processes.start(command, () => true)).rejects.toThrow('déjà en cours');
      await processes.stop(processes.list()[0].id);
      expect(processes.active).toBe(false);
    } finally {
      await processes.dispose();
    }
  });

  it.runIf(process.platform === 'darwin')(
    'reports a failed Windows tree stop when a descendant keeps the streams open',
    async () => {
      const executable = path.join(temporary, 'launcher.exe');
      await writeFile(
        executable,
        '#!/bin/sh\n/bin/sleep 20 &\nprintf "spawned:%s\\n" "$!"\nexit 0\n',
        {
          mode: 0o700,
        },
      );
      let descendant: number | undefined;
      const commands = new ApplicationCommands((line) => {
        const pid = line.match(/spawned:(\d+)/)?.[1];
        if (pid) descendant = Number(pid);
      });
      const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
      try {
        // Spawn under real POSIX process semantics and exercise the Windows taskkill failure path.
        Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
        await commands.start(
          { directory: temporary, executable, name: 'serve', arguments: [] },
          () => true,
        );
        await vi.waitFor(() => expect(descendant).toBeGreaterThan(0));
        await expect(commands.dispose()).rejects.toThrow('Impossible d’arrêter complètement');
        expect(commands.active).toBe(true);
      } finally {
        Object.defineProperty(process, 'platform', platform);
        if (descendant) {
          try {
            process.kill(descendant, 'SIGKILL');
          } catch {
            /* Natural exit. */
          }
        }
        await vi.waitFor(() => expect(commands.active).toBe(false));
      }
    },
  );
});
