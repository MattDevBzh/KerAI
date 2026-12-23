import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const option = process.argv.indexOf('--app');
const app =
  option < 0 ? path.join(root, 'dist', 'desktop-app') : path.resolve(process.argv[option + 1]);
const packaged = process.argv.includes('--packaged');
const source = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(await readFile(path.join(app, 'package.json'), 'utf8'));
const info = JSON.parse(await readFile(path.join(app, 'build-info.json'), 'utf8'));
assert.equal(manifest.name, 'kerai-desktop');
assert.equal(manifest.main, 'dist/desktop/main.cjs');
assert.equal(manifest.version, source.version);
assert.equal(info.version, manifest.version);
assert.equal(info.electron, source.devDependencies.electron);
assert.equal(info.copilotSdk, source.dependencies['@microsoft/copilot-sdk']);
assert.match(info.sourceCommit, /^[a-f0-9]{40}$/);
assert.equal(manifest.contributes, undefined);
assert.equal(manifest.activationEvents, undefined);

const required = [
  manifest.main,
  'dist/desktop/preload.cjs',
  'dist/desktop/pages/settings.html',
  'dist/desktop/pages/tabs.html',
  'dist/desktop/pages/tabs.js',
  'dist/desktop/pages/tabs.css',
  'update-policy.json',
  'dist/desktop/pages/settings.js',
  'dist/desktop/pages/diff.html',
  'dist/desktop/pages/diff.js',
  'dist/desktop/pages/desktop.css',
  'dist/webview/index.html',
  'dist/copilot-launcher.js',
  'dist/remote-review-worker.cjs',
  'dist/diagnostic-worker.cjs',
  'dist/navigation-runtime/worker.cjs',
  'dist/navigation-runtime/node_modules/playwright-core/package.json',
  'dist/navigation-runtime/node_modules/playwright-core/browsers.json',
  'defaults/agents',
  'defaults/devops',
  'resources/icon.png',
  'resources/fonts/DejaVuSans.ttf',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
];
for (const file of required) await access(path.join(app, file));
const modules = await readdir(path.join(app, 'node_modules')).catch((error) => {
  if (error.code === 'ENOENT') return [];
  throw error;
});
assert.equal(modules.length, 0, 'Root development dependencies must not enter the desktop package');
for (const file of ['dist/extension.cjs', '.git', '.env', 'src', 'tests']) {
  const found = await stat(path.join(app, file)).then(
    () => true,
    (error) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
  assert.equal(found, false, `Unexpected development artifact: ${file}`);
}
const workerPackage = JSON.parse(
  await readFile(
    path.join(app, 'dist/navigation-runtime/node_modules/playwright-core/package.json'),
    'utf8',
  ),
);
assert.equal(workerPackage.version, source.dependencies['playwright-core']);
const main = await readFile(path.join(app, manifest.main), 'utf8');
const uiDirectory = path.join(app, 'dist/webview/assets');
const ui = (
  await Promise.all(
    (await readdir(uiDirectory))
      .filter((file) => file.endsWith('.js'))
      .map((file) => readFile(path.join(uiDirectory, file), 'utf8')),
  )
).join('\n');
for (const marker of [
  'diagnosticResult',
  'workstationResult',
  'azure-clair',
  'setNavigationLayout',
  'navigationLayoutState',
  'devopsSearchPrs',
  'devopsInspectPr',
  'devopsUpdateTicket',
  'devopsReplyPr',
  'devopsOperationsBuild',
  'devopsOperationsReadiness',
  'devopsOperationsVerify',
  'devopsOperationsInbox',
  'devopsBacklogLoad',
  'devopsBacklogApply',
  'devopsBacklogReview',
])
  assert.ok(main.includes(marker) && ui.includes(marker), `Missing DevOps message ${marker}`);
for (const marker of [
  'diagnostic-workspace',
  'ws-project-grid',
  'pr-desk',
  'ticket-assistant',
  'delivery-dossier',
  'delivery-diff-view',
  'operations-build-list',
  'pipeline-catalogue',
  'pipeline-step-dialog',
  'backlog-browser',
  'backlog-criterion-row',
  'operations-environment-history',
  'operations-inbox-list',
  'pr-readiness',
])
  assert.ok(ui.includes(marker), `Missing DevOps interface ${marker}`);

assert(!/require\(["']vscode["']\)/.test(main), 'Desktop runtime must not require VS Code');
if (packaged) {
  const feed = await readFile(path.join(app, '..', 'app-update.yml'), 'utf8');
  assert.match(feed, /provider: (github|generic)/);
  assert.ok(
    main.includes('kerai:tabs') && main.includes('latest'),
    'Tabs and update bridge must be bundled',
  );
  const files = await readdir(app, { recursive: true });
  assert(
    !files.some((file) => file.endsWith('.map')),
    'Production sourcemaps must not be distributed',
  );
  const staging = path.join(root, 'dist', 'desktop-app');
  for (const directory of ['defaults', 'resources', 'dist/navigation-runtime']) {
    for (const relative of await readdir(path.join(staging, directory), { recursive: true })) {
      if (relative.endsWith('.map')) continue;
      const sourceFile = path.join(staging, directory, relative);
      if (!(await stat(sourceFile)).isFile()) continue;
      const actual = await readFile(path.join(app, directory, relative));
      const expected = await readFile(sourceFile);
      const digest = (buffer) => createHash('sha256').update(buffer).digest('hex');
      assert.equal(
        digest(actual),
        digest(expected),
        `Runtime asset mismatch: ${directory}/${relative}`,
      );
    }
  }
}
console.log(`Verified KerAI Desktop ${manifest.version}: ${app}`);
