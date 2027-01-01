import { it, expect, vi } from 'vitest';
import { AzureOperations } from '../src/host/AzureOperations';
import { inspectAzureCandidate, inspectGitHubCandidate } from '../src/host/ForgeObservation';
const config = { organization: 'org', project: 'projet', repository: 'repo', remote: 'origin' };
const source = '1'.repeat(40),
  target = '2'.repeat(40),
  merge = '3'.repeat(40),
  group = '4'.repeat(40);
it('rattache le build Azure au dépôt, à la définition, à la référence de PR et à sa fusion', async () => {
  const id = 'a'.repeat(36),
    projectId = 'b'.repeat(36);
  const sourceRefCommit = { commitId: source },
    targetRefCommit = { commitId: target };
  const pr = {
    pullRequestId: 47,
    repository: { id },
    lastMergeSourceCommit: sourceRefCommit,
    lastMergeTargetCommit: targetRefCommit,
    lastMergeCommit: { commitId: merge },
    mergeStatus: 'succeeded',
    status: 'active',
    reviewers: [],
  };
  const build = {
    id: 37,
    sourceBranch: 'refs/pull/47/merge',
    repository: { id, type: 'TfsGit' },
    sourceVersion: merge,
    definition: { id: 5, name: 'CI' },
    status: 'completed',
    result: 'succeeded',
    finishTime: new Date().toISOString(),
  };
  const ops = new AzureOperations(
    config,
    async (route, query) => {
      if (route === 'git/repositories/repo')
        return { data: { id, project: { id: projectId, name: 'projet' } } };
      if (route.endsWith('/iterations'))
        return { data: { value: [{ id: 2, sourceRefCommit, targetRefCommit }] } };
      if (route === 'policy/evaluations') {
        expect(query?.artifactId).toBe('vstfs:///CodeReview/CodeReviewId/' + projectId + '/47');
        return {
          data: {
            value: [
              {
                configuration: {
                  id: 12,
                  isBlocking: true,
                  type: { displayName: 'Build' },
                  settings: { buildDefinitionId: 5 },
                },
                status: 'approved',
                context: { buildId: 37 },
              },
            ],
          },
        };
      }
      if (route === 'build/builds/37') return { data: build };
      throw Error(route);
    },
    async () => '',
  );
  const inspect = () => inspectAzureCandidate(ops, 47, pr);
  expect((await inspect()).compatibility.state).toBe('verified');
  build.sourceVersion = source;
  expect((await inspect()).compatibility.state).toBe('unknown');
  build.sourceVersion = merge;
  build.sourceBranch = 'refs/pull/50/merge';
  expect((await inspect()).compatibility.state).toBe('unknown');
  build.repository.id = 'c'.repeat(36);
  await expect(inspect()).rejects.toThrow('autre dépôt');
});
it('GitHub refuse le groupe déplacé, une page tronquée et le succès d’une autre application', async () => {
  const pr = {
    head: { sha: source },
    base: { sha: target, ref: 'main' },
    number: 8,
    state: 'open',
    mergeable: true,
    merge_commit_sha: merge,
  };
  const check = {
    id: 22,
    name: 'CI',
    app: { id: 49 },
    head_sha: group,
    status: 'completed',
    conclusion: 'success',
    completed_at: new Date().toISOString(),
  };
  const checks = { total_count: 1, check_runs: [check] };
  const read = async (route: string) => {
    if (route.includes('/rules/')) return [{ type: 'merge_queue' }];
    if (route.endsWith('/protection'))
      return { required_status_checks: { checks: [{ app_id: 49, context: 'CI' }] } };
    if (route.endsWith(merge)) return { sha: merge, parents: [{ sha: target }, { sha: source }] };
    if (route.includes('/' + merge + '/check-runs')) return { total_count: 0, check_runs: [] };
    if (route.includes('/' + group + '/check-runs')) return checks;
    throw Error(route);
  };
  const response = (id: string) => ({
    data: {
      repository: {
        pullRequest: {
          number: 8,
          headRefOid: source,
          baseRefOid: target,
          mergeQueueEntry: {
            pullRequest: { number: 8 },
            state: 'MERGEABLE',
            id,
            headCommit: { oid: group },
            baseCommit: { oid: target },
          },
        },
      },
    },
  });
  const queue = vi.fn(async () => response('first'));
  const inspect = () => inspectGitHubCandidate(config, 8, pr, [], read, queue);
  expect((await inspect()).compatibility.state).toBe('verified');
  queue.mockResolvedValueOnce(response('other'));
  expect((await inspect()).compatibility.state).toBe('unknown');
  checks.total_count = 2;
  expect((await inspect()).compatibility.state).toBe('unknown');
  check.app.id = 51;
  checks.total_count = 1;
  expect((await inspect()).compatibility.state).toBe('unknown');
});
