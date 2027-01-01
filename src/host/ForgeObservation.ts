import {
  opObject as obj,
  opText as str,
  opRows as rows,
  opId,
  type AzureOperations,
} from './AzureOperations';
import {
  evaluateForgeCompatibility,
  type AzureReposBuild,
  type AzureReposObservation,
  type GitHubObservation,
  type GitHubRequiredProducer,
} from '../shared/forgeCompatibility';
import type { DevOpsConfig } from '../shared/devops';
type Item = Record<string, unknown>;
const oid = (v: unknown) => str(obj(v).commitId);
const sha = (v: string) => /^[a-f0-9]{40}$/i.test(v);
const array = (v: unknown) => {
  if (!Array.isArray(v)) throw Error('Liste absente.');
  return v.map(obj);
};
export async function inspectAzureCandidate(ops: AzureOperations, id: number, current: Item) {
  const scope = await ops.scope();
  const headSha = oid(current.lastMergeSourceCommit),
    targetSha = oid(current.lastMergeTargetCommit),
    mergeSha = oid(current.lastMergeCommit);
  if (
    obj(current.repository).id !== scope.id ||
    current.pullRequestId !== id ||
    !sha(headSha) ||
    !sha(targetSha)
  )
    throw Error('Références Azure incomplètes.');
  const [iterations, policies] = await Promise.all([
    ops.read((await ops.repoRoute()) + '/pullrequests/' + id + '/iterations'),
    ops.read('policy/evaluations', {
      'api-version': '7.1-preview.1',
      artifactId: 'vstfs:///CodeReview/CodeReviewId/' + scope.projectId + '/' + id,
      includeNotApplicable: 'true',
      $top: '101',
    }),
  ]);
  const items = rows(policies.data),
    iteration = rows(iterations.data).sort((a, b) => Number(b.id) - Number(a.id))[0];
  const data: AzureReposObservation = {
    provider: 'azure-repos',
    observedAt: new Date().toISOString(),
    repository: { id: scope.id, name: ops.config.repository, project: scope.projectName },
    pagesComplete:
      !iterations.continuation &&
      !policies.continuation &&
      items.length <= 100 &&
      sha(mergeSha) &&
      current.mergeStatus === 'succeeded',
    pullRequest: {
      id,
      status: str(current.status),
      sourceCommitSha: headSha,
      targetCommitSha: targetSha,
      mergeCommitSha: mergeSha,
    },
    iteration:
      iteration && opId(iteration.id)
        ? {
            id: Number(iteration.id),
            sourceCommitSha: oid(iteration.sourceRefCommit),
            targetCommitSha: oid(iteration.targetRefCommit),
          }
        : null,
    policies: [],
    builds: [],
    votes: Array.isArray(current.reviewers)
      ? array(current.reviewers).map((v) => ({
          reviewerId: str(v.id),
          displayName: str(v.displayName),
          vote: Number(v.vote) || 0,
          required: v.isRequired === true,
        }))
      : null,
  };
  const builds = new Set<number>();
  for (const item of items.slice(0, 100)) {
    const config = obj(item.configuration),
      settings = obj(config.settings),
      context = obj(item.context);
    if (
      config.isEnabled === false ||
      config.isDeleted ||
      str(item.status).toLowerCase() === 'notapplicable'
    )
      continue;
    if (typeof config.isBlocking !== 'boolean' || !config.id) data.pagesComplete = false;
    const def = opId(settings.buildDefinitionId),
      build = opId(context.buildId);
    if (def && config.isBlocking) {
      if (build && builds.size < 12) builds.add(build);
      else data.pagesComplete = false;
    }
    data.policies!.push({
      id: String(config.id),
      displayName: str(obj(config.type).displayName),
      type: str(obj(config.type).id),
      blocking: !!config.isBlocking,
      status: str(item.status),
      definitionId: def ? String(def) : undefined,
    });
  }
  data.builds = await Promise.all(
    [...builds].map(async (buildId): Promise<AzureReposBuild> => {
      const { data: b } = await ops.read('build/builds/' + buildId);
      await ops.assertRepository(b);
      if (b.id !== buildId || b.sourceBranch !== 'refs/pull/' + id + '/merge' || !b.finishTime)
        data.pagesComplete = false;
      return {
        id: String(b.id),
        definitionId: String(obj(b.definition).id),
        definitionName: str(obj(b.definition).name),
        status: str(b.status),
        result: str(b.result),
        sourceSha: str(b.sourceVersion),
        finishedAt: str(b.finishTime),
      };
    }),
  );
  return evaluateForgeCompatibility(data, { headSha, targetSha, mergeSha });
}
export async function inspectGitHubCandidate(
  config: DevOpsConfig,
  id: number,
  current: Item,
  reviews: unknown,
  read: (route: string) => Promise<unknown>,
  queue?: () => Promise<unknown>,
) {
  const headSha = str(obj(current.head).sha),
    targetSha = str(obj(current.base).sha),
    mergeSha = str(current.merge_commit_sha);
  const branch = encodeURIComponent(str(obj(current.base).ref));
  if (
    !branch ||
    !sha(mergeSha) ||
    !sha(headSha) ||
    !sha(targetSha) ||
    current.number !== id ||
    current.mergeable !== true
  )
    throw Error('Fusion de test indisponible.');
  const [rules, classic, checks, merge] = await Promise.all([
    read('/rules/branches/' + branch + '?per_page=100').then(array),
    read('/branches/' + branch + '/protection').then(obj),
    read('/commits/' + mergeSha + '/check-runs?per_page=100').then(obj),
    read('/commits/' + mergeSha).then(obj),
  ]);
  const parents = array(merge.parents);
  const runs = array(checks.check_runs),
    votes = array(reviews);
  const toChecks = (list: Item[]) =>
    list.map((c) => ({
      id: String(c.id),
      name: str(c.name),
      producer: String(obj(c.app).id),
      status: str(c.status),
      conclusion: str(c.conclusion),
      headSha: str(c.head_sha),
      concludedAt: str(c.completed_at),
    }));
  const data: GitHubObservation = {
    provider: 'github',
    observedAt: new Date().toISOString(),
    repository: { owner: config.organization, name: config.repository },
    pullRequest: {
      number: id,
      state: str(current.state),
      headSha,
      baseSha: targetSha,
      testMergeSha: mergeSha,
    },
    pagesComplete:
      rules.length < 100 &&
      votes.length < 100 &&
      checks.total_count === runs.length &&
      runs.length < 100 &&
      merge.sha === mergeSha &&
      parents.length === 2 &&
      parents[0].sha === targetSha &&
      parents[1].sha === headSha,
    checks: toChecks(runs),
    reviews: votes.map((r) => ({
      author: str(obj(r.user).login),
      submittedAt: str(r.submitted_at),
      state:
        ['APPROVED', 'CHANGES_REQUESTED'].includes(str(r.state)) && r.commit_id !== headSha
          ? 'DISMISSED'
          : str(r.state),
    })),
    mergeGroup: null,
    protection: null,
  };
  const requiredProducers: GitHubRequiredProducer[] = [];
  function add(c: Item) {
    const app = c.integration_id ?? c.app_id;
    if (!str(c.context) || !opId(app)) data.pagesComplete = false;
    requiredProducers.push({
      context: str(c.context),
      producer: opId(app) ? String(app) : undefined,
    });
  }
  const classicChecks = obj(classic.required_status_checks);
  if (classic.required_status_checks) {
    for (const check of array(classicChecks.checks)) add(check);
    if (
      Array.isArray(classicChecks.contexts) &&
      classicChecks.contexts.some((k) => !requiredProducers.some((r) => r.context === k))
    )
      data.pagesComplete = false;
  }
  let requiredApprovals = Number(
    obj(classic.required_pull_request_reviews).required_approving_review_count ?? 0,
  );
  for (const rule of rules) {
    const params = obj(rule.parameters);
    if (rule.type === 'required_status_checks')
      for (const check of array(params.required_status_checks)) add(check);
    if (rule.type === 'pull_request')
      requiredApprovals = Math.max(
        requiredApprovals,
        Number(params.required_approving_review_count ?? 0),
      );
    if (rule.type === 'workflows' || rule.type === 'required_deployments')
      data.pagesComplete = false;
  }
  data.protection = {
    requiredProducers,
    requireMergeGroup: rules.some((r) => r.type === 'merge_queue'),
    requiredApprovals,
  };
  if (!Number.isSafeInteger(requiredApprovals) || requiredApprovals < 0) data.pagesComplete = false;
  if (data.protection.requireMergeGroup && queue) {
    const readEntry = async () => {
      const response = obj(await queue());
      const pr = obj(obj(obj(response.data).repository).pullRequest);
      const entry = obj(pr.mergeQueueEntry),
        group = str(obj(entry.headCommit).oid);
      if (
        response.errors ||
        !str(entry.id) ||
        pr.number !== id ||
        obj(entry.pullRequest).number !== id ||
        pr.headRefOid !== headSha ||
        pr.baseRefOid !== targetSha ||
        obj(entry.baseCommit).oid !== targetSha ||
        !sha(group) ||
        group === headSha ||
        group === targetSha
      )
        return;
      return { id: str(entry.id), state: str(entry.state), group };
    };
    const before = await readEntry();
    if (before) {
      const groupChecks = obj(await read('/commits/' + before.group + '/check-runs?per_page=100'));
      const groupRuns = array(groupChecks.check_runs);
      const after = await readEntry();
      if (after?.id === before.id && after.group === before.group && after.state === before.state) {
        if (
          groupChecks.total_count !== groupRuns.length ||
          groupRuns.length >= 100 ||
          after.state !== 'MERGEABLE'
        )
          data.pagesComplete = false;
        data.mergeGroup = { headSha: after.group, checks: toChecks(groupRuns) };
        return evaluateForgeCompatibility(data, { headSha, targetSha, mergeSha: after.group });
      }
    }
  }
  return evaluateForgeCompatibility(data, { headSha, targetSha, mergeSha });
}
