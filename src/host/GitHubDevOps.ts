import { devOpsPlainText } from '../shared/devopsText';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AzureDevOps, safeDevOpsLink, type SecretStore } from './AzureDevOps';
import { runProcess } from './process';
import type { DevOpsConfig, DevOpsPullRequest, DevOpsTicket, PrInspection } from '../shared/devops';
import type { TicketFilters, TicketMetadata } from '../shared/devopsTickets';
class GitHubHttpError extends Error {
  constructor(readonly status: number) {
    super(`GitHub HTTP ${status} : vérifie la connexion et les droits sur ce dépôt.`);
  }
}
const obj = z.record(z.string(), z.any());
const rows = (v: unknown) => z.array(obj).parse(v);
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 100000) : '');
export function detectGitHubRemote(remote: string): Omit<DevOpsConfig, 'remote'> | undefined {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(remote);
  return match
    ? { provider: 'github', organization: match[1], project: match[2], repository: match[2] }
    : undefined;
}
/** Fixed github.com API routes, using the existing CLI login or the application secret vault. */
export class GitHubDevOps extends AzureDevOps {
  constructor(
    config: DevOpsConfig,
    private githubSecrets: SecretStore,
    private cwd: string,
    private transport: typeof fetch = fetch,
  ) {
    super(config, githubSecrets, transport);
  }
  private credentialKey() {
    return `kerai.github.${this.config.organization.toLowerCase()}`;
  }
  private token?: Promise<string>;
  private credential() {
    return (this.token ??= this.loadCredential());
  }
  private async loadCredential() {
    if (await this.githubSecrets.get(this.credentialKey() + '.disabled'))
      throw new Error('Connexion GitHub désactivée dans KerAI.');
    const saved = await this.githubSecrets.get(this.credentialKey());
    if (saved) return saved;
    const result = await runProcess('gh', ['auth', 'token', '--hostname', 'github.com'], this.cwd, {
      timeoutMs: 10000,
      maxBytes: 10000,
      rawOutput: true,
      env: { GH_PROMPT_DISABLED: '1' },
    });
    if (result.code !== 0 || !result.stdout.trim())
      throw new Error('Connecte GitHub avec gh auth login ou un jeton dans KerAI.');
    return result.stdout.trim();
  }
  private repositoryRoute() {
    return `repos/${encodeURIComponent(this.config.organization)}/${encodeURIComponent(this.config.repository)}`;
  }
  githubReader(signal: AbortSignal) {
    return (route: string) => {
      if (
        !/^repos\/[\w.%-]+\/[\w.%-]+\/(?:pulls\/\d+(?:\/files)?(?:\?|$)|compare\/[a-f0-9.]+$|contents\/)/i.test(
          route,
        )
      )
        throw new Error('Route de relecture GitHub interdite.');
      return this.api(route, undefined, signal);
    };
  }
  private async api(route: string, body?: unknown, signal?: AbortSignal, method?: 'PATCH') {
    const response = await this.transport(`https://api.github.com/${route}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        Authorization: `Bearer ${await this.credential()}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
        : AbortSignal.timeout(20000),
      redirect: 'error',
    });
    if (!response.ok) throw new GitHubHttpError(response.status);
    const reader = response.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8_000_000) {
          await reader.cancel();
          throw new Error('Réponse GitHub trop volumineuse.');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  override async hasCredential() {
    try {
      await this.api('user');
      return true;
    } catch {
      return false;
    }
  }
  override async authenticate(token: string) {
    this.token = undefined;
    if (!token.trim() || token.length > 2000 || /[\r\n]/.test(token))
      throw new Error('Jeton invalide.');
    await this.githubSecrets.delete(this.credentialKey() + '.disabled');
    await this.githubSecrets.store(this.credentialKey(), token.trim());
  }
  override async disconnect() {
    this.token = undefined;
    await this.githubSecrets.delete(this.credentialKey());
    await this.githubSecrets.store(this.credentialKey() + '.disabled', '1');
  }
  async connectCli() {
    this.token = undefined;
    await this.githubSecrets.delete(this.credentialKey() + '.disabled');
    return this.hasCredential();
  }
  private pull(row: Record<string, any>): DevOpsPullRequest {
    return {
      id: Number(row.number),
      title: text(row.title),
      description: text(row.body),
      status: row.state === 'open' ? 'active' : row.merged_at ? 'completed' : 'abandoned',
      isDraft: Boolean(row.draft),
      url: `https://github.com/${this.config.organization}/${this.config.repository}/pull/${Number(row.number)}`,
      sourceBranch: `refs/heads/${row.head?.ref ?? ''}`,
      targetBranch: `refs/heads/${row.base?.ref ?? ''}`,
      createdBy: text(row.user?.login),
      creationDate: text(row.created_at),
      closedDate: text(row.closed_at) || undefined,
      mergeStatus:
        row.mergeable === false ? 'conflicts' : row.mergeable === true ? 'succeeded' : 'notSet',
      reviewers: (row.requested_reviewers ?? []).map((r: any) => ({
        id: String(r.id),
        displayName: text(r.login),
        vote: 0,
      })),
    };
  }
  override async searchPullRequests(
    scope: 'mine' | 'review' | 'all',
    page: number,
    status: string,
  ) {
    const user = scope === 'all' ? undefined : obj.parse(await this.api('user'));
    const query = [
      `repo:${this.config.organization}/${this.config.repository}`,
      'is:pr',
      status === 'active'
        ? 'is:open'
        : status === 'completed'
          ? 'is:merged'
          : status === 'abandoned'
            ? 'is:closed is:unmerged'
            : '',
      scope === 'mine'
        ? `author:${user!.login}`
        : scope === 'review'
          ? `review-requested:${user!.login}`
          : '',
    ]
      .filter(Boolean)
      .join(' ');
    const result = obj.parse(
      await this.api(
        `search/issues?${new URLSearchParams({ q: query, per_page: '50', page: String(page), sort: 'updated', order: 'desc' })}`,
      ),
    );
    const items = rows(result.items);
    const prs: DevOpsPullRequest[] = [];
    // Bounded detail reads preserve source/target identities omitted by the search API.
    for (let i = 0; i < items.length; i += 5)
      prs.push(
        ...(await Promise.all(
          items
            .slice(i, i + 5)
            .map(async (row) =>
              this.pull(
                obj.parse(await this.api(`${this.repositoryRoute()}/pulls/${Number(row.number)}`)),
              ),
            ),
        )),
      );
    return {
      pullRequests: prs,
      hasMore: page * 50 < Math.min(Number(result.total_count), 1000),
      notices: [
        ...(result.incomplete_results
          ? ['GitHub a renvoyé une recherche partielle. Réessaie pour compléter.']
          : []),
        ...(result.total_count > 1000
          ? [
              'Recherche GitHub limitée aux 1 000 premières PR. Affine le périmètre ou consulte GitHub.',
            ]
          : []),
      ],
    };
  }
  override async dashboardPullRequests(status: string) {
    const result = await this.searchPullRequests('all', 1, status);
    return {
      pullRequests: result.pullRequests,
      partial: result.hasMore || result.notices.length > 0,
    };
  }
  override async dashboard() {
    const user = obj.parse(await this.api('user'));
    const prs = await this.searchPullRequests('mine', 1, 'all');
    const tickets = await this.searchTickets({
      query: '',
      types: [],
      states: [],
      assignment: 'me',
      identity: '',
      tags: [],
      areaPath: '',
      iterationPath: '',
    });
    return {
      account: text(user.login),
      tickets: tickets.tickets,
      pullRequests: prs.pullRequests,
      truncated: prs.hasMore || prs.notices.length > 0 || tickets.hasMore,
    };
  }
  private issue(row: Record<string, any>): DevOpsTicket {
    return {
      id: Number(row.number),
      title: text(row.title),
      state: text(row.state),
      workItemType: 'Issue',
      assignedTo: row.assignees?.map((a: any) => text(a.login)).join(', '),
      tags: (row.labels ?? []).map((l: any) => text(l.name)),
      url: `https://github.com/${this.config.organization}/${this.config.repository}/issues/${Number(row.number)}`,
      description: text(row.body),
      acceptanceCriteria: '',
      changedDate: text(row.updated_at),
      createdDate: text(row.created_at),
      comments: [],
    };
  }
  override async ticketMetadata(): Promise<TicketMetadata> {
    return {
      types: [{ name: 'Issue', states: ['open', 'closed'] }],
      areas: [],
      iterations: [],
      fields: [],
      notices: [
        'GitHub : les tags correspondent aux labels ; les zones et itérations Azure ne sont pas disponibles.',
      ],
    };
  }
  override async searchTickets(filters: TicketFilters, beforeId?: number, signal?: AbortSignal) {
    if (filters.areaPath || filters.iterationPath)
      throw new Error(
        'Les zones et itérations sont propres à Azure DevOps. Efface ces filtres pour GitHub.',
      );
    const user =
      filters.assignment === 'me'
        ? obj.parse(await this.api('user', undefined, signal))
        : undefined;
    const numeric = /^#?([1-9]\d*)$/.exec(filters.query.trim());
    if (numeric) {
      const row = obj.parse(
        await this.api(`${this.repositoryRoute()}/issues/${numeric[1]}`, undefined, signal),
      );
      const ticket = this.issue(row);
      const matches =
        !row.pull_request &&
        (!filters.types.length || filters.types.includes('Issue')) &&
        (!filters.states.length || filters.states.includes(ticket.state)) &&
        filters.tags.every((tag) => ticket.tags?.includes(tag)) &&
        (filters.assignment === 'all' ||
          (filters.assignment === 'unassigned'
            ? !row.assignees?.length
            : row.assignees?.some(
                (a: any) =>
                  a.login === (filters.assignment === 'me' ? user!.login : filters.identity),
              )));
      return {
        tickets: matches ? [ticket] : [],
        hasMore: false,
        omitted: 0,
        nextBeforeId: undefined,
      };
    }
    if (filters.types.length && !filters.types.includes('Issue'))
      return { tickets: [], hasMore: false, omitted: 0, nextBeforeId: undefined };
    const query = [
      `repo:${this.config.organization}/${this.config.repository}`,
      'is:issue',
      ...filters.tags.map((t) => `label:${JSON.stringify(t)}`),
      ...(filters.states.length === 1 ? [`is:${filters.states[0]}`] : []),
      filters.assignment === 'me'
        ? `assignee:${user!.login}`
        : filters.assignment === 'unassigned'
          ? 'no:assignee'
          : filters.assignment === 'identity'
            ? `assignee:${JSON.stringify(filters.identity)}`
            : '',
      filters.query ? `${JSON.stringify(filters.query.replace(/^#/, ''))} in:title` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const page = beforeId ?? 1;
    if (page > 20)
      throw new Error('Recherche GitHub limitée à 1 000 résultats. Précise tes filtres.');
    const result = obj.parse(
      await this.api(
        `search/issues?${new URLSearchParams({ q: query, per_page: '50', page: String(page), sort: 'created', order: 'desc' })}`,
        undefined,
        signal,
      ),
    );
    if (result.incomplete_results)
      throw new Error(
        'GitHub a renvoyé une recherche partielle. Réessaie avec des filtres plus précis.',
      );
    return {
      tickets: rows(result.items).map((r) => this.issue(r)),
      hasMore: page * 50 < Math.min(Number(result.total_count), 1000),
      omitted: 0,
      nextBeforeId: page + 1,
    };
  }
  override async ticketDetail(id: number): Promise<DevOpsTicket> {
    const row = obj.parse(await this.api(`${this.repositoryRoute()}/issues/${id}`));
    if (row.pull_request) throw new Error('Ce numéro désigne une PR.');
    const comments = await this.comments(id).catch(() => ({
      comments: [],
      truncated: false,
      error: 'Commentaires GitHub indisponibles. Réessaie leur chargement.',
    }));
    return {
      ...this.issue(row),
      revision: Math.max(1, Math.floor(Date.parse(row.updated_at) / 1000)),
      snapshotId: randomUUID(),
      fetchedAt: new Date().toISOString(),
      detailsLoaded: true,
      comments: comments.comments,
      commentsLoaded: !comments.error,
      commentsError: comments.error,
      commentsTruncated: comments.truncated || Number(row.comments) > 100,
    };
  }
  override async comments(id: number) {
    const comments = rows(
      await this.api(`${this.repositoryRoute()}/issues/${id}/comments?per_page=100`),
    ).map((r) => ({
      id: Number(r.id),
      author: text(r.user?.login),
      text: text(r.body),
      createdDate: text(r.created_at),
      modifiedDate: text(r.updated_at),
    }));
    return { comments, truncated: comments.length === 100, error: undefined as string | undefined };
  }
  override async branchHead(branch: string, signal?: AbortSignal) {
    try {
      const row = obj.parse(
        await this.api(
          `${this.repositoryRoute()}/git/ref/heads/${encodeURIComponent(branch)}`,
          undefined,
          signal,
        ),
      );
      return z
        .string()
        .regex(/^[a-f0-9]{40}$/i)
        .parse(row.object?.sha);
    } catch (error) {
      if (error instanceof GitHubHttpError && error.status === 404) return undefined;
      throw error;
    }
  }
  override async findOpenPullRequests(branch: string, target: string) {
    return rows(
      await this.api(
        `${this.repositoryRoute()}/pulls?${new URLSearchParams({ head: `${this.config.organization}:${branch}`, base: target, state: 'open', per_page: '100' })}`,
      ),
    ).map((r) => this.pull(r));
  }
  override async searchReviewers(query: string) {
    return rows(await this.api(`${this.repositoryRoute()}/collaborators?per_page=100`))
      .filter((r) => text(r.login).toLowerCase().includes(query.toLowerCase()))
      .map((r) => ({ id: `github:${text(r.login)}`, name: text(r.login), required: false }));
  }
  override async createPullRequest(input: Parameters<AzureDevOps['createPullRequest']>[0]) {
    if (
      input.reviewers?.some(
        (r) => !/^github:[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(r.id) || r.required,
      )
    )
      throw new Error(
        'Choisis des relecteurs GitHub pour ce dépôt. Les règles obligatoires se règlent dans GitHub.',
      );
    const row = obj.parse(
      await this.api(`${this.repositoryRoute()}/pulls`, {
        head: input.branch,
        base: input.target,
        title: input.title,
        body: input.description + (input.ticketId ? `\n\nRefs #${input.ticketId}` : ''),
        draft: input.isDraft ?? true,
      }),
    );
    // Reviewers are a separate write; preserve the created PR if GitHub rejects that optional step.
    if (input.reviewers?.length) {
      try {
        await this.api(`${this.repositoryRoute()}/pulls/${row.number}/requested_reviewers`, {
          reviewers: input.reviewers.map((r) => r.id.replace(/^github:/, '')),
        });
      } catch {
        row.keraiWarning =
          'PR créée, mais relecteurs non ajoutés : complète la demande dans GitHub.';
      }
    }
    return { ...this.pull(row), ...(row.keraiWarning ? { notices: [row.keraiWarning] } : {}) };
  }
  override async inspectPullRequest(id: number): Promise<PrInspection> {
    const route = `${this.repositoryRoute()}/pulls/${id}`;
    const pr = obj.parse(await this.api(route));
    const head = z
      .string()
      .regex(/^[a-f0-9]{40}$/i)
      .parse(pr.head?.sha);
    const detail: PrInspection = {
      id,
      head,
      sourceBranch:
        pr.head?.repo?.id && pr.head.repo.id === pr.base?.repo?.id ? text(pr.head.ref) : undefined,
      description: text(pr.body),
      fetchedAt: new Date().toISOString(),
      checks: [],
      comments: [],
      warnings: [],
    };
    const parts = await Promise.allSettled([
      this.api(`${this.repositoryRoute()}/commits/${head}/check-runs?per_page=100`),
      this.api(`${this.repositoryRoute()}/issues/${id}/comments?per_page=100`),
      this.api(`${route}/comments?per_page=100`),
      this.api(`${this.repositoryRoute()}/commits/${head}/status?per_page=100`),
      this.api(`${route}/reviews?per_page=100`),
    ]);
    parts.forEach((result, index) => {
      if (result.status === 'rejected') {
        detail.warnings.push(
          [
            'Contrôles CI indisponibles.',
            'Discussion indisponible.',
            'Commentaires de code indisponibles.',
            'Statuts indisponibles.',
            'Synthèses des revues indisponibles.',
          ][index],
        );
        return;
      }
      const data = result.value;
      if (index === 0) {
        detail.checks.push(
          ...rows(data.check_runs).map((r) => ({
            name: text(r.name),
            status: text(r.conclusion) || text(r.status),
            head: text(r.head_sha),
            url: safeDevOpsLink(r.html_url),
          })),
        );
        if (data.total_count > 100) detail.warnings.push('Contrôles CI partiels (100).');
      } else if (index === 3)
        detail.checks.push(
          ...rows(data.statuses).map((r) => ({
            name: text(r.context),
            status: text(r.state),
            head,
            url: safeDevOpsLink(r.target_url),
          })),
        );
      else {
        const list = rows(data);
        detail.comments.push(
          ...list
            .filter((r) => text(r.body).trim())
            .map((r) => ({
              id: `${index}/${r.id}`,
              author: text(r.user?.login),
              text: text(r.body),
              path: text(r.path) || undefined,
            })),
        );
        if (list.length === 100) detail.warnings.push('Commentaires partiels (100 par catégorie).');
      }
    });
    if (pr.merge_commit_sha && pr.base?.sha) {
      try {
        detail.assessment = await (
          await import('./ForgeObservation')
        ).inspectGitHubCandidate(
          this.config,
          id,
          pr,
          parts[4].status === 'fulfilled' ? parts[4].value : null,
          (suffix) => this.api(this.repositoryRoute() + suffix),
          () =>
            this.api('graphql', {
              query: `query KerAIMergeEntry($owner:String!,$repo:String!,$pr:Int!){
            repository(owner:$owner,name:$repo){
              pullRequest(number:$pr){number headRefOid baseRefOid mergeQueueEntry{
                id state baseCommit{oid} headCommit{oid} pullRequest{number}
              }}
            }}`,
              variables: { owner: this.config.organization, repo: this.config.repository, pr: id },
            }),
        );
      } catch {
        detail.warnings.push(
          'Compatibilité inconnue · protections ou fusion de test inaccessibles.',
        );
      }
    }
    const refreshed = obj.parse(await this.api(route));
    if (
      refreshed.head?.sha !== head ||
      refreshed.state !== pr.state ||
      refreshed.base?.sha !== pr.base?.sha ||
      refreshed.merge_commit_sha !== pr.merge_commit_sha
    )
      throw new Error('La PR a changé pendant la lecture. Actualise.');
    return detail;
  }
  override async updateTicket(
    ticket: DevOpsTicket,
    changes: { title: string; description: string; acceptanceCriteria: string },
  ) {
    const row = obj.parse(await this.api(`${this.repositoryRoute()}/issues/${ticket.id}`));
    if (
      row.pull_request ||
      row.updated_at !== ticket.changedDate ||
      text(row.title) !== ticket.title ||
      text(row.body) !== ticket.description
    )
      throw new Error('Le ticket a changé sur GitHub. Recharge-le et relis ta proposition.');
    if (changes.acceptanceCriteria.trim())
      throw new Error('Sur GitHub, ajoute les critères dans la description.');
    await this.api(
      `${this.repositoryRoute()}/issues/${ticket.id}`,
      {
        title: changes.title,
        ...(changes.description !== devOpsPlainText(ticket.description)
          ? { body: changes.description }
          : {}),
      },
      undefined,
      'PATCH',
    );
  }
  override async replyPullRequest(id: number, head: string, content: string) {
    const row = obj.parse(await this.api(`${this.repositoryRoute()}/pulls/${id}`));
    if (row.state !== 'open' || row.head?.sha !== head)
      throw new Error('La PR a changé. Actualise avant de publier.');
    await this.api(`${this.repositoryRoute()}/issues/${id}/comments`, { body: content });
  }
}
