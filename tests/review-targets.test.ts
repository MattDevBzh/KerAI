import { describe, expect, it, vi } from 'vitest';
import { PullRequestReview } from '../src/host/PullRequestReview';
import { reviewTargetSchema } from '../src/core/reviewSchemas';
import { reviewInstructions, reviewSessionBranchLabel } from '../src/shared/reviews';
import { parseMessage } from '../src/host/messages';
import { promptSections } from '../src/core/context';
import type { RunInput } from '../src/shared/types';
import { demoState } from '../webview/demo';
const source = 'a'.repeat(40),
  base = 'b'.repeat(40),
  merge = 'c'.repeat(40);
const metadata = {
  title: 'Fix',
  body: 'Context',
  head: { sha: source, repo: { full_name: 'fork/repo' } },
  base: { sha: base, repo: { full_name: 'owner/repo' } },
};
const signal = () => new AbortController().signal;
const azureUrl = 'https://dev.azure.com/org/project/_git/repo/pullrequest/1';

function azureReview(
  changes: Record<string, unknown>[],
  item: (path: string, commit: string) => Record<string, unknown>,
  description = '',
) {
  const contents = vi.fn(item);
  const azure = async (route: string, query: Record<string, string>) => {
    if (route.endsWith('/pullrequests/1'))
      return {
        data: {
          title: 'Azure PR',
          description,
          lastMergeSourceCommit: { commitId: source },
          lastMergeTargetCommit: { commitId: base },
        },
      };
    if (route.endsWith('/diffs/commits'))
      return { data: query.diffCommonCommit ? { commonCommit: merge } : { changes } };
    if (route.endsWith('/items')) {
      expect(query['versionDescriptor.versionType']).toBe('commit');
      return { data: contents(query.path, query['versionDescriptor.version']) };
    }
    throw new Error(route);
  };
  const reader = new PullRequestReview(azureUrl, '/tmp', signal(), azure);
  const tool = reader.tool();
  const invoke = async (args: Record<string, unknown>) => {
    if (!tool.handler) throw new Error('Missing PR handler');
    const result = (await tool.handler(args, {
      sessionId: 'session',
      toolCallId: 'call',
      toolName: tool.name,
      arguments: args,
    })) as {
      resultType: string;
      textResultForLlm: string;
    };
    expect(result.resultType, result.textResultForLlm).toBe('success');
    expect(Buffer.byteLength(result.textResultForLlm)).toBeLessThanOrEqual(20 * 1024);
    return JSON.parse(result.textResultForLlm);
  };
  return { reader, contents, invoke };
}

describe('review targets', () => {
  it('shows the reviewed source for existing sessions without changing their execution branch', () => {
    const feature = {
      branch: 'main',
      reviewTarget: {
        kind: 'branches' as const,
        source: 'refs/remotes/origin/fix',
        destination: 'refs/heads/main',
      },
    };
    expect(reviewSessionBranchLabel(feature)).toBe('origin/fix');
    expect(feature.branch).toBe('main');
    expect(
      reviewSessionBranchLabel({
        branch: 'main',
        reviewTarget: { kind: 'pull-request', url: 'https://github.com/a/b/pull/42' },
      }),
    ).toBe('b · PR #42');
    expect(
      reviewSessionBranchLabel({
        branch: 'main',
        reviewTarget: {
          kind: 'pull-request',
          url: 'https://github.com/a/b/pull/42',
          sourceBranch: 'refs/heads/fix',
        },
      }),
    ).toBe('fix');
  });
  it('validates message boundaries and rejects credentials, other hosts and identical branches', () => {
    expect(
      parseMessage({
        type: 'createFeature',
        title: 'Review',
        description: '',
        reviewTarget: { kind: 'working-tree' },
      }),
    ).toMatchObject({ reviewTarget: { kind: 'working-tree' } });
    for (const url of [
      'http://github.com/a/b/pull/1',
      'https://token@github.com/a/b/pull/1',
      'https://evil.test/a/b/pull/1',
      'https://github.com/a/b/pull/1?token=secret',
    ])
      expect(reviewTargetSchema.safeParse({ kind: 'pull-request', url }).success).toBe(false);
    expect(
      reviewTargetSchema.safeParse({
        kind: 'branches',
        source: 'refs/heads/main',
        destination: 'refs/heads/main',
      }).success,
    ).toBe(false);
    expect(
      reviewTargetSchema.safeParse({
        kind: 'pull-request',
        url: 'https://dev.azure.com/org/project/_git/repo/pullrequest/10',
      }).success,
    ).toBe(true);
  });
  it('keeps the target in the prompt even when optional context is empty or disabled', () => {
    const feature = structuredClone(demoState.features[0]);
    feature.reviewTarget = {
      kind: 'branches',
      source: 'refs/heads/feature',
      destination: 'refs/heads/main',
    };
    const input = {
      feature,
      step: feature.steps[0],
      agent: demoState.agents[0],
      attempt: { roastLevel: 0, answers: {} },
      skills: [],
      settings: demoState.settings,
      launch: {
        contextMode: 'empty',
        contextBlocks: { 'review-target': { enabled: false, content: 'wrong' } },
        memoryIds: [],
        mcpServerIds: [],
        initialContext: '',
        useProjectMemory: false,
      },
    } as unknown as RunInput;
    const target = promptSections(input).find((section) => section.id === 'review-target');
    expect(target).toMatchObject({ enabled: true, editable: false });
    expect(target?.content).toContain('refs/heads/feature');
  });
});

describe('PR read sources', () => {
  it('only requires operation before the CLI passes tool arguments to the handler', () => {
    const { reader } = azureReview([], () => ({}));
    expect(reader.tool().parameters).toMatchObject({
      required: ['operation'],
      properties: { operation: { enum: expect.arrayContaining(['diff']) } },
      additionalProperties: false,
    });
  });
  it('keeps oversized lines, descriptions and inventories inside the CLI byte limit after JSON escaping', async () => {
    const changes = Array.from({ length: 80 }, (_, i) => ({
      item: { path: '/src/' + 'é'.repeat(120) + i + '.ts', gitObjectType: 'blob' },
      changeType: 'add',
    }));
    const long = 'é🎵\t"'.repeat(10000) + '\r\nlast line\n';
    const { invoke } = azureReview(changes, () => ({ content: long }), long);
    const paths: string[] = [];
    let files = await invoke({ operation: 'changes' });
    expect(files.next).toMatchObject({ operation: 'changes', page: 1, offset: expect.any(Number) });
    for (;;) {
      paths.push(...files.files.map((file: { path: string }) => file.path));
      if (!files.next) break;
      files = await invoke(files.next);
    }
    expect(paths).toEqual(changes.map(({ item }) => item.path));
    for (const [operation, field] of [
      ['overview', 'description'],
      ['read', 'content'],
      ['diff', 'diff'],
    ]) {
      let page = await invoke({ operation, path: paths[0] });
      let text = '';
      let resumedLine = false;
      for (let i = 0; i < 12; i++) {
        expect(Buffer.from(page[field]).toString('utf8')).toBe(page[field]);
        text += page[field];
        if (!page.next) break;
        resumedLine ||= page.next.startColumn > 1;
        page = await invoke(page.next);
      }
      expect(page.complete).toBe(true);
      expect(resumedLine).toBe(true);
      if (operation === 'diff')
        expect(text.endsWith('+' + long.replace('\r\n', '\r\n+'))).toBe(true);
      else expect(text).toBe(long);
    }
  });
  it('redacts secrets before splitting lines and still returns valid JSON', async () => {
    const path = '/a.txt';
    const token = 'ghp_' + 's'.repeat(24000);
    const { invoke } = azureReview([{ item: { path }, changeType: 'add' }], () => ({
      content: 'password=protected\nhello ' + token + '\n',
    }));
    await invoke({ operation: 'changes' });
    const page = await invoke({ operation: 'diff', path });
    expect(page.diff).toContain('+password=[secret masqué]\n+hello [secret masqué]');
    expect(page.complete).toBe(true);
  });
  it('keeps the original source readable when the diff exceeds its computation limit', async () => {
    const path = '/generated.txt';
    const { reader, invoke } = azureReview([{ item: { path }, changeType: 'add' }], () => ({
      content: 'a\n'.repeat(100_000) + 'last',
    }));
    await invoke({ operation: 'changes' });
    await expect(reader.read({ operation: 'diff', path })).rejects.toThrow('100 000 lignes');
    expect(await invoke({ operation: 'read', path, startLine: 100_001 })).toMatchObject({
      content: 'last',
      complete: false,
      nextStartLine: 1,
    });
  });
  it('delivers changes near the end of four long Azure files without sending all their unchanged lines', async () => {
    const changes = ['a', 'b', 'c', 'd'].map((name) => ({
      item: { path: '/src/' + name + '.ts', gitObjectType: 'blob' },
      changeType: 'edit',
    }));
    const prefix = 'const unchanged = "à conserver";\r\n'.repeat(5000);
    const { invoke, contents } = azureReview(changes, (path, commit) => ({
      content: prefix + (commit === merge ? 'old' : 'new') + path + '\r\n',
    }));
    const inventory = await invoke({ operation: 'changes' });
    for (const { path } of inventory.files) {
      const page = await invoke({ operation: 'diff', path });
      expect(page).toMatchObject({ base: merge, source, complete: true, truncated: false });
      expect(page.diff).toContain('@@ -4998,4 +4998,4 @@');
      expect(page.diff).toContain('-old' + path + '\r\n+new' + path + '\r\n');
      expect(page.diff.length).toBeLessThan(500);
      expect(contents).toHaveBeenCalledWith(path, merge);
      expect(contents).toHaveBeenCalledWith(path, source);
    }
    expect(contents).toHaveBeenCalledTimes(8);
    expect(reviewInstructions({ kind: 'pull-request', url: azureUrl })).toContain('diff');
  });
  it('tracks unread ranges for each side independently of the diff, even out of order', async () => {
    const path = '/file.txt';
    const { invoke } = azureReview([{ item: { path }, changeType: 'edit' }], (_, commit) => ({
      content: 'one\ntwo\nthree\n' + commit + '\n',
    }));
    await invoke({ operation: 'changes' });
    await invoke({ operation: 'diff', path });
    const read = { operation: 'read', path };
    await invoke({ ...read, endLine: 1 });
    expect(await invoke({ ...read, side: 'base' })).toMatchObject({ complete: true });
    const tail = await invoke({ ...read, startLine: 4 });
    expect(tail).toMatchObject({
      complete: false,
      nextStartLine: 2,
      next: { operation: 'read', side: 'source', startLine: 2, endLine: 3 },
    });
    expect(await invoke(tail.next)).toMatchObject({
      content: 'two\nthree\n',
      complete: true,
      truncated: false,
    });
  });
  it('uses the listed Azure status and original path for additions, removals and renames', async () => {
    const { invoke, contents } = azureReview(
      [
        { item: { path: '/added' }, changeType: 'add' },
        { item: { path: '/deleted' }, changeType: 'delete' },
        { item: { path: '/new' }, changeType: 'edit, rename', originalPath: '/old' },
      ],
      (path) => ({ content: path + '\n' }),
    );
    await invoke({ operation: 'changes' });
    const diff = async (path: string) => (await invoke({ operation: 'diff', path })).diff;
    expect(await diff('added')).toContain('--- /dev/null\n+++ b/added\n@@ -0,0 +1,1 @@\n+/added');
    expect(await diff('deleted')).toContain(
      '--- a/deleted\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-/deleted',
    );
    expect(await diff('new')).toContain('--- a/old\n+++ b/new\n@@ -1,1 +1,1 @@\n-/old\n+/new');
    expect(contents.mock.calls).toEqual([
      ['/added', source],
      ['/deleted', merge],
      ['/old', merge],
      ['/new', source],
    ]);
  });
  it('paginates a long diff and full source without losing lines or fetching each page again', async () => {
    const path = '/added.txt';
    const lines = Array.from(
      { length: 4500 },
      (_, i) => 'ligne ' + i + ' 👋 ' + 'x'.repeat(45) + '\n',
    );
    const { invoke, contents } = azureReview([{ item: { path }, changeType: 'add' }], () => ({
      content: lines.join(''),
    }));
    await invoke({ operation: 'changes' });
    for (const operation of ['diff', 'read']) {
      let page = await invoke({ operation, path });
      expect(page.truncated).toBe(true);
      let result = '';
      let last = 0;
      for (;;) {
        expect(page.startLine).toBe(last + 1);
        const text = operation === 'diff' ? page.diff : page.content;
        result += text;
        last = page.endLine;
        if (page.complete) break;
        expect(page.next).toMatchObject({ operation, startLine: last + 1 });
        page = await invoke(page.next);
      }
      expect(page.nextStartLine).toBeUndefined();
      expect(page.truncated).toBe(false);
      expect(result).toBe(
        operation === 'diff'
          ? '--- /dev/null\n+++ b/added.txt\n@@ -0,0 +1,4500 @@\n' +
              lines.map((line) => '+' + line).join('')
          : lines.join(''),
      );
    }
    expect(contents).toHaveBeenCalledTimes(1);
  });
  it('never invents an empty side, reads excluded paths, or treats directories and binary data as text', async () => {
    const { reader, contents } = azureReview(
      [
        { item: { path: '/public' }, originalPath: '/.env', changeType: 'rename' },
        { item: { path: '/folder', gitObjectType: 'tree' }, changeType: 'edit' },
        { item: { path: '/renamed' }, changeType: 'rename' },
        { item: { path: '/missing' }, changeType: 'edit' },
        { item: { path: '/binary' }, changeType: 'add' },
      ],
      (path, commit) => {
        if (path === '/binary') return { content: 'base64', contentMetadata: { isBinary: true } };
        if (commit === merge) throw new Error('HTTP 403');
        return { content: 'new' };
      },
    );
    const diff = (path: string) => reader.read({ operation: 'diff', path });
    const inventory = await reader.read({ operation: 'changes' });
    expect(JSON.stringify(inventory)).not.toContain('.env');
    for (const path of ['public', 'folder', 'renamed', 'other', '../file', '.env'])
      await expect(diff(path)).rejects.toThrow();
    expect(contents).not.toHaveBeenCalled();
    await expect(diff('missing')).rejects.toThrow('HTTP 403');
    await expect(diff('binary')).rejects.toThrow('binaire');
  });
  it('reads fork contents at the advertised commit, paginates files, excludes sensitive files and detects drift', async () => {
    let moved = false;
    const github = vi.fn(async (route: string) => {
      if (route.endsWith('/pulls/1'))
        return moved ? { ...metadata, head: { ...metadata.head, sha: 'd'.repeat(40) } } : metadata;
      if (route.includes('/compare/')) return { merge_base_commit: { sha: merge } };
      if (route.includes('/files?'))
        return [
          { filename: 'src/a.ts', status: 'modified', patch: '+new' },
          { filename: '.env', patch: '+SECRET' },
        ];
      if (route.includes('/contents/'))
        return {
          type: 'file',
          encoding: 'base64',
          content: Buffer.from(route.endsWith(merge) ? 'old\n' : 'new\n').toString('base64'),
        };
      throw new Error(route);
    });
    const reader = new PullRequestReview(
      'https://github.com/owner/repo/pull/1',
      '/tmp',
      signal(),
      undefined,
      github,
    );
    expect(await reader.read({ operation: 'overview' })).toMatchObject({
      source,
      base,
      mergeBase: merge,
    });
    expect(await reader.read({ operation: 'changes' })).toMatchObject({
      files: [{ path: 'src/a.ts' }, { excluded: true }],
    });
    expect(await reader.read({ operation: 'read', path: 'src/a.ts' })).toMatchObject({
      commit: source,
      content: 'new\n',
    });
    expect(github).toHaveBeenCalledWith(`repos/fork/repo/contents/src/a.ts?ref=${source}`);
    const diff = { operation: 'diff', path: 'src/a.ts' };
    expect(await reader.read(diff)).toMatchObject({
      diff: expect.stringContaining('-old\n+new\n'),
    });
    expect(github).toHaveBeenCalledWith(`repos/owner/repo/contents/src/a.ts?ref=${merge}`);
    await expect(reader.read({ operation: 'read', path: '.env' })).rejects.toThrow('exclu');
    moved = true;
    await expect(reader.read(diff)).rejects.toThrow('changé');
    await expect(reader.read({ operation: 'changes' })).rejects.toThrow('changé');
  });
  it('uses the Azure merge base and requests exact commit contents, with explicit pagination', async () => {
    const azure = vi.fn(async (route: string, query: Record<string, string>) => {
      if (route.includes('/pullrequests/'))
        return {
          data: {
            title: 'Azure PR',
            lastMergeSourceCommit: { commitId: source },
            lastMergeTargetCommit: { commitId: base },
          },
        };
      if (route.endsWith('/items')) return { data: { content: 'old\n' } };
      if (query.diffCommonCommit) return { data: { commonCommit: merge } };
      return {
        data: {
          changes: [{ item: { path: '/src/a.ts', gitObjectType: 'blob' }, changeType: 'edit' }],
          allChangesIncluded: false,
        },
      };
    });
    const reader = new PullRequestReview(
      'https://dev.azure.com/org/project/_git/repo/pullrequest/1',
      '/tmp',
      signal(),
      azure,
    );
    expect(await reader.read({ operation: 'changes', page: 2 })).toMatchObject({
      nextPage: 3,
      base: merge,
    });
    expect(await reader.read({ operation: 'read', side: 'base', path: '/src/a.ts' })).toMatchObject(
      { commit: merge, content: 'old\n' },
    );
    expect(azure).toHaveBeenCalledWith(
      'git/repositories/repo/items',
      expect.objectContaining({ 'versionDescriptor.version': merge }),
    );
  });
});
