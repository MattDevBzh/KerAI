// Run with ELECTRON_RUN_AS_NODE=1 and the delivered KerAI executable.
// Pass the absolute path of a real, installed Copilot CLI as the first argument.
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CopilotClient, RuntimeConnection } from '@microsoft/copilot-sdk';

assert.ok(process.versions.electron, 'Run this probe with the packaged KerAI executable.');
const cli = process.argv[2];
assert.ok(cli && path.isAbsolute(cli), 'Pass an absolute Copilot CLI path.');
await access(cli);
const executableFolder = path.dirname(process.execPath);
const app =
  process.platform === 'darwin'
    ? path.resolve(executableFolder, '../Resources/app')
    : path.join(executableFolder, 'resources', 'app');
const build = JSON.parse(await readFile(path.join(app, 'build-info.json'), 'utf8'));
const packagePath = path.resolve(
  import.meta.dirname,
  '../node_modules/@microsoft/copilot-sdk/package.json',
);
assert.equal(build.copilotSdk, JSON.parse(await readFile(packagePath, 'utf8')).version);
const launcher = path.join(app, 'dist', 'copilot-launcher.js');
await access(launcher);

const root = await realpath(await mkdtemp(path.join(tmpdir(), 'kerai-real-cli-')));
let client;
let timeout;
try {
  const localTemp = path.join(root, 'tmp');
  await mkdir(localTemp);
  const config = path.join(root, 'launch.json');
  await writeFile(
    config,
    JSON.stringify({ executable: cli, statusPath: path.join(root, 'status.json') }),
    { mode: 0o600 },
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      ['PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'LANG', 'LC_ALL'].includes(
        key.toUpperCase(),
      ),
    ),
  );
  Object.assign(env, {
    HOME: root,
    USERPROFILE: root,
    APPDATA: root,
    LOCALAPPDATA: root,
    TMP: localTemp,
    TEMP: localTemp,
    TMPDIR: localTemp,
    GH_CONFIG_DIR: path.join(root, 'gh'),
    COPILOT_HOME: root,
    XDG_CONFIG_HOME: root,
    XDG_DATA_HOME: root,
    XDG_CACHE_HOME: root,
    ELECTRON_RUN_AS_NODE: '1',
    COPILOT_DISABLE_KEYTAR: '1',
    HTTP_PROXY: 'http://127.0.0.1:1',
    HTTPS_PROXY: 'http://127.0.0.1:1',
    ALL_PROXY: 'http://127.0.0.1:1',
    DO_NOT_TRACK: '1',
  });
  client = new CopilotClient({
    mode: 'coding-agent',
    runtime: RuntimeConnection.forSpawnedStdio({
      path: launcher,
      args: [config, '--no-remote', '--no-custom-instructions', '--disable-builtin-mcps'],
      baseDirectory: root,
      workingDirectory: root,
      env: env,
    }),
    github: { useLoggedInUser: false },
    observability: { logLevel: 'none' },
  });
  const result = await Promise.race([
    (async () => {
      await client.start();
      const pong = await client.ping('kerai-desktop-local-probe');
      assert.ok(pong.timestamp);
      const status = await client.getStatus();
      assert.ok(status.protocolVersion >= 4);
      assert.equal(
        (await client.getAuthStatus()).isAuthenticated,
        false,
        'The connectivity probe must run without an account.',
      );
      return status;
    })(),
    new Promise((_, reject) => {
      timeout = setTimeout(() => reject(Error('Copilot CLI probe timed out')), 25_000);
    }),
  ]);
  console.log(
    `Packaged Electron ${process.versions.electron}, SDK ${build.copilotSdk}, Copilot CLI ${result.version}, protocol ${result.protocolVersion}: ping and unauthenticated status passed.`,
  );
} finally {
  clearTimeout(timeout);
  try {
    await client?.stop();
  } finally {
    try {
      await client?.forceStop();
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
    }
  }
}
