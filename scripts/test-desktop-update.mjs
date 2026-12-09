// Runs only on the disposable Windows CI runner: a real NSIS install, not an installer mock.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, expect } from '@playwright/test';
import { nativeTabStrip } from './desktop-native-test.mjs';

assert.equal(process.platform, 'win32', 'NSIS update verification requires Windows');
assert.equal(process.env.CI, 'true', 'Do not install test applications on a personal workstation');
const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'releases', 'desktop');
const scratch = await realpath(await mkdtemp(path.join(tmpdir(), 'kerai-update-')));
const profile = path.join(scratch, 'profile');
const baseline = path.join(scratch, 'baseline');
const installed = path.join(profile, 'test-installation', 'KerAI.exe');
const version = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
const requested = [];
const server = createServer(async (req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname.slice(1));
  if (!/^(latest\.yml|KerAI-[\w.-]+\.(exe|blockmap))$/.test(name)) {
    res.writeHead(404).end();
    return;
  }
  requested.push(name);
  try {
    const file = path.join(output, name),
      info = await stat(file);
    res.writeHead(200, {
      'Content-Length': info.size,
      'Content-Type': name.endsWith('.yml') ? 'text/yaml' : 'application/octet-stream',
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
let application;
function stopInstalledProcesses() {
  const quoted = installed.replaceAll("'", "''");
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${quoted}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    ],
    { stdio: 'pipe' },
  );
}
async function windowAt(route) {
  await expect
    .poll(
      () => application.windows().some((p) => !p.isClosed() && p.url() === 'kerai://app' + route),
      { timeout: 45_000 },
    )
    .toBe(true);
  return application.windows().find((p) => !p.isClosed() && p.url() === 'kerai://app' + route);
}
try {
  await cp(path.join(output, 'win-unpacked'), baseline, { recursive: true });
  const packagePath = path.join(baseline, 'resources', 'app', 'package.json');
  const manifest = JSON.parse(await readFile(packagePath, 'utf8'));
  manifest.version = '0.0.1'; // Same application code under an older installed version.
  await writeFile(packagePath, JSON.stringify(manifest));
  await mkdir(profile, { recursive: true });
  await mkdir(path.join(scratch, 'local'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const env = {
    ...process.env,
    KERAI_USER_DATA_DIR: profile,
    KERAI_TEST_MODE: '1',
    KERAI_TEST_UPDATE_FEED: `http://127.0.0.1:${server.address().port}/`,
    LOCALAPPDATA: path.join(scratch, 'local'),
  };
  for (const key of [
    'ELECTRON_RUN_AS_NODE',
    'NODE_OPTIONS',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'COPILOT_GITHUB_TOKEN',
  ])
    delete env[key];
  application = await _electron.launch({
    executablePath: path.join(baseline, 'KerAI.exe'),
    env,
    timeout: 45_000,
  });
  const settings = await windowAt('/settings');
  await settings.evaluate(() => window.keraiDesktopSettings.continueToCockpit());
  const cockpit = await windowAt('/');
  await expect(
    cockpit.getByRole('button', { name: 'Nouvelle session', exact: true }).first(),
  ).toBeVisible({ timeout: 35_000 });
  await cockpit.evaluate(() => window.keraiDesktop.openTab({ view: 'diagnostic-explorer' }));
  const strip = await nativeTabStrip(application);
  await expect
    .poll(async () => (await strip.evaluate(() => window.keraiTabs.load())).tabs.length)
    .toBe(2);
  const tabState = await strip.evaluate(() => window.keraiTabs.load());
  const active = tabState.activeId;
  await cockpit.evaluate(() => window.keraiDesktop.openSettings());
  const updates = await windowAt('/settings');
  await updates.evaluate(() => window.keraiDesktopSettings.checkUpdates());
  await expect
    .poll(
      async () => (await updates.evaluate(() => window.keraiDesktopSettings.load())).update.phase,
      { timeout: 120_000 },
    )
    .toBe('ready');
  const ready = await updates.evaluate(() => window.keraiDesktopSettings.load());
  assert.equal(ready.update.version, version);
  assert.equal(ready.update.currentVersion, '0.0.1');
  assert.equal(ready.canInstallUpdate, true);
  assert.ok(requested.includes('latest.yml'));
  assert.ok(requested.some((name) => name.endsWith('.exe')));
  console.log(
    `Downloaded and verified NSIS update ${version}. Installing in the isolated test profile.`,
  );
  await application.evaluate(({ dialog }) => {
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1),
        confirm = options.buttons?.indexOf('Installer et redémarrer');
      return { response: confirm >= 0 ? confirm : (options.cancelId ?? 0) };
    };
  });
  const closed = application.waitForEvent('close', { timeout: 45_000 });
  await updates
    .evaluate(() => window.keraiDesktopSettings.installUpdate())
    .catch((error) => {
      if (!/closed|destroyed/i.test(error.message)) throw error;
    });
  await closed;
  application = undefined;
  await expect
    .poll(
      async () => {
        try {
          return JSON.parse(
            await readFile(
              path.join(profile, 'test-installation', 'resources', 'app', 'package.json'),
              'utf8',
            ),
          ).version;
        } catch {
          return undefined;
        }
      },
      { timeout: 120_000 },
    )
    .toBe(version);
  // NSIS force-runs KerAI. Wait for that process before attaching a fresh Playwright driver.
  await expect
    .poll(
      () => {
        const result = execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${installed.replaceAll("'", "''")}' }).Count`,
          ],
          { encoding: 'utf8' },
        );
        return Number(result.trim());
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0);
  stopInstalledProcesses();
  application = await _electron.launch({ executablePath: installed, env, timeout: 45_000 });
  assert.equal(await application.evaluate(({ app }) => app.getVersion()), version);
  const restored = await nativeTabStrip(application);
  await expect
    .poll(async () => (await restored.evaluate(() => window.keraiTabs.load())).tabs.length)
    .toBe(2);
  assert.equal((await restored.evaluate(() => window.keraiTabs.load())).activeId, active);
  await expect
    .poll(async () => (await restored.evaluate(() => window.keraiTabs.load())).update.phase, {
      timeout: 30_000,
    })
    .toBe('current');
  const proof = {
    version,
    baseline: '0.0.1',
    installer: `KerAI-${version}-win-x64.exe`,
    downloaded: true,
    installed: true,
    autoRelaunched: true,
    restoredTabs: 2,
    alreadyCurrent: true,
    sourceCommit: JSON.parse(
      await readFile(path.join(baseline, 'resources', 'app', 'build-info.json'), 'utf8'),
    ).sourceCommit,
  };
  await writeFile(path.join(output, 'UPDATE-TEST.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log(
    'Windows update passed: real NSIS installation, automatic relaunch, version and tabs restored.',
  );
} catch (error) {
  console.error(
    (await readFile(path.join(profile, 'logs', 'kerai.log'), 'utf8').catch(() => '')).slice(-6000),
  );
  throw error;
} finally {
  if (application) {
    const closed = application.waitForEvent('close', { timeout: 10_000 }).catch(() => {});
    await application
      .evaluate(({ app }) => {
        setImmediate(() => app.exit(0));
      })
      .catch(() => {});
    await closed;
  }
  stopInstalledProcesses();
  server.closeAllConnections();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
