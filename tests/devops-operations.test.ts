import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AzureDevOps } from '../src/host/AzureDevOps';
import { inspectPrReadiness } from '../src/host/PrReadiness';
import { inspectProduction } from '../src/host/ProductionProbe';
import { applyInboxReceipts, collectDevOpsInbox } from '../src/host/DevOpsInbox';
import { handleDevOpsOperation } from '../src/host/DevOpsOperationsController';
import { DevOpsController } from '../src/host/DevOpsController';
import { DeliveryService } from '../src/host/DeliveryService';
import { devOpsMessageSchema } from '../src/core/devopsSchemas';
import type { DevOpsOperationsState } from '../src/shared/devopsOperations';
const config = { organization: 'org', project: 'project', repository: 'repo', remote: 'origin' };
const repoId = '11111111-1111-4111-8111-111111111111',
  projectId = '22222222-2222-4222-8222-222222222222';
const head = 'a'.repeat(40),
  target = 'b'.repeat(40),
  merge = 'c'.repeat(40),
  old = 'd'.repeat(40);
const now = '2026-12-09T10:00:00Z';
const repository = { id: repoId, type: 'TfsGit', project: { id: projectId } };
const build = (id = 20, commit = head) => ({
  id,
  buildNumber: String(id),
  definition: { id: 3, name: 'Application' },
  repository,
  sourceVersion: commit,
  sourceBranch: 'refs/heads/main',
  status: 'completed',
  result: 'failed',
  queueTime: '2026-12-09T09:00:00Z',
  startTime: '2026-12-09T09:01:00Z',
  finishTime: now,
  requestedFor: { id: 'me', displayName: 'Matt' },
});
const pr = () => ({
  pullRequestId: 7,
  title: 'Une amélioration',
  status: 'active',
  isDraft: false,
  mergeStatus: 'succeeded',
  sourceRefName: 'refs/heads/feature',
  targetRefName: 'refs/heads/main',
  lastMergeSourceCommit: { commitId: head },
  lastMergeTargetCommit: { commitId: target },
  lastMergeCommit: { commitId: merge },
  repository,
  reviewers: [],
  createdBy: { displayName: 'Matt' },
});
const response = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
async function fixture(
  override?: (
    url: URL,
    init: RequestInit | undefined,
  ) => Response | undefined | Promise<Response | undefined>,
) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const secrets = { get: async () => 'PRIVATE_PAT', store: async () => {}, delete: async () => {} };
  const http = vi.fn(async (input: any, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const custom = await override?.(url, init);
    if (custom) return custom;
    const route = url.pathname.split('/_apis/')[1];
    if (route === 'connectionData')
      return response({ authenticatedUser: { id: 'me', providerDisplayName: 'Matt' } });
    if (route === 'git/repositories/repo') return response(repository);
    if (route === 'build/definitions/3')
      return response({ id: 3, name: 'Application', repository });
    if (route === 'build/definitions')
      return response({ value: [{ id: 3, name: 'Application', repository }] });
    if (route === 'build/builds')
      return response({
        value: url.searchParams.has('resultFilter')
          ? [{ ...build(19, old), result: 'succeeded', finishTime: '2026-12-08T10:00:00Z' }]
          : [build()],
      });
    if (route === 'build/builds/20') return response(build());
    if (route === 'build/builds/19') return response({ ...build(19, old), result: 'succeeded' });
    if (route === 'build/builds/20/timeline')
      return response({
        records: [
          {
            id: 'stage',
            type: 'Stage',
            name: 'Tests',
            state: 'completed',
            result: 'failed',
            log: { id: 4 },
            issues: [{ message: 'Test failed' }],
          },
        ],
      });
    if (route === 'build/builds/20/logs') return response({ value: [{ id: 4, lineCount: 1200 }] });
    if (route === 'build/builds/20/logs/4')
      return new Response('Error PRIVATE_PAT\nA useful diagnostic', {
        headers: { 'content-type': 'text/plain' },
      });
    if (route === 'test/runs')
      return response({
        value: [
          {
            id: 8,
            build: { id: '20' },
            totalTests: 3,
            passedTests: 2,
            notApplicableTests: 0,
            unanalyzedTests: 1,
          },
        ],
      });
    if (route === 'test/Runs/8/results')
      return response({
        value: [
          {
            id: 1,
            testCaseTitle: 'Login',
            outcome: 'Failed',
            errorMessage: 'Expected 200, received 500',
          },
        ],
      });
    if (route === 'build/builds/20/artifacts')
      return response({ value: [{ name: 'application' }] });
    if (route?.match(/^build\/builds\/\d+\/workitems$/)) return response({ value: [{ id: '42' }] });
    if (route === 'build/changes')
      return response({ value: [{ id: head, message: 'Improve login' }] });
    if (route?.endsWith('/pullrequests/7')) return response(pr());
    if (route?.endsWith('/pullrequests')) return response({ value: [pr()] });
    if (route?.endsWith('/threads')) return response({ value: [] });
    if (route === 'policy/evaluations')
      return response({
        value: [
          {
            evaluationId: 'policy1',
            status: 'rejected',
            configuration: {
              isEnabled: true,
              isBlocking: true,
              type: { displayName: 'Reviewers' },
            },
          },
        ],
      });
    if (route === 'distributedtask/environments')
      return response({ value: [{ id: 9, name: 'Production' }] });
    if (route === 'distributedtask/environments/9') return response({ id: 9, name: 'Production' });
    if (route?.endsWith('/environmentdeploymentrecords'))
      return response({
        value: [
          {
            id: 5,
            environmentId: 9,
            scopeId: projectId,
            planType: 'build',
            owner: { id: 20 },
            stageName: 'Production',
            jobName: 'Déploiement',
            result: 'succeeded',
            finishTime: now,
          },
        ],
      });
    if (route === 'wit/workitems/42')
      return response({
        fields: { 'System.Title': 'Login', 'System.TeamProject': 'project' },
        relations: [
          { url: `vstfs:///Git/PullRequestId/${projectId}%2f${repoId}%2f7` },
          { url: 'https://evil.invalid/7' },
        ],
      });
    throw new Error('Unexpected request ' + route);
  });
  const api = new AzureDevOps(config, secrets, http);
  return { api, ops: api.operations(), http, calls, secrets };
}
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('Azure DevOps operations', () => {
  it('collects build evidence and compares the same branch with an earlier success', async () => {
    const f = await fixture();
    const result = await f.ops.detail(20);
    expect(result).toMatchObject({
      build: { commit: head, result: 'failed' },
      baseline: { id: 19, commit: old },
      failures: [{ name: 'Login', outcome: 'Failed' }],
      ticketIds: [42],
      artifacts: ['application'],
    });
    const baseline = f.calls.find((c) => c.url.searchParams.has('resultFilter'))!;
    expect(baseline.url.searchParams.get('branchName')).toBe('refs/heads/main');
    expect(baseline.url.searchParams.get('maxTime')).toBe('2026-12-09T09:00:00Z');
    expect(
      f.calls.every(
        (c) =>
          c.init?.method === 'GET' &&
          c.init.redirect === 'error' &&
          c.url.hostname === 'dev.azure.com',
      ),
    ).toBe(true);
  });
  it('keeps denied data unknown and rejects cross-repository builds before reading logs', async () => {
    const f = await fixture((url) =>
      url.pathname.endsWith('/timeline') ? response({}, 403) : undefined,
    );
    expect((await f.ops.detail(20)).notices).toContain(
      'Progression indisponible : vérifie les droits Build en lecture.',
    );
    const foreign = await fixture((url) =>
      url.pathname.endsWith('/build/builds/20')
        ? response({ ...build(), repository: { ...repository, id: projectId } })
        : undefined,
    );
    await expect(foreign.ops.log(20, 4)).rejects.toThrow(/autre dépôt/);
    expect(foreign.calls.some((c) => c.url.pathname.endsWith('/logs'))).toBe(false);
  });
  it('reads only a registered build log, bounds the excerpt, and masks the Azure credential', async () => {
    const f = await fixture();
    const log = await f.ops.log(20, 4);
    expect(log.startLine).toBe(700);
    expect(log.text).toContain('useful diagnostic');
    expect(log.text).not.toContain('PRIVATE_PAT');
    const call = f.calls.at(-1)!;
    expect(call.url.searchParams.get('endLine')).toBe('1199');
    expect(call.init?.headers).toHaveProperty('Accept', 'text/plain');
    await expect(f.ops.log(20, 999)).rejects.toThrow(/journal/);
    expect(f.calls.some((c) => c.url.pathname.endsWith('/logs/999'))).toBe(false);
  });
  it('encodes opaque pagination and reports the loaded page', async () => {
    const f = await fixture((url) =>
      url.pathname.endsWith('/build/definitions')
        ? response({ value: [{ id: 3, name: 'Application', repository }] }, 200, {
            'x-ms-continuationtoken': 'next&secret',
          })
        : undefined,
    );
    const result = await f.ops.pipelines('page&2');
    expect(result.continuation).toBe('next&secret');
    expect(f.calls.at(-1)!.url.searchParams.get('continuationToken')).toBe('page&2');
  });
  it('requests the latest build of each definition without relying on the global execution page', async () => {
    const f = await fixture((url) =>
      url.pathname.endsWith('/build/definitions')
        ? response({ value: [{ id: 3, name: 'Application', repository, latestBuild: build(987) }] })
        : undefined,
    );
    const result = await f.ops.pipelines();
    expect(result.items[0].latestBuild).toMatchObject({ id: 987, pipelineId: 3, result: 'failed' });
    expect(f.calls.at(-1)?.url.searchParams.get('includeLatestBuilds')).toBe('true');
  });
  it('treats a failed required policy as a blocker without modifying Azure', async () => {
    const f = await fixture();
    const result = await inspectPrReadiness(f.ops, 7);
    expect(result.status).toBe('blocked');
    expect(result.blockers).toContainEqual(
      expect.objectContaining({ name: 'Reviewers', status: 'blocked' }),
    );
    expect(
      f.calls
        .find((c) => c.url.pathname.endsWith('/policy/evaluations'))!
        .url.searchParams.get('artifactId'),
    ).toBe(`vstfs:///CodeReview/CodeReviewId/${projectId}/7`);
  });
  it('accepts a validated synthetic merge commit and refuses an older unrelated green build', async () => {
    let commit = merge;
    const f = await fixture((url) =>
      url.pathname.endsWith('/policy/evaluations')
        ? response({
            value: [
              {
                evaluationId: 'build',
                status: 'approved',
                context: { buildId: 20 },
                configuration: { isEnabled: true, isBlocking: true, type: { displayName: 'CI' } },
              },
            ],
          })
        : url.pathname.endsWith('/build/builds/20')
          ? response({ ...build(20, commit), result: 'succeeded' })
          : undefined,
    );
    expect((await inspectPrReadiness(f.ops, 7)).status).toBe('clear');
    commit = old;
    expect((await inspectPrReadiness(f.ops, 7)).status).toBe('unknown');
  });
  it('does not turn unavailable policies or unknown evaluation states into permission to merge', async () => {
    const f = await fixture((url) =>
      url.pathname.endsWith('/policy/evaluations') ? response({}, 403) : undefined,
    );
    expect((await inspectPrReadiness(f.ops, 7)).status).toBe('unknown');
  });
  it('invalidates a readiness read if the target changes during collection', async () => {
    let reads = 0;
    const f = await fixture((url) =>
      url.pathname.endsWith('/pullrequests/7')
        ? response({ ...pr(), lastMergeTargetCommit: { commitId: ++reads === 1 ? target : old } })
        : undefined,
    );
    await expect(inspectPrReadiness(f.ops, 7)).rejects.toThrow(/a changé/);
  });
  it('keeps declared deployment success separate from a failed overall build and served version', async () => {
    const f = await fixture();
    const result = await f.ops.deployments(9);
    expect(result.items[0]).toMatchObject({
      result: 'succeeded',
      build: { result: 'failed', commit: head },
      ticketIds: [42],
    });
    expect(JSON.stringify(result)).not.toContain('matches');
  });
  it('traces only PR relations in the configured project and repository', async () => {
    const f = await fixture();
    const trace = await f.ops.trace(42);
    expect(trace.prs).toHaveLength(1);
    expect(trace.builds).toHaveLength(1);
    expect(trace.notices.join(' ')).toContain('ne prouve pas');
    expect(f.calls.every((c) => c.url.hostname === 'dev.azure.com')).toBe(true);
  });
  it('distinguishes Azure failed tests from skipped and incomplete results', async () => {
    const f = await fixture((url) =>
      url.pathname.endsWith('/test/runs')
        ? response({
            value: [
              {
                id: 8,
                build: { id: '20' },
                totalTests: 7,
                passedTests: 2,
                unanalyzedTests: 2,
                notApplicableTests: 1,
                incompleteTests: 2,
              },
            ],
          })
        : undefined,
    );
    expect((await f.ops.detail(20)).testSummary).toEqual({
      total: 7,
      passed: 2,
      failed: 2,
      other: 3,
      runs: 1,
    });
  });
  it('limits inbox failures to the signed-in user and associated branches', async () => {
    const f = await fixture((url) =>
      url.pathname.endsWith('/build/builds')
        ? response({
            value: [
              build(),
              { ...build(21), requestedFor: { id: 'other' }, sourceBranch: 'refs/heads/unrelated' },
            ],
          })
        : undefined,
    );
    const inbox = await collectDevOpsInbox(f.api);
    expect(inbox.items.filter((i) => i.kind === 'build').map((i) => i.buildId)).toEqual([20]);
  });
  it('marks a changed event unread and removes its previous snooze', () => {
    const item = {
      id: 'a',
      revision: 'new',
      kind: 'build' as const,
      title: 't',
      detail: 'd',
      url: 'https://dev.azure.com',
      observedAt: now,
      read: false,
    };
    const receipt = { a: { revision: 'old', read: true, snoozedUntil: now, updatedAt: now } };
    expect(applyInboxReceipts([item], receipt)[0]).toMatchObject({
      read: false,
      snoozedUntil: undefined,
    });
  });
  it('reopens a read and snoozed review when its source commit changes', async () => {
    let commit = head;
    const f = await fixture((url) => {
      if (!url.pathname.endsWith('/pullrequests')) return;
      return response({
        value: url.searchParams.has('searchCriteria.creatorId')
          ? []
          : [
              {
                ...pr(),
                lastMergeSourceCommit: { commitId: commit },
                reviewers: [{ id: 'me', displayName: 'Matt', vote: 0 }],
              },
            ],
      });
    });
    const first = (await collectDevOpsInbox(f.api)).items.find((item) => item.kind === 'review')!;
    expect(first).toBeDefined();
    const receipts = {
      [first.id]: { revision: first.revision, read: true, snoozedUntil: now, updatedAt: now },
    };
    expect(
      applyInboxReceipts((await collectDevOpsInbox(f.api)).items, receipts).find(
        (item) => item.id === first.id,
      )?.read,
    ).toBe(true);
    commit = old;
    expect(
      applyInboxReceipts((await collectDevOpsInbox(f.api)).items, receipts).find(
        (item) => item.id === first.id,
      ),
    ).toMatchObject({ read: false, snoozedUntil: undefined });
  });
  it('prevents a forged receipt from dismissing a newer event', async () => {
    const f = await fixture();
    const state: DevOpsOperationsState = { probes: [], inbox: await collectDevOpsInbox(f.api) };
    await expect(
      handleDevOpsOperation(
        { type: 'devopsOperationsReceipt', id: 'build:20', revision: 'forged', action: 'read' },
        state,
        f.api,
        { probes: [], receipts: {} },
      ),
    ).rejects.toThrow(/a changé/);
  });
  it('only probes a build present in the selected environment history', async () => {
    const f = await fixture();
    const state: DevOpsOperationsState = { probes: [] };
    await expect(
      handleDevOpsOperation(
        { type: 'devopsOperationsVerify', environmentId: 9, buildId: 20 },
        state,
        f.api,
        {
          probes: [
            {
              environmentId: 9,
              url: 'https://app.test/build.json',
              commitPath: 'sourceCommit',
              versionPath: 'version',
            },
          ],
          receipts: {},
        },
      ),
    ).rejects.toThrow(/déploiements consultés/);
  });
  it('persists preferences per repository, leaves logs transient, and permits reads during agent activity', async () => {
    const f = await fixture();
    const root = await mkdtemp(path.join(tmpdir(), 'kerai-ops-'));
    roots.push(root);
    const delivery = new DeliveryService(root);
    delivery.remoteUrl = vi.fn(async () => undefined);
    const guard = vi.fn(),
      assertReadable = vi.fn();
    const options = {
      root,
      storageDirectory: root,
      secrets: f.secrets,
      http: f.http,
      delivery,
      guard,
      assertReadable,
      publish: vi.fn(),
      confirm: vi.fn(async () => true),
      requestToken: vi.fn(async () => undefined),
      withMutation: async <T>(_label: string, work: () => Promise<T>) => work(),
      getAgentInstructions: async () => '',
      features: () => [],
      createFeature: async () => '',
    };
    const controller = new DevOpsController(options);
    await controller.initialize(false);
    await controller.handle({ type: 'devopsConfigure', config });
    guard.mockImplementation(() => {
      throw new Error('agent active');
    });
    await controller.handle({ type: 'devopsOperationsLog', buildId: 20, logId: 4 });
    expect(controller.getState().operations?.log?.text).toContain('useful diagnostic');
    expect(assertReadable).toHaveBeenCalled();
    await controller.handle({
      type: 'devopsOperationsSaveProbe',
      probe: {
        environmentId: 9,
        url: 'https://app.test/build.json',
        commitPath: 'sourceCommit',
        versionPath: 'version',
      },
    });
    const saved = JSON.parse(await readFile(path.join(root, 'devops.json'), 'utf8'));
    expect(saved.operationsByRepository['org/project/repo'].probes).toHaveLength(1);
    expect(JSON.stringify(saved)).not.toContain('useful diagnostic');
    guard.mockImplementation(() => {});
    await controller.handle({
      type: 'devopsConfigure',
      config: { ...config, repository: 'other' },
    });
    expect(controller.getState().operations?.probes).toEqual([]);
    await controller.dispose();
  });
});
describe('application version observation', () => {
  const probe = {
    environmentId: 9,
    url: 'https://app.test/build.json',
    commitPath: 'build.commit',
    versionPath: 'version',
  };
  it('compares a full commit and sends no Azure authentication or browser cookies', async () => {
    const http = vi.fn(async () => response({ build: { commit: head }, version: '2.2.0' }));
    expect(await inspectProduction(probe, 20, head, http)).toMatchObject({
      status: 'matches',
      reportedCommit: head,
      version: '2.2.0',
    });
    const options = (http.mock.calls as unknown as [string, RequestInit][])[0][1];
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' });
    expect(options.headers).not.toHaveProperty('Authorization');
    expect((await inspectProduction(probe, 20, old, http)).status).toBe('differs');
  });
  it('does not certify short hashes, HTML, denied endpoints or oversized payloads', async () => {
    for (const result of [
      response({ build: { commit: 'abc123' } }),
      response({ build: { commit: 'a'.repeat(41) } }),
      new Response('<html/>', { headers: { 'content-type': 'text/html' } }),
      response({}, 403),
      response({ padding: 'a'.repeat(128001) }),
    ]) {
      expect(
        (
          await inspectProduction(
            probe,
            20,
            head,
            vi.fn(async () => result),
          )
        ).status,
      ).toBe('unknown');
    }
  });
  it.each([
    'http://app.test/version',
    'https://user:pass@app.test/version',
    'https://app.test/version#fragment',
  ])('rejects invalid probe URL %s', (url) => {
    expect(
      devOpsMessageSchema.safeParse({ type: 'devopsOperationsSaveProbe', probe: { ...probe, url } })
        .success,
    ).toBe(false);
  });
  it('rejects injected routes, negative ids and prototype field paths', () => {
    expect(
      devOpsMessageSchema.safeParse({ type: 'devopsOperationsLog', buildId: -1, logId: 1 }).success,
    ).toBe(false);
    expect(
      devOpsMessageSchema.safeParse({
        type: 'devopsOperationsBuild',
        buildId: 1,
        url: 'https://evil.invalid',
      }).success,
    ).toBe(false);
    expect(
      devOpsMessageSchema.safeParse({
        type: 'devopsOperationsSaveProbe',
        probe: { ...probe, commitPath: 'constructor.name' },
      }).success,
    ).toBe(false);
  });
});
