import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mutateCanvases } from '../src/core/canvas';
import { CanvasLibrary } from '../src/host/CanvasLibrary';
import { CanvasPreviews } from '../src/desktop/CanvasPreviews';
import { Store, defaultSettings } from '../src/core/store';
import { demoState } from '../webview/demo';
import { bundledCanvasTemplates, type CanvasContent } from '../src/shared/canvas';
import { parseMessage } from '../src/host/messages';

const roots: string[] = [];
const content: CanvasContent = { title: 'Plan', kind: 'document', content: '# Besoin', cards: [] };
const root = async () => {
  const p = await mkdtemp(join(tmpdir(), 'kerai-canvas-'));
  roots.push(p);
  return p;
};
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { force: true, recursive: true })));
});
describe('shared Canvas data', () => {
  it('migrates the previous desktop store before saving Canvas data', async () => {
    const store = new Store(await root());
    const feature = structuredClone(demoState.features[0]);
    await store.save([feature], defaultSettings);
    const index = JSON.parse(await readFile(store.path, 'utf8'));
    index.schemaVersion = 16;
    await writeFile(store.path, JSON.stringify(index));
    const migrated = await store.load();
    expect(migrated.schemaVersion).toBe(17);
    expect(migrated.features).toEqual([feature]);
    expect(JSON.parse(await readFile(store.path, 'utf8')).schemaVersion).toBe(17);
  });
  it('refuses stale agent revisions and restores human work as a new revision', () => {
    const first = mutateCanvases([], { action: 'create', id: 'plan', value: content }, 'human');
    const second = mutateCanvases(
      first,
      {
        action: 'update',
        id: 'plan',
        expectedRevision: 1,
        value: { ...content, content: 'Modifié par Matt' },
      },
      'human',
    );
    expect(() =>
      mutateCanvases(
        second,
        {
          action: 'update',
          id: 'plan',
          expectedRevision: 1,
          value: { ...content, content: 'Agent en retard' },
        },
        'agent',
      ),
    ).toThrow('a changé');
    const restored = mutateCanvases(
      second,
      { action: 'restore', id: 'plan', expectedRevision: 2, revision: 1 },
      'human',
    )[0];
    expect(restored).toMatchObject({ content: '# Besoin', revision: 3, author: 'human' });
    expect(restored.history.at(-1)?.content).toBe('Modifié par Matt');
    expect(second[0].content).toBe('Modifié par Matt');
  });
  it('bounds history and rejects forged commands, duplicate cards and changing kind', () => {
    let rows = mutateCanvases([], { action: 'create', id: 'plan', value: content }, 'human');
    for (let revision = 1; revision <= 9; revision++)
      rows = mutateCanvases(
        rows,
        {
          action: 'update',
          id: 'plan',
          expectedRevision: revision,
          value: { ...content, content: String(revision) },
        },
        'agent',
      );
    expect(rows[0].history.map((v) => v.revision)).toEqual([5, 6, 7, 8, 9]);
    expect(() =>
      mutateCanvases(
        rows,
        { action: 'update', id: 'plan', expectedRevision: 10, value: { ...content, kind: 'html' } },
        'human',
      ),
    ).toThrow('type');
    const card = { id: 'a', title: 'Une tâche', description: '', status: 'done' };
    expect(() =>
      parseMessage({
        type: 'canvas',
        requestId: crypto.randomUUID(),
        featureId: 'f',
        command: { action: 'create', id: 'x', value: { ...content, cards: [card, card] } },
      }),
    ).toThrow();
    expect(() =>
      parseMessage({
        type: 'canvas',
        requestId: crypto.randomUUID(),
        featureId: 'f',
        command: { action: 'create', id: 'x', value: content, approve: true },
      }),
    ).toThrow();
  });
  it('persists Canvas content and revisions without changing session approvals', async () => {
    const feature = structuredClone(demoState.features[0]);
    feature.canvases = mutateCanvases(
      [],
      { action: 'create', id: 'plan', value: content },
      'human',
    );
    const store = new Store(await root());
    await store.save([feature], defaultSettings);
    const restored = (await store.load()).features[0];
    expect(restored.canvases).toEqual(feature.canvases);
    expect(restored.status).toBe(feature.status);
    expect(restored.finalValidation).toEqual(feature.finalValidation);
  });
  it('shares templates across restarts but isolates every session copy and the supplied catalogue', async () => {
    const path = await root();
    const library = new CanvasLibrary(path);
    await library.save('personal', 0, content, 'Mon plan');
    const template = (await new CanvasLibrary(path).list()).find((t) => t.id === 'personal')!;
    const one = mutateCanvases(
      [],
      { action: 'create', id: 'one', templateId: template.id, value: content },
      'human',
    );
    const two = mutateCanvases(
      [],
      { action: 'create', id: 'two', templateId: template.id, value: content },
      'human',
    );
    mutateCanvases(
      one,
      {
        action: 'update',
        id: 'one',
        expectedRevision: 1,
        value: { ...content, content: 'Privé session 1' },
      },
      'agent',
    );
    await library.save('personal', 1, { ...content, content: 'Nouveau modèle' });
    expect(two[0].content).toBe(content.content);
    expect(template.content).toBe(content.content);
    await expect(library.save('personal', 1, content)).rejects.toThrow('a changé');
    await expect(library.save(bundledCanvasTemplates[0].id, 1, content)).rejects.toThrow(
      'Duplique',
    );
  });
  it('serializes competing writes instead of losing a template update', async () => {
    const library = new CanvasLibrary(await root());
    const results = await Promise.allSettled([
      library.save('same', 0, content),
      library.save('same', 0, { ...content, title: 'Second' }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((await library.list()).find((t) => t.id === 'same')?.title).toBe('Plan');
  });
  it('serves only host-created previews with no network, forms, host origin or filesystem privileges', async () => {
    const previews = new CanvasPreviews();
    const url = previews.create('feature:canvas', '<script>test()</script>');
    const response = previews.response(new Request(url));
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox allow-scripts');
    expect(response.headers.get('Content-Security-Policy')).not.toContain('allow-same-origin');
    expect(response.headers.get('Content-Security-Policy')).toContain("connect-src 'none'");
    expect(previews.response(new Request(url + '/../../secret')).status).toBe(404);
    expect(previews.response(new Request(url, { method: 'POST' })).status).toBe(404);
    const next = previews.create('feature:canvas', 'new');
    expect(previews.has(url)).toBe(false);
    expect(await previews.response(new Request(next)).text()).toBe('new');
  });
});
