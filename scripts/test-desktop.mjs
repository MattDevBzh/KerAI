import { exerciseTabs, checkRestoredTabs } from './test-desktop-tabs.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { _electron, chromium, expect } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const scratch = await realpath(await mkdtemp(path.join(tmpdir(), 'kerai desktop smoke ')));
const userData = path.join(scratch, 'profile');
const project = path.join(scratch, 'project & editor');
const rpcLog = path.join(scratch, 'rpc.log');
const marker = path.join(scratch, 'opened.json');
const fakeEditor = path.join(scratch, 'editor.cjs');
const cmd = path.join(scratch, 'task.cjs');
const cli = path.join(root, 'tests', 'fixtures', 'desktop-copilot.cjs');
const staged = path.join(root, 'dist', 'desktop-app');
const executablePath = process.env.KERAI_DESKTOP_EXECUTABLE;
const env = {
  ...process.env,
  KERAI_USER_DATA_DIR: userData,
  KERAI_TEST_MODE: '1',
  KERAI_SMOKE_RPC_LOG: rpcLog,
};
if (process.platform === 'win32') {
  env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(
    process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE, 'AppData', 'Local'),
    'ms-playwright',
  );
  env.LOCALAPPDATA = path.join(scratch, 'local');
  await mkdir(env.LOCALAPPDATA);
}
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN']) delete env[key];
const local = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end('<!doctype html><title>Fixture KerAI</title><h1>Navigation locale</h1>');
});
let application;
let stage;
const canvasDiagnostics = [];
function recordCanvas(event) {
  canvasDiagnostics.push(event);
  if (canvasDiagnostics.length > 50) canvasDiagnostics.shift();
}
function progress(name) {
  stage = name;
  console.log('[desktop] ' + name);
}
async function launch() {
  const instance = await _electron.launch({
    ...(executablePath
      ? { executablePath: path.resolve(executablePath), args: [] }
      : { args: [staged] }),
    cwd: root,
    env,
    timeout: 45_000,
  });
  instance.context().setDefaultTimeout(20_000);
  await instance.context().addInitScript(() => {
    for (const kind of ['pointerdown', 'pointerup', 'click'])
      document.addEventListener(
        kind,
        (event) => {
          const target = event.target;
          const iframe = document.querySelector('.canvas-preview iframe');
          if (location.host !== 'canvas' && !iframe) return;
          console.debug(
            'Canvas pointer',
            JSON.stringify({
              time: performance.now(),
              frame: location.href,
              kind,
              x: event.clientX,
              y: event.clientY,
              focus: document.hasFocus(),
              scrollY,
              target: target.outerHTML?.slice(0, 250),
              rect: target.getBoundingClientRect?.().toJSON(),
              iframe: iframe?.getBoundingClientRect().toJSON(),
            }),
          );
        },
        true,
      );
    window.addEventListener(
      'scroll',
      () => {
        const iframe = document.querySelector('.canvas-preview iframe');
        if (iframe)
          console.debug(
            'Canvas scroll',
            JSON.stringify({
              time: performance.now(),
              scrollY,
              iframe: iframe.getBoundingClientRect().toJSON(),
            }),
          );
      },
      true,
    );
  });
  return instance;
}
async function windowAt(route) {
  const url = 'kerai://app' + route;
  await expect
    .poll(() => application.windows().some((page) => page.url() === url), {
      timeout: 35_000,
      message: 'Window ' + url,
    })
    .toBe(true);
  return application.windows().find((page) => page.url() === url);
}
async function nativeDialogs() {
  // Native choosers cannot be driven from Chromium. Supply the selected fixture and
  // accept only trust for these tests; a request to interrupt running work is cancelled.
  await application.evaluate(({ dialog }, directory) => {
    globalThis.smokeNativeDialogs = [];
    dialog.showOpenDialog = async (...args) => {
      const options = args.at(-1);
      if (options.title !== 'Ajouter des espaces de travail')
        throw Error('Unexpected chooser ' + options.title);
      return { canceled: false, filePaths: [directory] };
    };
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      globalThis.smokeNativeDialogs.push({ message: options.message, detail: options.detail });
      return {
        response: options.buttons?.includes('Autoriser')
          ? options.buttons.indexOf('Autoriser')
          : (options.cancelId ?? 0),
        checkboxChecked: false,
      };
    };
  }, project);
}
async function screenshot(page, name) {
  const directory = process.env.KERAI_DESKTOP_SCREENSHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, name + '.png'), animations: 'disabled' });
}
async function secure(page, bridge) {
  expect(
    await page.evaluate(
      (name) => ({
        own: typeof window[name],
        require: typeof window.require,
        process: typeof window.process,
        native: typeof window.keraiDesktopSettings,
        ipc: typeof window.ipcRenderer,
      }),
      bridge,
    ),
  ).toEqual({
    own: 'object',
    require: 'undefined',
    process: 'undefined',
    native: bridge === 'keraiDesktopSettings' ? 'object' : 'undefined',
    ipc: 'undefined',
  });
  const windowHandle = await application.browserWindow(page);
  try {
    expect(
      await windowHandle.evaluate((win) => {
        const prefs = win.webContents.getLastWebPreferences();
        return [prefs.sandbox, prefs.contextIsolation, prefs.nodeIntegration, prefs.webSecurity];
      }),
    ).toEqual([true, true, false, true]);
  } finally {
    await windowHandle.dispose();
  }
}
async function request(page, command, responseType) {
  return page.evaluate(
    ({ command, responseType }) =>
      new Promise((resolve, reject) => {
        const bridge = window.keraiDesktop;
        const stop = bridge.subscribe((msg) => {
          if (
            msg.type !== responseType ||
            (msg.type === 'diagnosticResult' && msg.progress) ||
            (command.requestId && msg.requestId !== command.requestId)
          )
            return;
          clearTimeout(timer);
          stop();
          resolve(msg);
        });
        const timer = setTimeout(() => {
          stop();
          reject(Error(command.type + ' -> ' + responseType + ' timed out'));
        }, 25_000);
        bridge.postMessage(command);
      }),
    { command, responseType },
  );
}
async function send(page, command) {
  await page.evaluate((message) => window.keraiDesktop.postMessage(message), command);
}
async function state(page) {
  return (await request(page, { type: 'resyncState' }, 'state')).state;
}
async function navigation(page, command) {
  const reply = await request(
    page,
    { type: 'navigation', requestId: randomUUID(), command },
    'navigationState',
  );
  assert.equal(reply.error, undefined);
  return reply.state;
}
async function closePage(page) {
  const handle = await application.browserWindow(page);
  await handle.evaluate((win) => win.close());
  await handle.dispose();
}
async function quit() {
  const instance = application;
  instance.on('console', (message) => {
    if (message.text().startsWith('[desktop] quit:')) console.log(message.text());
  });
  const exited = instance.waitForEvent('close', { timeout: 35_000 });
  await instance.evaluate(({ app, dialog }) => {
    // Install this for each process, including the freshly relaunched app. Its
    // automatic CLI diagnostic may still be running when we finish checking the view.
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      const accept = options.buttons?.indexOf('Arrêter et quitter') ?? -1;
      const response =
        options.message === 'Interrompre les opérations et quitter KerAI ?' && accept >= 0
          ? accept
          : (options.cancelId ?? 0);
      console.log('[desktop] quit: ' + options.message + ' -> ' + options.buttons?.[response]);
      return { response, checkboxChecked: false };
    };
    app.on('before-quit', () => console.log('[desktop] quit: before-quit'));
    app.once('will-quit', () => console.log('[desktop] quit: will-quit'));
    setImmediate(() => app.quit());
  });
  await exited;
  application = undefined;
}

async function exerciseDesktop() {
  assert.ok(
    executablePath ? existsSync(executablePath) : existsSync(path.join(staged, 'package.json')),
    'Build the desktop app before running its smoke test.',
  );
  await mkdir(project);
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=KerAI Test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=' + path.join(scratch, 'no-hooks'),
        ...args,
      ],
      { cwd: project, stdio: 'pipe' },
    );
  git('init', '-b', 'main');
  await writeFile(path.join(project, 'notes.txt'), 'original\n');
  git('add', 'notes.txt');
  git('commit', '-m', 'synthetic fixture');
  await writeFile(
    fakeEditor,
    "require('node:fs').writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)));\n",
  );
  await writeFile(
    cmd,
    "console.log('kerai-desktop-command-started'); setInterval(() => {}, 60000);\n",
  );
  local.listen(0, '127.0.0.1');
  await once(local, 'listening');
  const origin = 'http://127.0.0.1:' + local.address().port;

  progress('first launch and system settings');
  application = await launch();
  const settings = await windowAt('/settings');
  await nativeDialogs();
  await secure(settings, 'keraiDesktopSettings');
  await expect(settings.locator('#continue-to-cockpit')).toBeVisible();
  await screenshot(settings, 'settings');
  await settings.locator('#cli-path').fill(cli);
  await settings.locator('#editor-path').fill(process.execPath);
  await settings.locator('#editor-file-args').fill([fakeEditor, marker, '{path}'].join('\n'));
  await settings.locator('#editor-folder-args').fill([fakeEditor, marker, '{root}'].join('\n'));
  await settings.locator('#add-command').click();
  const command = settings.locator('#commands .command');
  await command.getByLabel('Nom de la tâche').fill('Smoke task');
  await command.getByLabel('Dossier du projet').fill(project);
  await command.getByLabel('Exécutable').fill(process.execPath);
  await command.getByLabel('Arguments, un par ligne').fill(cmd);
  await settings.locator('#save-settings').click();
  await expect(settings.locator('#settings-status')).toContainText(/enregistr/i);
  await settings.locator('#diagnose').click();
  await expect(settings.locator('#tool-results')).toContainText(/Autorise le cockpit/);
  assert.equal(existsSync(rpcLog), false);

  progress('packaged Copilot SDK and launcher, local unauthenticated stdio peer');
  await settings.locator('#toggle-personal-access').click();
  await expect(settings.locator('#personal-access')).toContainText('personnel autorisé');
  await settings.locator('#diagnose').click();
  await expect(settings.locator('#tool-results')).toContainText('Connexion requise', {
    timeout: 30_000,
  });
  const methods = (await readFile(rpcLog, 'utf8')).split('\n');
  for (const method of ['connect', 'status.get', 'auth.getStatus'])
    assert.ok(methods.includes(method), method);
  await settings.locator('#toggle-personal-access').click();
  await expect(settings.locator('#personal-access')).toContainText('à autoriser');
  await settings.locator('#continue-to-cockpit').click();

  progress('project trust and session creation');
  const cockpit = await windowAt('/');
  await secure(cockpit, 'keraiDesktop');
  await expect(
    cockpit.getByRole('button', { name: 'Nouvelle session', exact: true }).first(),
  ).toBeVisible({ timeout: 25_000 });
  const registered = await request(
    cockpit,
    { type: 'addProjects', requestId: randomUUID() },
    'projectResult',
  );
  assert.equal(registered.error, undefined);
  const first = await state(cockpit);
  const projectId = first.projectCatalog.projects.find((entry) => entry.path === project)?.id;
  assert.ok(projectId);
  assert.equal(first.workspace.trusted, false);
  assert.ok(
    first.skills.some((skill) => skill.id === 'ai-implement'),
    'The application must bundle the starter kit skills',
  );
  const create = {
    type: 'createFeature',
    projectIds: [projectId],
    workflowId: 'single',
    title: 'Smoke de KerAI',
    description: 'Synthetic, offline',
  };
  const refused = await request(
    cockpit,
    { ...create, requestId: randomUUID() },
    'featureCreateResult',
  );
  assert.match(refused.error, /approuve/i);
  assert.equal((await state(cockpit)).features.length, 0);
  await cockpit
    .getByRole('button', { name: /Gérer l’approbation dans KerAI/ })
    .first()
    .click();
  await expect.poll(async () => (await state(cockpit)).workspace.trusted).toBe(true);
  const created = await request(
    cockpit,
    { ...create, requestId: randomUUID() },
    'featureCreateResult',
  );
  assert.equal(created.error, undefined);
  const featureId = created.featureId;
  assert.ok(featureId);
  await expect(
    cockpit.getByRole('heading', { name: 'Smoke de KerAI', exact: true, level: 1 }),
  ).toBeVisible();

  if (process.env.KERAI_TEST_SUPERVISION === '1' || process.argv.includes('--supervision')) {
    progress('V3 supervision, atelier and persistent batch');
    await (await import('./test-supervision.mjs')).testSupervision(cockpit, state, screenshot);
    await quit();
    application = await launch();
    const reopened = await windowAt('/');
    await expect.poll(async () => (await state(reopened)).supervisor.missions.length).toBe(2);
    assert.equal((await state(reopened)).features.length, 3);
    await quit();
    console.log('Supervision smoke passed.');
    return;
  }
  progress('Canvas library, isolated interactive preview and persisted shared content');
  const canvases = await request(
    cockpit,
    { type: 'canvasLibrary', requestId: randomUUID() },
    'canvasResult',
  );
  assert.equal(canvases.error, undefined);
  assert.equal(canvases.templates.filter((t) => t.bundled).length, 10);
  const canvasId = randomUUID();
  const addedCanvas = await request(
    cockpit,
    {
      type: 'canvasFromTemplate',
      featureId,
      templateId: 'preview',
      canvasId,
      requestId: randomUUID(),
    },
    'canvasResult',
  );
  assert.equal(addedCanvas.error, undefined);
  cockpit.on('console', (message) =>
    recordCanvas({
      type: message.type(),
      text: message.text().slice(0, 2000),
      location: message.location(),
    }),
  );
  cockpit.on('pageerror', (error) => recordCanvas({ error: error.message }));
  for (const event of ['frameattached', 'framedetached', 'framenavigated'])
    cockpit.on(event, (frame) => recordCanvas({ event, url: frame.url() }));
  await expect(cockpit.getByRole('complementary', { name: 'Canvas de la session' })).toBeVisible();
  await cockpit.getByRole('button', { name: 'Ouvrir l’aperçu interactif' }).click();
  const preview = cockpit.locator('iframe[title="Aperçu de Prototype interactif"]');
  const previewFrame = preview.contentFrame();
  const previewButton = previewFrame.getByRole('button', { name: 'Ajouter à l’aperçu' });
  await expect(previewButton).toBeVisible();
  // The frame can be taller than a small desktop viewport. Align its start, then
  // check the button in main-frame coordinates instead of requiring the whole frame.
  await preview.evaluate((frame) =>
    frame.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' }),
  );
  const [buttonBox, viewport] = await Promise.all([
    previewButton.boundingBox(),
    cockpit.evaluate(() => ({ width: innerWidth, height: innerHeight })),
  ]);
  assert.ok(buttonBox, 'Canvas interaction must have a visible bounding box');
  assert.ok(
    buttonBox.x >= 0 &&
      buttonBox.y >= 0 &&
      buttonBox.x + buttonBox.width <= viewport.width &&
      buttonBox.y + buttonBox.height <= viewport.height,
    `Canvas interaction must fit the desktop viewport: ${JSON.stringify({ buttonBox, viewport })}`,
  );
  // DOM visibility does not prove that native input reaches an isolated child
  // surface yet. Require a trusted mouse event in that child before one click.
  await previewButton.evaluate((button) => {
    button.__keraiSmokePointerReady = false;
    const observed = (event) => {
      if (!event.isTrusted || event.pointerType !== 'mouse') return;
      button.__keraiSmokePointerReady = true;
      button.removeEventListener('pointermove', observed);
    };
    button.addEventListener('pointermove', observed);
  });
  const pointerReadyDeadline = Date.now() + 5000;
  const pointerReadyTimeLeft = () => Math.max(1, pointerReadyDeadline - Date.now());
  await expect
    .poll(
      async () => {
        await previewButton.hover({ timeout: pointerReadyTimeLeft() });
        return previewButton.evaluate(
          (button) => button.__keraiSmokePointerReady === true,
          undefined,
          {
            timeout: pointerReadyTimeLeft(),
          },
        );
      },
      {
        timeout: 5000,
        message: 'A trusted mouse move must reach the Canvas button before clicking',
      },
    )
    .toBe(true);
  await previewFrame.getByLabel('Nom de la tâche').fill('Vérifier le prototype livré');
  await previewButton.click();
  await expect(previewFrame.getByRole('listitem')).toHaveText('Vérifier le prototype livré');
  const previewPage = cockpit.frames().find((frame) => frame.url().startsWith('kerai://canvas/'));
  assert.ok(previewPage);
  assert.deepEqual(
    await previewPage.evaluate(async (url) => {
      let parentBlocked = false,
        networkBlocked = false;
      try {
        void window.parent.document.body;
      } catch {
        parentBlocked = true;
      }
      try {
        await fetch(url);
      } catch {
        networkBlocked = true;
      }
      window.parent.postMessage({ type: 'createFeature', title: 'Forbidden Canvas session' }, '*');
      return {
        require: typeof window.require,
        process: typeof window.process,
        bridge: typeof window.keraiDesktop,
        parentBlocked,
        networkBlocked,
      };
    }, origin),
    {
      require: 'undefined',
      process: 'undefined',
      bridge: 'undefined',
      parentBlocked: true,
      networkBlocked: true,
    },
  );
  assert.equal((await state(cockpit)).features.length, 1);
  const savedTemplate = await request(
    cockpit,
    {
      type: 'canvasTemplateSave',
      requestId: randomUUID(),
      id: 'desktop-smoke-canvas',
      expectedRevision: 0,
      value: { title: 'Modèle de test', kind: 'document', content: 'Modèle conservé', cards: [] },
      description: 'Synthetic',
    },
    'canvasResult',
  );
  assert.equal(savedTemplate.error, undefined);
  await screenshot(cockpit, 'canvas');

  const kit = await request(cockpit, { type: 'kitCatalog', requestId: randomUUID() }, 'kitResult');
  assert.equal(kit.error, undefined);
  assert.ok(kit.catalog);
  progress('external editor opens the chosen file');
  await send(cockpit, { type: 'openFile', featureId, path: 'notes.txt' });
  await expect
    .poll(() => readFile(marker, 'utf8').catch(() => undefined))
    .toBe(JSON.stringify([path.join(project, 'notes.txt')]));

  progress('detached dashboard and isolated IPC');
  await send(cockpit, { type: 'dashboardDetach' });
  const dashboard = await windowAt('/dashboard');
  await secure(dashboard, 'keraiDesktop');
  await send(dashboard, { ...create, requestId: randomUUID(), title: 'Never execute' });
  assert.equal((await state(dashboard)).features.length, 1);
  await closePage(dashboard);

  progress('packaged browser worker, local application and controlled command');
  const appId = randomUUID(),
    at = new Date().toISOString();
  const chrome = chromium.executablePath();
  const profile = {
    id: appId,
    name: 'Local smoke',
    projectIds: [projectId],
    origin,
    allowedOrigins: [origin],
    interactionPolicy: 'inspect',
    environment: { projectId, startTask: 'Smoke task' },
    createdAt: at,
    updatedAt: at,
    ...(existsSync(chrome) ? { browserExecutable: chrome } : {}),
  };
  await navigation(cockpit, { action: 'saveApplication', application: profile });
  const prepared = await navigation(cockpit, { action: 'prepare', applicationId: appId });
  assert.equal(prepared.preparation?.ready, true);
  await navigation(cockpit, { action: 'closeBrowser' });
  await navigation(cockpit, { action: 'environmentTask', applicationId: appId, task: 'start' });
  await expect
    .poll(() => readFile(path.join(userData, 'logs', 'kerai.log'), 'utf8').catch(() => ''))
    .toContain('kerai-desktop-command-started');

  progress('cancel quit with active work and stop the process');
  await application.evaluate(({ app, BrowserWindow }) => {
    if (process.platform === 'darwin') app.quit();
    else BrowserWindow.getAllWindows()[0].close();
  });
  await expect
    .poll(() =>
      application.evaluate(() =>
        globalThis.smokeNativeDialogs.some((x) => /Interrompre les opérations/.test(x.message)),
      ),
    )
    .toBe(true);
  assert.equal(cockpit.isClosed(), false);
  await cockpit.evaluate(() => window.keraiDesktop.openSettings());
  const reopenedSettings = await windowAt('/settings');
  await expect(reopenedSettings.locator('#running-commands')).toContainText('Smoke task');
  await reopenedSettings.getByRole('button', { name: 'Arrêter', exact: true }).click();
  await expect(reopenedSettings.locator('#running-commands')).toContainText('Aucune commande');
  await closePage(reopenedSettings);

  progress('personal Azure theme and resizable navigation');
  await request(
    cockpit,
    { type: 'setTheme', theme: 'azure-clair', requestId: randomUUID() },
    'themeState',
  );
  await request(cockpit, { type: 'setZoom', zoom: 100, requestId: randomUUID() }, 'zoomState');
  await expect(cockpit.locator('html')).toHaveAttribute(
    'data-studio-theme-effective',
    'azure-clair',
  );
  progress('global developer workstation: process, logs, project and persistence');
  const workstation = (command) =>
    request(
      cockpit,
      { type: 'workstation', requestId: randomUUID(), command },
      'workstationResult',
    );
  const workstationInitial = await workstation({ action: 'snapshot' });
  assert.equal(workstationInitial.error, undefined);
  assert.ok(workstationInitial.snapshot.projects.some((p) => p.id === projectId));
  const workstationConfig = workstationInitial.snapshot.config;
  workstationConfig.services = [
    {
      id: 'native-service',
      projectId,
      name: 'Native workstation service',
      executable: process.execPath,
      args: [
        '-e',
        'console.log("2026-12-09T12:00:00Z INFO native workstation ready");setInterval(()=>{},1000)',
      ],
      directory: '',
      healthUrl: '',
      dependencies: [],
    },
  ];
  assert.equal((await workstation({ action: 'save', config: workstationConfig })).error, undefined);
  const workstationStarted = await workstation({
    action: 'service',
    id: 'native-service',
    operation: 'start',
  });
  assert.equal(workstationStarted.error, undefined);
  assert.equal(workstationStarted.snapshot.services[0].status, 'running');
  // A started process may not have flushed its first line yet. Wait for stdout
  // before requesting the single, immutable diagnostic export.
  await expect
    .poll(async () => (await workstation({ action: 'logs', id: 'native-service' })).logs, {
      timeout: 10_000,
    })
    .toContain('native workstation ready');
  const workstationLogs = await workstation({
    action: 'logs',
    id: 'native-service',
    diagnostic: true,
  });
  assert.equal(workstationLogs.error, undefined);
  assert.match(await readFile(workstationLogs.logPath, 'utf8'), /native workstation ready/);
  await cockpit.getByRole('button', { name: 'Tous les outils', exact: true }).click();
  await cockpit.getByRole('button', { name: 'Poste de dev', exact: true }).click();
  await expect(cockpit.getByRole('heading', { name: 'Poste de dev', level: 1 })).toBeVisible();
  await cockpit.getByRole('button', { name: 'Services & profils', exact: false }).click();
  await expect(
    cockpit.getByRole('heading', { name: 'Native workstation service', exact: true }),
  ).toBeVisible();
  await screenshot(cockpit, 'workstation');
  assert.equal(
    (await workstation({ action: 'service', id: 'native-service', operation: 'stop' })).error,
    undefined,
  );
  progress('native diagnostic worker: multiple days and servers');
  const logA = path.join(scratch, 'api-day-1.jsonl');
  const logB = path.join(scratch, 'worker-day-2.log');
  await writeFile(
    logA,
    JSON.stringify({
      timestamp: '2026-12-08T10:00:00Z',
      level: 'error',
      message: 'Diagnostic native API',
      server: 'api-01',
      traceId: 'smoke-trace',
    }),
  );
  await writeFile(logB, '2026-12-09T12:00:00+01:00 INFO Diagnostic native worker\n');
  const diagnosticImported = await request(
    cockpit,
    {
      type: 'diagnostic',
      requestId: randomUUID(),
      command: {
        action: 'import',
        name: 'Diagnostic natif',
        mode: 'linked',
        inputs: [{ path: logA }, { path: logB, server: 'worker-02' }],
        mapping: {},
        offsetMinutes: 0,
        recursive: false,
      },
    },
    'diagnosticResult',
  );
  assert.equal(diagnosticImported.error, undefined);
  assert.equal(diagnosticImported.library.sources[0].count, 2);
  const diagnosticQuery = {
    sourceIds: [],
    text: 'Diagnostic native',
    exclude: '',
    caseSensitive: false,
    levels: [],
    servers: [],
    filters: [],
    bookmarked: false,
    offset: 0,
    limit: 100,
    order: 'desc',
  };
  const diagnosticResults = await request(
    cockpit,
    {
      type: 'diagnostic',
      requestId: randomUUID(),
      command: { action: 'query', query: diagnosticQuery },
    },
    'diagnosticResult',
  );
  assert.equal(diagnosticResults.error, undefined);
  assert.equal(diagnosticResults.search.total, 2);
  assert.equal(diagnosticResults.search.serverCount, 2);
  const diagnosticFavourite = await request(
    cockpit,
    {
      type: 'diagnostic',
      requestId: randomUUID(),
      command: { action: 'bookmark', eventId: diagnosticResults.search.events[0].id, value: true },
    },
    'diagnosticResult',
  );
  assert.equal(diagnosticFavourite.error, undefined);
  await cockpit.getByRole('button', { name: 'Tous les outils', exact: true }).click();
  await cockpit.getByRole('button', { name: 'Explorer les logs', exact: true }).click();
  await expect(cockpit.locator('.diagnostic-results')).toContainText('Diagnostic native API');
  await expect(cockpit.locator('.diagnostic-results')).toContainText('worker-02');
  await screenshot(cockpit, 'diagnostic');
  await cockpit.getByRole('button', { name: 'Sessions', exact: true }).click();
  const railHandle = cockpit.getByRole('separator', { name: 'Largeur du menu' });
  await railHandle.focus();
  await railHandle.press('Shift+ArrowRight');
  await expect(railHandle).toHaveAttribute('aria-valuenow', '240');
  await cockpit.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
  await expect(cockpit.locator('.rail-sidebar')).toHaveCSS('width', '66px');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).settings[
          'appearance.navigation'
        ],
    )
    .toEqual({ collapsed: true, width: 240 });

  progress('restore renderer view, session, trust and appearance after relaunch');
  const viewId = randomUUID();
  await cockpit.evaluate((id) => {
    const bridge = window.keraiDesktop;
    bridge.setState({ ...bridge.getState(), smokeMarker: id });
  }, viewId);
  await quit();
  application = await launch();
  const restored = await windowAt('/');
  await expect
    .poll(() => restored.evaluate(() => window.keraiDesktop.getState()?.smokeMarker))
    .toBe(viewId);
  await expect(restored.getByRole('heading', { name: 'Smoke de KerAI', exact: true })).toBeVisible({
    timeout: 25_000,
  });
  await expect(restored.locator('html')).toHaveAttribute(
    'data-studio-theme-effective',
    'azure-clair',
  );
  await expect(restored.locator('.rail-sidebar')).toHaveCSS('width', '66px');
  await restored.getByRole('button', { name: 'Agrandir le menu', exact: true }).click();
  await expect(restored.locator('.rail-sidebar')).toHaveCSS('width', '276px');
  await screenshot(restored, 'cockpit');
  const latest = await state(restored);
  assert.equal(latest.features.find((f) => f.id === featureId).canvases[0].id, canvasId);
  const restoredTemplates = await request(
    restored,
    { type: 'canvasLibrary', requestId: randomUUID() },
    'canvasResult',
  );
  assert.ok(restoredTemplates.templates.some((t) => t.id === 'desktop-smoke-canvas'));
  assert.equal(latest.workspace.trusted, true);
  const restoredWorkstation = await request(
    restored,
    { type: 'workstation', requestId: randomUUID(), command: { action: 'snapshot' } },
    'workstationResult',
  );
  assert.equal(restoredWorkstation.error, undefined);
  assert.equal(restoredWorkstation.snapshot.config.services[0].id, 'native-service');
  assert.equal(restoredWorkstation.snapshot.services[0].status, 'stopped');
  const restoredLogs = await request(
    restored,
    {
      type: 'diagnostic',
      requestId: randomUUID(),
      command: { action: 'query', query: { ...diagnosticQuery, bookmarked: true } },
    },
    'diagnosticResult',
  );
  assert.equal(restoredLogs.error, undefined);
  assert.equal(
    restoredLogs.search.total,
    1,
    'Diagnostic favourite and index survive a real relaunch',
  );
  assert.deepEqual(
    latest.features.map((feature) => feature.id),
    [featureId],
  );
  progress('native tabs: drafts, detaching, pinning, closing and reopening');
  const tabSession = await exerciseTabs(application, restored, screenshot);
  await quit();
  application = await launch();
  progress('restore multiple tabs after a full restart');
  await checkRestoredTabs(application, tabSession);
  await quit();

  progress('recover an intact tab next to a torn view, then a torn index');
  const indexFile = path.join(userData, 'tabs.json');
  const index = JSON.parse(await readFile(indexFile, 'utf8'));
  const intact = index.windows[0].tabs[0];
  const torn = randomUUID();
  await writeFile(
    path.join(userData, 'tab-views', intact.id + '.json'),
    JSON.stringify({ view: 'sessions', navigationVersion: 3, smokeMarker: intact.id }),
  );
  await writeFile(path.join(userData, 'tab-views', torn + '.json'), '{broken');
  index.windows = [
    { ...index.windows[0], activeId: torn, tabs: [{ ...intact, id: torn }, intact] },
  ];
  await writeFile(indexFile, JSON.stringify(index));
  application = await launch();
  const recovered = await windowAt('/');
  await expect
    .poll(() => recovered.evaluate(() => window.keraiDesktop.getState()?.smokeMarker))
    .toBe(intact.id);
  await quit();
  const recovery = path.join(userData, 'tab-recovery');
  const [backup] = await readdir(recovery);
  assert.equal(await readFile(path.join(recovery, backup, torn + '.json'), 'utf8'), '{broken');
  assert.equal(JSON.parse(await readFile(indexFile, 'utf8')).windows[0].tabs.length, 1);
  await writeFile(indexFile, '{torn-index');
  application = await launch();
  await windowAt('/');
  await quit();
  const indexBackup = (await readdir(recovery)).find((name) => name !== backup);
  assert.equal(
    await readFile(path.join(recovery, indexBackup, 'tabs.json'), 'utf8'),
    '{torn-index',
  );
  assert.ok(JSON.parse(await readFile(indexFile, 'utf8')).windows.length);
  console.log('Desktop smoke passed (' + (executablePath ? 'packaged' : 'staged') + ').');
}
try {
  await exerciseDesktop();
} catch (error) {
  console.error('Desktop smoke failed during ' + stage, error);
  if (canvasDiagnostics.length) console.error('Canvas diagnostics', canvasDiagnostics);
  if (application) {
    const livePages = application.windows().filter((page) => !page.isClosed());
    const capture = livePages.find((page) => page.url() === 'kerai://app/') ?? livePages[0];
    if (capture) {
      const failureImage = path.join(root, 'test-results', 'desktop-smoke-failure.png');
      await mkdir(path.dirname(failureImage), { recursive: true })
        .then(() => capture.screenshot({ path: failureImage, timeout: 2000 }))
        .catch((failure) =>
          console.error('Desktop failure screenshot unavailable', failure.message),
        );
    }
    console.error(
      'Desktop window focus',
      await application
        .evaluate(({ BrowserWindow }) => ({
          focused: BrowserWindow.getFocusedWindow()?.id,
          windows: BrowserWindow.getAllWindows().map((win) => ({
            id: win.id,
            focus: win.isFocused(),
            bounds: win.getBounds(),
            url: win.webContents.getURL(),
          })),
        }))
        .catch(() => undefined),
    );
    for (const page of application.windows()) {
      if (!page.isClosed())
        console.error(
          'Desktop geometry',
          await page
            .evaluate(() => ({
              viewport: { width: innerWidth, height: innerHeight },
              scroll: { x: scrollX, y: scrollY },
              frames: Array.from(document.querySelectorAll('iframe'), (frame) => ({
                src: frame.src,
                bounds: frame.getBoundingClientRect().toJSON(),
              })),
            }))
            .catch(() => undefined),
        );
      for (const frame of page.frames())
        if (frame.url().startsWith('kerai://canvas/'))
          console.error(
            'Canvas at failure',
            frame.url(),
            await frame
              .locator('body')
              .innerHTML({ timeout: 2000 })
              .catch(() => ''),
          );
      if (!page.isClosed())
        console.error(
          page.url(),
          (
            await page
              .locator('body')
              .innerText({ timeout: 2000 })
              .catch(() => '')
          ).slice(0, 2000),
        );
    }
    const log = await readFile(path.join(userData, 'logs', 'kerai.log'), 'utf8').catch(() => '');
    console.error(log.slice(-2400));
  }
  throw error;
} finally {
  if (application) {
    const closed = application.waitForEvent('close', { timeout: 10_000 }).catch(() => {});
    const childProcess = application.process();
    if (process.platform === 'win32' && childProcess?.exitCode === null) {
      // Only a failed smoke reaches this path. Kill its owned process tree so
      // Chromium cannot retain locks in the disposable test profile.
      try {
        execFileSync('taskkill', ['/PID', String(childProcess.pid), '/T', '/F'], { stdio: 'pipe' });
      } catch (error) {
        console.warn('Desktop test process cleanup:', error.message);
      }
    } else {
      await application
        .evaluate(({ app }) => {
          setImmediate(() => app.exit(1));
        })
        .catch(() => {});
    }
    await closed;
  }
  local.closeAllConnections();
  if (local.listening) await new Promise((resolve) => local.close(resolve));
  await rm(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(
    (error) => console.warn('Desktop temporary profile cleanup:', error.message),
  );
}
