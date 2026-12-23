import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AzureDevOps } from '../src/host/AzureDevOps';
import { AzureNotifications, mentionedIds } from '../src/host/AzureNotifications';
import { centerFile, centerPreferences } from '../src/core/notificationCenter';
import { NotificationCenter } from '../src/host/NotificationCenter';
import { parseMessage } from '../src/host/messages';
import { demoState } from '../webview/demo';

const me = '11111111-1111-1111-1111-111111111111',
  group = '22222222-2222-2222-2222-222222222222',
  other = '33333333-3333-3333-3333-333333333333';
const now = new Date('2026-12-22T09:30:00Z');
const at = '2026-12-22T09:29:00.000Z';
const author = { id: other, displayName: 'Mathilde' };
const config = {
  organization: 'atelier',
  project: 'Portail client',
  repository: 'backend',
  remote: 'origin',
};
const secrets = {
  get: async () => 'token-for-test',
  store: async () => {},
  delete: async () => {},
};
function mockAzure(repository = config.repository) {
  const calls: URL[] = [];
  const data = {
    denied: false,
    enabled: true,
    extra: 0,
    mute: false,
    separate: false,
    reviewer: true,
    assigned: false,
    reassigned: false,
    failed: false,
    idle: false,
  };
  const http: typeof fetch = async (input, init) => {
    const u = new URL(String(input)),
      p = u.pathname;
    calls.push(u);
    expect(['dev.azure.com', 'vssps.dev.azure.com']).toContain(u.host);
    expect(init?.redirect).toBe('error');
    expect(init?.method).toBe(
      p.endsWith('wiql') || p.endsWith('/subscriptionquery') ? 'POST' : 'GET',
    );
    if (p.endsWith('/connectionData')) return Response.json({ authenticatedUser: { id: me } });
    if (p.endsWith('/identities')) {
      if (data.denied) return new Response('', { status: 403 });
      if (u.searchParams.has('identityIds'))
        return Response.json({
          value: [{ id: me, memberOf: [{ identityType: 'TFS', identifier: 'dev' }] }],
        });
      expect(u.searchParams.get('descriptors')).toBe('TFS;dev');
      return Response.json({
        value: [{ id: group, providerDisplayName: 'Dev moteur', isContainer: true }],
      });
    }
    if (p.endsWith('/subscriptionquery')) {
      expect(JSON.parse(String(init?.body))).toEqual({ conditions: [{ subscriber: group }] });
      return Response.json({
        value: [
          {
            subscriber: { id: group },
            status: 'enabled',
            description: 'Tickets de mon équipe',
            subscriptionUserSettings: { optedOut: data.mute },
          },
          { subscriber: { id: other }, status: 'enabled', description: 'Équipe étrangère' },
        ],
      });
    }
    if (p.endsWith('/subscriptions')) {
      expect(u.searchParams.get('targetId')).toBe(me);
      if (data.denied) return new Response('', { status: 403 });
      return Response.json({
        value: [
          ...(data.separate
            ? []
            : [
                {
                  subscriber: { id: group },
                  status: data.enabled ? 'enabled' : 'disabled',
                  flags: 'teamSubscription',
                  description: 'Relectures de l’équipe',
                  userSettings: { optedOut: data.mute },
                  channel: { address: 'confidentiel@exemple.fr' },
                },
              ]),
          { subscriber: { id: me }, status: 'enabled', description: 'Tickets affectés' },
        ],
      });
    }
    if (p.endsWith('/wiql')) {
      expect(String(init?.body)).toContain('[System.TeamProject] = @project');
      return Response.json({ workItems: data.idle ? [] : [{ id: 247 }] });
    }
    if (p.endsWith('/workitems'))
      return Response.json({
        value: [
          {
            id: 247,
            rev: 33,
            fields: {
              ...(data.assigned ? { 'System.AssignedTo': { id: me } } : {}),
              'System.Title': 'Filtrer les sessions',
              'System.ChangedDate': at,
              'System.CommentCount': 2,
            },
          },
        ],
      });
    if (p.endsWith('/updates')) {
      expect(u.searchParams.get('$skip')).toBe('23');
      return Response.json({
        value: [
          {
            rev: 33,
            revisedBy: author,
            fields: {
              'System.ChangedDate': { newValue: at },
              ...(data.reassigned ? { 'System.AssignedTo': { newValue: { id: me } } } : {}),
            },
          },
        ],
      });
    }
    if (p.endsWith('/comments') && data.failed) return new Response('', { status: 503 });
    if (p.endsWith('/comments'))
      return Response.json({
        comments: [
          {
            id: 12,
            createdBy: author,
            createdDate: at,
            text:
              '<p><a data-vss-mention="version:2.0,' + group + '">@Dev moteur</a> à vérifier</p>',
          },
          { id: 13, createdBy: { id: me }, createdDate: at, text: '@<' + me + '>' },
          { id: 14, createdBy: author, createdDate: at, text: '@Nora, un faux positif' },
          {
            id: 15,
            createdBy: author,
            createdDate: at,
            text: 'Un collègue',
            mentions: [{ targetId: other }],
          },
        ],
      });
    if (p.endsWith('/pullrequests'))
      return Response.json({
        value: [
          {
            pullRequestId: 15,
            title: 'Tests clavier',
            reviewers: data.reviewer ? [{ id: group, vote: 0 }] : [],
            createdBy: author,
            creationDate: at,
          },
        ],
      });
    if (p.endsWith('/threads'))
      return Response.json({
        value: [
          {
            id: 4,
            comments: [
              {
                id: 1 + data.extra,
                author,
                publishedDate: data.extra ? now.toISOString() : at,
                content: '@<' + me + '> ton avis ?',
              },
              { id: 2, author, publishedDate: at, isDeleted: true, content: '@<' + me + '>' },
              { id: 3, author, publishedDate: '2026-12-19T13:00:00Z', content: '@<' + group + '>' },
            ],
          },
        ],
      });
    throw Error(p);
  };
  const api = new AzureDevOps({ ...config, repository }, secrets, http);
  return { reader: api.notificationReader(new AbortController().signal), calls, data };
}
const roots: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
async function fixture(reader?: ReturnType<typeof mockAzure>['reader']) {
  const directory = await mkdtemp(join(tmpdir(), 'kerai-center-'));
  roots.push(directory);
  const close = vi.fn(),
    notify = vi.fn((_alert: { title: string; body: string; onActivate: () => void }) => ({
      dispose: close,
    })),
    activate = vi.fn();
  const options = {
    directory,
    notify,
    activate,
    readers: () => (reader ? [reader, reader] : []),
    publish: vi.fn(),
    progress: vi.fn(),
    focused: vi.fn(() => false),
  };
  const center = new NotificationCenter(options);
  await center.initialize();
  return { center, options, close, notify, activate, path: join(directory, 'notifications.json') };
}
it('recognizes structured and markdown mentions, without matching names or bare IDs', () => {
  expect(mentionedIds({ text: 'Nora ' + me + ' @Nora' })).toEqual([]);
  expect(
    mentionedIds({ mentions: [{ targetId: group }], text: '@&lt;' + me + '&gt; @<' + group + '>' }),
  ).toEqual([group, me]);
});
it('combines direct, group and team review events and retains only public display fields', async () => {
  const { reader, calls } = mockAzure();
  const service = new AzureNotifications();
  const r = await service.collect(reader, centerPreferences.parse({}), {}, now);
  expect(r.state.notices).toEqual([]);
  expect(r.entries).toHaveLength(3);
  expect(r.entries).toContainEqual(
    expect.objectContaining({
      source: 'ticket',
      via: 'Dev moteur',
      detail: '@Dev moteur à vérifier',
      url: 'https://dev.azure.com/atelier/Portail%20client/_workitems/edit/247?commentId=12',
    }),
  );
  expect(r.entries).toContainEqual(
    expect.objectContaining({
      source: 'pr',
      via: 'En direct',
      author: 'Mathilde',
      detail: '@toi ton avis ?',
    }),
  );
  expect(r.entries).toContainEqual(expect.objectContaining({ kind: 'review', via: 'Dev moteur' }));
  expect(JSON.stringify(r)).not.toMatch(/token-for-test|confidentiel/);
  expect(r.cursor.lastId).toBe(247);
  const next = await service.collect(
    reader,
    centerPreferences.parse({ groups: 'none' }),
    { [r.scope]: r.cursor },
    now,
  );
  expect(next.entries.map((e) => e.source)).toEqual(['pr']);
  expect(calls.filter((c) => c.pathname.endsWith('/subscriptions'))).toHaveLength(1);
});
it('honours opt-outs with the group subscription filter and degrades to personal mentions if access is missing', async () => {
  const { reader, data } = mockAzure();
  const service = new AzureNotifications(),
    pref = centerPreferences.parse({ groups: 'subscriptions' });
  expect((await service.collect(reader, pref, {}, now)).entries).toHaveLength(3);
  data.mute = true;
  const muted = await service.collect(reader, pref, {}, now, true);
  expect(muted.entries).toHaveLength(1);
  data.denied = true;
  const partial = await service.collect(reader, pref, {}, now, true);
  expect(partial.entries).toHaveLength(1);
  expect(partial.state.notices).toHaveLength(2);
});
it('queries missing team subscriptions by subscriber and respects the Azure group opt-out', async () => {
  const { reader, data } = mockAzure();
  data.separate = true;
  const service = new AzureNotifications();
  const pref = centerPreferences.parse({ groups: 'subscriptions' });
  const result = await service.collect(reader, pref, {}, now);
  expect(result.state.groups).toEqual(['Dev moteur']);
  expect(result.state.subscriptions).toContain('Dev moteur · Tickets de mon équipe');
  data.mute = true;
  const muted = await service.collect(reader, pref, {}, now, true);
  expect(muted.state.groups).toEqual([]);
  expect(muted.entries).toHaveLength(1);
});
it('verifies assignment changes instead of notifying about ordinary edits', async () => {
  const { reader, data } = mockAzure();
  data.assigned = true;
  const service = new AzureNotifications();
  const pref = centerPreferences.parse({});
  const edited = await service.collect(reader, pref, {}, now);
  expect(edited.entries.some((e) => e.kind === 'assigned')).toBe(false);
  data.reassigned = true;
  const assigned = await service.collect(reader, pref, {}, now);
  expect(assigned.entries.find((e) => e.kind === 'assigned')).toMatchObject({
    via: 'En direct',
    author: 'Mathilde',
    at,
  });
});
it('retries an unavailable discussion while advancing the project cursor', async () => {
  const { reader, data } = mockAzure();
  data.failed = true;
  const service = new AzureNotifications();
  const pref = centerPreferences.parse({});
  const first = await service.collect(reader, pref, {}, now);
  expect(first.cursor).toMatchObject({ lastId: 247, retry: [247] });
  expect(first.entries.every((e) => e.source === 'pr')).toBe(true);
  data.idle = true;
  data.failed = false;
  const next = await service.collect(reader, pref, { [first.scope]: first.cursor }, now);
  expect(next.cursor.retry).toEqual([]);
  expect(next.entries.some((e) => e.source === 'ticket')).toBe(true);
});
it('seeds silently, avoids parallel polls, preserves triage and delivers exactly one new desktop alert', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const { reader, data, calls } = mockAzure();
  const { center, notify, activate, close, options } = await fixture(reader);
  await Promise.all([center.sync(), center.sync()]);
  expect(notify).not.toHaveBeenCalled();
  expect(calls.filter((c) => c.pathname.endsWith('/connectionData'))).toHaveLength(1);
  expect(center.snapshot().entries).toHaveLength(3);
  const first = center.snapshot().entries[0];
  await center.handle({ action: 'seen', id: first.id });
  expect(center.snapshot().entries[0].status).toBe('pending');
  await center.handle({ action: 'ignore', id: first.id });
  data.extra = 20;
  await center.sync();
  expect(notify).toHaveBeenCalledTimes(1);
  notify.mock.calls[0][0].onActivate();
  const id = center.snapshot().entries.at(-1)!.id;
  expect(activate).toHaveBeenCalledWith(id);
  await center.handle({ action: 'validate', id });
  expect(close).toHaveBeenCalledTimes(1);
  await center.stop();
  const restarted = new NotificationCenter(options);
  await restarted.initialize();
  await restarted.sync();
  const entries = restarted.snapshot().entries;
  expect(entries).toHaveLength(4);
  expect(entries[0].status).toBe('ignored');
  expect(entries.at(-1)?.status).toBe('validated');
  expect(notify).toHaveBeenCalledTimes(1);
  await restarted.stop();
});
it('notifies about a new reviewer on an older PR and shares ticket reads across repositories', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const { reader, data, calls } = mockAzure();
  const second = mockAzure('frontend');
  const { center, notify, options } = await fixture(reader);
  options.readers = () => [reader, second.reader];
  data.reviewer = false;
  await center.sync();
  expect(calls.some((c) => c.pathname.endsWith('/wiql'))).toBe(true);
  expect(second.calls.some((c) => c.pathname.endsWith('/wiql'))).toBe(false);
  expect(second.calls.some((c) => c.pathname.endsWith('/pullrequests'))).toBe(true);
  data.reviewer = true;
  await center.sync();
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify.mock.calls[0][0].title).toContain('Relecture');
  await center.stop();
});
it('keeps history off the wire on unchanged polls and stays idle when tracking is disabled', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const { reader, calls } = mockAzure();
  const { center, options } = await fixture(reader);
  await center.sync();
  const first = center.snapshot();
  options.publish.mockClear();
  options.progress.mockClear();
  await center.sync();
  expect(options.publish).not.toHaveBeenCalled();
  expect(options.progress.mock.calls.map(([state]) => state.syncing)).toEqual([true, false]);
  expect(options.progress.mock.calls[0][0]).not.toHaveProperty('entries');
  await center.handle({ action: 'settings', preferences: { ...first.preferences, azure: false } });
  const previous = calls.length;
  await center.sync(true);
  expect(calls).toHaveLength(previous);
  expect(center.snapshot().entries).toEqual(first.entries);
  await center.stop();
});
it('auto-clears a viewed session without treating a pending decision as answered', async () => {
  const { center, notify, options } = await fixture();
  const state = structuredClone(demoState),
    feature = state.features[0];
  state.features = [feature];
  feature.steps = [];
  feature.status = 'running';
  center.observe(state);
  feature.status = 'awaiting_final_validation';
  center.observe(state);
  center.focus(feature.id);
  expect(center.snapshot().entries[0].status).toBe('pending');
  options.focused.mockReturnValue(true);
  feature.status = 'completed';
  center.observe(state);
  expect(center.snapshot().entries.map((e) => e.status)).toEqual(['validated', 'validated']);
  expect(notify).toHaveBeenCalledTimes(1);
  await center.stop();
});
it('keeps promoted tasks independent of session cleanup and persists completion dates across restarts', async () => {
  const { center, path, options } = await fixture();
  const state = structuredClone(demoState),
    feature = state.features[0];
  state.features = [feature];
  feature.steps = [];
  feature.status = 'running';
  center.observe(state);
  feature.status = 'completed';
  center.observe(state);
  const id = center.snapshot().entries[0].id;
  await center.handle({
    action: 'task',
    id,
    title: 'Tester',
    section: 'Recette',
    note: 'Sur Windows',
  });
  center.focus(feature.id);
  feature.archived = true;
  center.observe(state);
  expect(center.snapshot().entries[0].status).toBe('todo');
  await center.handle({ action: 'complete', id });
  await center.handle({ action: 'create', title: 'À faire', section: 'Tests', note: '' });
  await center.stop();
  const data = centerFile.parse(JSON.parse(await readFile(path, 'utf8')));
  expect(data.entries[0]).toMatchObject({
    section: 'Recette',
    status: 'done',
    resolvedAt: expect.any(String),
    source: 'kerai',
    featureId: feature.id,
  });
  const restored = new NotificationCenter(options);
  await restored.initialize();
  await restored.handle({ action: 'reopen', id });
  expect(restored.snapshot().entries[0].resolvedAt).toBeUndefined();
  expect(restored.snapshot().entries).toHaveLength(2);
  await restored.stop();
});
it('rejects forged links, arbitrary status transitions and preserves an unreadable history', async () => {
  expect(() =>
    parseMessage({
      type: 'notificationCenter',
      command: { action: 'create', title: 'A', note: '', section: '', url: 'file:///etc' },
    }),
  ).toThrow();
  const { center, path, options } = await fixture();
  await center.handle({ action: 'create', title: 'A', note: '', section: '' });
  await expect(
    center.handle({ action: 'validate', id: center.snapshot().entries[0].id }),
  ).rejects.toThrow();
  await center.stop();
  await writeFile(path, 'invalid');
  const restarted = new NotificationCenter(options);
  await restarted.initialize();
  expect(restarted.snapshot().error).toBeTruthy();
  await restarted.stop();
  expect(await readFile(path, 'utf8')).toBe('invalid');
});
