import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { openCodeProjects } from '../src/host/workstation/system';
import { trackEditorPresence } from '../src/host/workstation/editorPresence';
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
it('only confirms current live editor heartbeats and exact workspace paths', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kerai-editor-presence-'));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  vi.stubEnv('KERAI_EDITOR_PRESENCE_DIR', root);
  await writeFile(
    path.join(root, 'current.json'),
    JSON.stringify({ at: Date.now(), pid: process.pid, roots: ['/work/api'] }),
  );
  await writeFile(
    path.join(root, 'stale.json'),
    JSON.stringify({ at: Date.now() - 60000, pid: process.pid, roots: ['/work/old'] }),
  );
  await writeFile(
    path.join(root, 'invalid.json'),
    JSON.stringify({ at: Date.now(), pid: -1, roots: ['/work/invalid'] }),
  );
  const roots = await openCodeProjects();
  expect([...roots]).toEqual(['/work/api']);
  expect(roots.has('/work')).toBe(false);
});
it('updates the exact project and removes its heartbeat on normal disposal', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kerai-editor-live-'));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'presence');
  vi.stubEnv('KERAI_EDITOR_PRESENCE_DIR', directory);
  const a = path.join(root, 'a'),
    b = path.join(root, 'b');
  await mkdir(a);
  await mkdir(b);
  let current = [a];
  const tracker = trackEditorPresence(() => current);
  cleanups.push(async () => tracker.dispose());
  await expect.poll(async () => [...(await openCodeProjects())]).toHaveLength(1);
  current = [b];
  tracker.refresh();
  await expect
    .poll(async () => [...(await openCodeProjects())].some((p) => p.endsWith(path.sep + 'b')))
    .toBe(true);
  tracker.dispose();
  await expect
    .poll(async () => (await readdir(directory)).filter((f) => f.endsWith('.json')).length)
    .toBe(0);
});
