import { deliveryTarget } from '../shared/operationTarget';
import { GitHubDevOps, detectGitHubRemote } from './GitHubDevOps';
import { handleDevOpsOperation, type OperationsPreferences } from './DevOpsOperationsController';
import { operationsPreferencesSchema } from '../core/devopsOperationsSchemas';
import type { DevOpsOperationsMessage } from '../shared/devopsOperations';
import { PrAdministrationService } from './PrAdministrationService';
import { devOpsErrorMessage } from './DevOpsErrors';
import { deliveryGitError } from './DeliveryGitErrors';
import { prAdministrationRecordsSchema } from '../core/prAdministrationSchemas';
import type {
  PrAdministrationSettings,
  PrAdminSnapshot,
  PrDiffBlock,
  PrAdminModelProposal,
} from '../shared/prAdministration';
import { pullRequestDiff, pullRequestWritingDiff } from './DevOpsDelivery';
import {
  defaultPullRequestSettings,
  type DeliverySession,
  type PullRequestSettings,
  type PrGeneration,
} from '../shared/pullRequestPreparation';
import { pullRequestSettingsSchema } from '../core/pullRequestSchemas';
import { ticketFiltersSchema, ticketSourceSnapshotSchema } from '../core/devopsTicketSchemas';
import {
  defaultTicketFilters,
  ticketProjectKey,
  ticketLinkProjectKey,
  ticketContext,
  type TicketFilters,
  type TicketDevelopmentPlan,
  type TicketSourceSnapshot,
  type TicketTarget,
} from '../shared/devopsTickets';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { devOpsConfigSchema, devOpsMessageSchema } from '../core/devopsSchemas';
import type {
  DevOpsClientMessage,
  DevOpsState,
  DevOpsTicket,
  DeliveryChatEntry,
  DevOpsLink,
} from '../shared/devops';
import { parsePullRequestUrl } from '../shared/reviews';
import { AzureDevOps, detectAzureRemote, projectKey, type SecretStore } from './AzureDevOps';
import { DeliveryService } from './DeliveryService';
import { backlogPreferencesSchema } from '../core/devopsBacklogSchemas';
import type { BacklogPreferences, DevOpsBacklogMessage } from '../shared/devopsBacklog';
import { criterionSource, handleDevOpsBacklog } from './DevOpsBacklog';
const linkSchema = z
  .object({
    featureId: z.string().max(150),
    ticketProjectKey: z.string().max(500).optional(),
    targetProjectId: z.string().max(500).optional(),
    ticketId: z.number().int().positive().optional(),
    ticketUrl: z.string().url().optional(),
    projectKey: z.string().max(700),
    pullRequestIds: z.array(z.number().int().positive()).max(200),
    pullRequestUrls: z
      .record(
        z.string(),
        z
          .string()
          .url()
          .regex(/^https:\/\/(dev\.azure\.com|github\.com)\//),
      )
      .optional(),
  })
  .strict();
import { createHash } from 'node:crypto';
import type { DeliveryReceipt } from '../shared/supervisor';
import type { DeliveryPreview } from '../shared/devops';
const receiptSchema = z.object({
  id: z.string(),
  kind: z.enum(['commit', 'push', 'pr', 'update']),
  featureId: z.string().optional(),
  at: z.string(),
  head: z.string(),
  branch: z.string(),
  target: z.string().optional(),
  observed: z.string().optional(),
});
const storedSchema = z
  .object({
    version: z.literal(1),
    receipts: z.array(receiptSchema).optional(),
    prAdministration: prAdministrationRecordsSchema.optional(),
    operationsByRepository: z.record(z.string().max(700), operationsPreferencesSchema).optional(),
    backlogByProject: z.record(z.string().max(500), backlogPreferencesSchema).optional(),
    deliveryFeatureId: z.string().max(150).optional(),
    prSettingsByRepository: z.record(z.string().max(700), pullRequestSettingsSchema).optional(),
    ticketFiltersByProject: z.record(z.string().max(500), ticketFiltersSchema).optional(),
    config: devOpsConfigSchema.optional(),
    links: z.array(linkSchema).max(2000),
    history: z
      .array(
        z.object({
          id: z.string(),
          role: z.enum(['user', 'assistant']),
          text: z.string().max(10000),
          at: z.string(),
        }),
      )
      .max(200),
  })
  .strict();
export interface DevOpsControllerOptions {
  assertReadable?: () => void;
  root: string;
  storageDirectory: string;
  secrets: SecretStore;
  publish: (state: DevOpsState) => void;
  confirm: (title: string, detail: string) => Promise<boolean>;
  requestToken: () => Promise<string | undefined>;
  /** Must reject untrusted/read-only windows and running agents/workspace operations. */
  guard: () => void;
  /** Must reserve the shared StudioService workspace operation before awaiting work. */
  withMutation: <T>(label: string, work: () => Promise<T>) => Promise<T>;
  resolveDeliverySession?: (id: string) => Promise<DeliverySession>;
  withSessionMutation?: <T>(id: string, label: string, work: () => Promise<T>) => Promise<T>;
  generatePr?: (input: {
    featureId: string;
    settings: PullRequestSettings;
    diff: string;
    target: string;
    workspacePath: string;
    signal: AbortSignal;
    devops: DevOpsState;
  }) => Promise<Pick<PrGeneration, 'title' | 'description' | 'model' | 'usage'>>;
  getPrSessionContext?: (input: {
    featureId: string;
    devops: DevOpsState;
  }) => import('../shared/prSessionContext').PrSessionContextCatalog;
  generatePrAdministration?: (input: {
    sessionContext?: import('../shared/prSessionContext').PrSessionContextSnapshot;
    featureId: string;
    administration: PrAdministrationSettings;
    snapshot: PrAdminSnapshot;
    blocks: PrDiffBlock[];
    workspacePath: string;
    signal: AbortSignal;
    devops: DevOpsState;
  }) => Promise<{ proposal: PrAdminModelProposal; model?: string }>;
  getAgentInstructions: () => Promise<string>;
  createFeature: (
    ticket: DevOpsTicket,
    plan: TicketDevelopmentPlan,
    source: TicketSourceSnapshot,
    target: TicketTarget,
  ) => Promise<string>;
  ticketTargets?: () => Promise<TicketTarget[]>;
  ensureFeatureSaved?: (id: string) => Promise<void>;
  openFeature?: (id: string) => Promise<void>;
  features: () => Array<{ id: string; title: string; ticketSource?: TicketSourceSnapshot }>;
  proofSources?: (featureId: string) => import('../shared/proofs').ProofEntry[];
  delivery?: DeliveryService;
  delegation?: import('./DeliveryMandate').DeliveryMandate;
  http?: typeof fetch;
}
export class DevOpsController {
  private state: DevOpsState = {
    authenticated: false,
    busy: false,
    notices: [],
    tickets: [],
    pullRequests: [],
    links: [],
    history: [],
  };
  private ticketFiltersByProject: Record<string, TicketFilters> = {};
  private operationsByRepository: Record<string, OperationsPreferences> = {};
  private backlogByProject: Record<string, BacklogPreferences> = {};
  private prSettingsByRepository: Record<string, PullRequestSettings> = {};
  private generationAbort?: AbortController;
  private administration: PrAdministrationService;
  private ticketCursor?: number;
  private delivery: DeliveryService;
  private disposed = false;
  private operation?: Promise<void>;
  private guardTarget?: () => void;
  target(projectId: string) {
    return deliveryTarget(projectId, { ...this.state, workspacePath: this.options.root });
  }
  private initialization?: Promise<void>;
  private finishOperation?: () => void;
  constructor(private options: DevOpsControllerOptions) {
    this.delivery = options.delivery ?? new DeliveryService(options.root);
    this.administration = new PrAdministrationService({
      scope: () =>
        this.state.config && this.state.deliverySession
          ? {
              key: `${projectKey(this.state.config)}:${this.state.deliverySession.featureId}`,
              session: this.state.deliverySession,
            }
          : undefined,
      context: options.getPrSessionContext
        ? () =>
            options.getPrSessionContext!({
              featureId: this.state.deliverySession!.featureId,
              devops: this.getState(),
            })
        : undefined,
      api: (signal) => this.api().administration(signal),
      delivery: () => this.delivery,
      ensureCommit: (head) => this.ensureTargetCommit(head),
      generate: async ({ settings, ...input }) => {
        if (!this.options.generatePrAdministration)
          throw new Error('Agent d’administration de PR indisponible.');
        return this.options.generatePrAdministration({
          ...input,
          administration: settings,
          featureId: this.state.deliverySession!.featureId,
          workspacePath: this.delivery.root,
          devops: this.getState(),
        });
      },
      beginUpdate: (pr, action) =>
        this.beginEffect({
          kind: 'update',
          branch: pr.sourceBranch,
          head: pr.sourceHead,
          target: pr.targetBranch,
          fingerprint: pr.id + ':' + pr.iteration + ':' + action,
        }),
      save: () => this.save(),
      publish: () => this.publish(),
      mutate: (label, work) => this.withDeliveryMutation(label, work),
      assertTarget: () => this.guardTarget?.(),
      confirm: (title, detail) => this.options.confirm(title, detail),
    });
  }
  private receipts: DeliveryReceipt[] = [];
  deliveryReceipts() {
    return this.receipts.map((r) => ({ ...r }));
  }
  reviewLinks() {
    if (!this.state.config || !this.state.authenticated) return [];
    const repository = projectKey(this.state.config);
    return this.state.links
      .filter((l) => l.projectKey === repository)
      .flatMap((l) => l.pullRequestIds.map((pr) => ({ featureId: l.featureId, repository, pr })));
  }
  async reviewForMission({
    featureId,
    repository,
    pr,
  }: {
    featureId: string;
    repository: string;
    pr: number;
  }) {
    const assert = () => {
      this.options.assertReadable?.();
      if (
        !this.reviewLinks().some(
          (l) => l.featureId === featureId && l.repository === repository && l.pr === pr,
        )
      )
        throw Error('Association de PR périmée.');
    };
    assert();
    const detail = await this.api().inspectPullRequest(pr);
    assert();
    if (detail.id !== pr) throw Error('Réponse de la forge incohérente.');
    return detail;
  }
  private receiptKey(
    p: Pick<DeliveryPreview, 'head' | 'branch' | 'target' | 'remote'> & {
      kind: DeliveryReceipt['kind'];
      fingerprint?: string;
    },
  ) {
    return createHash('sha256')
      .update(
        JSON.stringify([
          this.delivery.root,
          this.state.config && projectKey(this.state.config),
          p.branch,
          p.kind,
          p.target,
          p.head,
          p.remote,
          p.kind === 'commit' || p.kind === 'update' ? p.fingerprint : null,
        ]),
      )
      .digest('hex');
  }
  private async beginEffect(
    p: Pick<
      DeliveryPreview,
      'head' | 'branch' | 'target' | 'featureId' | 'fingerprint' | 'remote'
    > & { kind: DeliveryReceipt['kind'] },
  ) {
    const featureId = this.state.deliverySession?.featureId ?? p.featureId;
    const id = this.receiptKey(p);
    const prior = this.receipts.find((r) => r.id === id);
    if (prior && !prior.observed && p.kind === 'commit') {
      const current = await this.delivery.inspect(this.state.config?.remote ?? 'origin');
      if (current.head === p.head && current.fingerprint === p.fingerprint)
        this.receipts = this.receipts.filter((r) => r !== prior);
    }
    if (prior && this.receipts.includes(prior) && p.kind !== 'update') {
      if (!prior.observed && p.kind === 'push' && p.remote) {
        const ref = 'refs/heads/' + p.branch;
        const push = await this.delivery.run(['remote', 'get-url', '--push', '--all', p.remote]);
        const fetch = await this.delivery.run(['remote', 'get-url', p.remote]);
        if (
          !push.code &&
          !fetch.code &&
          push.stdout.trim() === fetch.stdout.trim() &&
          !push.stdout.trim().includes('\n')
        ) {
          const res = await this.delivery.run(['ls-remote', '--heads', '--', p.remote, ref]);
          if (!res.code && res.stdout.trim() === p.head + '\t' + ref) {
            prior.observed = p.head;
            await this.save();
          }
        }
      }
      throw Error(
        prior.observed
          ? 'Opération déjà constatée. Actualise la livraison.'
          : 'Résultat de la tentative précédente incertain. Vérifie les références avant toute reprise.',
      );
    }
    const receipt: DeliveryReceipt = {
      id,
      kind: p.kind,
      featureId,
      branch: p.branch,
      head: p.head,
      target: p.target,
      at: new Date().toISOString(),
    };
    this.receipts.push(receipt);
    await this.save();
    this.guardTarget?.();
    return async (observed: string) => {
      receipt.observed = observed;
      await this.save();
    };
  }
  getState(): DevOpsState {
    this.syncTicketLinks();
    this.state.prAdministration = this.administration.getState();
    return structuredClone({ ...this.state, workspacePath: this.options.root });
  }
  private publish() {
    if (!this.disposed) this.options.publish(this.getState());
  }
  async dispose() {
    this.disposed = true;
    this.generationAbort?.abort();
    this.administration.cancel();
    await Promise.all([this.operation, this.initialization]);
  }
  private file() {
    return path.join(this.options.storageDirectory, 'devops.json');
  }
  private async save() {
    await mkdir(this.options.storageDirectory, { recursive: true, mode: 0o700 });
    try {
      if ((await lstat(this.file())).isSymbolicLink())
        throw new Error('Stockage Azure DevOps symbolique refusé.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const temporary = this.file() + '.' + randomUUID() + '.tmp';
    await writeFile(
      temporary,
      JSON.stringify({
        version: 1,
        receipts: this.receipts,
        prAdministration: this.administration.records,
        operationsByRepository: this.operationsByRepository,
        backlogByProject: this.backlogByProject,
        deliveryFeatureId: this.state.deliverySession?.featureId,
        ticketFiltersByProject: this.ticketFiltersByProject,
        prSettingsByRepository: this.prSettingsByRepository,
        config: this.state.config,
        links: this.state.links,
        history: this.state.history,
      }),
      { mode: 0o600, flag: 'wx', flush: true },
    );
    await rename(temporary, this.file());
  }
  private chat(role: DeliveryChatEntry['role'], text: string) {
    this.state.history.push({
      id: randomUUID(),
      role,
      text: text.slice(0, 10000),
      at: new Date().toISOString(),
    });
    this.state.history = this.state.history.slice(-200);
  }
  private api() {
    if (!this.state.config) throw new Error('Configure le fournisseur et le dépôt dans ce menu.');
    return this.state.config.provider === 'github'
      ? new GitHubDevOps(
          this.state.config,
          this.options.secrets,
          this.options.root,
          this.options.http,
        )
      : new AzureDevOps(this.state.config, this.options.secrets, this.options.http);
  }
  notificationReader(signal: AbortSignal) {
    if (
      this.disposed ||
      !this.state.authenticated ||
      !this.state.config ||
      this.state.config.provider === 'github'
    )
      return;
    this.options.assertReadable?.();
    return new AzureDevOps(
      this.state.config,
      this.options.secrets,
      this.options.http,
    ).notificationReader(signal);
  }
  githubReviewReader(url: string, signal: AbortSignal) {
    this.options.assertReadable?.();
    const target = parsePullRequestUrl(url);
    if (this.disposed) throw new Error('Connexion fermée.');
    if (
      this.state.config?.provider !== 'github' ||
      target.provider !== 'github' ||
      target.owner.toLowerCase() !== this.state.config.organization.toLowerCase() ||
      target.repository.toLowerCase() !== this.state.config.repository.toLowerCase()
    )
      return undefined;
    return (this.api() as GitHubDevOps).githubReader(signal);
  }
  reviewReader(url: string, signal: AbortSignal) {
    this.options.assertReadable?.();
    if (this.disposed) throw new Error('La connexion Azure DevOps est fermée.');
    if (this.state.config?.provider === 'github')
      throw new Error('Cette relecture Azure DevOps nécessite une connexion Azure DevOps.');
    return this.api().reviewReader(url, signal);
  }
  inspector(signal?: AbortSignal) {
    if (this.disposed) throw new Error('La connexion Azure DevOps est fermée.');
    if (this.state.config?.provider === 'github')
      throw new Error(
        'Le kit Azure Build/Test nécessite un projet Azure DevOps. Pour GitHub, consulte les contrôles depuis Pull requests.',
      );
    return this.api().inspector(signal);
  }
  async dashboardRead(module: import('../shared/dashboard').DashboardModule, signal?: AbortSignal) {
    this.options.assertReadable?.();
    if (this.disposed) throw new Error('Connexion fermée.');
    if (!this.state.config) throw new Error('Configure le fournisseur DevOps dans ce projet.');
    if (!this.state.authenticated) throw new Error('Connecte ton compte DevOps dans ce projet.');
    const api = this.api();
    if (module.kind === 'tickets') {
      const result = await api.searchTickets(
        ticketFiltersSchema.parse(module.filters.tickets),
        undefined,
        signal,
      );
      return { tickets: result.tickets, prs: [], partial: result.hasMore || result.omitted > 0 };
    }
    const result = await api.dashboardPullRequests(module.filters.status, signal),
      f = module.filters;
    const contains = (value: string | undefined, query: string) =>
      (value ?? '').toLocaleLowerCase().includes(query.toLocaleLowerCase());
    return {
      tickets: [],
      partial: result.partial,
      prs: result.pullRequests.filter(
        (pr) =>
          contains(`${pr.id} ${pr.title}`, f.query) &&
          contains(pr.createdBy, f.author) &&
          (!f.reviewer || pr.reviewers?.some((r) => contains(r.displayName, f.reviewer))) &&
          (f.draft === 'all' || Boolean(pr.isDraft) === (f.draft === 'yes')),
      ),
    };
  }
  initialize(inspect = true): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('Le menu de livraison est fermé.'));
    if (this.initialization) return this.initialization;
    if (this.operation)
      return Promise.reject(new Error('Une opération de livraison est en cours.'));
    this.initialization = this.initializeState(inspect).finally(() => {
      this.initialization = undefined;
    });
    return this.initialization;
  }
  private async initializeState(inspect: boolean) {
    try {
      let prunedLinks = false;
      let deliveryFeatureId: string | undefined;
      try {
        const stored = storedSchema.parse(JSON.parse(await readFile(this.file(), 'utf8')));
        this.receipts = stored.receipts ?? [];
        this.administration.records = stored.prAdministration ?? {};
        deliveryFeatureId = stored.deliveryFeatureId;
        this.state.config = stored.config;
        this.operationsByRepository = stored.operationsByRepository ?? {};
        this.backlogByProject = stored.backlogByProject ?? {};
        this.restoreOperations();
        this.prSettingsByRepository = stored.prSettingsByRepository ?? {};
        this.ticketFiltersByProject = stored.ticketFiltersByProject ?? {};
        this.restoreTicketFilters();
        this.state.links = stored.links.filter(
          (link) =>
            link.targetProjectId ||
            this.options.features().some((feature) => feature.id === link.featureId),
        );
        prunedLinks = this.state.links.length !== stored.links.length;
        this.state.history = stored.history;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
          this.state.notices.push(
            'Configuration sauvegardée illisible : configure à nouveau le fournisseur DevOps.',
          );
      }
      this.options.guard();
      if (prunedLinks) await this.save();
      if (inspect) this.state.snapshot = await this.delivery.inspect();
      const remoteUrl = this.state.snapshot?.remoteUrl ?? (await this.delivery.remoteUrl());
      if (!this.state.config && remoteUrl) {
        const detected = detectAzureRemote(remoteUrl) ?? detectGitHubRemote(remoteUrl);
        if (detected) {
          this.state.config = { ...detected, remote: 'origin' };
          await this.save();
        }
      }
      this.restorePrSettings();
      if (this.state.config) this.state.authenticated = await this.api().hasCredential();
      if (deliveryFeatureId) {
        try {
          await this.selectSession(deliveryFeatureId);
        } catch {
          this.state.notices.push(
            'L’ancienne session de livraison n’est plus accessible. Rouvre la préparation depuis une session.',
          );
        }
      }
    } catch (error) {
      this.state.error = (error as Error).message;
    }
    this.publish();
  }
  private restorePrSettings() {
    this.state.prSettings = structuredClone(
      this.state.config
        ? (this.prSettingsByRepository[projectKey(this.state.config)] ?? defaultPullRequestSettings)
        : defaultPullRequestSettings,
    );
  }
  private async selectSession(id?: string) {
    const session = id ? await this.options.resolveDeliverySession?.(id) : undefined;
    if (id && !session) throw new Error('Cette session ne peut pas être livrée depuis ce projet.');
    const delivery = session
      ? new DeliveryService(session.path)
      : (this.options.delivery ?? new DeliveryService(this.options.root));
    const snapshot = await delivery.inspect(this.state.config?.remote ?? 'origin');
    if (session && snapshot.branch !== session.branch)
      throw new Error(
        'La branche de la session a changé. Vérifie son espace de travail dans ton outil Git.',
      );
    this.delivery = delivery;
    this.state.deliverySession = session;
    this.state.snapshot = snapshot;
    this.state.preview = undefined;
    this.state.prGeneration = undefined;
    this.state.existingPr = undefined;
    this.state.deliveryResults = undefined;
    this.administration.reset();
  }
  private async assertSession() {
    const selected = this.state.deliverySession;
    if (!selected) return;
    const current = await this.options.resolveDeliverySession?.(selected.featureId);
    if (!current || current.path !== selected.path || current.branch !== selected.branch)
      throw new Error('L’espace de la session a changé. Rouvre la préparation depuis la session.');
    const snapshot = await this.delivery.inspect(this.state.config?.remote ?? 'origin');
    if (snapshot.branch !== selected.branch)
      throw new Error(
        'La branche courante ne correspond plus à la session. Vérifie ton outil Git.',
      );
  }
  private withDeliveryMutation<T>(label: string, work: () => Promise<T>): Promise<T> {
    const id = this.state.deliverySession?.featureId;
    if (id) {
      if (!this.options.withSessionMutation)
        throw new Error('La réservation de cet espace est indisponible.');
      return this.options.withSessionMutation(id, label, work);
    }
    return this.options.withMutation(label, work);
  }
  private async ensureTargetCommit(head: string) {
    if (!/^[a-f0-9]{40}$/i.test(head)) throw new Error('Commit cible invalide.');
    if ((await this.delivery.run(['cat-file', '-e', `${head}^{commit}`])).code === 0) return;
    const config = this.state.config!;
    const url =
      config.provider === 'github'
        ? `https://github.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.repository)}.git`
        : `https://dev.azure.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.project)}/_git/${encodeURIComponent(config.repository)}`;
    const fetched = await this.delivery.run([
      'fetch',
      '--no-tags',
      '--no-recurse-submodules',
      '--no-write-fetch-head',
      '--refmap=',
      '--',
      url,
      head,
    ]);
    if (fetched.code !== 0) throw deliveryGitError(['fetch'], fetched);
  }
  private async findExistingPr(branch: string, target: string, signal?: AbortSignal) {
    const prs = await this.api().findOpenPullRequests(branch, target, signal);
    const pr = prs.find(
      (p) =>
        p.status === 'active' &&
        p.sourceBranch === `refs/heads/${branch}` &&
        p.targetBranch === `refs/heads/${target}`,
    );
    this.state.existingPr = pr;
    if (pr) {
      if (pr.sourceCommit && this.state.config) {
        const id = this.receiptKey({ kind: 'pr', branch, head: pr.sourceCommit, target });
        const prior = this.receipts.find((r) => r.id === id && !r.observed);
        if (prior) {
          prior.observed = '#' + pr.id;
          await this.save();
        }
      }
      if (this.state.deliveryProgress?.kind === 'pr') {
        this.state.deliveryResults ??= {};
        this.state.deliveryResults.pr = {
          status: 'success',
          message: `La PR #${pr.id} existe déjà pour ces branches. Ouvre-la pour poursuivre la revue.`,
        };
      }
      this.state.pullRequests = [
        pr,
        ...this.state.pullRequests.filter((item) => item.id !== pr.id),
      ];
      this.state.preview = undefined;
      if (this.state.deliverySession)
        this.associatePullRequest(pr.id, this.state.deliverySession.featureId);
    }
    return pr;
  }
  private ticket(id: number) {
    const ticket =
      this.state.ticketDetail?.id === id
        ? this.state.ticketDetail
        : (this.state.ticketSearch?.tickets.find((t) => t.id === id) ??
          this.state.tickets.find((t) => t.id === id));
    if (!ticket) throw new Error('Actualise les tickets avant cette action.');
    return ticket;
  }
  private restoreTicketFilters() {
    this.state.ticketFilters = structuredClone(
      this.state.config
        ? (this.ticketFiltersByProject[ticketProjectKey(this.state.config)] ?? defaultTicketFilters)
        : defaultTicketFilters,
    );
  }
  private assertTicketScope(key?: string) {
    if (!this.state.config || (key && key !== ticketProjectKey(this.state.config)))
      throw new Error('Le projet DevOps a changé. Rouvre le ticket dans le projet voulu.');
  }
  private syncTicketLinks() {
    // The session is the durable source of truth, including after a link-save/response failure.
    // Cross-project entries can load after this controller; never prune them during initialization.
    for (const feature of this.options.features()) {
      const source = feature.ticketSource;
      if (
        !source ||
        this.state.links.some(
          (link) =>
            link.featureId === feature.id &&
            link.ticketId === source.ticketId &&
            ticketLinkProjectKey(link) === source.projectKey,
        )
      )
        continue;
      this.state.links.push({
        featureId: feature.id,
        ticketId: source.ticketId,
        ticketUrl: source.url,
        projectKey: source.repositoryKey,
        ticketProjectKey: source.projectKey,
        targetProjectId: source.targetProjectId,
        pullRequestIds: [],
      });
    }
  }
  private existingTicketFeature(ticketId: number) {
    this.syncTicketLinks();
    const key = ticketProjectKey(this.state.config!);
    const matches = this.state.links.filter(
      (link) =>
        link.ticketId === ticketId &&
        ticketLinkProjectKey(link) === key &&
        this.options.features().some((feature) => feature.id === link.featureId),
    );
    if (matches.length > 1)
      throw Error(
        'Plusieurs sessions sont liées à ce ticket. Choisis la session et la branche dans Supervision.',
      );
    const link = matches[0];
    if (link && (link.projectKey !== projectKey(this.state.config!) || !link.targetProjectId))
      throw Error('Lien de ticket incomplet ou autre dépôt. Choisis la cible dans Supervision.');
    return link;
  }
  private async searchTickets(filters: TicketFilters, more = false) {
    this.assertTicketScope();
    if (
      more &&
      (!this.state.ticketSearch?.hasMore ||
        this.state.ticketSearch.limitReached ||
        JSON.stringify(filters) !== JSON.stringify(this.state.ticketSearch.filters))
    )
      throw new Error('Cette page de résultats a changé. Relance la recherche.');
    const previous = more ? this.state.ticketSearch! : undefined;
    if (!more) {
      this.state.ticketFilters = structuredClone(filters);
      this.ticketFiltersByProject[ticketProjectKey(this.state.config!)] = structuredClone(filters);
      this.state.ticketSearch = {
        filters: structuredClone(filters),
        tickets: [],
        hasMore: false,
        limitReached: false,
        omitted: 0,
      };
      this.ticketCursor = undefined;
      await this.save();
    }
    try {
      if (!this.state.ticketMetadata) this.state.ticketMetadata = await this.api().ticketMetadata();
      const page = await this.api().searchTickets(filters, more ? this.ticketCursor : undefined);
      const tickets = [...(previous?.tickets ?? []), ...page.tickets];
      const unique = [...new Map(tickets.map((ticket) => [ticket.id, ticket])).values()];
      this.ticketCursor = page.nextBeforeId;
      this.state.ticketSearch = {
        filters: structuredClone(filters),
        tickets: unique,
        searchedAt: new Date().toISOString(),
        hasMore: page.hasMore,
        limitReached: unique.length >= 1000,
        omitted: (previous?.omitted ?? 0) + page.omitted,
      };
    } catch (error) {
      this.state.ticketSearch!.error = (error as Error).message;
      throw error;
    }
  }
  async supervisorTicket(id: number, repository: string) {
    const valid = () =>
      !!this.state.config &&
      this.state.authenticated &&
      projectKey(this.state.config) === repository;
    if (!valid()) throw Error('Connexion ou dépôt source modifié.');
    const ticket = await this.api().ticketDetail(id, this.state.ticketMetadata);
    if (!valid() || ticket.id !== id || !ticket.revision || !ticket.snapshotId || !ticket.fetchedAt)
      throw Error('Copie du ticket incomplète ou périmée.');
    return { ticket, config: structuredClone(this.state.config!) };
  }
  private async loadTicket(id: number) {
    this.ticket(id);
    this.state.ticketDetailError = undefined;
    try {
      const ticket = await this.api().ticketDetail(id, this.state.ticketMetadata);
      this.state.ticketDetail = ticket;
      const old = this.state.tickets.findIndex((item) => item.id === id);
      if (old >= 0) this.state.tickets[old] = ticket;
      return ticket;
    } catch (error) {
      if (this.state.ticketDetail?.id === id) this.state.ticketDetail = undefined;
      this.state.ticketDetailError = { ticketId: id, message: (error as Error).message };
      throw error;
    }
  }
  async removeDeletedFeature(featureId: string): Promise<void> {
    for (const key of Object.keys(this.administration.records))
      if (key.endsWith(':' + featureId)) delete this.administration.records[key];
    if (this.state.deliverySession?.featureId === featureId) {
      this.state.deliverySession = undefined;
      this.state.snapshot = undefined;
      this.delivery = this.options.delivery ?? new DeliveryService(this.options.root);
      this.administration.reset();
    }
    this.state.links = this.state.links.filter((link) => link.featureId !== featureId);
    if (this.state.preview?.featureId === featureId) this.state.preview = undefined;
    await this.save();
    this.options.publish(this.getState());
  }
  private featureLink(featureId: string, ticketId?: number): DevOpsLink {
    if (!this.options.features().some((f) => f.id === featureId))
      throw new Error('Feature inconnue.');
    if (!this.state.config)
      throw new Error('Configure le fournisseur DevOps avant de lier une feature.');
    const ticket = ticketId === undefined ? undefined : this.ticket(ticketId);
    const key = projectKey(this.state.config);
    let link = this.state.links.find(
      (l) => l.featureId === featureId && l.ticketId === ticketId && l.projectKey === key,
    );
    if (!link) {
      link = { featureId, ticketId, ticketUrl: ticket?.url, projectKey: key, pullRequestIds: [] };
      this.state.links.push(link);
    }
    return link;
  }
  private async link(featureId: string, ticketId: number) {
    const link = this.featureLink(featureId, ticketId);
    await this.save();
    return link;
  }
  private pullRequest(id: number) {
    const pr = this.state.pullRequests.find((p) => p.id === id);
    if (!pr) throw new Error('Actualise les PR avant cette action.');
    return pr;
  }
  private pullRequestLink(id: number, featureId: string, ticketId?: number) {
    if (!this.state.config)
      throw new Error('Configure le fournisseur DevOps avant de modifier un lien.');
    const key = projectKey(this.state.config);
    const link = this.state.links.find(
      (l) =>
        l.projectKey === key &&
        l.featureId === featureId &&
        l.ticketId === ticketId &&
        l.pullRequestIds.includes(id),
    );
    if (!link) throw new Error('Ce lien PR a changé. Actualise le tableau.');
    return link;
  }
  private removePullRequestLink(link: DevOpsLink, id: number) {
    link.pullRequestIds = link.pullRequestIds.filter((prId) => prId !== id);
    if (link.pullRequestUrls) delete link.pullRequestUrls[String(id)];
    // Keep an independent ticket association, and all other PR associations.
    if (link.ticketId === undefined && !link.pullRequestIds.length)
      this.state.links = this.state.links.filter((l) => l !== link);
  }
  private associatePullRequest(
    id: number,
    featureId: string,
    ticketId?: number,
    replaces?: { featureId: string; ticketId?: number },
  ) {
    const pr = this.pullRequest(id);
    const previous = replaces
      ? this.pullRequestLink(id, replaces.featureId, replaces.ticketId)
      : undefined;
    const link = this.featureLink(featureId, ticketId);
    if (!link.pullRequestIds.includes(id)) link.pullRequestIds.push(id);
    link.pullRequestUrls = { ...link.pullRequestUrls, [id]: pr.url };
    if (previous && previous !== link) this.removePullRequestLink(previous, id);
  }
  private async refresh() {
    const data = await this.api().dashboard();
    this.state.account = data.account;
    this.state.authenticated = true;
    this.state.tickets = data.tickets;
    this.state.pullRequests = data.pullRequests;
    this.state.truncated = data.truncated;
    this.state.refreshedAt = new Date().toISOString();
  }
  private clearDashboard() {
    this.state.backlog = undefined;
    this.restoreOperations();
    this.state.prInbox = undefined;
    this.state.prInspection = undefined;
    this.state.tickets = [];
    this.state.pullRequests = [];
    this.state.account = undefined;
    this.state.refreshedAt = undefined;
    this.state.truncated = undefined;
    this.state.ticketSearch = undefined;
    this.state.ticketMetadata = undefined;
    this.state.ticketDetail = undefined;
    this.state.ticketDetailError = undefined;
    this.state.ticketPreparation = undefined;
    this.state.ticketCreateResult = undefined;
    this.ticketCursor = undefined;
    this.restoreTicketFilters();
  }
  private operationsPreferences() {
    if (!this.state.config) throw new Error('Configure un dépôt Azure DevOps.');
    return (this.operationsByRepository[projectKey(this.state.config)] ??= {
      probes: [],
      receipts: {},
    });
  }
  private restoreOperations() {
    this.state.operations = {
      probes: this.state.config ? structuredClone(this.operationsPreferences().probes) : [],
    };
  }
  async handle(input: DevOpsClientMessage, assertTarget?: () => void): Promise<void> {
    assertTarget?.();
    if (this.disposed) throw new Error('Le menu de livraison est fermé.');
    const parsed = devOpsMessageSchema.safeParse(input);
    if (!parsed.success) {
      this.state.error = devOpsErrorMessage(parsed.error);
      this.state.errorAction = input.type;
      this.publish();
      throw new Error(this.state.error);
    }
    const message = parsed.data;
    if (message.type === 'deliveryPrAdminCancel') {
      this.administration.cancel();
      return;
    }
    if (message.type === 'deliveryCancelGeneration') {
      this.generationAbort?.abort();
      return;
    }
    try {
      if (this.state.busy || this.initialization)
        throw new Error('Attends la fin de l’opération de livraison en cours.');
      if (
        message.type.startsWith('devopsOperations') ||
        ['devopsBacklogLoad', 'devopsBacklogCriteria'].includes(message.type)
      ) {
        if (this.options.assertReadable) this.options.assertReadable();
        else this.options.guard();
      } else this.options.guard();
    } catch (error) {
      this.state.error = devOpsErrorMessage(error);
      this.state.errorAction = message.type;
      if (message.type === 'devopsCreateFeature')
        this.state.ticketCreateResult = {
          requestId: message.plan.requestId,
          error: this.state.error,
        };
      this.publish();
      if (message.type !== 'devopsCreateFeature') throw error;
      return;
    }
    this.guardTarget = assertTarget;
    this.operation = new Promise<void>((resolve) => {
      this.finishOperation = resolve;
    });
    this.state.busy = true;
    this.state.error = undefined;
    this.state.errorAction = undefined;
    const deliveryKind =
      message.type === 'deliveryCommit'
        ? 'commit'
        : message.type === 'deliveryExecute'
          ? message.kind
          : undefined;
    if (deliveryKind) {
      this.state.deliveryResults ??= {};
      delete this.state.deliveryResults[deliveryKind];
      this.state.deliveryProgress = {
        kind: deliveryKind,
        message: 'Vérification de l’aperçu et de l’espace de travail…',
      };
    }
    this.publish();
    let openFeatureId: string | undefined;
    try {
      if (message.type.startsWith('devopsBacklog')) {
        if (
          !this.state.authenticated ||
          !this.state.config ||
          this.state.config.provider === 'github'
        )
          throw new Error('Connecte un projet Azure DevOps pour ouvrir le backlog.');
        const key = ticketProjectKey(this.state.config);
        const preferences = (this.backlogByProject[key] ??= { plans: [], reviews: {} });
        this.state.backlog ??= {
          items: [],
          types: [],
          notices: [],
          plans: structuredClone(preferences.plans),
        };
        await handleDevOpsBacklog(message as DevOpsBacklogMessage, {
          api: await (this.api() as AzureDevOps).backlog(),
          state: this.state.backlog,
          preferences,
          guard: this.options.guard,
          confirm: async (title, detail) => {
            const accepted = await this.options.confirm(title, detail);
            if (accepted) assertTarget?.();
            return accepted;
          },
          save: () => this.save(),
          publish: () => this.publish(),
          sources: (ticketId) =>
            this.options
              .features()
              .filter((feature) =>
                this.state.links.some(
                  (link) =>
                    link.featureId === feature.id &&
                    link.ticketId === ticketId &&
                    (link.ticketProjectKey ?? ticketProjectKey(this.state.config!)) === key &&
                    (link.ticketProjectKey || link.projectKey === projectKey(this.state.config!)),
                ),
              )
              .flatMap((feature) => {
                try {
                  return (this.options.proofSources?.(feature.id) ?? [])
                    .filter((p) => ['test', 'image', 'approval'].includes(p.kind))
                    .map((p) => criterionSource(feature.id, feature.title, p));
                } catch {
                  return [];
                }
              })
              .slice(0, 500),
        });
      }
      if (message.type.startsWith('devopsOperations')) {
        if (this.state.config?.provider === 'github')
          throw new Error(
            'Ce suivi utilise Azure Pipelines et Azure Repos. Sélectionne un projet Azure DevOps.',
          );
        if (!this.state.authenticated)
          throw new Error('Connecte Azure DevOps avant de charger le suivi.');
        if (!this.state.operations) this.restoreOperations();
        await handleDevOpsOperation(
          message as DevOpsOperationsMessage,
          this.state.operations!,
          this.api() as AzureDevOps,
          this.operationsPreferences(),
          this.options.http,
        );
      }
      if (
        message.type.startsWith('delivery') &&
        !['deliverySelectSession', 'deliveryInspect'].includes(message.type)
      )
        await this.assertSession();
      assertTarget?.();
      switch (message.type) {
        case 'deliveryPrAdminLoadContext':
        case 'deliveryPrAdminSettings':
        case 'deliveryPrAdminPreview':
        case 'deliveryPrAdminApply':
          if (this.state.config?.provider === 'github')
            throw new Error(
              'Les annotations de code depuis la livraison utilisent Azure DevOps. Pour GitHub, ouvre la PR pour préparer une relecture et publier une réponse.',
            );
          await this.administration.handle(message);
          break;
        case 'deliverySelectSession':
          await this.selectSession(message.featureId);
          break;
        case 'deliverySavePrSettings':
          if (!this.state.config)
            throw new Error('Configure le fournisseur DevOps avant les réglages de PR.');
          await this.delivery.validateBranch(message.settings.target);
          this.prSettingsByRepository[projectKey(this.state.config)] = structuredClone(
            message.settings,
          );
          this.restorePrSettings();
          break;
        case 'deliverySearchReviewers':
          this.state.reviewerResults = undefined;
          this.state.reviewerResults = await this.api().searchReviewers(message.query);
          break;
        case 'deliveryGeneratePr': {
          if (
            !this.options.generatePr ||
            !this.state.deliverySession ||
            this.state.deliverySession.featureId !== message.featureId
          )
            throw new Error('Ouvre la préparation de PR depuis la session à livrer.');
          this.state.prGeneration = undefined;
          this.state.prGenerating = true;
          this.state.prProgress =
            'Vérification de la branche de session et recherche d’une PR existante…';
          this.publish();
          this.generationAbort = new AbortController();
          const signal = this.generationAbort.signal;
          try {
            await this.withDeliveryMutation('Rédaction de la PR', async () => {
              await this.delivery.validateBranch(message.target);
              const snapshot = await this.delivery.inspect(this.state.config?.remote ?? 'origin');
              this.state.snapshot = snapshot;
              if (snapshot.files.length)
                throw new Error(
                  'Des fichiers ne sont pas commités. Termine le commit dans cet écran ou dans ton outil Git avant la rédaction.',
                );
              if (snapshot.branch === message.target)
                throw new Error('Choisis une branche cible différente de la branche de session.');
              if (signal.aborted) throw new Error('Rédaction arrêtée. Ton brouillon est conservé.');
              if (await this.findExistingPr(snapshot.branch, message.target, signal)) return;
              const targetHead = await this.api().branchHead(message.target, signal);
              if (!targetHead) throw new Error('Branche cible absente du dépôt distant.');
              this.state.prProgress =
                'Récupération de la branche cible et comparaison des changements…';
              this.publish();
              await this.ensureTargetCommit(targetHead);
              const diff = await pullRequestWritingDiff(this.delivery, targetHead, snapshot.head);
              if (signal.aborted) throw new Error('Rédaction arrêtée.');
              this.state.prProgress = 'L’agent rédige le titre et la description…';
              this.publish();
              const generated = await this.options.generatePr!({
                featureId: message.featureId,
                settings: structuredClone(this.state.prSettings ?? defaultPullRequestSettings),
                target: message.target,
                diff,
                workspacePath: this.delivery.root,
                signal,
                devops: this.getState(),
              });
              if (signal.aborted) throw new Error('Rédaction arrêtée. Ton brouillon est conservé.');
              this.state.prProgress =
                'Vérification de la proposition et des branches avant affichage…';
              this.publish();
              const latest = await this.delivery.inspect(this.state.config?.remote ?? 'origin');
              if (
                latest.fingerprint !== snapshot.fingerprint ||
                (await this.api().branchHead(message.target, signal)) !== targetHead
              )
                throw new Error(
                  'Le code a changé pendant la rédaction. Relance-la pour comparer la bonne version.',
                );
              this.state.prGeneration = {
                id: randomUUID(),
                featureId: message.featureId,
                ...generated,
                head: snapshot.head,
                target: message.target,
                targetHead,
                agentId: this.state.prSettings!.agentId,
              };
            });
          } finally {
            this.generationAbort = undefined;
            this.state.prGenerating = false;
            this.state.prProgress = undefined;
          }
          break;
        }
        case 'devopsConfigure':
          this.state.config =
            message.config.provider === 'github'
              ? { ...message.config, project: message.config.repository }
              : message.config;
          this.restorePrSettings();
          this.administration.reset();
          this.state.prGeneration = undefined;
          this.state.existingPr = undefined;
          this.state.deliveryResults = undefined;
          this.state.preview = undefined;
          this.clearDashboard();
          this.state.authenticated = await this.api().hasCredential();
          await this.save();
          this.chat(
            'assistant',
            'Configuration enregistrée. Connecte ton compte puis actualise les tickets et les PR.',
          );
          break;
        case 'devopsAuthenticate': {
          if (
            this.state.config?.provider === 'github' &&
            message.method !== 'token' &&
            (await (this.api() as GitHubDevOps).connectCli())
          ) {
            this.state.authenticated = true;
            await this.refresh();
            break;
          }
          const token = await this.options.requestToken();
          if (token) {
            await this.api().authenticate(token);
            this.state.authenticated = true;
            this.clearDashboard();
            this.publish();
            await this.refresh();
          }
          break;
        }
        case 'devopsDisconnect':
          await this.api().disconnect();
          this.administration.reset();
          this.state.authenticated = false;
          this.clearDashboard();
          this.state.preview = undefined;
          break;
        case 'devopsSearchPrs': {
          const result = await this.api().searchPullRequests(
            message.scope,
            message.page,
            message.status,
          );
          this.state.pullRequests = result.pullRequests;
          this.state.notices = result.notices;
          this.state.prInbox = {
            scope: message.scope,
            page: message.page,
            status: message.status,
            hasMore: result.hasMore,
          };
          this.state.prInspection = undefined;
          this.state.refreshedAt = new Date().toISOString();
          break;
        }
        case 'devopsInspectPr':
          this.state.prInspection = undefined;
          this.state.prInspection = await this.api().inspectPullRequest(message.id);
          break;
        case 'devopsUpdateTicket': {
          this.assertTicketScope(message.sourceProjectKey);
          const ticket = this.state.ticketDetail;
          if (!ticket || ticket.id !== message.ticketId || ticket.snapshotId !== message.snapshotId)
            throw new Error('Le ticket a changé. Recharge son détail avant publication.');
          if (
            await this.options.confirm(
              `Mettre à jour le ticket #${ticket.id} ?`,
              `Titre : ${message.title}\n\nDescription :\n${message.description}\n\nCritères :\n${message.acceptanceCriteria}`,
            )
          ) {
            assertTarget?.();
            await this.api().updateTicket(ticket, message);
            this.state.notices = [`Ticket #${ticket.id} mis à jour.`];
            try {
              await this.loadTicket(ticket.id);
            } catch {
              this.state.notices.push(
                'Mise à jour publiée ; recharge le détail pour consulter la nouvelle version.',
              );
            }
          }
          break;
        }
        case 'devopsReplyPr':
          if (await this.options.confirm('Publier cette réponse sur la PR ?', message.text)) {
            assertTarget?.();
            await this.api().replyPullRequest(message.id, message.head, message.text);
            this.state.notices = ['Réponse publiée sur la PR.'];
            try {
              this.state.prInspection = await this.api().inspectPullRequest(message.id);
            } catch {
              this.state.notices.push(
                'La réponse est publiée, mais le rechargement a échoué. Actualise les discussions.',
              );
            }
          }
          break;
        case 'devopsRefresh':
          await this.refresh();
          break;
        case 'deliveryInspect':
          this.state.snapshot = await this.delivery.inspect(this.state.config?.remote ?? 'origin');
          this.state.preview = undefined;
          break;
        case 'devopsSearchTickets':
          this.assertTicketScope(message.sourceProjectKey);
          await this.searchTickets(message.filters, message.more);
          break;
        case 'devopsLoadTicket':
          await this.loadTicket(message.ticketId);
          break;
        case 'devopsPrepareTicket': {
          this.assertTicketScope(message.sourceProjectKey);
          const existing = this.existingTicketFeature(message.ticketId);
          if (existing) {
            openFeatureId = existing.featureId;
            break;
          }
          this.state.ticketPreparation = undefined;
          const ticket = await this.loadTicket(message.ticketId);
          const targets = (await this.options.ticketTargets?.()) ?? [];
          if (!targets.length)
            throw new Error('Ajoute un projet local avant de préparer ce ticket.');
          this.state.ticketPreparation = {
            ticketId: ticket.id,
            sourceProjectKey: ticketProjectKey(this.state.config!),
            snapshotId: ticket.snapshotId!,
            targets,
          };
          break;
        }
        case 'devopsLinkFeature':
          await this.link(message.featureId, message.ticketId);
          break;
        case 'devopsLinkPullRequest':
          this.associatePullRequest(
            message.pullRequestId,
            message.featureId,
            message.ticketId,
            message.replaces,
          );
          break;
        case 'devopsUnlinkPullRequest':
          this.pullRequest(message.pullRequestId);
          this.removePullRequestLink(
            this.pullRequestLink(message.pullRequestId, message.featureId, message.ticketId),
            message.pullRequestId,
          );
          break;
        case 'devopsCreateFeature': {
          this.assertTicketScope(message.plan.sourceProjectKey);
          const existing = this.existingTicketFeature(message.ticketId);
          if (existing) {
            if (existing.targetProjectId !== message.plan.targetProjectId)
              throw Error(
                'Le projet cible de la session existante diffère. Choisis une session dans Supervision.',
              );
            this.state.ticketCreateResult = {
              requestId: message.plan.requestId,
              featureId: existing.featureId,
            };
            openFeatureId = existing.featureId;
            break;
          }
          const preparation = this.state.ticketPreparation,
            ticket = this.state.ticketDetail;
          const plan = message.plan;
          if (
            !preparation ||
            preparation.ticketId !== message.ticketId ||
            preparation.snapshotId !== plan.snapshotId ||
            !ticket?.detailsLoaded ||
            ticket.id !== message.ticketId ||
            ticket.snapshotId !== plan.snapshotId
          )
            throw new Error(
              'La copie du ticket a changé. Rouvre sa préparation avant de créer la session.',
            );
          const target = preparation.targets.find((item) => item.id === plan.targetProjectId);
          if (!target) throw new Error('Choisis un dépôt local proposé dans la préparation.');
          if (
            plan.isolated &&
            !plan.gitChoice &&
            (!target.canIsolate ||
              !plan.branchName ||
              !target.branches.some(
                (branch) => branch.ref === plan.baseRef && branch.commit === plan.baseCommit,
              ))
          )
            throw new Error(
              'La branche de départ ou le worktree n’est pas disponible. Rouvre la préparation.',
            );
          if (
            plan.commentIds.some((id) => !ticket.comments.some((comment) => comment.id === id)) ||
            new Set(plan.commentIds).size !== plan.commentIds.length
          )
            throw new Error('La sélection de commentaires a changé. Rouvre la préparation.');
          const source = ticketSourceSnapshotSchema.parse({
            provider: this.state.config?.provider ?? 'azure-devops',
            projectKey: ticketProjectKey(this.state.config!),
            repositoryKey: projectKey(this.state.config!),
            ticketId: ticket.id,
            revision: ticket.revision,
            url: ticket.url,
            title: ticket.title,
            fetchedAt: ticket.fetchedAt,
            importedAt: new Date().toISOString(),
            snapshotId: ticket.snapshotId,
            targetProjectId: target.id,
            commentIds: plan.commentIds,
            context: ticketContext(ticket, plan.commentIds, plan.instructions),
          });
          const featureId = await this.options.createFeature(
            structuredClone(ticket),
            plan,
            source,
            target,
          );
          const link = this.featureLink(featureId, ticket.id);
          link.ticketProjectKey = source.projectKey;
          link.targetProjectId = target.id;
          this.state.ticketCreateResult = { requestId: plan.requestId, featureId };
          openFeatureId = featureId;
          break;
        }
        case 'deliveryChat': {
          this.chat('user', message.text);
          const text = message.text.toLowerCase();
          if (/push|publ|envoi/.test(text))
            this.chat(
              'assistant',
              'Pour publier : vérifie la branche et le remote, puis « Préparer le push ». Je demanderai une confirmation séparée.',
            );
          else if (/pull|\bpr\b/.test(text))
            this.chat(
              'assistant',
              'Pour créer une PR : pousse la branche, indique la branche cible, le titre et la description puis prépare l’aperçu. La PR sera un brouillon.',
            );
          else if (/titre|commit|livr/.test(text))
            this.chat(
              'assistant',
              'Sélectionne explicitement les fichiers ci-dessous et décris ton intention. Je propose un titre selon le profil fs-delivery. Les changements déjà indexés dans les autres fichiers restent hors du commit.',
            );
          else
            this.chat(
              'assistant',
              'Je peux préparer un commit, publier ta branche et créer une PR. Les opérations Git sont déterministes. Pour faire rédiger une PR par un agent IA, ouvre sa préparation depuis la fin de session. Utilise la sélection et les formulaires ci-dessous ; une demande en conversation ne déclenche jamais une publication.',
            );
          break;
        }
        case 'deliveryPreviewCommit': {
          const result = await this.delivery.previewCommit(
            message.paths,
            await this.options.getAgentInstructions(),
            message.title,
            message.intent,
          );
          this.state.snapshot = result.snapshot;
          this.state.preview = result.preview;
          this.chat(
            'assistant',
            `Titre proposé : ${result.preview.title}\n${message.paths.length} fichier(s) sélectionné(s). Vérifie l’aperçu puis confirme le commit. Chaque fichier sélectionné sera pris entièrement dans son état de travail actuel, y compris ses modifications non indexées.`,
          );
          break;
        }
        case 'deliveryPreviewPush': {
          const result = await this.delivery.previewPush(message.remote);
          this.state.snapshot = result.snapshot;
          this.state.preview = result.preview;
          this.chat(
            'assistant',
            `Push préparé : ${result.snapshot.branch} vers ${result.snapshot.remoteUrl}. Seul le commit ${result.snapshot.head.slice(0, 12)} sera envoyé à cette branche, sans force.`,
          );
          break;
        }
        case 'deliveryPreviewPr': {
          if (
            this.state.deliverySession &&
            message.featureId !== this.state.deliverySession.featureId
          )
            throw new Error('La session associée a changé. Rouvre sa préparation de PR.');
          await this.delivery.validateBranch(message.target);
          const snapshot = await this.delivery.inspect(this.state.config?.remote ?? 'origin');
          this.state.snapshot = snapshot;
          if (this.state.deliverySession && snapshot.files.length)
            throw new Error(
              'Termine le commit des fichiers de cette session avant de créer la PR.',
            );
          if (snapshot.branch === message.target)
            throw new Error('Les branches source et cible doivent être différentes.');
          if (message.ticketId) {
            // Durable session links remain usable after a restart, even outside assigned tickets.
            const known =
              this.state.ticketDetail?.id === message.ticketId ||
              this.state.ticketSearch?.tickets.some((ticket) => ticket.id === message.ticketId) ||
              this.state.tickets.some((ticket) => ticket.id === message.ticketId);
            if (!known) {
              const linked = this.state.links.some(
                (link) =>
                  link.featureId === message.featureId &&
                  link.ticketId === message.ticketId &&
                  link.projectKey === projectKey(this.state.config!),
              );
              if (!linked) throw new Error('Actualise les tickets avant cette action.');
              this.state.ticketDetail = await this.api().ticketDetail(
                message.ticketId,
                this.state.ticketMetadata,
              );
            }
            this.ticket(message.ticketId);
          }
          if (message.featureId && !this.options.features().some((f) => f.id === message.featureId))
            throw new Error('Feature inconnue.');
          if ((await this.api().branchHead(snapshot.branch)) !== snapshot.head)
            throw new Error(
              'Pousse le commit courant vers le dépôt configuré avant de créer la PR.',
            );
          const targetHead = await this.api().branchHead(message.target);
          if (!targetHead) throw new Error('Branche cible absente du dépôt configuré.');
          if (await this.findExistingPr(snapshot.branch, message.target)) break;
          const comparison = await pullRequestDiff(this.delivery, targetHead, snapshot.head);
          this.state.snapshot = snapshot;
          this.state.preview = {
            kind: 'pr',
            targetHead,
            ...comparison,
            fingerprint: snapshot.fingerprint,
            branch: snapshot.branch,
            head: snapshot.head,
            paths: [],
            title: message.title,
            description: message.description,
            target: message.target,
            ticketId: message.ticketId,
            featureId: message.featureId,
            isDraft: message.isDraft ?? true,
            reviewers: message.reviewers ?? [],
          };
          break;
        }
        case 'deliveryCommit':
        case 'deliveryExecute': {
          const previous = this.state.preview;
          if (
            message.type === 'deliveryExecute' &&
            (!previous ||
              previous.kind !== message.kind ||
              previous.fingerprint !== message.fingerprint)
          )
            throw new Error('Aperçu périmé. Prépare un nouvel aperçu.');
          await this.withDeliveryMutation(
            `Livraison : ${message.type === 'deliveryCommit' ? 'commit' : message.kind}`,
            async () => {
              let preview = previous;
              if (message.type === 'deliveryCommit') {
                const result = await this.delivery.previewCommit(
                  message.paths,
                  await this.options.getAgentInstructions(),
                  message.title,
                );
                if (result.snapshot.fingerprint !== message.fingerprint)
                  throw new Error(
                    'Le dépôt a changé. Actualise les fichiers avant de valider le commit.',
                  );
                this.state.snapshot = result.snapshot;
                this.state.preview = preview = result.preview;
                this.publish();
              }
              if (!preview) throw new Error('Aperçu de livraison manquant.');
              const effect = preview;
              const scope = () => ({
                provider: this.state.config?.provider ?? ('azure-devops' as const),
                repository: this.state.config ? projectKey(this.state.config) : '',
                checkout: this.delivery.root,
                featureId: this.state.deliverySession?.featureId ?? '',
                preview: effect,
              });
              const claim = this.options.delegation?.claim(scope());
              const authorize = (consume = false) => {
                assertTarget?.();
                claim?.(scope(), consume);
              };
              authorize();
              const detail = [
                `Branche : ${preview.branch}`,
                `Commit : ${preview.head}`,
                `Titre : ${preview.title}`,
                preview.remote
                  ? `Remote : ${preview.remote} (${this.state.snapshot?.remoteUrl})`
                  : '',
                preview.target
                  ? `Cible : ${preview.target}${preview.targetHead ? ` · ${preview.targetHead}` : ''}`
                  : '',
                preview.kind === 'pr' ? `Dépôt : ${projectKey(this.state.config!)}` : '',
                preview.kind === 'pr'
                  ? `Statut : ${preview.isDraft === false ? 'Prête à relire' : 'Brouillon'}\nRelecteurs : ${(preview.reviewers ?? []).map((r) => r.name + (r.required ? ' (obligatoire)' : '')).join(', ') || 'aucun'}`
                  : '',
                preview.description ?? '',
                preview.paths.length
                  ? `Fichiers complets sélectionnés :\n${preview.paths.join('\n')}`
                  : '',
              ]
                .filter(Boolean)
                .join('\n');
              this.state.deliveryProgress = {
                kind: preview.kind,
                message: claim
                  ? 'Contrôle du mandat de livraison…'
                  : 'Confirme l’action dans la boîte de dialogue KerAI pour continuer.',
              };
              this.publish();
              if (
                !claim &&
                !(await this.options.confirm(
                  preview.kind === 'commit'
                    ? 'Créer ce commit local ?'
                    : preview.kind === 'push'
                      ? 'Publier cette branche ?'
                      : preview.isDraft === false
                        ? 'Créer cette PR prête à relire ?'
                        : 'Créer cette PR brouillon ?',
                  detail,
                ))
              ) {
                this.state.deliveryResults![preview.kind] = {
                  status: 'cancelled',
                  message:
                    'Confirmation annulée. Aucune action effectuée ; ton aperçu est conservé.',
                };
                return;
              }
              assertTarget?.();
              this.state.deliveryProgress = {
                kind: preview.kind,
                message:
                  preview.kind === 'commit'
                    ? 'Création du commit local…'
                    : preview.kind === 'push'
                      ? 'Envoi du commit vers le dépôt distant…'
                      : 'Création de la PR chez le fournisseur…',
              };
              this.publish();
              await this.assertSession();
              authorize();
              if (preview.kind === 'commit') {
                const finish = await this.beginEffect(preview);
                const sha = claim
                  ? await this.delivery.commit(preview, () => authorize(true))
                  : await this.delivery.commit(preview);
                await finish(sha);
                this.state.deliveryResults!.commit = {
                  status: 'success',
                  head: sha,
                  branch: preview.branch,
                  message: `Commit créé : ${sha.slice(0, 12)} sur ${preview.branch}. Tu peux maintenant préparer le push.`,
                };
                this.chat(
                  'assistant',
                  `Commit créé : ${sha}. Les autres fichiers indexés ont été conservés. Veux-tu pousser cette branche ? Utilise « Préparer le push ».`,
                );
              } else if (preview.kind === 'push') {
                const finish = await this.beginEffect(preview);
                if (claim) await this.delivery.push(preview, () => authorize(true));
                else await this.delivery.push(preview);
                await finish(preview.head);
                this.state.deliveryResults!.push = {
                  status: 'success',
                  head: preview.head,
                  branch: preview.branch,
                  message: `Commit ${preview.head.slice(0, 12)} publié sur ${preview.remote} / ${preview.branch}. Les fichiers non commités restent locaux.`,
                };
                this.chat(
                  'assistant',
                  `Branche ${preview.branch} publiée vers ${preview.remote}. Veux-tu créer une PR ? Renseigne la cible puis « Préparer la PR brouillon ».`,
                );
              } else {
                const snapshot = await this.delivery.inspect(this.state.config?.remote ?? 'origin');
                if (snapshot.fingerprint !== preview.fingerprint)
                  throw new Error('Le dépôt a changé. Prépare un nouvel aperçu.');
                if ((await this.api().branchHead(preview.branch)) !== preview.head)
                  throw new Error('La branche distante a changé. Prépare un nouvel aperçu.');
                if (
                  !preview.targetHead ||
                  (await this.api().branchHead(preview.target!)) !== preview.targetHead
                )
                  throw new Error(
                    'La branche cible a changé depuis la comparaison. Prépare un nouvel aperçu et relis le diff avant de créer la PR.',
                  );
                if (await this.findExistingPr(preview.branch, preview.target!)) return;
                assertTarget?.();
                const finish = await this.beginEffect(preview);
                let pr;
                if (claim) {
                  if (
                    (await this.api().branchHead(preview.branch)) !== preview.head ||
                    (await this.api().branchHead(preview.target!)) !== preview.targetHead
                  )
                    throw Error('Références modifiées. Publication déléguée annulée.');
                  authorize(true);
                }
                try {
                  pr = await this.api().createPullRequest({
                    branch: preview.branch,
                    target: preview.target!,
                    title: preview.title,
                    description: preview.description ?? '',
                    ticketId: preview.ticketId,
                    isDraft: preview.isDraft,
                    reviewers: preview.reviewers,
                  });
                } catch (error) {
                  // A lost POST response can still mean Azure created the PR. Reconcile before retry.
                  const existing = await this.findExistingPr(preview.branch, preview.target!).catch(
                    () => undefined,
                  );
                  if (existing) {
                    if (existing.sourceCommit === preview.head) await finish('#' + existing.id);
                    this.chat(
                      'assistant',
                      `Une PR existe pour ces branches : ${existing.url}. Vérifie-la avant de poursuivre.`,
                    );
                    return;
                  }
                  throw error;
                }
                await finish('#' + pr.id);
                this.state.existingPr = pr;
                this.state.notices.push(...(pr.notices ?? []));
                this.state.deliveryResults!.pr = {
                  status: 'success',
                  head: preview.head,
                  branch: preview.branch,
                  message: `PR #${pr.id} créée dans ${this.state.config?.provider === 'github' ? 'GitHub' : 'Azure DevOps'}.`,
                };
                this.state.pullRequests.unshift(pr);
                if (preview.featureId)
                  this.associatePullRequest(pr.id, preview.featureId, preview.ticketId);
                this.chat(
                  'assistant',
                  `PR ${pr.isDraft ? 'brouillon ' : ''}#${pr.id} créée : ${pr.url}`,
                );
              }
              this.state.preview = undefined;
              this.publish();
              await this.save();
              this.state.snapshot = await this.delivery.inspect(
                this.state.config?.remote ?? 'origin',
              );
            },
          );
          break;
        }
      }
      if (openFeatureId) await this.options.ensureFeatureSaved?.(openFeatureId);
      await this.save();
      if (openFeatureId) await this.options.openFeature?.(openFeatureId);
    } catch (error) {
      if (message.type === 'devopsCreateFeature')
        this.state.ticketCreateResult = {
          requestId: message.plan.requestId,
          error: (error as Error).message,
        };
      this.state.error = devOpsErrorMessage(error);
      this.state.errorAction = message.type;
      if (deliveryKind && this.state.deliveryResults?.[deliveryKind]?.status !== 'success') {
        this.state.deliveryResults ??= {};
        this.state.deliveryResults[deliveryKind] = { status: 'error', message: this.state.error };
      }
      if (deliveryKind) {
        // Refresh even after failure: Git may have completed before a later local step failed.
        this.state.snapshot = await this.delivery
          .inspect(this.state.config?.remote ?? 'origin')
          .catch(() => this.state.snapshot);
      }
      this.state.preview = undefined;
    } finally {
      this.guardTarget = undefined;
      this.state.busy = false;
      this.state.deliveryProgress = undefined;
      this.finishOperation?.();
      this.finishOperation = undefined;
      this.operation = undefined;
      this.publish();
    }
  }
}
