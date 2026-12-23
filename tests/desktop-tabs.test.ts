import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { savedTab, TabSession, validViewState } from '../src/desktop/TabSession';
import { parseDesktopTarget, tabSeed } from '../src/shared/desktopTabs';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'kerai-tabs-'));
  roots.push(root);
  return { root, session: new TabSession(root, vi.fn()) };
}

it('restores independent drafts, pinned order, active tabs and windows after a clean shutdown', async () => {
  const { root, session } = await fixture();
  const first = savedTab(
    { view: 'discussion', discussionDrafts: { one: 'Mon brouillon' } },
    'Discussion',
  );
  first.pinned = true;
  const second = savedTab(
    { view: 'devops-pipelines', operationsTarget: { buildId: 42 } },
    'Pipelines',
  );
  session.windows = [
    {
      id: 'one',
      tabs: [first, second],
      activeId: second.id,
      bounds: { x: 20, y: 30, width: 1300, height: 900 },
    },
    { id: 'two', tabs: [savedTab({ view: 'sessions' })], activeId: 'stale' },
  ];
  session.changed();
  await session.freeze();
  session.windows.splice(0); // Runtime disposal must not erase the next launch.
  session.changed();
  await session.flush();
  const restored = new TabSession(root, vi.fn());
  await restored.load();
  expect(restored.windows).toHaveLength(2);
  expect(restored.windows[0]).toMatchObject({ activeId: second.id, bounds: { width: 1300 } });
  expect(restored.windows[0].tabs[0]).toMatchObject({
    pinned: true,
    state: first.state,
    revision: 0,
  });
  expect(restored.windows[1].activeId).toBe(restored.windows[1].tabs[0].id);
  expect(JSON.parse(await readFile(path.join(root, 'tabs.json'), 'utf8')).version).toBe(2);
});

it('bounds restored tabs, ignores duplicate identities and clamps invalid geometry', async () => {
  const { root, session } = await fixture();
  const tab = savedTab({ view: 'sessions' });
  await writeFile(
    path.join(root, 'tabs.json'),
    JSON.stringify({
      version: 1,
      windows: [
        {
          tabs: [tab, tab, ...Array.from({ length: 40 }, () => savedTab())],
          bounds: { x: 1, y: 2, width: -2, height: 99999 },
        },
        { tabs: [tab] },
      ],
    }),
  );
  await session.load();
  expect(session.windows).toHaveLength(1);
  expect(session.windows[0].tabs).toHaveLength(24);
  expect(session.windows[0].bounds).toEqual({ x: 1, y: 2, width: 820, height: 3000 });
  expect(validViewState({ text: 'a'.repeat(22 * 1024 * 1024) })).toBeUndefined();
  expect(validViewState([])).toBeUndefined();
});

it('only accepts internal navigation destinations and clears selection when opening a fresh tab', () => {
  for (const input of [
    { view: 'https://example.test' },
    { view: 'sessions', featureId: '\n' },
    { view: 'devops', operationsTarget: { buildId: -1 } },
  ])
    expect(parseDesktopTarget(input)).toBeUndefined();
  expect(
    parseDesktopTarget({ view: 'discussion', discussionId: 'abc', command: 'delete' }),
  ).toEqual({ view: 'discussion', discussionId: 'abc' });
  expect(
    tabSeed(
      { featureId: 'old', view: 'dashboard', pairOpen: true, discussionDrafts: { a: 'text' } },
      { view: 'discussion', discussionId: 'a' },
    ),
  ).toMatchObject({
    view: 'discussion',
    featureId: '',
    pairOpen: false,
    discussionId: 'a',
    discussionDrafts: { a: 'text' },
  });
});

it('keeps large attachment drafts in separate atomic files and removes only closed tab files', async () => {
  const { root, session } = await fixture();
  const large = savedTab({ view: 'discussion', attachment: 'a'.repeat(5 * 1024 * 1024) });
  const small = savedTab({ view: 'sessions' });
  session.windows = [{ id: 'one', activeId: small.id, tabs: [large, small] }];
  session.changed();
  await session.flush();
  expect((await readFile(path.join(root, 'tabs.json'))).length).toBeLessThan(2000);
  const reloaded = new TabSession(root, vi.fn());
  await reloaded.load();
  expect(reloaded.windows[0].tabs[0].state.attachment).toBe(large.state.attachment);
  session.windows[0].tabs.shift();
  session.changed();
  await session.flush();
  await expect(readFile(path.join(root, 'tab-views', large.id + '.json'))).rejects.toMatchObject({
    code: 'ENOENT',
  });
  expect(
    JSON.parse(await readFile(path.join(root, 'tab-views', small.id + '.json'), 'utf8')).view,
  ).toBe('sessions');
});

it('recovers 23 drafts from 24 with one torn view, preserving the original after a second start', async () => {
  const { root, session } = await fixture();
  const tabs = Array.from({ length: 24 }, (_, i) =>
    savedTab({ view: 'discussion', draft: String(i) }),
  );
  session.windows = [{ id: 'one', tabs, activeId: tabs[8].id }];
  await session.freeze();
  const broken = tabs[8].id + '.json';
  await writeFile(path.join(root, 'tab-views', broken), '{"draft":');
  const restored = new TabSession(root, vi.fn());
  await restored.load();
  const healthy = tabs.filter((_, i) => i !== 8).map((t) => t.state);
  expect(restored.windows[0].tabs.map((t) => t.state)).toEqual(healthy);
  expect(restored.windows[0].activeId).toBe(tabs[0].id);
  expect(restored.recovery).toMatchObject({ index: false, lost: 1, readOnly: false });
  await restored.freeze();
  const second = new TabSession(root, vi.fn());
  await second.load();
  expect(second.windows[0].tabs.map((t) => t.state)).toEqual(healthy);
  expect(second.recovery).toBeUndefined();
  expect(await readFile(path.join(restored.recovery!.directory, broken), 'utf8')).toBe('{"draft":');
});
it('keeps every view outside cleanup when the index is torn, even after saving a fresh tab', async () => {
  const { root, session } = await fixture();
  const tab = savedTab({ draft: 'précieux' });
  session.windows = [{ id: 'main', tabs: [tab], activeId: tab.id }];
  await session.freeze();
  await writeFile(path.join(root, 'tabs.json'), '{');
  const restored = new TabSession(root, vi.fn());
  await restored.load();
  expect(restored.windows).toEqual([]);
  expect(restored.recovery?.index).toBe(true);
  const other = savedTab();
  restored.windows = [{ id: 'new', tabs: [other], activeId: other.id }];
  await restored.freeze();
  const dir = restored.recovery!.directory;
  expect(await readFile(path.join(dir, 'tabs.json'), 'utf8')).toBe('{');
  expect(JSON.parse(await readFile(path.join(dir, 'tab-views', tab.id + '.json'), 'utf8'))).toEqual(
    tab.state,
  );
  const second = new TabSession(root, vi.fn());
  await second.load();
  expect(second.windows[0].tabs[0].id).toBe(other.id);
});
it('suspends cleanup if the recovery directory cannot be created', async () => {
  const { root, session } = await fixture();
  await writeFile(path.join(root, 'tab-recovery'), 'occupied');
  await writeFile(path.join(root, 'tabs.json'), '{');
  await session.load();
  expect(session.recovery?.readOnly).toBe(true);
  await session.freeze();
  expect(await readFile(path.join(root, 'tabs.json'), 'utf8')).toBe('{');
});
