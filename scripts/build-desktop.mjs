import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const run = (script) => {
  const result = spawnSync(process.execPath, script, { stdio: 'inherit', cwd: root });
  if (result.status !== 0) throw new Error(`Build failed: ${script.join(' ')}`);
};
run(['scripts/build.mjs']);
run(['node_modules/vite/bin/vite.js', 'build']);
await mkdir('dist/desktop/pages', { recursive: true });
for (const name of ['main', 'preload']) {
  await build({
    entryPoints: [`src/desktop/${name}.ts`],
    outfile: `dist/desktop/${name}.cjs`,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
    sourcemap: true,
    logLevel: 'info',
  });
}
for (const name of ['settings', 'diff', 'tabs']) {
  await build({
    entryPoints: [`src/desktop/${name}Page.ts`],
    outfile: `dist/desktop/pages/${name}.js`,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome140',
    logLevel: 'info',
  });
}
await cp('src/desktop/pages', 'dist/desktop/pages', { recursive: true });

// Stage an app with its own manifest. Never ship the extension manifest or the development tree.
const staging = path.join(root, 'dist', 'desktop-app');
await rm(staging, { recursive: true, force: true });
await mkdir(path.join(staging, 'dist'), { recursive: true });
for (const name of ['desktop', 'webview', 'navigation-runtime'])
  await cp(path.join('dist', name), path.join(staging, 'dist', name), { recursive: true });
for (const name of ['copilot-launcher.js', 'remote-review-worker.cjs', 'diagnostic-worker.cjs'])
  await cp(path.join('dist', name), path.join(staging, 'dist', name));
for (const name of ['defaults', 'resources'])
  await cp(name, path.join(staging, name), { recursive: true });
for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) await cp(name, path.join(staging, name));
await writeFile(
  path.join(staging, 'package.json'),
  JSON.stringify(
    {
      name: 'kerai-desktop',
      productName: 'KerAI',
      version: pkg.version,
      description: 'Vos projets, vos agents Copilot et vos sessions dans une application autonome.',
      author: 'MattDevBzh',
      license: pkg.license,
      main: 'dist/desktop/main.cjs',
      repository: pkg.repository,
      dependencies: {},
    },
    null,
    2,
  ) + '\n',
);
await writeFile(
  path.join(staging, 'update-policy.json'),
  JSON.stringify({ macSigned: process.env.KERAI_SIGNED_RELEASE === '1' }),
);
await writeFile(
  path.join(staging, 'build-info.json'),
  JSON.stringify(
    {
      version: pkg.version,
      electron: pkg.devDependencies.electron,
      copilotSdk: pkg.dependencies['@microsoft/copilot-sdk'],
      sourceCommit: spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),
      builtAt: new Date().toISOString(),
    },
    null,
    2,
  ) + '\n',
);
console.log(`Desktop staged: ${staging}`);
