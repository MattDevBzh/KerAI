import { describe, it, expect, vi } from 'vitest';
import { AzureDevOps, type SecretStore } from '../src/host/AzureDevOps';
import { GitHubDevOps, detectGitHubRemote } from '../src/host/GitHubDevOps';
import {
  defaultTicketFilters,
  ticketProjectKey,
  ticketLinkProjectKey,
} from '../src/shared/devopsTickets';
import { deliveryEvidence, evidenceIsStale } from '../src/shared/deliveryEvidence';
import { prCheckStatus } from '../src/shared/prChecks';
import { devOpsMessageSchema } from '../src/core/devopsSchemas';
import type { DevOpsState } from '../src/shared/devops';
const config = {
  provider: 'github' as const,
  organization: 'owner',
  project: 'repo',
  repository: 'repo',
  remote: 'origin',
};
const sha = 'a'.repeat(40),
  other = 'b'.repeat(40);
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
function secrets(): SecretStore {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k),
    store: async (k, v) => {
      map.set(k, v);
    },
    delete: async (k) => {
      map.delete(k);
    },
  };
}
const pr = (head = sha) => ({
  number: 7,
  title: 'Change',
  body: 'Details',
  state: 'open',
  head: { sha: head, ref: 'feature' },
  base: { ref: 'main' },
  user: { login: 'matt' },
});
async function github(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls = vi.fn((url: any, init?: RequestInit) =>
    Promise.resolve(handler(String(url), init)),
  );
  const api = new GitHubDevOps(config, secrets(), process.cwd(), calls);
  await api.authenticate('test-token');
  return { api, calls };
}

describe('common DevOps provider workflows', () => {
  it('detects GitHub remotes and keeps identical Azure and GitHub numbers in separate scopes', () => {
    expect(detectGitHubRemote('git@github.com:owner/repo.git')).toEqual({
      ...config,
      remote: undefined,
    });
    expect(detectGitHubRemote('https://github.com.evil.test/owner/repo')).toBeUndefined();
    expect(ticketProjectKey(config)).toBe('github/owner/repo');
    expect(ticketProjectKey({ ...config, provider: 'azure-devops' })).toBe('owner/repo');
    expect(ticketLinkProjectKey({ projectKey: 'github/owner/repo/repo' } as never)).toBe(
      'github/owner/repo',
    );
  });
  it('uses the authenticated GitHub login and paginates review requests remotely', async () => {
    const { api, calls } = await github((url) =>
      url.endsWith('/user')
        ? json({ login: 'matt' })
        : url.includes('search/issues')
          ? json({ total_count: 102, items: [{ number: 7 }] })
          : json(pr()),
    );
    const result = await api.searchPullRequests('review', 2, 'active');
    expect(result.pullRequests[0]).toMatchObject({
      id: 7,
      sourceBranch: 'refs/heads/feature',
      status: 'active',
    });
    const search = new URL(
      calls.mock.calls.find(([url]) => String(url).includes('search/issues'))![0],
    );
    expect(search.searchParams.get('q')).toContain('review-requested:matt');
    expect(search.searchParams.get('page')).toBe('2');
    expect(result.hasMore).toBe(true);
    expect(
      calls.mock.calls.every(([url]) => String(url).startsWith('https://api.github.com/')),
    ).toBe(true);
  });
  it('looks up issue numbers directly, applies their filters and never imports a PR as an issue', async () => {
    let isPr = false;
    const { api, calls } = await github(() =>
      json({
        number: 42,
        title: 'Issue',
        state: 'open',
        assignees: [],
        labels: [{ name: 'UX' }],
        ...(isPr ? { pull_request: {} } : {}),
      }),
    );
    const filters = {
      ...defaultTicketFilters,
      assignment: 'unassigned' as const,
      query: '#42',
      tags: ['UX'],
    };
    expect((await api.searchTickets(filters)).tickets).toHaveLength(1);
    isPr = true;
    expect((await api.searchTickets(filters)).tickets).toEqual([]);
    expect(calls.mock.calls.some(([url]) => String(url).includes('search/issues'))).toBe(false);
  });
  it('represents open and closed as alternatives and resolves the current assignee', async () => {
    const { api, calls } = await github((url) =>
      url.endsWith('/user') ? json({ login: 'matt' }) : json({ total_count: 0, items: [] }),
    );
    await api.searchTickets({ ...defaultTicketFilters, states: ['open', 'closed'] });
    const query = new URL(calls.mock.calls[1][0]).searchParams.get('q');
    expect(query).toContain('assignee:matt');
    expect(query).not.toContain('@me');
    expect(query).not.toContain('is:open is:closed');
  });
  it('retains failed and missing CI separately and strips unsafe links', async () => {
    const { api } = await github((url) =>
      url.includes('check-runs')
        ? json({
            total_count: 1,
            check_runs: [
              {
                name: 'Tests',
                conclusion: 'failure',
                head_sha: sha,
                html_url: 'javascript:alert(1)',
              },
            ],
          })
        : url.includes('/status?')
          ? json({}, 403)
          : url.includes('comments?') || url.includes('reviews?')
            ? json([{ id: 1, user: { login: 'matt' }, body: 'Review' }])
            : json(pr()),
    );
    const result = await api.inspectPullRequest(7);
    expect(result.checks).toEqual([
      { name: 'Tests', status: 'failure', head: sha, url: undefined },
    ]);
    expect(result.warnings).toContain('Statuts indisponibles.');
    expect(result.comments.length).toBeGreaterThan(0);
  });
  it('rejects a PR that changes during inspection and refuses a stale reply', async () => {
    let reads = 0;
    const { api, calls } = await github((url) =>
      url.endsWith('/pulls/7')
        ? json(pr(++reads === 1 ? sha : other))
        : url.includes('check-runs')
          ? json({ check_runs: [] })
          : url.includes('/status?')
            ? json({ statuses: [] })
            : json([]),
    );
    await expect(api.inspectPullRequest(7)).rejects.toThrow('changé');
    await expect(api.replyPullRequest(7, sha, 'Reply')).rejects.toThrow('changé');
    expect(calls.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  });
  it('only publishes the reviewed reply after re-reading the exact head', async () => {
    const { api, calls } = await github((_url, init) =>
      init?.method === 'POST' ? json({ id: 1 }) : json(pr()),
    );
    await api.replyPullRequest(7, sha, 'Reviewed response');
    expect(calls.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
    expect(JSON.parse(String(calls.mock.calls[1][1]?.body))).toEqual({ body: 'Reviewed response' });
  });
  it('preserves a created PR when optional reviewer assignment fails', async () => {
    const { api } = await github((url) =>
      url.endsWith('requested_reviewers') ? json({}, 403) : json(pr()),
    );
    const created = await api.createPullRequest({
      branch: 'feature',
      target: 'main',
      title: 'Change',
      description: 'Details',
      reviewers: [{ id: 'github:matt', name: 'Matt', required: false }],
    });
    expect(created.id).toBe(7);
    expect(created.description).toBe('Details');
    expect(created.notices?.[0]).toContain('relecteurs non ajoutés');
  });
  it('prevents a GitHub ticket overwrite after external changes', async () => {
    const { api, calls } = await github(() =>
      json({
        number: 42,
        title: 'Changed',
        body: 'Other content',
        updated_at: '2026-12-08T10:00:00Z',
      }),
    );
    await expect(
      api.updateTicket(
        {
          id: 42,
          title: 'Before',
          description: 'Old',
          changedDate: '2026-12-08T10:00:00Z',
        } as never,
        { title: 'After', description: 'Proposal', acceptanceCriteria: '' },
      ),
    ).rejects.toThrow('changé');
    expect(calls.mock.calls).toHaveLength(1);
  });
  it('disables the KerAI GitHub connection without invoking CLI or remote writes', async () => {
    const { api, calls } = await github(() => json({ login: 'matt' }));
    expect(await api.hasCredential()).toBe(true);
    await api.disconnect();
    expect(await api.hasCredential()).toBe(false);
    expect(calls).toHaveBeenCalledTimes(1);
  });
  it('uses an atomic Azure revision precondition and escapes text fields', async () => {
    const calls = vi.fn(async () => json({ id: 42 }));
    const api = new AzureDevOps({ ...config, provider: 'azure-devops' }, secrets(), calls);
    await api.authenticate('pat');
    await api.updateTicket(
      { id: 42, revision: 8, description: '', acceptanceCriteria: '' } as never,
      {
        title: 'Title',
        description: '<script>\n& test',
        acceptanceCriteria: 'A & B',
      },
    );
    const init = (calls.mock.calls[0] as unknown as [unknown, RequestInit])[1];
    expect(init.method).toBe('PATCH');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json-patch+json' });
    const patch = JSON.parse(String(init.body));
    expect(patch[0]).toEqual({ op: 'test', path: '/rev', value: 8 });
    expect(patch[2].value).toBe('&lt;script&gt;<br>&amp; test');
  });
  it('rejects malformed or oversized new write requests at the message boundary', () => {
    expect(
      devOpsMessageSchema.safeParse({ type: 'devopsReplyPr', id: 7, head: 'HEAD', text: 'Hi' })
        .success,
    ).toBe(false);
    expect(
      devOpsMessageSchema.safeParse({
        type: 'devopsReplyPr',
        id: 7,
        head: sha,
        text: 'x'.repeat(10001),
      }).success,
    ).toBe(false);
  });
});

describe('delivery observations', () => {
  const state = (): DevOpsState => ({
    config,
    authenticated: true,
    busy: false,
    tickets: [],
    pullRequests: [],
    history: [],
    notices: [],
    links: [],
    snapshot: {
      head: sha,
      branch: 'feature',
      fingerprint: 'c'.repeat(64),
      files: [],
      diff: '',
      diffTruncated: false,
    },
  });
  it('never promotes an old or unidentified successful check to success on the current commit', () => {
    expect(prCheckStatus('success', other, sha)).toEqual({
      tone: 'unknown',
      label: 'Autre commit',
    });
    expect(prCheckStatus('success', undefined, sha).tone).toBe('unknown');
    expect(prCheckStatus('failure', sha, sha).tone).toBe('error');
    expect(prCheckStatus('succeeded', sha, sha).tone).toBe('success');
  });
  it('invalidates conserved evidence on checkout, local file, repository or session changes', () => {
    const current = state(),
      saved = deliveryEvidence(current);
    expect(evidenceIsStale(saved, current)).toBe(false);
    expect(
      evidenceIsStale(saved, {
        ...current,
        snapshot: { ...current.snapshot!, fingerprint: 'new' },
      }),
    ).toBe(true);
    expect(
      evidenceIsStale(saved, { ...current, snapshot: { ...current.snapshot!, head: other } }),
    ).toBe(true);
    expect(
      evidenceIsStale(saved, { ...current, config: { ...config, provider: 'azure-devops' } }),
    ).toBe(true);
    expect(evidenceIsStale(saved, current, 'other-session')).toBe(true);
  });
  it('ignores a different PR inspection and keeps missing evidence explicit', () => {
    const current = state();
    current.existingPr = { id: 7, url: 'https://github.com/owner/repo/pull/7' } as never;
    current.prInspection = {
      id: 8,
      head: sha,
      fetchedAt: 'today',
      description: '',
      checks: [{ name: 'CI', status: 'success', head: sha }],
      comments: [],
      warnings: [],
    };
    const evidence = deliveryEvidence(current);
    expect(evidence.checks).toEqual([]);
    expect(evidence.warnings).toContain('Contrôles CI de cette PR non consultés.');
    expect(evidence.tests).toEqual([]);
  });
});
