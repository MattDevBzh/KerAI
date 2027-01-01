// Local component checks and a separate, strictly structured human journal.
// Never start an IDE, provider, or project checkout on the user's behalf.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

const missions = process.env.KERAI_BENCHMARK_MISSIONS === '1';
const cases = {
  ...(missions
    ? {
        'BUG-58': ['supervisor', 'BUG-58'],
        'US-43': ['supervisor', 'US-43'],
        REPRISE: ['supervisor', 'isole une réponse perdue'],
      }
    : {}),
  C01: ['git-review', 'C01 shows only'],
  C02: ['ui', 'un brouillon de réglages survit au bandeau'],
  C03: ['diagnostic', 'C03 keeps the'],
  C04: ['projects', 'C04 checks the'],
  C05: ['proofs', 'keeps runtime observations separate from conclusions'],
  C06: ['pr-administration', 'rechecks human replies and commit changes after confirmation'],
};
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const model = z
  .string()
  .regex(/^(auto|(?:gpt|claude|gemini|o[134]|grok|raptor|oswe|copilot)[-a-zA-Z0-9.]{0,64})$/)
  .nullable();
const record = z
  .object({
    scenario: z.enum(Object.keys(cases)),
    tool: z.enum(['kerai', 'vscode', 'vs']),
    version: z
      .string()
      .regex(/^\d+(?:\.\d+){1,4}$/)
      .nullable(),
    status: z.enum(['success', 'failure', 'abandoned', 'unavailable']),
    requestedModel: model,
    observedModel: model,
    activeMs: count.nullable(),
    totalMs: count.nullable(),
    decisions: count.nullable(),
    corrections: count.nullable(),
    clicks: count.nullable(),
    requests: count.nullable(),
    switches: count.nullable(),
    errors: count.nullable(),
    ...(missions
      ? {
          wrongTargets: count.nullable(),
          interventions: z
            .object({ business: count, permission: count, review: count, recovery: count })
            .strict()
            .nullable(),
        }
      : {}),
    nanoAiu: count.nullable(),
  })
  .strict()
  .refine((r) => r.activeMs === null || (r.totalMs !== null && r.activeMs <= r.totalMs))
  .refine(
    (r) =>
      r.status === 'unavailable' ||
      [r.version, r.activeMs, r.totalMs, r.decisions, r.corrections].every((v) => v !== null),
  );
const empty = {
  requestedModel: null,
  observedModel: null,
  activeMs: null,
  totalMs: null,
  decisions: null,
  corrections: null,
  clicks: null,
  requests: null,
  switches: null,
  errors: null,
  ...(missions ? { wrongTargets: null, interventions: null } : {}),
  nanoAiu: null,
};
const run = promisify(execFile);
const cwd = process.cwd();
const version = JSON.parse(await readFile('package.json', 'utf8')).version;
async function execute(script, args, file, env = {}) {
  try {
    await run(process.execPath, [join(cwd, 'node_modules', script), ...args], {
      cwd,
      timeout: 120000,
      maxBuffer: 8_000_000,
      env: { ...process.env, ...env },
    });
  } catch (error) {
    if (error.code !== 1) return;
  }
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return;
  }
}
async function replay() {
  const dir = await mkdtemp(join(tmpdir(), 'kerai-replay-'));
  try {
    const specs = Object.values(cases).filter(([suite]) => suite !== 'ui');
    const file = join(dir, 'unit.json');
    const unit = await execute(
      'vitest/vitest.mjs',
      [
        'run',
        ...specs.map(([suite]) => 'tests/' + suite + '.test.ts'),
        '-t',
        specs.map(([, title]) => title).join('|'),
        '--reporter=json',
        '--outputFile=' + file,
        '--maxWorkers=1',
      ],
      file,
    );
    const tests = unit?.testResults?.flatMap((suite) => suite.assertionResults) ?? [];
    // A private server prevents replaying the baseline against a running candidate.
    const { createServer } = await import('vite');
    const server = await createServer({
      server: { host: '127.0.0.1', port: 0, open: false },
      logLevel: 'error',
      cacheDir: join(dir, 'cache'),
    });
    try {
      await server.listen();
      const config = join(dir, 'pw.cjs');
      const output = join(dir, 'ui.json');
      const use = {
        baseURL: 'http://127.0.0.1:' + server.httpServer.address().port,
        viewport: { width: 1440, height: 1000 },
      };
      await writeFile(
        config,
        'module.exports=' +
          JSON.stringify({
            testDir: join(cwd, 'tests'),
            testMatch: 'ui.spec.ts',
            outputDir: join(dir, 'pw'),
            use,
            reporter: [['json', { outputFile: output }]],
          }),
      );
      const ui = await execute(
        '@playwright/test/cli.js',
        ['test', '--config', config, '--workers=1', '-g', cases.C02[1]],
        output,
      );
      const specs = ui?.suites?.flatMap((s) => s.specs) ?? [];
      for (const spec of specs) {
        const result = spec.tests[0]?.results[0];
        if (result)
          tests.push({ title: spec.title, status: result.status, duration: result.duration });
      }
    } finally {
      await server.close();
    }
    return Object.entries(cases).map(([scenario, [, title]]) => {
      const matches = tests.filter((test) => test.title?.startsWith(title));
      const test = matches.length === 1 ? matches[0] : undefined;
      const status =
        test?.status === 'passed'
          ? 'success'
          : ['failed', 'timedOut'].includes(test?.status)
            ? 'failure'
            : 'unavailable';
      return {
        ...empty,
        scenario,
        tool: 'kerai',
        version,
        status,
        testMs: Number.isFinite(test?.duration) ? Math.round(test.duration) : null,
      };
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const [mode, file, ...extra] = process.argv.slice(2);
if (mode === '--template' && !file) {
  console.log(
    JSON.stringify(
      ['kerai', 'vscode', 'vs'].flatMap((tool) =>
        Object.keys(cases).map((scenario) => ({
          scenario,
          tool,
          version: tool === 'kerai' ? version : null,
          status: 'unavailable',
          ...empty,
        })),
      ),
      null,
      2,
    ),
  );
} else {
  const human = mode === '--record';
  if (extra.length || (mode && (!human || !file)))
    throw Error('Usage: --template | --record <json>');
  let results;
  if (human) {
    try {
      results = z
        .array(record)
        .min(1)
        .max(500)
        .parse(JSON.parse(await readFile(file, 'utf8')));
    } catch {
      throw Error(
        'Journal invalide. Vérifie le modèle de saisie, les unités et les champs autorisés.',
      );
    }
  } else results = await replay();
  const report = {
    schema: 1,
    ...(missions ? { track: 'supervision-v3' } : {}),
    kind: human ? 'human' : 'component',
    at: new Date().toISOString(),
    machine: {
      platform: process.platform,
      arch: process.arch,
      processors: availableParallelism(),
      node: process.version,
    },
    results,
  };
  const directory = resolve('artifacts/stabilisation');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, randomUUID() + '.json');
  await writeFile(path, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.table(
    results.map(({ scenario, tool, status, testMs, activeMs, nanoAiu }) => ({
      scenario,
      tool,
      status,
      testMs,
      activeMs,
      nanoAiu,
    })),
  );
  console.log(path);
  if (!human && results.some((r) => r.status !== 'success')) process.exitCode = 1;
}
