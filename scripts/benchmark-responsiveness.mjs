// Run from the repository root. Compare the same synthetic projects with a trusted Git revision.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { deepStrictEqual, strictEqual } from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const baseline = execFileSync(
  'git',
  ['rev-parse', '--verify', (process.argv[2] ?? '33e04f4') + '^{commit}'],
  { encoding: 'utf8' },
).trim();
const rounds = 9;
const require = createRequire(import.meta.url);
await mkdir('artifacts', { recursive: true });
const dir = await mkdtemp(resolve('artifacts', 'responsiveness-'));
process.env.COPILOT_HOME = join(dir, 'profile');
const previous = join(dir, 'previous');

async function compile(root, name) {
  const outfile = join(dir, name + '.cjs');
  await build({
    stdin: {
      contents: `
        export { StudioService } from './src/host/StudioService';
        export { StudioHub } from './src/host/StudioHub';
        export { Store, defaultSettings } from './src/core/store';
        export { WorkflowEngine } from './src/core/workflow';
        export { StateEncoder, StateReceiver } from './src/shared/stateTransfer';
        export { navigationMaintenance } from './src/shared/navigationRecipes';
      `,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    packages: 'external',
    platform: 'node',
    format: 'cjs',
    outfile,
  });
  return require(outfile);
}
async function projectFixture(core, number) {
  const path = join(dir, 'project-' + number);
  const storagePath = join(dir, 'history-' + number);
  await mkdir(path);
  const git = (...args) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', ...args], {
      cwd: path,
      stdio: 'pipe',
    });
  git('init', '-b', 'main');
  await writeFile(join(path, 'example.txt'), 'fixture');
  git('add', '.');
  git(
    '-c',
    'user.name=Benchmark',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-m',
    'fixture',
  );
  const engine = new core.WorkflowEngine();
  const workflow = {
    id: 'benchmark',
    name: 'Benchmark',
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
        maxAttempts: 0,
        dependsOn: [],
      },
    ],
  };
  for (let i = 0; i < 100; i++) {
    const feature = engine.createFeature(workflow, {
      title: 'Session ' + i,
      description: '',
      branch: 'main',
    });
    engine.beginRun(feature.id, 'run');
    engine.finishRun(feature.id, 'run', {
      content: 'Rapport de session. '.repeat(1000),
      questions: [],
      changedFiles: [],
    });
  }
  await new core.Store(storagePath).save(engine.features, core.defaultSettings);
  return { id: number ? 'p' + number : 'empty', name: 'Project ' + number, path, storagePath };
}
const library = {
  journeys: Array.from({ length: 1500 }, (_, i) => ({
    id: 'j' + i,
    title: 'Journey ' + i,
    status: 'available',
    revision: 2,
    blocks: i ? [{ journeyId: 'j' + (i - 1), revision: 2 }] : [],
  })),
  codeAnchors: Array.from({ length: 1500 }, (_, i) => ({
    state: i % 3 ? 'current' : 'stale',
    journeyIds: ['j' + i],
    relativePath: 'file' + i,
  })),
};
async function setup(core, projects) {
  const catalog = { state: { projects, selectedProjectIds: ['empty'] } };
  const create = async (project) => {
    const service = new core.StudioService(
      project.path,
      resolve('defaults'),
      new core.Store(project.storagePath),
      () => true,
    );
    await service.initialize();
    return { project, service, devops: { dispose: async () => {} } };
  };
  const hub = new core.StudioHub(catalog, create, false, false);
  const first = await create(projects[0]);
  hub.entries.set('empty', first);
  first.service.on('state', (state) => hub.publish({ entry: first, state }));
  for (const project of projects.slice(1)) await hub.entry(project.id);
  const encoder = new core.StateEncoder(),
    receiver = new core.StateReceiver();
  let state;
  hub.on('state', (snapshot) => {
    state = receiver.receive(JSON.parse(JSON.stringify(encoder.encode(snapshot))));
  });
  hub.publish();
  const ids = [...hub.entries.values()].map((item) => item.service.state.features[0].id);
  let next = 0;
  return {
    load: async () => (await new core.Store(projects[0].storagePath).load()).features,
    start: async () => (await create(projects[0])).service,
    switch: async () => {
      next = (next + 1) % projects.length;
      await hub.activateFeature(ids[next]);
      strictEqual(state.projectCatalog.activeProjectId, projects[next].id);
      return state;
    },
    maintenance: () => core.navigationMaintenance(library),
    close: () => hub.dispose(),
  };
}
try {
  await mkdir(previous);
  execFileSync('tar', ['-xf', '-', '-C', previous], {
    input: execFileSync('git', ['archive', baseline, 'src'], { maxBuffer: 64 * 1024 * 1024 }),
  });
  const before = await compile(previous, 'before'),
    after = await compile(process.cwd(), 'after');
  const projects = [];
  for (let i = 0; i < 4; i++) projects.push(await projectFixture(after, i));
  const variants = [await setup(before, projects), await setup(after, projects)];
  const results = {};
  for (const action of ['load', 'start', 'switch', 'maintenance']) {
    const times = [[], []];
    for (let i = 0; i <= rounds; i++) {
      const values = [];
      for (const index of i % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now();
        const value = await variants[index][action]();
        if (i) times[index].push(performance.now() - start);
        values[index] = action === 'start' ? value.snapshot() : value;
        if (action === 'start') await value.dispose();
      }
      deepStrictEqual(values[0], values[1]);
    }
    const [oldMs, newMs] = times.map((rows) => rows.sort((a, b) => a - b)[Math.floor(rounds / 2)]);
    results[action] = {
      beforeMs: +oldMs.toFixed(2),
      afterMs: +newMs.toFixed(2),
      reductionPercent: +(100 * (1 - newMs / oldMs)).toFixed(1),
    };
  }
  for (const variant of variants) await variant.close();
  console.log(
    JSON.stringify(
      {
        baseline,
        node: process.version,
        platform: process.platform,
        rounds,
        scope:
          'Warm medians. Load or initialize one project of 100 sessions. Switch across 4 projects including encoding and receiving one surface. Maintenance of 1500 journeys and anchors. Synthetic data, no UI, network or model.',
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
