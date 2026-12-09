import type { DevOpsConfig } from '../shared/devops';
import type {
  DeploymentEnvironment,
  DeploymentRecord,
  DeliveryTrace,
  OperationsPage,
  PipelineBuild,
  PipelineDetail,
  PipelineFailure,
  PipelineLog,
  PipelineSummary,
} from '../shared/devopsOperations';
import { redact } from './process';

export type OperationsReader = (
  route: string,
  query?: Record<string, string>,
) => Promise<{ data: Record<string, unknown>; continuation?: string }>;
export const opObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export const opText = (value: unknown, limit = 1000) =>
  typeof value === 'string' ? redact(value).slice(0, limit) : '';
export const opId = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
const date = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined;
export const opRows = (data: Record<string, unknown>) => {
  if (!Array.isArray(data.value)) throw new Error('Liste Azure absente ou invalide.');
  return data.value.map(opObject);
};
export const opNow = () => new Date().toISOString();
export class AzureOperations {
  private repository?: Promise<{ id: string; projectId: string; projectName: string }>;
  readonly base: string;
  constructor(
    readonly config: DevOpsConfig,
    readonly read: OperationsReader,
    private text: (route: string, query: Record<string, string>) => Promise<string>,
  ) {
    this.base = `https://dev.azure.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.project)}`;
  }
  scope() {
    return (this.repository ??= this.read(
      `git/repositories/${encodeURIComponent(this.config.repository)}`,
    ).then(({ data }) => {
      const id = opText(data.id),
        projectId = opText(opObject(data.project).id);
      if (!/^[\da-f-]{36}$/i.test(id) || !/^[\da-f-]{36}$/i.test(projectId))
        throw new Error('Identité du dépôt ou du projet Azure indisponible.');
      return { id, projectId, projectName: opText(opObject(data.project).name) };
    }));
  }
  async repoRoute() {
    return `git/repositories/${(await this.scope()).id}`;
  }
  buildUrl(id: number) {
    return `${this.base}/_build/results?buildId=${id}`;
  }
  prUrl(id: number) {
    return `${this.base}/_git/${encodeURIComponent(this.config.repository)}/pullrequest/${id}`;
  }
  async assertRepository(raw: Record<string, unknown>) {
    const repository = opObject(raw.repository);
    if (repository.id !== (await this.scope()).id || repository.type !== 'TfsGit')
      throw new Error(
        'Cette exécution appartient à un autre dépôt ou son origine est indisponible.',
      );
  }
  parseBuild(raw: Record<string, unknown>): PipelineBuild {
    const id = opId(raw.id),
      definition = opObject(raw.definition),
      pipelineId = opId(definition.id);
    if (!id || !pipelineId) throw new Error('Exécution Azure invalide.');
    return {
      id,
      number: opText(raw.buildNumber),
      pipelineId,
      pipeline: opText(definition.name),
      branch: opText(raw.sourceBranch),
      commit: opText(raw.sourceVersion),
      status: opText(raw.status),
      result: opText(raw.result),
      reason: opText(raw.reason),
      requestedFor: opText(opObject(raw.requestedFor).displayName),
      requestedForId: opText(opObject(raw.requestedFor).id),
      queueTime: date(raw.queueTime),
      startTime: date(raw.startTime),
      finishTime: date(raw.finishTime),
      url: this.buildUrl(id),
    };
  }
  async build(id: number) {
    const { data } = await this.read(`build/builds/${id}`);
    await this.assertRepository(data);
    return this.parseBuild(data);
  }
  async pipelines(continuation?: string): Promise<OperationsPage<PipelineSummary>> {
    const { id } = await this.scope();
    const response = await this.read('build/definitions', {
      repositoryId: id,
      repositoryType: 'TfsGit',
      $top: '50',
      includeAllProperties: 'true',
      includeLatestBuilds: 'true',
      ...(continuation ? { continuationToken: continuation } : {}),
    });
    const rows = opRows(response.data).slice(0, 50);
    for (const raw of rows) await this.assertRepository(raw);
    return {
      items: rows.map((raw) => {
        const id = opId(raw.id);
        if (!id) throw new Error('Pipeline Azure invalide.');
        return {
          id,
          name: opText(raw.name),
          path: opText(raw.path),
          url: `${this.base}/_build?definitionId=${id}`,
          latestBuild: opId(opObject(raw.latestBuild).id)
            ? this.parseBuild({ ...opObject(raw.latestBuild), definition: { id, name: raw.name } })
            : undefined,
        };
      }),
      continuation: response.continuation,
      fetchedAt: opNow(),
      notices: response.continuation ? ['D’autres pipelines sont disponibles.'] : [],
    };
  }
  async builds(
    pipelineId?: number,
    continuation?: string,
    extra: Record<string, string> = {},
  ): Promise<OperationsPage<PipelineBuild>> {
    const { id } = await this.scope();
    if (pipelineId)
      await this.assertRepository((await this.read(`build/definitions/${pipelineId}`)).data);
    const response = await this.read('build/builds', {
      repositoryId: id,
      repositoryType: 'TfsGit',
      $top: '20',
      queryOrder: 'queueTimeDescending',
      ...extra,
      ...(pipelineId ? { definitions: String(pipelineId) } : {}),
      ...(continuation ? { continuationToken: continuation } : {}),
    });
    const rows = opRows(response.data).slice(0, 20);
    for (const raw of rows) await this.assertRepository(raw);
    return {
      items: rows.map((r) => this.parseBuild(r)),
      continuation: response.continuation,
      fetchedAt: opNow(),
      notices: response.continuation ? ['D’autres exécutions sont disponibles.'] : [],
    };
  }
  async workItems(id: number) {
    const response = await this.read(`build/builds/${id}/workitems`, { $top: '100' });
    return {
      ids: opRows(response.data)
        .slice(0, 100)
        .map((row) => Number(row.id))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
      partial: !!response.continuation || opRows(response.data).length >= 100,
    };
  }
  async detail(id: number): Promise<PipelineDetail> {
    const build = await this.build(id);
    const detail: PipelineDetail = {
      build,
      fetchedAt: opNow(),
      steps: [],
      failures: [],
      testSummary: { total: 0, passed: 0, failed: 0, other: 0, runs: 0 },
      artifacts: [],
      ticketIds: [],
      changes: [],
      notices: [],
    };
    const reads = await Promise.allSettled([
      this.read(`build/builds/${id}/timeline`),
      this.read('test/runs', {
        buildUri: `vstfs:///Build/Build/${id}`,
        includeRunDetails: 'true',
        $top: '20',
      }),
      this.read(`build/builds/${id}/artifacts`),
      this.workItems(id),
      this.builds(build.pipelineId, undefined, {
        branchName: build.branch,
        statusFilter: 'completed',
        resultFilter: 'succeeded',
        ...(build.queueTime ? { maxTime: build.queueTime } : {}),
      }),
    ]);
    const [timeline, tests, artifacts, tickets, baseline] = reads;
    if (timeline.status === 'fulfilled' && Array.isArray(timeline.value.data.records)) {
      const records = timeline.value.data.records;
      if (records.length > 1000) detail.notices.push('Progression limitée à 1 000 étapes.');
      detail.steps = records
        .slice(0, 1000)
        .map(opObject)
        .sort((a, b) => count(a.order) - count(b.order))
        .map((r) => ({
          id: opText(r.id),
          parentId: opText(r.parentId) || undefined,
          name: opText(r.name),
          type: opText(r.type),
          state: opText(r.state),
          result: opText(r.result),
          startTime: date(r.startTime),
          finishTime: date(r.finishTime),
          logId: opId(opObject(r.log).id),
          issues: Array.isArray(r.issues)
            ? r.issues.slice(0, 10).map((v) => opText(opObject(v).message, 2000))
            : [],
        }));
    } else detail.notices.push('Progression indisponible : vérifie les droits Build en lecture.');
    if (tests.status === 'fulfilled') {
      const receivedRuns = opRows(tests.value.data);
      const runs = receivedRuns.filter((run) => String(opObject(run.build).id) === String(id));
      if (runs.length !== receivedRuns.length)
        detail.notices.push('Des campagnes sans correspondance avec ce build ont été écartées.');
      if (runs.length >= 20 || tests.value.continuation)
        detail.notices.push('Résultats de tests partiels : 20 campagnes au maximum.');
      for (const run of runs.slice(0, 20)) {
        detail.testSummary.runs++;
        const total = count(run.totalTests),
          passed = count(run.passedTests),
          statistics = Array.isArray(run.runStatistics) ? run.runStatistics.map(opObject) : [],
          failed = statistics.length
            ? statistics
                .filter((s) =>
                  ['Failed', 'Error', 'Timeout', 'Aborted'].includes(String(s.outcome)),
                )
                .reduce((sum, s) => sum + count(s.count), 0)
            : count(run.unanalyzedTests);
        // Azure's unanalyzedTests is its failed-test count, not a skipped/unknown bucket.
        if (!statistics.length && typeof run.unanalyzedTests !== 'number')
          detail.notices.push(
            'Une campagne ne fournit pas son nombre d’échecs. Les autres résultats restent non qualifiés.',
          );
        detail.testSummary.total += total;
        detail.testSummary.passed += passed;
        detail.testSummary.failed += failed;
        detail.testSummary.other += Math.max(0, total - passed - failed);
      }
      const failedRuns = runs
        .filter(
          (r) =>
            opId(r.id) && count(r.totalTests) > count(r.passedTests) + count(r.notApplicableTests),
        )
        .slice(0, 5);
      if (runs.filter((r) => count(r.totalTests) > count(r.passedTests)).length > 5)
        detail.notices.push('Détail des échecs limité à cinq campagnes.');
      for (const run of failedRuns) {
        try {
          const response = await this.read(`test/Runs/${run.id}/results`, {
            outcomes: 'Failed,Error,Timeout,Aborted',
            $top: '100',
          });
          const rows = opRows(response.data);
          if (rows.length >= 100 || response.continuation)
            detail.notices.push(`Échecs partiels pour la campagne ${run.id}.`);
          detail.failures.push(
            ...rows.slice(0, 100).map(
              (r): PipelineFailure => ({
                id: opId(r.id) ?? 0,
                runId: opId(run.id)!,
                name: opText(r.testCaseTitle) || opText(r.automatedTestName),
                outcome: opText(r.outcome),
                message: opText(r.errorMessage, 5000),
                url: `${this.buildUrl(id)}&view=ms.vss-test-web.build-test-results-tab`,
              }),
            ),
          );
        } catch {
          detail.notices.push(`Détail des tests inaccessible pour la campagne ${run.id}.`);
        }
      }
    } else detail.notices.push('Tests indisponibles : vérifie les droits Test en lecture.');
    if (artifacts.status === 'fulfilled')
      detail.artifacts = opRows(artifacts.value.data)
        .slice(0, 100)
        .map((r) => opText(r.name));
    else detail.notices.push('Artefacts indisponibles.');
    if (tickets.status === 'fulfilled') {
      detail.ticketIds = tickets.value.ids;
      if (tickets.value.partial) detail.notices.push('Tickets associés partiels (100 maximum).');
    } else detail.notices.push('Tickets associés indisponibles.');
    if (baseline.status === 'fulfilled') {
      detail.baseline = baseline.value.items.find(
        (b) =>
          b.id !== id &&
          !!build.queueTime &&
          !!b.finishTime &&
          Date.parse(b.finishTime) <= Date.parse(build.queueTime),
      );
      if (detail.baseline) {
        try {
          const response = await this.read('build/changes', {
            fromBuildId: String(detail.baseline.id),
            toBuildId: String(id),
            $top: '100',
          });
          const rows = opRows(response.data);
          detail.changes = rows
            .slice(0, 100)
            .map((r) => ({ id: opText(r.id), message: opText(r.message, 2000) }));
          if (rows.length >= 100 || response.continuation)
            detail.notices.push('Comparaison limitée à 100 changements.');
        } catch {
          detail.notices.push('Changements depuis le dernier succès indisponibles.');
        }
      } else
        detail.notices.push(
          'Aucun succès antérieur trouvé sur cette branche dans la fenêtre consultée.',
        );
    } else detail.notices.push('Comparaison avec le dernier succès indisponible.');
    return detail;
  }
  async log(buildId: number, logId: number, startLine?: number): Promise<PipelineLog> {
    await this.build(buildId);
    const logs = opRows((await this.read(`build/builds/${buildId}/logs`)).data);
    const log = logs.find((l) => l.id === logId);
    if (!log) throw new Error('Ce journal ne figure pas dans cette exécution.');
    const lines = count(log.lineCount),
      start = startLine ?? Math.max(0, lines - 500);
    const end = Math.min(start + 499, Math.max(start, lines - 1));
    const content = await this.text(`build/builds/${buildId}/logs/${logId}`, {
      startLine: String(start),
      endLine: String(end),
    });
    return {
      buildId,
      logId,
      startLine: start,
      nextLine: end + 1 < lines ? end + 1 : undefined,
      text: opText(content, 100000),
      fetchedAt: opNow(),
    };
  }
  async environments(continuation?: string): Promise<OperationsPage<DeploymentEnvironment>> {
    const response = await this.read('distributedtask/environments', {
      $top: '50',
      ...(continuation ? { continuationToken: continuation } : {}),
    });
    const items = opRows(response.data)
      .slice(0, 50)
      .map((r) => {
        const id = opId(r.id);
        if (!id) throw new Error('Environnement Azure invalide.');
        return {
          id,
          name: opText(r.name),
          description: opText(r.description, 2000),
          url: `${this.base}/_environments/${id}?view=resources`,
        };
      });
    return {
      items,
      fetchedAt: opNow(),
      continuation: response.continuation,
      notices: ['Environnements YAML du projet. Les releases classiques ne sont pas incluses.'],
    };
  }
  async deployments(
    environmentId: number,
    continuation?: string,
  ): Promise<OperationsPage<DeploymentRecord>> {
    await this.read(`distributedtask/environments/${environmentId}`);
    const response = await this.read(
      `distributedtask/environments/${environmentId}/environmentdeploymentrecords`,
      { top: '20', ...(continuation ? { continuationToken: continuation } : {}) },
    );
    const items: DeploymentRecord[] = [],
      notices: string[] = [];
    const builds = new Map<number, PipelineBuild | null>(),
      tickets = new Map<number, number[]>();
    for (const r of opRows(response.data).slice(0, 20)) {
      const buildId = opId(opObject(r.owner).id);
      if (!buildId || r.planType !== 'build' || !opId(r.id)) {
        notices.push('Un déploiement ne peut pas être relié à un build Azure.');
        continue;
      }
      if (!builds.has(buildId)) {
        try {
          builds.set(buildId, await this.build(buildId));
        } catch {
          builds.set(buildId, null);
          notices.push('Un déploiement concerne un autre dépôt ou un build inaccessible.');
        }
      }
      const build = builds.get(buildId);
      if (!build) continue;
      if (!tickets.has(buildId)) {
        try {
          const result = await this.workItems(buildId);
          tickets.set(buildId, result.ids);
          if (result.partial) notices.push('Certains liens vers les tickets sont partiels.');
        } catch {
          tickets.set(buildId, []);
          notices.push('Certains liens vers les tickets sont inaccessibles.');
        }
      }
      items.push({
        id: opId(r.id)!,
        environmentId,
        stage: opText(r.stageName),
        job: opText(r.jobName),
        result: opText(r.result),
        startTime: date(r.startTime),
        finishTime: date(r.finishTime),
        build,
        ticketIds: tickets.get(buildId)!,
      });
    }
    return {
      items,
      fetchedAt: opNow(),
      continuation: response.continuation,
      notices: [...new Set(notices)],
    };
  }
  async trace(ticketId: number): Promise<DeliveryTrace> {
    const { data } = await this.read(`wit/workitems/${ticketId}`, { $expand: 'relations' });
    const fields = opObject(data.fields);
    const scope = await this.scope();
    if (
      ![this.config.project, scope.projectName]
        .filter(Boolean)
        .map((p) => p.toLowerCase())
        .includes(opText(fields['System.TeamProject']).toLowerCase())
    )
      throw new Error('Ce ticket appartient à un autre projet.');
    const result: DeliveryTrace = {
      ticketId,
      title: opText(fields['System.Title']),
      url: `${this.base}/_workitems/edit/${ticketId}`,
      prs: [],
      builds: [],
      fetchedAt: opNow(),
      notices: [],
    };
    const relations = Array.isArray(data.relations) ? data.relations.map(opObject) : [];
    const prIds = new Set<number>();
    for (const relation of relations) {
      try {
        const match = decodeURIComponent(String(relation.url)).match(
          /^vstfs:\/\/\/Git\/PullRequestId\/([^/]+)\/([^/]+)\/(\d+)$/i,
        );
        if (
          match &&
          match[1].toLowerCase() === scope.projectId.toLowerCase() &&
          match[2].toLowerCase() === scope.id.toLowerCase()
        )
          prIds.add(Number(match[3]));
      } catch {
        /* Invalid external relation is not a navigable source. */
      }
    }
    if (prIds.size > 10) result.notices.push('Parcours limité à dix PR liées.');
    for (const id of [...prIds].slice(0, 10)) {
      try {
        const raw = (await this.read(`${await this.repoRoute()}/pullrequests/${id}`)).data;
        result.prs.push({
          id,
          title: opText(raw.title),
          status: opText(raw.status),
          url: this.prUrl(id),
          mergeCommit: opText(opObject(raw.lastMergeCommit).commitId) || undefined,
        });
      } catch {
        result.notices.push(`PR #${id} inaccessible.`);
      }
    }
    const recent = await this.builds();
    for (let index = 0; index < recent.items.length; index += 4) {
      const batch = recent.items.slice(index, index + 4);
      const links = await Promise.allSettled(batch.map((b) => this.workItems(b.id)));
      links.forEach((value, i) => {
        if (value.status === 'fulfilled') {
          if (value.value.ids.includes(ticketId)) result.builds.push(batch[i]);
          if (value.value.partial)
            result.notices.push('Certains builds ont une liste de tickets partielle.');
        } else result.notices.push('Certains liens build / ticket sont inaccessibles.');
      });
    }
    result.notices.push(
      'Recherche dans les 20 dernières exécutions du dépôt. Un ticket associé ne prouve pas à lui seul que tout son code est intégré ou déployé.',
    );
    result.notices = [...new Set(result.notices)];
    return result;
  }
}
