// Opt-in synthetic log benchmark. Uses only a temporary index and removes it afterwards.
import { build } from 'esbuild';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { strict as assert } from 'node:assert';

const bundle = await build({
  stdin: {
    contents:
      "export { DiagnosticEngine } from './src/host/diagnostic/engine'; export { emptyLogQuery } from './src/shared/diagnostic';",
    resolveDir: resolve('.'),
    loader: 'ts',
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
});
const { DiagnosticEngine, emptyLogQuery } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);
const root = await mkdtemp(join(tmpdir(), 'kerai-diagnostic-benchmark-'));
const engine = new DiagnosticEngine(join(root, 'index'));
try {
  await engine.initialize();
  const inputs = [];
  let count = 0;
  for (let day = 0; day < 7; day++) {
    for (let server = 1; server <= 4; server++) {
      const location = join(root, `api-${server}-day-${day}.jsonl`);
      const rows = [];
      for (let i = 0; i < 3600; i++) {
        count++;
        rows.push(
          JSON.stringify({
            timestamp: new Date(Date.UTC(2026, 11, 1 + day, 0, 0, i)).toISOString(),
            level: i % 100 ? 'info' : 'error',
            server: `api-${server}`,
            service: 'Orders',
            traceId: `request-${count}`,
            duration: i,
            message: i % 100 ? `Order accepted ${count}` : `Payment failed ${count}`,
          }),
        );
      }
      await writeFile(location, rows.join('\n'));
      inputs.push({ path: location });
    }
  }
  const start = performance.now();
  await engine.ingest(
    {
      action: 'import',
      name: 'Seven days, four servers',
      mode: 'import',
      inputs,
      mapping: {},
      offsetMinutes: 0,
      recursive: false,
    },
    () => {},
    () => false,
  );
  const importMs = Math.round(performance.now() - start);
  const cases = [
    ['overview', {}, count],
    [
      'exact correlation',
      { filters: [{ field: 'traceId', operator: 'equals', value: 'request-100000' }] },
      1,
    ],
    [
      'errors on one server',
      { levels: ['error'], servers: ['api-4'], text: 'Payment failed' },
      252,
    ],
  ];
  const searches = cases.map(([name, patch, expected]) => {
    const start = performance.now();
    const result = engine.query({ ...emptyLogQuery, ...patch });
    assert.equal(result.total, expected, name);
    return { name, count: result.total, ms: Math.round(performance.now() - start) };
  });
  console.log(
    JSON.stringify(
      {
        synthetic: true,
        node: process.version,
        days: 7,
        servers: 4,
        files: 28,
        events: count,
        importMs,
        searches,
      },
      null,
      2,
    ),
  );
} finally {
  engine.close();
  await rm(root, { recursive: true, force: true });
}
