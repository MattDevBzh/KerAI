// Reproducible large archive, one changing session. No model or user data is accessed.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { deepStrictEqual } from 'node:assert';

const baseline = process.argv[2] ?? 'ab4b2f2';
const rounds = Number(process.env.BENCHMARK_ROUNDS || 5);
async function load(contents, directory) {
  const result = await build({
    stdin: { contents, resolveDir: resolve(directory), loader: 'ts' },
    write: false,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
  );
}
const [{ Store: BeforeStore }, { StateEncoder: BeforeEncoder }, current] = await Promise.all([
  load(
    execFileSync('git', ['show', `${baseline}:src/core/store.ts`], { encoding: 'utf8' }),
    'src/core',
  ),
  load(
    execFileSync('git', ['show', `${baseline}:src/shared/stateTransfer.ts`], { encoding: 'utf8' }),
    'src/shared',
  ),
  load(
    "export { Store, defaultSettings } from './src/core/store'; export { StateEncoder, StateReceiver } from './src/shared/stateTransfer'; export { StateSnapshots } from './src/shared/stateSnapshots'; export { WorkflowEngine } from './src/core/workflow'; export { demoState } from './webview/demo';",
    '.',
  ),
]);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const rounded = (n) => +n.toFixed(2);
const results = [];
const directory = await mkdtemp(join(tmpdir(), 'kerai-heavy-state-'));
try {
  for (const count of [100, 1000]) {
    const engine = new current.WorkflowEngine();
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
    for (let i = 0; i < count; i++) {
      const feature = engine.createFeature(workflow, { title: `Session ${i}`, description: '' });
      engine.beginRun(feature.id, 'run');
      engine.finishRun(feature.id, 'run', {
        content: 'Rapport synthétique. '.repeat(1040),
        questions: [],
        changedFiles: [],
      });
    }
    const state = { ...structuredClone(current.demoState), features: engine.features };
    const variants = {};
    for (const [label, Store, Encoder] of [
      ['baseline', BeforeStore, BeforeEncoder],
      ['optimized', current.Store, current.StateEncoder],
    ]) {
      const root = join(directory, `${label}-${count}`);
      await mkdir(root);
      const store = new Store(root),
        encoder = new Encoder(),
        receiver = new current.StateReceiver(),
        snapshots = new current.StateSnapshots();
      const capture = () =>
        label === 'baseline'
          ? structuredClone(state)
          : snapshots.capture(state, new Set([state.features[0].id]));
      await store.save(state.features, current.defaultSettings);
      receiver.receive(JSON.parse(JSON.stringify(encoder.encode(capture()))));
      const sync = [],
        saves = [],
        transfer = [];
      let wire;
      for (let round = 0; round < rounds; round++) {
        state.features[0].description = `Change ${label} ${round}`;
        let start = performance.now();
        const saving = store.save(
          state.features,
          current.defaultSettings,
          [],
          label === 'optimized' ? new Set([state.features[0].id]) : undefined,
        );
        sync.push(performance.now() - start);
        await saving;
        saves.push(performance.now() - start);
        start = performance.now();
        wire = JSON.stringify(encoder.encode(capture()));
        transfer.push(performance.now() - start);
        deepStrictEqual(receiver.receive(JSON.parse(wire)), JSON.parse(JSON.stringify(state)));
      }
      deepStrictEqual(
        (await new current.Store(root).load()).features,
        JSON.parse(JSON.stringify(state.features)),
      );
      variants[label] = {
        savePreparationMedianMs: rounded(median(sync)),
        durableSaveMedianMs: rounded(median(saves)),
        captureAndEncodeMedianMs: rounded(median(transfer)),
        deltaBytes: Buffer.byteLength(wire),
      };
    }
    const reduction = Object.fromEntries(
      ['savePreparationMedianMs', 'durableSaveMedianMs', 'captureAndEncodeMedianMs'].map((key) => [
        key,
        rounded(100 * (1 - variants.optimized[key] / variants.baseline[key])),
      ]),
    );
    results.push({
      sessions: count,
      reportCharacters: state.features[0].steps[0].attempts[0].artifact.content.length,
      stateBytes: Buffer.byteLength(JSON.stringify(state)),
      rounds,
      ...variants,
      reductionPercent: reduction,
    });
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
console.log(
  JSON.stringify(
    {
      baseline,
      node: process.version,
      scope:
        'Synthetic durable store + detached snapshot/encoding; excludes VS Code transport, React and model latency. Timings are measurements, not CI assertions.',
      results,
    },
    null,
    2,
  ),
);
