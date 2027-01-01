import { sameTarget } from '../shared/operationTarget';
import { deliveryScope } from '../shared/deliveryDraft';
import { PresentationService } from '../host/PresentationService';
import { availableStarters } from '../shared/sessionStarters';
import { AsyncLocalStorage } from 'node:async_hooks';
import { WorkstationService } from '../host/WorkstationService';
import { DiagnosticService } from '../host/DiagnosticService';
import { handleWorkshop, handleKit } from './CatalogueCommands';
import { prSessionContext } from '../host/PrSessionContext';
import { writePrAdministration } from '../host/PrAdministrationWriter';
import { writePullRequest } from '../host/PullRequestWriter';
import { clearCatalogueCache } from '../core/registry';
import { startupDiagnostics } from '../host/StartupDiagnostics';
import { selectionContext } from '../host/CodeSelection';
import { TaskDraftStore } from '../host/TaskDraftStore';
import { StateEncoder } from '../shared/stateTransfer';
import { NotificationCenter } from '../host/NotificationCenter';
import { normalizeSessionLayout } from '../shared/sessionLayout';
import { normalizeNavigationLayout } from '../shared/navigationLayout';
import type { Disposable, HostPanel, HostServices, Surface } from '../platform/HostServices';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { stringify } from 'yaml';
import { devOpsMessageSchema } from '../core/devopsSchemas';
import { RegistryMigration } from '../core/registryMigration';
import { Store } from '../core/store';
import { AccountCreditsMonitor } from '../host/AccountCreditsMonitor';
import { CopilotCliAdapter } from '../host/CopilotCliAdapter';
import { DashboardController } from '../host/DashboardController';
import { DevOpsController } from '../host/DevOpsController';
import { DiscussionService, type DiscussionProfile } from '../host/DiscussionService';
import { exportDocument } from '../host/DocumentExport';
import { readHeadFile } from '../host/GitFileContent';
import { inlineFileDiff } from '../host/InlineDiff';
import { resolvePersonalReviewReport } from '../host/PersonalReviewTools';
import { PolicyEngine, sha256 } from '../host/PolicyEngine';
import { ProjectCatalog, type StoredProject } from '../host/ProjectCatalog';
import { QuestService, type QuestFact } from '../host/QuestService';
import { RewardService } from '../host/RewardService';
import { applySessionBatch } from '../host/SessionBatch';
import { handleSessionReview } from '../host/SessionReviewController';
import { DeliveryMandate } from '../host/DeliveryMandate';
import { Supervisor } from '../host/Supervisor';
import { StudioHub } from '../host/StudioHub';
import { StudioService } from '../host/StudioService';
import { CatalogueDeletionService } from '../host/CatalogueDeletionService';
import { WorkspaceLease } from '../host/WorkspaceLease';
import { parseMessage } from '../host/messages';
import { CanvasLibrary } from '../host/CanvasLibrary';
import { canvasContentSchema } from '../core/canvas';
import { redact } from '../host/process';
import { discussionQuestFacts, studioQuestFacts } from '../host/questFacts';
import { inheritTeamProfiles } from '../shared/agentInheritance';
import { agentReport } from '../shared/agentReport';
import { type TicketTarget } from '../shared/devopsTickets';
import { documentFormatLabels } from '../shared/documentation';
import { DRAGON_BALL_UNLOCK_KEY } from '../shared/dragonBall';
import { observationHtml, observationMarkdown } from '../shared/observationReport';
import { proofDossier, proofDossierMarkdown } from '../shared/proofs';
import { rewardById, themeReward, unlockedRewards } from '../shared/rewards';
import { sessionMarkdown } from '../shared/sessionExport';
import { allFeatures, configurationSteps } from '../shared/subplans';
import { normalizeTheme } from '../shared/themes';
import type { CheckpointComparison, ClientMessage, HostMessage } from '../shared/types';
import { normalizeZoom } from '../shared/zoom';
import { browserDiagnostics } from '../host/navigation/BrowserDiagnostics';

export function createStudioRuntime(
  host: HostServices,
  options: {
    dedicated?: boolean;
    multiplePanels?: boolean;
    onCockpitReady?: () => void;
    focusCockpit?: () => Promise<void>;
    releaseOnWindowClose?: boolean;
    testMode?: boolean;
  } = {},
) {
  const subscriptions: Disposable[] = [];
  let disposed = false;
  let disposal: Promise<void> | undefined;
  let panel: HostPanel | undefined;
  const cockpitPanels = new Set<HostPanel>();
  const messageSource = new AsyncLocalStorage<HostPanel>();
  const cockpitDashboards = new Map<HostPanel, boolean>();
  const activePanel = () => [...cockpitPanels].find((p) => p.focused) ?? panel;
  let dashboardPanel: HostPanel | undefined;
  let service: StudioService | undefined;
  let devops: DevOpsController | undefined;
  let lease: WorkspaceLease | undefined;
  let initializing: Promise<void> | undefined;
  let shuttingDown: Promise<void> | undefined;
  let webviewReady = false;

  startupDiagnostics.mark('activation.begin');
  const taskDrafts = new TaskDraftStore(path.join(host.storagePath, 'task-drafts'));
  const canvasLibrary = new CanvasLibrary(host.storagePath);
  const diagnostic = new DiagnosticService(host, (result) => send(result));
  const output = host.output;
  startupDiagnostics.configure((row) => output.appendLine(`[Démarrage] ${JSON.stringify(row)}`));
  browserDiagnostics.configure((row) => output.appendLine(`[Navigateur] ${JSON.stringify(row)}`));
  subscriptions.push({ dispose: () => browserDiagnostics.configure() });
  let quotaAdapter: CopilotCliAdapter | undefined;
  let quotaCliPath: string | undefined;
  const credits = new AccountCreditsMonitor(
    async () => {
      if (!host.isTrusted())
        return {
          state: 'unavailable',
          message: 'Approuve cet espace de travail pour connecter Copilot CLI.',
        };
      const cliPath = host.settings.get('cliPath', 'auto');
      if (quotaAdapter && cliPath !== quotaCliPath) {
        await quotaAdapter.dispose();
        quotaAdapter = undefined;
      }
      if (!quotaAdapter) {
        quotaCliPath = cliPath;
        quotaAdapter = new CopilotCliAdapter({
          cliPath,
          storagePath: path.join(host.storagePath, 'copilot-runtime'),
          launcherPath: path.join(host.appPath, 'dist', 'copilot-launcher.js'),
          getTools: async () => [],
        });
      }
      return quotaAdapter.getAccountCredits();
    },
    (state) => send({ type: 'accountCredits', state }),
  );
  const stateEncoders = new WeakMap<HostPanel, StateEncoder>();
  const post = (target: HostPanel, message: HostMessage) => {
    let encoder = stateEncoders.get(target);
    if (!encoder) {
      encoder = new StateEncoder();
      stateEncoders.set(target, encoder);
    }
    const outgoing =
      message.type === 'state' ? encoder.encode(message.state, { skipUnchanged: true }) : message;
    if (!outgoing) return;
    void Promise.resolve(target.postMessage(outgoing)).then(
      (delivered) => {
        if (!delivered) stateEncoders.delete(target);
      },
      () => stateEncoders.delete(target),
    );
  };
  const send = (message: HostMessage) => {
    const origin = messageSource.getStore();
    const broadcast =
      [
        'state',
        'discussionState',
        'dashboardState',
        'dashboardSaved',
        'devopsState',
        'notificationState',
        'notificationSync',
        'accountCredits',
        'themeState',
        'rewardState',
        'questState',
        'zoomState',
        'livingHqState',
        'sessionLayoutState',
        'navigationLayoutState',
      ].includes(message.type) && !('requestId' in message && message.requestId);
    if (broadcast) {
      for (const target of cockpitPanels)
        post(
          target,
          message.type === 'devopsState' && origin && target !== origin
            ? { ...message, preventNavigation: true }
            : message,
        );
    } else {
      const target = origin ?? activePanel();
      if (target && cockpitPanels.has(target)) post(target, message);
    }
    if (
      dashboardPanel &&
      [
        'state',
        'dashboardState',
        'dashboardSaved',
        'accountCredits',
        'themeState',
        'rewardState',
        'secretThemeState',
        'zoomState',
        'error',
      ].includes(message.type)
    )
      post(dashboardPanel, message);
  };
  const dragonBallUnlocked = () => host.globalState.get(DRAGON_BALL_UNLOCK_KEY) === true;
  const sendSecrets = (requestId?: string, error?: string) =>
    send({ type: 'secretThemeState', dragonBallUnlocked: dragonBallUnlocked(), requestId, error });
  const getTheme = () => {
    const theme = normalizeTheme(host.settings.get('appearance.theme'));
    if (theme === 'dragonball' && !dragonBallUnlocked()) return 'auto';
    const reward = themeReward(theme);
    return reward && !unlockedRewards(quests.snapshot()).includes(reward) ? 'auto' : theme;
  };
  const sendTheme = (requestId?: string, error?: string) =>
    send({ type: 'themeState', theme: getTheme(), requestId, error });
  const getZoom = () => normalizeZoom(host.settings.get('appearance.zoom'));
  const sendZoom = (requestId?: string, error?: string) =>
    send({ type: 'zoomState', zoom: getZoom(), requestId, error });
  const getLivingHq = () => host.settings.get('appearance.livingHq') === true;
  const sendLivingHq = (requestId?: string, error?: string) =>
    send({ type: 'livingHqState', enabled: getLivingHq(), requestId, error });
  let livingHqWrites = Promise.resolve();
  const getSessionLayout = () =>
    normalizeSessionLayout(host.settings.get('appearance.sessionLayout'));
  const sendSessionLayout = (requestId?: string, error?: string) =>
    send({ type: 'sessionLayoutState', layout: getSessionLayout(), requestId, error });
  let sessionLayoutWrites = Promise.resolve();
  const sendNavigationLayout = (requestId?: string, error?: string) =>
    send({
      type: 'navigationLayoutState',
      layout: normalizeNavigationLayout(host.settings.get('appearance.navigation')),
      requestId,
      error,
    });
  let navigationWrites = Promise.resolve();
  let zoomWrites = Promise.resolve();
  // Theme writes share a queue so fast successive choices keep their requested order.
  let themeWrites = Promise.resolve();
  let favoriteWrites = Promise.resolve();
  const favorites = () => host.settings.get<string[]>('favoriteAgentIds', []);
  const report = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    output.appendLine(message);
    send({ type: 'error', message });
  };
  const reportCreationError = (requestId: string, error: unknown) => {
    const message =
      redact(error instanceof Error ? error.message : String(error)).trim() ||
      'La création a échoué. Réessaie après avoir vérifié le dossier du projet.';
    output.appendLine(`Création de session : ${message}`);
    send({ type: 'featureCreateResult', requestId, error: message });
  };
  subscriptions.push(
    credits,
    host.onSettingsChanged((key) => {
      if (key === 'appearance.zoom') sendZoom();
      if (key === 'appearance.livingHq') sendLivingHq();
      if (key === 'appearance.sessionLayout') sendSessionLayout();
      if (key === 'appearance.navigation') sendNavigationLayout();
      if (key === 'appearance.theme') sendTheme();
      if (key === 'favoriteAgentIds') service?.publish();
    }),
  );
  const hubDirectory = path.join(host.storagePath, 'cockpit');
  const quests = new QuestService(hubDirectory);
  const rewards = new RewardService(hubDirectory, () => quests.snapshot());
  const sendRewards = (requestId?: string, error?: string) =>
    send({ type: 'rewardState', state: rewards.snapshot(), requestId, error });
  rewards.on('state', () => sendRewards());
  quests.on('state', (state, earned: string[]) => {
    send({ type: 'questState', state, earned });
    rewards.publish();
    sendTheme();
  });
  const refreshPersonalRewards = async () => {
    await quests.initialize();
    await rewards.initialize();
  };
  const recordQuest = (metric: QuestFact['metric'], key: string) =>
    quests.record([{ metric, key }]);
  const home = path.join(hubDirectory, 'home');
  const dedicated = options.dedicated ?? true;
  const catalog = new ProjectCatalog(hubDirectory);
  const workstation = new WorkstationService(host, catalog, (result) => send(result));
  let suggesting = false;
  let initialized = false;
  const hub: StudioHub = new StudioHub(
    catalog,
    async (project?: StoredProject) => {
      const root = project?.path ?? home;
      const store = new Store(
        project ? catalog.storage(project) : path.join(hubDirectory, 'empty'),
      );
      const { access } = await import('node:fs/promises');
      const isNew = await access(store.path)
        .then(() => false)
        .catch((error) => {
          if (error.code === 'ENOENT') return true;
          throw error;
        });
      const next = new StudioService(
        root,
        path.join(host.appPath, 'defaults'),
        store,
        (scope = project?.path) => host.isTrusted(scope),
      );
      next.navigationProjects = () =>
        catalog.state.projects
          .filter((p) => host.isTrusted(p.path))
          .map((p) => ({ id: p.id, path: p.path }));
      await startupDiagnostics.measure('project.ready', () => next.initialize(), root);
      next.on(
        'optionalStep',
        (
          featureId: string,
          request: NonNullable<import('../shared/types').Feature['optionalRequest']>,
        ) => {
          const feature = next.engine.getFeature(featureId);
          const step = feature.steps.find((item) => item.id === request.stepId)!;
          void host
            .showInformationMessage(
              `${feature.title} — ${step.name} est facultative. Le pilote attend ton choix.`,
              'Exécuter et continuer',
              'Passer et continuer',
              'Décider plus tard',
            )
            .then((choice) => {
              if (choice !== 'Exécuter et continuer' && choice !== 'Passer et continuer') return;
              const message: Extract<ClientMessage, { type: 'resolveOptionalStep' }> = {
                type: 'resolveOptionalStep',
                featureId,
                stepId: request.stepId,
                decisionId: request.id,
                expectedStateKey: request.stateKey,
                choice: choice === 'Exécuter et continuer' ? 'run' : 'skip',
                continueAutopilot: true,
              };
              void next
                .recordHumanAction(message)
                .then(() => next.resolveOptionalStep(message))
                .catch(report);
            });
        },
      );
      next.on('persisted', (state) => {
        void quests.record(studioQuestFacts(state));
      });
      const config = host.settings;
      if (isNew) {
        next.state.settings.defaultModel = config.get('defaultModel', '');
        next.state.settings.timeoutMinutes = config.get('timeoutMinutes', 20);
        await next.persist();
      }
      next.adapter = new CopilotCliAdapter({
        cliPath: () => host.settings.get('cliPath', 'auto'),
        storagePath: path.join(host.storagePath, 'copilot-runtime'),
        launcherPath: path.join(host.appPath, 'dist', 'copilot-launcher.js'),
        debugLog: (message) => {
          if (host.settings.get('debugCli', false)) output.appendLine(message);
        },
        getTools: (input, callbacks, signal) => next.getTools(input, callbacks, signal),
        resolveMcpSecret: (serverId, key) =>
          host.secrets.get(`studio-mcp:${sha256(root)}:${serverId}:${key}`),
      });
      if (next.deletionRecoveryPending && host.isTrusted(project?.path))
        await next
          .recoverSessionDeletions()
          .catch((error) =>
            next.state.notices.push(`Nettoyage à reprendre : ${(error as Error).message}`),
          );
      next.on('errorNotice', (message) => report(new Error(message)));
      const deliveryOwner = (id: string) => {
        const owners = [
          ...new Set([next, ...[...hub.entries.values()].map((entry) => entry.service)]),
        ].filter((candidate) =>
          allFeatures(candidate.state.features).some((feature) => feature.id === id),
        );
        if (owners.length > 1) throw Error('Plusieurs projets possèdent cette session.');
        const owner = owners[0];
        if (!owner) throw new Error('Session introuvable. Rouvre-la depuis le catalogue.');
        const feature = allFeatures(owner.state.features).find((item) => item.id === id)!;
        return { owner, feature };
      };
      let linkStamp = '';
      next.supervisorGuard = (id) => supervisor.assertManualPilot(id);
      const controller = new DevOpsController({
        // No provider is qualified by default. Only host-side pilot reports can enable delegation.
        delegation: new DeliveryMandate(),
        assertReadable: () => next.assertTrusted(),
        root,
        storageDirectory: path.join(store.rootPath, 'devops'),
        secrets: host.secrets,
        publish: (state) => {
          if (service === next) send({ type: 'devopsState', state });
          const stamp = JSON.stringify([
            state.links,
            state.authenticated,
            state.config,
            state.deliveryResults,
            state.prAdministration?.result,
          ]);
          if (linkStamp !== stamp) {
            linkStamp = stamp;
            hub.publish();
          }
        },
        guard: () => {
          next.globalGuard?.();
          next.assertConfigurable();
        },
        resolveDeliverySession: async (id) => {
          const { owner, feature } = deliveryOwner(id);
          const project = feature.projects?.find((item) => item.path === root);
          if (!project && owner.workspacePath !== root)
            throw new Error('Ce dépôt ne fait pas partie de la session.');
          const directory = project
            ? await owner.projectPath(id, project.id)
            : await owner.featurePath(id);
          return {
            featureId: id,
            title: feature.title,
            path: directory,
            branch:
              project && feature.projects![0].id !== project.id
                ? project.branch
                : (feature.worktree?.branch ?? feature.branch),
          };
        },
        withSessionMutation: (id, label, work) =>
          deliveryOwner(id).owner.withFeatureMutation(id, label, async () => {
            const result = await work();
            await next.refresh();
            return result;
          }),
        getPrSessionContext: ({ featureId, devops }) =>
          prSessionContext(deliveryOwner(featureId).feature, devops),
        proofSources: (featureId) => {
          const feature = deliveryOwner(featureId).feature;
          return proofDossier(feature).sources.map((source) =>
            (source.kind === 'test' || source.navigationCaptureId) &&
            !feature.proofChecks?.[source.id] &&
            source.state === 'observed'
              ? {
                  ...source,
                  state: 'recheck' as const,
                  reason:
                    'Contrôle le dossier de preuves de la session avant de réutiliser ce résultat.',
                }
              : source,
          );
        },
        generatePrAdministration: async (input) => {
          const { feature } = deliveryOwner(input.featureId);
          const registry = await next.registry.load();
          const agent = registry.agents.find((item) => item.id === input.administration.agentId);
          if (!agent)
            throw new Error(
              'Cet agent n’est plus disponible. Choisis un profil pour cette session.',
            );
          return writePrAdministration({
            ...input,
            feature,
            agent,
            adapter: next.adapter,
            settings: structuredClone(next.state.settings),
          });
        },
        generatePr: async (input) => {
          const { feature } = deliveryOwner(input.featureId);
          const registry = await next.registry.load();
          const agent = registry.agents.find((item) => item.id === input.settings.agentId);
          if (!agent)
            throw new Error(
              'L’agent de rédaction a été supprimé. Choisis-en un dans les réglages de PR.',
            );
          return writePullRequest({
            ...input,
            feature,
            agent,
            adapter: next.adapter,
            settings: structuredClone(next.state.settings),
            instructions: input.settings.instructions,
          });
        },
        withMutation: (label, work) =>
          next.withWorkspaceMutation(label, async () => {
            const result = await work();
            await next.refresh();
            return result;
          }),
        confirm: async (title, detail) => {
          next.assertTrusted();
          await host.ensureSaved(controller.getState().deliverySession?.path ?? root);
          const result = await host.showWarningMessage(title, { modal: true, detail }, 'Confirmer');
          next.assertTrusted();
          return result === 'Confirmer';
        },
        requestToken: async () => {
          const token = await host.showInputBox({
            title:
              controller.getState().config?.provider === 'github'
                ? 'Connexion GitHub'
                : 'Connexion Azure DevOps',
            prompt:
              controller.getState().config?.provider === 'github'
                ? 'Jeton GitHub limité au dépôt : Pull requests, Issues et Contents selon les actions souhaitées ; Actions et Checks en lecture pour la CI. Conservé dans le coffre de KerAI.'
                : 'Lecture : Identity, Code, Work Items, Build et Test Management selon tes besoins. Écriture Code pour les PR et commentaires ; Work Items pour modifier un ticket. Conservé dans le coffre de KerAI.',
            password: true,
            ignoreFocusOut: true,
          });
          next.assertTrusted();
          return token;
        },
        getAgentInstructions: async () => {
          const registry = await next.registry.load();
          const profile = registry.agents.find((agent) => agent.id === 'fs-delivery');
          if (!profile)
            throw new Error(
              'Profil fs-delivery absent. Restaure le profil depuis le catalogue Agents.',
            );
          return profile.instructions;
        },
        features: () => [
          ...new Map(
            [next, ...[...hub.entries.values()].map((entry) => entry.service)]
              .flatMap((owner) => allFeatures(owner.state.features))
              .map((feature) => [feature.id, feature]),
          ).values(),
        ],
        ticketTargets: async () => {
          const targets: TicketTarget[] = [];
          for (const candidate of catalog.state.projects.filter(
            (item) => !item.hidden && host.isTrusted(item.path),
          )) {
            try {
              const entry = await hub.entry(candidate.id);
              const target: TicketTarget = {
                id: candidate.id,
                name: candidate.name,
                path: candidate.path,
                branch: entry.service.state.workspace.branch,
                canIsolate: false,
                branches: [],
              };
              try {
                const info = await entry.service.workspaces.inspectRepository();
                Object.assign(target, {
                  branch: info.branch,
                  dirtyCount: info.dirtyCount,
                  canIsolate: true,
                  branches: await entry.service.workspaces.branchChoices(),
                });
              } catch (error) {
                target.isolationReason = (error as Error).message;
              }
              targets.push(target);
            } catch {
              /* A missing/unavailable registered folder is not offered as a development target. */
            }
          }
          return targets.sort(
            (a, b) => Number(b.id === project?.id) - Number(a.id === project?.id),
          );
        },
        createFeature: async (_ticket, plan, source, targetInfo) => {
          const existing = [...hub.entries.values()]
            .flatMap((entry) => entry.service.state.features)
            .find(
              (feature) =>
                feature.ticketSource?.ticketId === source.ticketId &&
                feature.ticketSource.projectKey === source.projectKey,
            );
          if (existing) {
            if (
              existing.ticketSource?.targetProjectId !== plan.targetProjectId ||
              existing.ticketSource.repositoryKey !== source.repositoryKey ||
              existing.branch !==
                (plan.gitChoice?.branchName ?? plan.branchName ?? targetInfo.branch)
            )
              throw Error(
                'Le ticket a déjà une session sur une autre cible. Choisis explicitement le dépôt et la branche dans Supervision.',
              );
            return existing.id;
          }
          const projects = catalog.resolve([plan.targetProjectId]);
          const target = await hub.entry(plan.targetProjectId);
          if (plan.gitChoice && !plan.isolated)
            await host.ensureSaved(target.service.workspacePath);
          const feature = await target.service.createFeature({
            requestId: plan.requestId,
            title: plan.title,
            description: source.context,
            isolated: plan.isolated,
            projects,
            ticketSource: source,
            gitChoice: plan.gitChoice,
            expectedCurrentBranch: plan.isolated || plan.gitChoice ? undefined : targetInfo.branch,
            worktreeChoice: plan.isolated
              ? {
                  baseRef: plan.baseRef!,
                  baseCommit: plan.baseCommit!,
                  branchName: plan.branchName!,
                }
              : undefined,
          });
          return feature.id;
        },
        ensureFeatureSaved: async (id) => {
          const owner = [...hub.entries.values()].find((entry) =>
            allFeatures(entry.service.state.features).some((feature) => feature.id === id),
          );
          if (!owner) throw new Error('La session liée est indisponible.');
          await owner.service.withWorkspaceMutation(
            'Enregistrement de la session liée au ticket',
            () => owner.service.persist(),
          );
        },
        openFeature: async (id) => {
          const entry = await hub.activateFeature(id);
          service = entry.service;
          devops = entry.devops;
          send({ type: 'devopsState', state: devops.getState() });
          send({ type: 'navigate', view: 'dashboard', featureId: id });
        },
      });
      await startupDiagnostics.measure(
        'project.delivery',
        () => controller.initialize(false),
        root,
      );
      next.githubReviewReader = (url, signal) => {
        next.assertTrusted();
        return controller.githubReviewReader(url, signal);
      };
      next.reviewReader = (url, signal) => {
        next.assertTrusted();
        return controller.reviewReader(url, signal);
      };
      next.devopsInspector = (signal) => {
        next.assertTrusted();
        return controller.inspector(signal);
      };
      next.devopsProjectKey = () => {
        const config = controller.getState().config;
        return config
          ? `${config.organization}/${config.project}/${config.repository}`.toLowerCase()
          : undefined;
      };
      return { service: next, devops: controller, project };
    },
    dedicated,
    process.platform === 'win32',
  );
  const focusedSessions = new Map<HostPanel, string>();
  let pendingAlert: { type: 'showNotifications'; id?: string } | undefined;
  const center = new NotificationCenter({
    directory: hubDirectory,
    publish: (state) => send({ type: 'notificationState', state }),
    progress: (state) => send({ type: 'notificationSync', state }),
    readers: (signal) =>
      [...hub.entries.values()].flatMap((entry) => {
        const project = entry.project;
        if (
          !project ||
          !host.isTrusted(project.path) ||
          !catalog.state.projects.some((p) => p.id === project.id && !p.hidden)
        )
          return [];
        const reader = entry.devops.notificationReader(signal);
        return reader ? [reader] : [];
      }),
    focused: (id) =>
      [...focusedSessions].some(
        ([target, current]) =>
          id === current && target.visible && (target.focused ?? host.isForeground?.() ?? true),
      ),
    notify: host.notifyAttention?.bind(host),
    activate: (id) => {
      void (async () => {
        if (!(await open())) return;
        const target = activePanel();
        const message = { type: 'showNotifications' as const, id };
        if (target && webviewReady) post(target, message);
        else pendingAlert = message;
      })().catch(report);
    },
  });
  const supervisor = new Supervisor(hubDirectory, hub, (p) => host.isTrusted(p), report);
  hub.on('state', (state) => {
    send({
      type: 'state',
      state: { ...state, supervisor: supervisor.snapshot(), favoriteAgentIds: favorites() },
    });
    supervisor.wake();
    center.observe(state);
  });
  const dashboard = new DashboardController(
    hubDirectory,
    () =>
      [...hub.entries.values()]
        .filter(
          (entry) =>
            entry.project &&
            !catalog.state.projects.find((p) => p.id === entry.project!.id)?.hidden,
        )
        .map((entry) => ({
          id: entry.project!.id,
          name:
            catalog.state.projects.find((p) => p.id === entry.project!.id)?.name ??
            entry.project!.name,
          devops: entry.devops,
        })),
    (state) => send({ type: 'dashboardState', state }),
  );
  let cockpitDashboardVisible = false;
  let dashboardReady = false;
  const updateDashboardVisibility = () => {
    dashboard.setVisible(
      'cockpit',
      [...cockpitPanels].some(
        (p) => p.visible && (cockpitDashboards.get(p) ?? cockpitDashboardVisible),
      ),
    );
    dashboard.setVisible('control', dashboardReady && Boolean(dashboardPanel?.visible));
    credits.setVisible(
      (webviewReady && [...cockpitPanels].some((p) => p.visible)) ||
        (dashboardReady && Boolean(dashboardPanel?.visible)),
    );
  };
  const discussions = new DiscussionService({
    directory: hubDirectory,
    workspacePath: home,
    assertTrusted: () => {
      if (!host.isTrusted())
        throw new Error('Approuvez cet espace de travail pour discuter avec les agents.');
    },
    defaults: () => {
      const config = host.settings;
      return {
        defaultModel: config.get('defaultModel', ''),
        timeoutMinutes: config.get('timeoutMinutes', 20),
      };
    },
    adapter: async () => (await hub.entry('empty')).service.adapter,
    profiles: async () => {
      await hub.waitForProjects();
      const personal = await (await hub.entry('empty')).service.registry.load();
      const profiles: DiscussionProfile[] = personal.agents.map((profile) => ({
        key: `global:${profile.id}`,
        profile,
        skills: personal.skills,
      }));
      for (const project of catalog.state.projects) {
        if (project.hidden || !host.isTrusted(project.path)) continue;
        try {
          const data = (await hub.entry(project.id)).service.state;
          profiles.push(
            ...data.agents
              .filter((agent) => agent.source === 'workspace')
              .map((profile) => ({
                key: `project:${project.id}:${profile.id}`,
                projectName: project.name,
                profile,
                skills: data.skills,
              })),
          );
        } catch (error) {
          output.appendLine(`Agents de discussion — ${project.name} : ${(error as Error).message}`);
        }
      }
      return profiles;
    },
  });
  discussions.on('state', (state) => send({ type: 'discussionState', state }));
  discussions.on('persisted', (state) => {
    void quests.record(discussionQuestFacts(state));
  });
  const disposeHub = async () => {
    await initializing?.catch(() => {});
    await secondaryInitialization;
    supervisor.dispose();
    await center.stop();
    await dashboard.dispose();
    credits.setVisible(false);
    await discussions.dispose();
    await hub.dispose();
    await quests.flush();
    await rewards.flush();
    initialized = false;
  };
  let startupTestGate: Promise<void> | undefined;
  let secondaryInitialization: Promise<void> | undefined;
  const registerWorkspaceProjects = async () => {
    await catalog.load();
    for (const folder of host.workspaceFolders) {
      const root = await realpath(folder);
      await catalog.add(
        [root],
        host.legacyWorkspaceStoragePath
          ? {
              root,
              storagePath: path.join(
                host.legacyWorkspaceStoragePath,
                'studio',
                sha256(root).slice(0, 24),
              ),
            }
          : undefined,
      );
    }
  };
  const bootstrap = async (): Promise<void> => {
    if (shuttingDown) await shuttingDown;
    if (disposed) throw Error('Le cockpit est fermé.');
    if (initialized) return;
    if (initializing) return initializing;
    initializing = (async () => {
      await startupTestGate;
      await mkdir(home, { recursive: true });
      if (!lease) {
        const nextLease = new WorkspaceLease(home);
        await nextLease.acquire();
        lease = nextLease;
      }
      await supervisor.initialize();
      await registerWorkspaceProjects();
      await center.initialize();
      send({ type: 'startup', stage: 'Chargement des sessions du projet…' });
      await hub.initialize();
      initialized = true;
      secondaryInitialization = (async () => {
        await hub.waitForProjects();
        center.start();
        await refreshPersonalRewards();
        await dashboard.initialize();
        for (const entry of hub.entries.values())
          await quests.record(studioQuestFacts(entry.service.snapshot()));
        if (getTheme() !== 'auto') await recordQuest('theme', getTheme());
        startupDiagnostics.mark('startup.secondary-ready');
        await startupDiagnostics.save(path.join(host.storagePath, 'startup-diagnostics.json'));
      })()
        .catch(report)
        .finally(() => {
          secondaryInitialization = undefined;
        });
    })();
    try {
      await initializing;
    } finally {
      initializing = undefined;
    }
  };
  const ensure = async (featureId?: string): Promise<StudioService> => {
    await bootstrap();
    const entry = featureId ? await hub.activateFeature(featureId) : await hub.current();
    service = entry.service;
    devops = entry.devops;
    return service;
  };

  const presentations = new PresentationService(host, ensure, send);
  const notice = (message: string) => send({ type: 'notice', message });
  let sessionBatchRunning = false;
  const catalogueDeletions = new WeakMap<StudioService, CatalogueDeletionService>();
  const deletionService = (owner: StudioService) => {
    let removal = catalogueDeletions.get(owner);
    if (!removal) {
      removal = new CatalogueDeletionService(owner.registry, async () => {
        await hub.waitForProjects();
        for (const project of catalog.state.projects)
          if (!hub.entries.has(project.id))
            throw new Error(
              'Un projet est indisponible. Recharge-le avant de modifier le catalogue.',
            );
        const entries = [...hub.entries.values()];
        const stored = await Promise.all(
          entries.map((entry) => entry.service.store.inspectFeatures()),
        );
        return {
          registries: entries.map((entry) => entry.service.registry),
          features: entries.flatMap((entry, index) =>
            [...entry.service.state.features, ...stored[index]].map((feature) => ({
              ...feature,
              title: `${entry.project?.name ?? 'Projet'} — ${feature.title}`,
            })),
          ),
        };
      });
      catalogueDeletions.set(owner, removal);
    }
    return removal;
  };
  const missions = new Map<string, { signature: string; work: Promise<string> }>();
  const pendingCommands = new Set<Promise<void | CheckpointComparison>>();
  const dispatch = async (raw: unknown, surface: Surface = 'cockpit') => {
    if (disposed) throw new Error('Le cockpit est fermé.');
    const work = route(raw, surface);
    pendingCommands.add(work);
    try {
      return await work;
    } finally {
      pendingCommands.delete(work);
    }
  };
  const route = async (
    raw: unknown,
    surface: 'cockpit' | 'control' = 'cockpit',
  ): Promise<void | CheckpointComparison> => {
    let message: ClientMessage;
    try {
      message = parseMessage(raw);
    } catch (error) {
      if (
        raw &&
        typeof raw === 'object' &&
        'type' in raw &&
        raw.type === 'presentation' &&
        'requestId' in raw &&
        typeof raw.requestId === 'string' &&
        raw.requestId.length <= 150
      ) {
        send({
          type: 'presentationResult',
          requestId: raw.requestId,
          error: 'Données invalides. Vérifie le format et la taille des textes et du style.',
        });
        return;
      }
      if (
        raw &&
        typeof raw === 'object' &&
        'type' in raw &&
        raw.type === 'workstation' &&
        'requestId' in raw &&
        typeof raw.requestId === 'string' &&
        raw.requestId.length <= 100
      ) {
        send({
          type: 'workstationResult',
          requestId: raw.requestId,
          error:
            'Réglages invalides : vérifie les commandes, les ports et les dépendances des services.',
        });
        return;
      }
      if (
        raw &&
        typeof raw === 'object' &&
        'type' in raw &&
        raw.type === 'diagnostic' &&
        'requestId' in raw &&
        typeof raw.requestId === 'string' &&
        raw.requestId.length <= 150
      ) {
        send({
          type: 'diagnosticResult',
          requestId: raw.requestId,
          error:
            'Requête de diagnostic invalide : vérifie la période, les chemins et les limites des filtres.',
        });
        return;
      }
      if (
        raw &&
        typeof raw === 'object' &&
        'type' in raw &&
        raw.type === 'createFeature' &&
        'requestId' in raw &&
        typeof raw.requestId === 'string' &&
        raw.requestId.length <= 150
      ) {
        reportCreationError(
          raw.requestId,
          new Error('Le formulaire de création est invalide. Rouvre-le puis réessaie.'),
        );
        return;
      }
      if (
        raw &&
        typeof raw === 'object' &&
        'type' in raw &&
        raw.type === 'dashboardSave' &&
        'requestId' in raw &&
        typeof raw.requestId === 'string' &&
        raw.requestId.length <= 150
      ) {
        send({
          type: 'dashboardSaved',
          requestId: raw.requestId,
          error: 'Réglages invalides : vérifie les champs et les limites des filtres.',
        });
        return;
      }
      throw error;
    }
    if (message.type === 'supervisor') {
      if (surface !== 'cockpit') throw Error('Ouvre le cockpit pour piloter les missions.');
      await bootstrap();
      await supervisor.handle(message.command);
      return;
    }
    if (message.type === 'notificationCenter') {
      const sender = messageSource.getStore() ?? activePanel();
      if (surface !== 'cockpit' || !sender || !cockpitPanels.has(sender)) return;
      const command = message.command;
      if (command.action === 'focus') {
        if (!command.featureId) focusedSessions.delete(sender);
        else {
          focusedSessions.set(sender, command.featureId);
          if (sender.visible && (sender.focused ?? host.isForeground?.() ?? true))
            center.focus(command.featureId);
        }
        return;
      }
      await bootstrap();
      await center.handle(command);
      return;
    }
    if (message.type === 'presentation') {
      const sender = messageSource.getStore() ?? activePanel();
      if (surface === 'cockpit' && sender && cockpitPanels.has(sender))
        await presentations.handle(sender, message);
      return;
    }
    if (message.type === 'workstation') {
      await workstation.handle(message);
      if (message.command.action === 'addProjects') {
        await hub.initialize();
        hub.publish();
      }
      return;
    }
    if (message.type === 'diagnostic') {
      await diagnostic.handle(message);
      return;
    }
    if (message.type === 'firstViewRendered') {
      startupDiagnostics.mark('interface.first-view');
      return;
    }
    if (
      message.type === 'canvasLibrary' ||
      message.type === 'canvasTemplateSave' ||
      message.type === 'canvasTemplateDelete'
    ) {
      try {
        if (message.type !== 'canvasLibrary') (await ensure()).assertTrusted();
        const templates =
          message.type === 'canvasLibrary'
            ? await canvasLibrary.list()
            : message.type === 'canvasTemplateSave'
              ? await canvasLibrary.save(
                  message.id,
                  message.expectedRevision,
                  message.value,
                  message.description,
                )
              : await canvasLibrary.save(message.id, message.expectedRevision);
        send({ type: 'canvasResult', requestId: message.requestId, templates });
      } catch (error) {
        send({
          type: 'canvasResult',
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (
      message.type === 'canvas' ||
      message.type === 'canvasFromTemplate' ||
      message.type === 'canvasPreview' ||
      message.type === 'canvasExport'
    ) {
      try {
        const current = await ensure(message.featureId);
        current.assertTrusted();
        if (message.type === 'canvas' || message.type === 'canvasFromTemplate') {
          const template =
            message.type === 'canvasFromTemplate'
              ? (await canvasLibrary.list()).find((t) => t.id === message.templateId)
              : undefined;
          if (message.type === 'canvasFromTemplate' && !template)
            throw new Error('Modèle introuvable.');
          const command =
            message.type === 'canvas'
              ? message.command
              : {
                  action: 'create' as const,
                  id: message.canvasId,
                  templateId: template!.id,
                  value: canvasContentSchema.parse({
                    title: template!.title,
                    kind: template!.kind,
                    content: template!.content,
                    cards: template!.cards,
                  }),
                };
          const canvas = await current.updateCanvas(message.featureId, command);
          send({ type: 'canvasResult', requestId: message.requestId, canvas });
        } else {
          const canvas = current.engine
            .getFeature(message.featureId)
            .canvases?.find((c) => c.id === message.canvasId);
          if (!canvas) throw new Error('Canvas introuvable.');
          if (message.type === 'canvasPreview') {
            if (canvas.kind !== 'html' || !host.canvasPreview)
              throw new Error('L’aperçu interactif est disponible dans KerAI Desktop.');
            send({
              type: 'canvasResult',
              requestId: message.requestId,
              previewUrl: host.canvasPreview(`${message.featureId}:${canvas.id}`, canvas.content),
            });
          } else {
            const extension =
              canvas.kind === 'html' ? 'html' : canvas.kind === 'board' ? 'json' : 'md';
            const target = await host.showSaveDialog({
              title: 'Exporter le Canvas',
              defaultPath: `${canvas.title.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 80) || 'Canvas'}.${extension}`,
            });
            if (target) {
              const { writeFile } = await import('node:fs/promises');
              await writeFile(
                target,
                canvas.kind === 'board'
                  ? JSON.stringify({ title: canvas.title, cards: canvas.cards }, null, 2)
                  : canvas.content,
                { encoding: 'utf8', mode: 0o600 },
              );
            }
            send({
              type: 'canvasResult',
              requestId: message.requestId,
              message: target ? 'Canvas exporté.' : 'Export annulé.',
            });
          }
        }
      } catch (error) {
        send({
          type: 'canvasResult',
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'ready') {
      const target = messageSource.getStore() ?? panel;
      startupDiagnostics.mark('interface.ready');
      if (target) {
        stateEncoders.delete(target);
        focusedSessions.delete(target);
      }
      sendTheme();
      sendZoom();
      sendLivingHq();
      sendSessionLayout();
      sendNavigationLayout();
      send({ type: 'startup', stage: 'Préparation du projet…' });
      try {
        await bootstrap();
        if (target && !cockpitPanels.has(target)) return;
        const entry = await hub.current();
        if (target && !cockpitPanels.has(target)) return;
        const current = entry.service;
        service = current;
        devops = entry.devops;
        webviewReady = true;
        if (target) {
          post(target, { type: 'notificationState', state: center.snapshot() });
          if (pendingAlert) {
            post(target, pendingAlert);
            pendingAlert = undefined;
          }
        }
        updateDashboardVisibility();
        sendSecrets();
        quests.publish();
        send({ type: 'dashboardState', state: dashboard.snapshot() });
        current.publish();
        if (devops) send({ type: 'devopsState', state: devops.getState() });
        options.onCockpitReady?.();
      } catch (error) {
        if (target && cockpitPanels.has(target))
          send({
            type: 'startup',
            stage: 'Le projet n’a pas pu être préparé.',
            error: redact((error as Error).message),
          });
      }
      return;
    }
    if (message.type === 'manageWorkspaceTrust') {
      // Leave the trust decision to the host, including before project initialization.
      await host.manageTrust(
        service && service.workspacePath !== home ? service.workspacePath : undefined,
      );
      return;
    }
    if (
      message.type === 'listTaskDrafts' ||
      message.type === 'saveTaskDraft' ||
      message.type === 'deleteTaskDraft'
    ) {
      const requestId = 'requestId' in message ? message.requestId : undefined;
      try {
        const drafts =
          message.type === 'listTaskDrafts'
            ? await taskDrafts.list()
            : message.type === 'saveTaskDraft'
              ? await taskDrafts.change(message.draft.id, message.draft.revision, message.draft)
              : await taskDrafts.change(message.id, message.revision);
        send({ type: 'taskDrafts', drafts, requestId });
      } catch (error) {
        send({
          type: 'taskDrafts',
          drafts: await taskDrafts.list().catch(() => []),
          requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type.startsWith('dashboard')) {
      await ensure();
      switch (message.type) {
        case 'dashboardVisible':
          if (surface === 'cockpit') {
            const source = messageSource.getStore();
            if (source) cockpitDashboards.set(source, message.visible);
            else cockpitDashboardVisible = message.visible;
          }
          updateDashboardVisibility();
          send({ type: 'dashboardState', state: dashboard.snapshot() });
          return;
        case 'dashboardRefresh':
          await dashboard.refresh();
          return;
        case 'dashboardSave':
          try {
            await dashboard.save(message.config, message.revision);
            send({ type: 'dashboardSaved', requestId: message.requestId });
          } catch (error) {
            send({ type: 'dashboardState', state: dashboard.snapshot() });
            send({
              type: 'dashboardSaved',
              requestId: message.requestId,
              error: redact((error as Error).message),
            });
          }
          return;
        case 'dashboardDetach':
          await openDashboard();
          return;
        case 'dashboardFullscreen':
          dashboardPanel?.reveal();
          await host.fullscreen('control');
          return;
        case 'dashboardOpen': {
          if (!(await open())) return;
          if (message.featureId) await ensure(message.featureId);
          else if (message.projectId) {
            const entry = await hub.activateProject(message.projectId);
            service = entry.service;
            devops = entry.devops;
          } else hub.publish();
          if (devops) send({ type: 'devopsState', state: devops.getState() });
          send({
            type: 'navigate',
            view: message.page ?? 'sessions',
            featureId: message.featureId,
            stepId: message.stepId,
          });
          if (message.ticketId && message.page === 'devops-tickets')
            await devops?.handle({ type: 'devopsLoadTicket', ticketId: message.ticketId });
          return;
        }
      }
    }
    if (message.type === 'refreshSecretThemes') {
      sendSecrets();
      sendTheme();
      return;
    }
    if (message.type === 'unlockDragonBall') {
      const result = themeWrites.then(async () => {
        try {
          if (!dragonBallUnlocked()) await host.globalState.update(DRAGON_BALL_UNLOCK_KEY, true);
          await host.settings.update('appearance.theme', 'dragonball');
          sendTheme();
          sendSecrets(message.requestId);
        } catch (error) {
          sendSecrets(
            message.requestId,
            redact(error instanceof Error ? error.message : String(error)),
          );
        }
      });
      themeWrites = result.catch(() => undefined);
      await result;
      return;
    }
    if (message.type === 'refreshRewards') {
      await refreshPersonalRewards();
      return;
    }
    if (message.type === 'setReward') {
      try {
        await refreshPersonalRewards();
        rewards.assertUnlocked(message.rewardId);
        const reward = rewardById.get(message.rewardId)!;
        if (reward.kind === 'theme') {
          // Share the theme queue with the ordinary picker; no business session is initialized.
          const result = themeWrites.then(async () => {
            rewards.assertUnlocked(message.rewardId);
            const next = message.enabled
              ? normalizeTheme(message.rewardId)
              : getTheme() === message.rewardId
                ? 'auto'
                : getTheme();
            await host.settings.update('appearance.theme', next);
            sendTheme();
            if (initialized && next !== 'auto') await recordQuest('theme', next);
          });
          themeWrites = result.catch(() => undefined);
          await result;
        } else await rewards.set(message.rewardId, message.enabled);
        sendRewards(message.requestId);
      } catch (error) {
        sendRewards(
          message.requestId,
          redact(error instanceof Error ? error.message : String(error)),
        );
      }
      return;
    }
    if (message.type === 'hqWindow') {
      try {
        if (surface !== 'cockpit' || !panel) throw new Error('Ouvre le QG depuis le cockpit.');
        panel.reveal();
        if (message.action === 'detach') await host.detach('cockpit');
        else await host.fullscreen('cockpit');
        send({ type: 'hqWindowResult', requestId: message.requestId });
      } catch (error) {
        send({
          type: 'hqWindowResult',
          requestId: message.requestId,
          error: redact(error instanceof Error ? error.message : String(error)),
        });
      }
      return;
    }
    if (message.type === 'setLivingHq') {
      livingHqWrites = livingHqWrites.then(async () => {
        try {
          await host.settings.update('appearance.livingHq', message.enabled);
          sendLivingHq(message.requestId);
        } catch (error) {
          sendLivingHq(
            message.requestId,
            redact(error instanceof Error ? error.message : String(error)),
          );
        }
      });
      await livingHqWrites;
      return;
    }
    if (message.type === 'setNavigationLayout') {
      navigationWrites = navigationWrites.then(async () => {
        try {
          await host.settings.update(
            'appearance.navigation',
            normalizeNavigationLayout(message.layout),
          );
          sendNavigationLayout(message.requestId);
        } catch (error) {
          sendNavigationLayout(
            message.requestId,
            redact(error instanceof Error ? error.message : String(error)),
          );
        }
      });
      await navigationWrites;
      return;
    }
    if (message.type === 'setSessionLayout') {
      sessionLayoutWrites = sessionLayoutWrites.then(async () => {
        try {
          await host.settings.update(
            'appearance.sessionLayout',
            normalizeSessionLayout(message.layout),
          );
          sendSessionLayout(message.requestId);
        } catch (error) {
          sendSessionLayout(
            message.requestId,
            redact(error instanceof Error ? error.message : String(error)),
          );
        }
      });
      await sessionLayoutWrites;
      return;
    }
    if (message.type === 'setZoom') {
      zoomWrites = zoomWrites.then(async () => {
        try {
          await host.settings.update('appearance.zoom', message.zoom);
          sendZoom(message.requestId);
        } catch (error) {
          sendZoom(
            message.requestId,
            redact(error instanceof Error ? error.message : String(error)),
          );
        }
      });
      await zoomWrites;
      return;
    }
    if (message.type === 'setTheme') {
      themeWrites = themeWrites.then(async () => {
        try {
          if (message.theme === 'dragonball' && !dragonBallUnlocked())
            throw new Error('Ce thème secret n’est pas encore débloqué.');
          const reward = themeReward(message.theme);
          if (reward) {
            await refreshPersonalRewards();
            rewards.assertUnlocked(reward);
          }
          await host.settings.update('appearance.theme', message.theme);
          sendTheme(message.requestId);
          if (initialized && message.theme !== 'auto') await recordQuest('theme', message.theme);
        } catch (error) {
          sendTheme(
            message.requestId,
            redact(error instanceof Error ? error.message : String(error)),
          );
        }
      });
      await themeWrites;
      return;
    }
    if (message.type === 'suggestStarter') {
      const { requestId, title } = message;
      if (suggesting) {
        send({ type: 'starterResult', requestId, error: 'Un avis est déjà en cours.' });
        return;
      }
      suggesting = true;
      try {
        const owner = await ensure();
        owner.assertTrusted();
        if (!owner.adapter.suggestStarter || owner.state.runtime.state !== 'ready') throw Error();
        const confirm = await host.showWarningMessage(
          'Demander un avis à Copilot ?',
          {
            modal: true,
            detail: `Un appel potentiellement facturé hors du budget des sessions. Seul le titre suivant accompagne les descriptions standard des parcours. Aucun fichier ni outil.\n\n${title}`,
          },
          'Envoyer ce titre',
        );
        if (confirm !== 'Envoyer ce titre') {
          send({ type: 'starterResult', requestId, error: 'Demande annulée. Aucun titre envoyé.' });
          return;
        }
        owner.assertTrusted();
        if (owner !== (await hub.current()).service) throw Error();
        const choices = availableStarters(owner.state).map((c) => c.id);
        const decision = await owner.adapter.suggestStarter(title, choices);
        send({ type: 'starterResult', requestId, decision });
      } catch {
        send({
          type: 'starterResult',
          requestId,
          error:
            'Avis indisponible. Vérifiez le compte et l’accès aux modèles de décision. Aucun nouvel essai automatique.',
        });
      } finally {
        suggesting = false;
      }
      return;
    }
    if (message.type === 'inspectProjectArchive') {
      const { projectId, requestId, featureId } = message;
      const project = catalog.state.projects.find((p) => p.id === projectId && !p.hidden);
      const allowed = () =>
        project &&
        hub.failedToLoad(projectId) &&
        host.isTrusted(project.path) &&
        catalog.state.projects.some(
          (p) => p.id === projectId && !p.hidden && p.path === project.path,
        );
      if (!project || !allowed()) {
        send({
          type: 'projectResult',
          requestId,
          error: 'Consultation réservée à un projet approuvé en erreur de chargement.',
        });
        return;
      }
      try {
        const archive = await new Store(catalog.storage(project)).inspectArchive(featureId);
        if (!allowed()) throw Error();
        send({ type: 'projectResult', requestId, archive });
      } catch {
        send({
          type: 'projectResult',
          requestId,
          error: 'Index v17 non consultable ou projet indisponible. Les originaux sont conservés.',
        });
      }
      return;
    }
    if (
      [
        'addProjects',
        'renameProject',
        'hideProject',
        'selectProjects',
        'openDedicatedWindow',
        'createWindowsShortcut',
      ].includes(message.type) &&
      'requestId' in message &&
      message.requestId !== undefined
    ) {
      try {
        if (message.type === 'openDedicatedWindow') await host.openDedicated();
        else if (message.type === 'createWindowsShortcut') {
          const destination = await host.createShortcut();
          send({
            type: 'projectResult',
            requestId: message.requestId,
            message: `Raccourci créé : ${destination}`,
          });
          return;
        } else {
          await bootstrap();
          if (message.type === 'addProjects') {
            const folders = await host.showOpenDialog({
              title: 'Ajouter des espaces de travail',
              canSelectFolders: true,
              canSelectFiles: false,
              canSelectMany: true,
              openLabel: 'Ajouter les projets',
            });
            if (folders?.length) {
              await catalog.add(folders);
              await hub.initialize();
            }
          } else if (message.type === 'renameProject')
            await catalog.update(message.projectId, { name: message.name });
          else if (message.type === 'hideProject')
            await catalog.update(message.projectId, { hidden: message.hidden });
          else if (message.type === 'selectProjects') await hub.select(message.projectIds);
          const active = await hub.current();
          service = active.service;
          devops = active.devops;
          hub.publish();
          send({ type: 'devopsState', state: devops.getState() });
          await discussions.refreshProfiles();
        }
        send({ type: 'projectResult', requestId: message.requestId });
      } catch (error) {
        send({
          type: 'projectResult',
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'statsStorage') {
      const items: import('../shared/statistics').StatsStorageItem[] = [];
      try {
        await bootstrap();
        for (const featureId of new Set(message.featureIds)) {
          try {
            const bytes = await hub.featureEntry(featureId).service.statisticsStorage(featureId);
            items.push({ featureId, bytes });
          } catch (error) {
            items.push({ featureId, error: redact((error as Error).message) });
          }
        }
        send({ type: 'statsStorageResult', requestId: message.requestId, items });
      } catch (error) {
        send({
          type: 'statsStorageResult',
          requestId: message.requestId,
          items,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'manageSessions') {
      if (sessionBatchRunning) {
        send({
          type: 'sessionBatchResult',
          requestId: message.requestId,
          action: message.action,
          succeeded: [],
          failed: [],
          freedBytes: 0,
          error: 'Une opération sur les sessions est déjà en cours.',
        });
        return;
      }
      sessionBatchRunning = true;
      try {
        await bootstrap();
        const result = await applySessionBatch(
          message,
          (id) => {
            const entry = hub.featureEntry(id);
            return {
              service: entry.service,
              removeDeletedFeature: (featureId) => entry.devops.removeDeletedFeature(featureId),
            };
          },
          async (features) => {
            const names = features
              .map((feature) => {
                const projects =
                  feature.projects?.map((project) => project.name).join(' + ') ||
                  hub.featureEntry(feature.id).project?.name;
                return `• ${feature.title}${projects ? ` — ${projects}` : ''}`;
              })
              .join('\n');
            const choice = await host.showWarningMessage(
              `Supprimer définitivement ${features.length} session${features.length > 1 ? 's' : ''} ?`,
              {
                modal: true,
                detail: `${names}\n\nLes journaux, contextes, rapports, pièces jointes et sauvegardes propres à ces sessions seront supprimés. Les fichiers du projet, branches, worktrees et exports externes sont conservés. Cette action est irréversible.`,
              },
              'Supprimer définitivement',
            );
            return choice === 'Supprimer définitivement';
          },
          (completed, total) =>
            send({ type: 'sessionBatchProgress', requestId: message.requestId, completed, total }),
        );
        send({ type: 'sessionBatchResult', ...result });
      } catch (error) {
        send({
          type: 'sessionBatchResult',
          requestId: message.requestId,
          action: message.action,
          succeeded: [],
          failed: [],
          freedBytes: 0,
          error: redact((error as Error).message),
        });
      } finally {
        sessionBatchRunning = false;
        hub.publish();
      }
      return;
    }
    if (
      message.type === 'saveProofClaim' ||
      message.type === 'checkProofDossier' ||
      message.type === 'exportProofDossier'
    ) {
      try {
        const current = await ensure(message.featureId);
        if (message.type === 'saveProofClaim') await current.saveProofClaim(message);
        else if (message.type === 'checkProofDossier')
          await current.checkProofDossier(message.featureId);
        else {
          const content = proofDossierMarkdown(current.engine.getFeature(message.featureId));
          const destination = await host.showSaveDialog({
            title: 'Exporter le dossier de preuves',
            defaultPath: path.join(homedir(), 'dossier-preuves.md'),
            filters: { Markdown: ['md'] },
          });
          if (destination) await writeFile(destination, Buffer.from(content));
        }
        send({
          type: 'proofDossierResult',
          requestId: message.requestId,
          notice:
            message.type === 'checkProofDossier'
              ? 'Empreintes des tests contrôlées. Aucun test relancé, aucune page web revisitée.'
              : undefined,
        });
      } catch (error) {
        send({
          type: 'proofDossierResult',
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'exportAgentReport') {
      try {
        const current = await ensure(message.featureId);
        const report = agentReport(
          current.engine.getFeature(message.featureId),
          message.stepId,
          message.attemptId,
          message.revision,
        );
        const format = message.format ?? 'md';
        const bytes = await exportDocument(
          report.content,
          format,
          current.engine.getFeature(message.featureId).title,
          path.join(host.appPath, 'resources'),
        );
        const destination = await host.showSaveDialog({
          title: 'Télécharger le compte rendu de l’agent',
          saveLabel: `Enregistrer · ${documentFormatLabels[format]}`,
          defaultPath: path.join(homedir(), report.filename.replace(/\.md$/, `.${format}`)),
          filters: { [documentFormatLabels[format]]: [format] },
        });
        if (destination) await writeFile(destination, bytes);
        send({
          type: 'agentReportExported',
          requestId: message.requestId,
          cancelled: !destination,
        });
      } catch (error) {
        send({
          type: 'agentReportExported',
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'prepareSessionGit' || message.type === 'openSessionGit') {
      try {
        await bootstrap();
        const projects = catalog.resolve(
          message.projectId ? [message.projectId] : catalog.state.selectedProjectIds.slice(0, 1),
        );
        const entry = await hub.entry(projects[0]?.id);
        if (message.type === 'openSessionGit') {
          await host.openSourceControl(entry.service.workspacePath);
        } else {
          const preparation = await entry.service.withWorkspaceMutation(
            'Actualisation des branches Git',
            () => entry.service.workspaces.prepareGit(message.remote),
          );
          send({ type: 'sessionGitPrepared', requestId: message.requestId, preparation });
        }
      } catch (error) {
        if (message.type === 'prepareSessionGit')
          send({
            type: 'sessionGitPrepared',
            requestId: message.requestId,
            error: redact((error as Error).message),
          });
        else void host.showErrorMessage(redact((error as Error).message));
      }
      return;
    }
    if (message.type === 'reviewBranches') {
      try {
        await bootstrap();
        const projects = catalog.resolve(
          message.projectId ? [message.projectId] : catalog.state.selectedProjectIds.slice(0, 1),
        );
        const entry = await hub.entry(projects[0]?.id);
        send({
          type: 'reviewBranchesResult',
          requestId: message.requestId,
          branches: (await entry.service.workspaces.branchChoices()).filter(
            (branch) => branch.ref !== 'HEAD',
          ),
        });
      } catch (error) {
        send({
          type: 'reviewBranchesResult',
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'refreshDiscussions') await hub.refreshProfiles();
    if (message.type.toLowerCase().includes('discussion'))
      await startupDiagnostics.measure('discussions.ready', () => discussions.initialize());
    if (message.type === 'createFeature') {
      try {
        await bootstrap();
        if (
          message.discussionId &&
          !discussions.state.discussions.some((item) => item.id === message.discussionId)
        )
          throw new Error('La discussion d’origine n’est plus disponible.');
        const target = message.missionTarget;
        if (target) {
          const { requestId } = message;
          const sender = messageSource.getStore();
          if (
            !requestId ||
            message.projectIds?.length !== 1 ||
            message.projectIds[0] !== target.projectId ||
            message.isolated ||
            message.gitChoice ||
            message.start
          )
            throw new Error('La demande doit cibler un seul projet, sans lancement automatique.');
          const projects = catalog.resolve([target.projectId]);
          const entry = await hub.entry(target.projectId);
          const assertMission = () => {
            if (
              (sender && !cockpitPanels.has(sender)) ||
              hub.activeProjectId() !== target.projectId ||
              entry.service.workspacePath !== target.path ||
              entry.project?.id !== target.projectId ||
              projects[0].path !== target.path ||
              (target.repository !== undefined &&
                deliveryScope(entry.devops.getState()) !== target.repository)
            )
              throw new Error(
                'La cible a changé. Reviens au projet et au dépôt d’origine avant de réessayer.',
              );
          };
          assertMission();
          const signature = sha256(JSON.stringify(message));
          const current = missions.get(requestId);
          if (current && current.signature !== signature)
            throw new Error('Une autre création utilise déjà cette clé. Attends son résultat.');
          const work =
            current?.work ??
            entry.service
              .createFeature({ ...message, projects, assertMission })
              .then((feature) => feature.id);
          missions.set(requestId, { signature, work });
          try {
            const featureId = await work;
            send({ type: 'featureCreateResult', requestId, featureId });
          } finally {
            if (missions.get(requestId)?.work === work) missions.delete(requestId);
          }
          return;
        }
        const projects = catalog.resolve(message.projectIds ?? catalog.state.selectedProjectIds);
        const entry = await hub.select(projects.map((project) => project.id));
        service = entry.service;
        devops = entry.devops;
        const owner = entry.service;
        if (message.gitChoice && !message.isolated) await host.ensureSaved(owner.workspacePath);
        const created = await owner.createFeature({ ...message, projects });
        if (message.requestId)
          send({
            type: 'featureCreateResult',
            requestId: message.requestId,
            featureId: created.id,
          });
        send({
          type: 'navigate',
          view: created.reviewTarget ? 'reviews' : 'dashboard',
          featureId: created.id,
        });
        if (message.start) {
          void owner.startCreatedFeature(created.id, message.start).catch((error) => {
            notice(`Session créée, démarrage à reprendre : ${(error as Error).message}`);
          });
        }
      } catch (error) {
        if (!message.requestId) throw error;
        reportCreationError(message.requestId, error);
      }
      return;
    }
    await bootstrap();
    if (message.type === 'refreshDiscussions') {
      await discussions.refreshProfiles();
      return;
    }
    if (message.type === 'openReportDiscussion') {
      try {
        const current = await ensure(message.featureId);
        const source = await current.discussionSource(
          message.featureId,
          message.stepId,
          message.attemptId,
          message.revision,
        );
        const discussionId = await discussions.openSource(source);
        send({ type: 'reportDiscussionOpened', requestId: message.requestId, discussionId });
      } catch (error) {
        send({
          type: 'reportDiscussionOpened',
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'returnToDiscussionReport') {
      const source = discussions.reportSource(message.discussionId);
      const current = await ensure(source.featureId);
      const feature = current.engine.getFeature(source.featureId),
        step = current.engine.getStep(source.featureId, source.stepId);
      const attempt = message.edit
        ? step.attempts.at(-1)
        : step.attempts.find((item) => item.id === source.attemptId);
      if (!attempt?.artifact)
        throw new Error(
          'Ce compte rendu n’est plus disponible. La copie conservée reste consultable dans la discussion.',
        );
      const edit =
        message.edit &&
        !feature.archived &&
        !feature.steps.some((item) => item.status === 'running') &&
        feature.autopilot?.status !== 'running' &&
        !current.state.workspaceOperation;
      current.publish();
      send({
        type: 'discussionReportOpened',
        featureId: feature.id,
        stepId: step.id,
        attemptId: attempt.id,
        edit: Boolean(edit),
        notice:
          attempt.id !== source.attemptId || (attempt.revision ?? 0) !== source.revision
            ? 'Le compte rendu a évolué depuis cette discussion. Vous consultez sa version actuelle ; la copie discutée reste dans le chat.'
            : message.edit && !edit
              ? 'Le compte rendu est consultable. L’édition sera disponible quand la session pourra être modifiée.'
              : undefined,
      });
      return;
    }
    if (
      message.type === 'sendDiscussion' ||
      message.type === 'prepareDiscussionFeature' ||
      message.type === 'deleteDiscussion' ||
      message.type === 'cancelDiscussion'
    ) {
      if (message.type === 'cancelDiscussion') {
        discussions.cancel(message.discussionId);
        return;
      }
      try {
        if (message.type === 'sendDiscussion') await discussions.send(message);
        else if (message.type === 'prepareDiscussionFeature') {
          const current = await ensure();
          const registry = await current.registry.load();
          await discussions.prepareFeature(message, registry.agents);
        } else {
          const choice = await host.showWarningMessage(
            'Supprimer cette discussion et son historique ?',
            { modal: true },
            'Supprimer',
          );
          if (choice !== 'Supprimer') {
            send({
              type: 'discussionResult',
              requestId: message.requestId,
              discussionId: message.discussionId,
              cancelled: true,
            });
            return;
          }
          await discussions.delete(message.discussionId);
        }
        send({
          type: 'discussionResult',
          requestId: message.requestId,
          discussionId: message.discussionId,
        });
      } catch (error) {
        send({
          type: 'discussionResult',
          requestId: message.requestId,
          discussionId: message.discussionId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (message.type === 'activateProject') {
      const entry = await hub.activateProject(message.projectId);
      service = entry.service;
      devops = entry.devops;
      send({ type: 'devopsState', state: devops.getState() });
      return;
    }
    if (message.type === 'openSessionDelivery') {
      const owner = await ensure(message.featureId);
      const feature = allFeatures(owner.state.features).find(
        (item) => item.id === message.featureId,
      );
      if (!feature || feature.reviewTarget)
        throw new Error('Cette session ne peut pas créer de PR.');
      const project = message.projectId
        ? feature.projects?.find((item) => item.id === message.projectId)
        : feature.projects?.[0];
      if (message.projectId && !project) throw new Error('Projet absent de cette session.');
      if (project) {
        const entry = await hub.activateProject(project.id);
        service = entry.service;
        devops = entry.devops;
      }
      const controller = project
        ? (await hub.entry(project.id)).devops
        : hub.featureEntry(message.featureId).devops;
      await controller.handle({ type: 'deliverySelectSession', featureId: message.featureId });
      const prepared = controller.getState();
      if (prepared.error || prepared.deliverySession?.featureId !== message.featureId)
        throw new Error(
          prepared.error ?? 'La préparation de cette session n’a pas pu être ouverte.',
        );
      hub.publish();
      if ((await hub.current()).devops !== controller)
        throw new Error('Le projet actif a changé pendant la préparation.');
      send({ type: 'devopsState', state: prepared });
      send({ type: 'navigate', view: 'delivery' });
      return;
    }
    if (message.type === 'projectDevOps') {
      const { target, command } = message;
      const sender = messageSource.getStore();
      const entry = await hub.entry(target.projectId);
      const assertTarget = () => {
        if (
          (sender && !cockpitPanels.has(sender)) ||
          hub.activeProjectId() !== target.projectId ||
          !sameTarget(target, entry.devops.target(target.projectId))
        )
          throw new Error(
            'La cible de livraison a changé. Actualise le dépôt, la session et son aperçu.',
          );
      };
      assertTarget();
      await entry.service.recordHumanAction(command);
      await entry.devops.handle(command, assertTarget);
      return;
    }
    // Delivery stays on its selected repository even for a session spanning several projects.
    const deliveryMessage = devOpsMessageSchema.safeParse(message);
    if (
      messageSource.getStore() &&
      deliveryMessage.success &&
      [
        'deliveryExecute',
        'deliveryCommit',
        'deliveryPrAdminApply',
        'devopsReplyPr',
        'devopsUpdateTicket',
        'devopsBacklogApply',
        'devopsCreateFeature',
      ].includes(message.type)
    )
      throw new Error('Cible absente. Recharge le projet avant cette opération.');
    if (deliveryMessage.success && message.type.startsWith('delivery')) {
      const entry = await hub.current();
      await entry.devops.handle(deliveryMessage.data);
      return;
    }
    const requestOwner =
      message.type === 'answerHumanRequest'
        ? hub.snapshot()?.humanRequests?.find((request) => request.id === message.requestId)
            ?.featureId
        : undefined;
    const current =
      message.type === 'saveSettings' && message.projectId
        ? (await hub.entry(message.projectId)).service
        : await ensure('featureId' in message ? message.featureId : requestOwner);
    if (message.type === 'activateFeature') {
      send({ type: 'devopsState', state: devops!.getState() });
      return;
    }
    await current.recordHumanAction(message);
    if (deliveryMessage.success) {
      const entry = [...hub.entries.values()].find((item) => item.service === current);
      if (!entry) throw new Error('Le projet a été fermé.');
      await entry.devops.handle(deliveryMessage.data);
      return;
    }
    if (message.type === 'navigationIntervention') {
      const featureId = await current.prepareNavigationIntervention(
        message.featureId,
        message.stepId,
        message.attemptId,
      );
      send({ type: 'navigate', view: 'dashboard', featureId });
      return;
    }
    if (message.type === 'resumeNavigation') {
      await current.resumeNavigation(
        message.featureId,
        message.stepId,
        message.attemptId,
        message.journeyId,
        message.revision,
      );
      send({ type: 'navigate', view: 'dashboard', featureId: message.featureId });
      return;
    }
    if (message.type === 'navigation') {
      try {
        const result = await current.navigation.handle(message.command);
        if (result.openPath) await host.openFile(result.openPath, { preview: true });
        if (result.exportText) {
          const destination = await host.showSaveDialog({
            title: `Exporter ${result.exportName}`,
            filters: { JSON: ['json'] },
          });
          if (destination) await writeFile(destination, Buffer.from(result.exportText, 'utf8'));
        }
        if (result.task) {
          const project = catalog.resolve([result.task.projectId])[0];
          if (!host.isTrusted(project.path))
            throw new Error('Approuve ce projet avant de lancer sa commande.');
          await host.runTask(project.path, result.task.name);
        }
        if (result.bug) {
          const { application, title, description, selection } = result.bug;
          const projects = catalog.resolve(application.projectIds);
          const primary = projects.findIndex((p) => p.path === current.workspacePath);
          if (primary < 0) throw new Error('L’application doit inclure le projet actif.');
          projects.unshift(...projects.splice(primary, 1));
          const feature = await current.createFeature({
            title,
            description,
            workflowId: 'bugfix',
            projects,
            isolated: false,
            requestId: message.requestId,
          });
          feature.navigation = selection;
          feature.navigationInitialCapture = result.bug.capture;
          await current.persist();
          send({ type: 'navigate', view: 'dashboard', featureId: feature.id });
        }
        if (result.description) {
          const { application, title, description } = result.description;
          const owner = application.ownerNavigatorId;
          if (
            !owner ||
            !current.state.agents.some(
              (agent) => agent.id === owner && agent.tools.includes('navigation'),
            )
          )
            throw new Error(
              'Choisis un profil Navigateur disposant de la capacité navigation dans le profil de l’application.',
            );
          const projects = catalog.resolve(application.projectIds);
          const primaryIndex = projects.findIndex((p) => p.path === current.workspacePath);
          if (primaryIndex < 0) throw new Error('L’application doit inclure le projet actif.');
          projects.unshift(...projects.splice(primaryIndex, 1));
          const feature = await current.createFeature({
            title,
            description,
            agentId: owner,
            projects,
            isolated: false,
            requestId: message.requestId,
          });
          feature.navigation = {
            applicationId: application.id,
            parameters: {},
            intent: 'reach-state',
            allowInteractions: false,
          };
          await current.persist();
          send({ type: 'navigate', view: 'dashboard', featureId: feature.id });
        }
        send({
          type: 'navigationState',
          state: current.navigation.snapshot(),
          requestId: message.requestId,
          message: result.message,
        });
      } catch (error) {
        send({
          type: 'navigationState',
          state: current.navigation.snapshot(),
          requestId: message.requestId,
          error: redact((error as Error).message),
        });
      }
      return;
    }
    if (await handleSessionReview(message, current, send, notice)) return;
    switch (message.type) {
      case 'openNavigationCapture': {
        const feature = current.engine.getFeature(message.featureId);
        const capture = feature.steps
          .flatMap((s) => s.attempts.flatMap((a) => a.navigationCaptures ?? []))
          .find((c) => c.id === message.captureId);
        if (!capture) throw new Error('Capture inconnue pour cette session.');
        await current.navigation.verifiedCapture(capture);
        await host.openFile(capture.path, { preview: true, media: true });
        return;
      }
      case 'setPermissionMode':
        await current.setPermissionMode(message.featureId, message.mode);
        return;
      case 'installQualityKit': {
        const result = await current.installQualityKit(message.featureId);
        notice(
          `Reporter qualité : ${result.installed.length} fichiers installés, ${result.unchanged.length} identiques, ${result.conflicts.length} personnalisations préservées. Guide : .feature-studio/quality-kit/README.md.`,
        );
        return;
      }
      case 'openQualityAttachment': {
        const { file, attachment } = await current.qualityAttachment(
          message.featureId,
          message.evidenceId,
          message.attachmentId,
        );
        if (attachment.kind === 'screenshot') {
          await host.openFile(file, { preview: true, media: true });
        } else {
          const destination = await host.showSaveDialog({
            title: 'Enregistrer la trace Playwright pour consultation locale',
            defaultPath: path.join(
              current.workspacePath,
              `trace-${attachment.sha256.slice(0, 12)}.zip`,
            ),
            filters: { 'Trace Playwright': ['zip'] },
          });
          if (destination) {
            const verified = await current.qualityAttachment(
              message.featureId,
              message.evidenceId,
              message.attachmentId,
            );
            await writeFile(destination, await readFile(verified.file));
            notice('Trace enregistrée. Aucun visualiseur en ligne ouvert.');
          }
        }
        return;
      }
      case 'resyncState':
        const source = messageSource.getStore() ?? panel;
        if (source) stateEncoders.delete(source);
        hub.publish();
        return;
      case 'refresh':
        clearCatalogueCache();
        await hub.refreshProfiles();
        await discussions.refreshProfiles();
        return;
      case 'refreshQuests':
        await refreshPersonalRewards();
        for (const entry of hub.entries.values())
          await quests.record(studioQuestFacts(entry.service.snapshot()));
        await quests.record(discussionQuestFacts(discussions.snapshot()));
        return;
      case 'checkRuntime':
        await startupDiagnostics.measure(
          'copilot.connection',
          () => current.checkRuntime(),
          current.workspacePath,
        );
        return;
      case 'autoDetectCli':
        await host.settings.update('cliPath', 'auto');
        notice('Détection automatique activée pour les prochains lancements.');
        if (host.isTrusted(current.workspacePath === home ? undefined : current.workspacePath))
          await current.checkRuntime();
        return;
      case 'openSettings':
        await host.showSettings();
        return;
      case 'setAgentFavorite': {
        favoriteWrites = favoriteWrites
          .catch(() => undefined)
          .then(async () => {
            try {
              const ids = new Set(favorites());
              if (message.favorite) ids.add(message.agentId);
              else ids.delete(message.agentId);
              await host.settings.update('favoriteAgentIds', [...ids]);
              current.publish();
              if (message.favorite) await recordQuest('favorite', message.agentId);
              send({
                type: 'agentFavoriteResult',
                requestId: message.requestId,
              });
            } catch (error) {
              send({
                type: 'agentFavoriteResult',
                requestId: message.requestId,
                error: (error as Error).message,
              });
            }
          });
        await favoriteWrites;
        return;
      }
      case 'saveFeatureTeam': {
        try {
          const revision = await current.saveFeatureTeam(
            message.featureId,
            message.expectedRevision,
            message.steps,
          );
          send({
            type: 'featureTeamResult',
            featureId: message.featureId,
            requestId: message.requestId,
            revision,
          });
        } catch (error) {
          send({
            type: 'featureTeamResult',
            featureId: message.featureId,
            requestId: message.requestId,
            error: (error as Error).message,
          });
        }
        return;
      }
      case 'openFeatureWorkspace': {
        current.assertTrusted();
        const root = message.projectId
          ? await current.projectPath(message.featureId, message.projectId)
          : await current.featurePath(message.featureId);
        await host.openFolder(root);
        return;
      }
      case 'createCheckpoint':
        await current.createCheckpoint(message.featureId, message.label, message.projectId);
        notice('Point de restauration enregistré localement.');
        return;
      case 'compareCheckpoint': {
        const comparison = await current.compareCheckpoint(
          message.featureId,
          message.checkpointId,
          message.targetCheckpointId,
        );
        send({
          type: 'checkpointComparison',
          requestId: message.requestId,
          comparison,
        });
        return comparison;
      }
      case 'openCheckpointDiff': {
        const contents = await current.checkpointDiff(
          message.featureId,
          message.checkpointId,
          message.path,
          message.targetCheckpointId,
        );
        const display = (value?: Buffer): string =>
          value && (value.includes(0) || !Buffer.from(value.toString('utf8'), 'utf8').equals(value))
            ? `[Fichier binaire · ${value.length} octets · SHA-256 ${sha256(value)}]`
            : (value?.toString('utf8') ?? '');
        await host.openDiff(
          { path: '/avant/' + message.path, text: display(contents.before) },
          { path: '/après/' + message.path, text: display(contents.after) },
          `${message.path} · point ↔ ${message.targetCheckpointId ? 'point' : 'fichiers actuels'}`,
        );
        return;
      }
      case 'restoreCheckpoint': {
        const { root } = await current.checkpointWorkspace(message.featureId, message.checkpointId);
        const recheck = await host.ensureSaved(
          root,
          message.paths.map((file) => path.resolve(root, file)),
        );
        await current.restoreCheckpoint(
          message.featureId,
          message.checkpointId,
          message.paths,
          message.expectedFingerprint,
          recheck || undefined,
        );
        notice(
          'Fichiers restaurés. Le point de récupération conserve leur état précédent ; les étapes sont à revalider.',
        );
        return;
      }
      case 'quoteEditorSelection':
        try {
          current.assertTrusted();
          const feature = current.engine.getFeature(message.featureId);
          const roots = [
            await current.featurePath(feature.id),
            ...(feature.projects?.map((p) => p.path) ?? []),
          ];
          const selection = await host.editorSelection(roots);
          if (selection.text.length > 12000)
            throw Error('La sélection dépasse 12 000 caractères. Réduis le passage.');
          await selectionContext(selection, roots);
          send({
            type: 'sessionQuote',
            featureId: message.featureId,
            stepId: message.stepId,
            attemptId: message.attemptId,
            selection,
          });
        } catch (error) {
          send({
            type: 'sessionQuote',
            featureId: message.featureId,
            stepId: message.stepId,
            attemptId: message.attemptId,
            error: (error as Error).message,
          });
        }
        return;
      case 'pinInstruction':
        try {
          await current.pinInstruction(message);
          send({ type: 'instructionSaved', requestId: message.requestId });
        } catch (error) {
          send({
            type: 'instructionSaved',
            requestId: message.requestId,
            error: redact((error as Error).message),
          });
        }
        return;
      case 'pairAction':
        try {
          await current.pairAction(message);
          send({
            type: 'pairActionResult',
            requestId: message.requestId,
            featureId: message.featureId,
            stepId: message.stepId,
          });
        } catch (error) {
          send({
            type: 'pairActionResult',
            requestId: message.requestId,
            featureId: message.featureId,
            stepId: message.stepId,
            error: redact((error as Error).message),
          });
        }
        return;
      case 'runStep':
        if (!message.previewFingerprint || !message.launch)
          throw new Error('Prépare le contexte de cette tentative avant de la lancer.');
        void current
          .runStep(
            message.featureId,
            message.stepId,
            message.feedback,
            message.resume,
            message.launch,
            message.previewFingerprint,
          )
          .catch(report);
        return;
      case 'compactRunContext':
        void (async () => {
          const plan = await current.prepareContextCompaction(
            message.featureId,
            message.stepId,
            message.feedback,
            message.resume,
            message.launch,
            message.fingerprint,
          );
          const content = await discussions.compactContext(
            { ...plan, id: message.requestId },
            (completed, total) =>
              send({
                type: 'contextCompactionProgress',
                requestId: message.requestId,
                completed,
                total,
              }),
          );
          send({
            type: 'contextCompactionResult',
            requestId: message.requestId,
            summary: { content, sources: plan.sources, discussionId: message.requestId },
          });
        })().catch((error) =>
          send({
            type: 'contextCompactionResult',
            requestId: message.requestId,
            error: redact((error as Error).message),
          }),
        );
        return;
      case 'previewRun':
        try {
          send({
            type: 'runPreview',
            requestId: message.requestId,
            preview: await current.previewRun(
              message.featureId,
              message.stepId,
              message.feedback,
              message.resume,
              message.launch,
            ),
          });
        } catch (error) {
          send({
            type: 'error',
            requestId: message.requestId,
            message: redact((error as Error).message),
          });
        }
        return;
      case 'answerHumanRequest':
        current.answerHumanRequest(message.requestId, message.answer);
        return;
      case 'testMcp':
        void current.testMcp(message.serverId).catch(report);
        return;
      case 'setMcpSecret': {
        current.assertTrusted();
        const server = current.state.settings.mcpServers?.find(
          (item) => item.id === message.serverId,
        );
        if (!server || ![...server.envKeys, ...Object.values(server.headers)].includes(message.key))
          throw new Error('Cette clé n’est pas référencée par le MCP enregistré.');
        const key = `studio-mcp:${sha256(current.workspacePath)}:${message.serverId}:${message.key}`;
        if (message.value) await host.secrets.store(key, message.value);
        else await host.secrets.delete(key);
        notice(
          message.value
            ? 'Secret enregistré dans le trousseau VS Code.'
            : 'Secret supprimé du trousseau.',
        );
        return;
      }
      case 'cancelRun':
        current.cancel(message.featureId);
        return;
      case 'previewObservation':
        try {
          send({
            type: 'observationPreview',
            requestId: message.requestId,
            preview: await current.previewObservation(message.featureId, message.options),
          });
        } catch (error) {
          send({
            type: 'observationPreview',
            requestId: message.requestId,
            error: (error as Error).message,
          });
        }
        return;
      case 'runObservation':
        await current.observeSession(message.featureId, message.options, message.fingerprint);
        return;
      case 'cancelObservation':
        current.cancelObservation(message.featureId);
        return;
      case 'sessionStorage':
        try {
          send({
            type: 'sessionStorage',
            requestId: message.requestId,
            storage: await current.sessionStorage(message.featureId),
          });
        } catch (error) {
          send({
            type: 'sessionStorage',
            requestId: message.requestId,
            error: (error as Error).message,
          });
        }
        return;
      case 'sessionJournal':
        try {
          send({
            type: 'sessionJournal',
            requestId: message.requestId,
            ...(await current.sessionJournal(message.featureId, message.attemptId, message.offset)),
          });
        } catch (error) {
          send({
            type: 'sessionJournal',
            requestId: message.requestId,
            error: (error as Error).message,
          });
        }
        return;
      case 'observationSource':
        try {
          send({
            type: 'observationSource',
            requestId: message.requestId,
            ...(await current.observationSource(
              message.featureId,
              message.observationId,
              message.sourceId,
              message.offset,
            )),
          });
        } catch (error) {
          send({
            type: 'observationSource',
            requestId: message.requestId,
            error: (error as Error).message,
          });
        }
        return;
      case 'exportObservation': {
        const review = current.observation(message.featureId, message.observationId);
        const ext = message.format === 'html' ? 'html' : 'md';
        const destination = await host.showSaveDialog({
          title: 'Exporter le rapport de l’Observateur',
          defaultPath: path.join(current.workspacePath, `analyse-${review.id}.${ext}`),
          filters: message.format === 'html' ? { HTML: ['html'] } : { Markdown: ['md'] },
        });
        if (!destination) return;
        await writeFile(
          destination,
          Buffer.from(
            message.format === 'html'
              ? observationHtml(review, current.engine.getFeature(message.featureId))
              : observationMarkdown(review, current.engine.getFeature(message.featureId)),
          ),
        );
        await host.openFile(destination);
        return;
      }
      case 'deleteFeature': {
        const sessionDevops = devops;
        current.assertConfigurable(message.featureId);
        const feature = current.engine.getFeature(message.featureId);
        const storage = await current.sessionStorage(feature.id);
        const choice = await host.showWarningMessage(
          `Supprimer définitivement « ${feature.title} » ?`,
          {
            modal: true,
            detail: `Les journaux, contextes, rapports, pièces jointes et sauvegardes propres à cette session seront supprimés. Stockage propre : ${(storage.bytes / 1024 ** 2).toFixed(1)} Mio ; objets partagés : ${(storage.sharedBytes / 1024 ** 2).toFixed(1)} Mio (libérés uniquement s’ils ne servent plus). Les fichiers du projet, branches, worktrees et exports externes sont conservés. Cette action est irréversible.`,
          },
          'Supprimer définitivement',
        );
        if (choice !== 'Supprimer définitivement') return;
        try {
          const freedBytes = await current.deleteFeature(feature.id);
          await sessionDevops?.removeDeletedFeature(feature.id);
          send({ type: 'deleteFeatureResult', featureId: feature.id, freedBytes });
        } catch (error) {
          send({
            type: 'deleteFeatureResult',
            featureId: feature.id,
            error: `Nettoyage incomplet, reprise au prochain démarrage : ${(error as Error).message}`,
          });
        }
        return;
      }
      case 'archiveFeature':
        await current.archiveFeature(message.featureId, message.archived);
        return;
      case 'saveAgent':
      case 'saveSkill': {
        try {
          current.assertConfigurable();
          const result = await current.withWorkspaceMutation('Enregistrement du profil', () =>
            message.type === 'saveAgent'
              ? current.registry.saveAgent(message.agent, message.options)
              : current.registry.saveSkill(message.id, message.content, message.options),
          );
          await hub.refreshProfiles();
          await quests.record(studioQuestFacts(current.snapshot()));
          await discussions.refreshProfiles().catch(report);
          send({
            type: 'profileSaveResult',
            requestId: message.requestId,
            ...result,
          });
          notice(`Profil enregistré dans ${result.path}.`);
        } catch (error) {
          send({
            type: 'profileSaveResult',
            requestId: message.requestId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }
      case 'saveSettings': {
        current.assertTrusted();
        const previous = current.state.settings;
        const oldScripts = JSON.stringify([
          previous.testCommands,
          previous.hooks.filter((h) => h.enabled),
          previous.mcpServers?.filter((server) => server.enabled),
        ]);
        const newScripts = JSON.stringify([
          message.settings.testCommands,
          message.settings.hooks.filter((h) => h.enabled),
          message.settings.mcpServers?.filter((server) => server.enabled),
        ]);
        if (
          oldScripts !== newScripts &&
          (message.settings.testCommands.length ||
            message.settings.hooks.some((h) => h.enabled) ||
            message.settings.mcpServers?.some((server) => server.enabled))
        ) {
          const commands =
            [...message.settings.testCommands, ...message.settings.hooks.filter((h) => h.enabled)]
              .map((c) => `${c.name} : ${c.command} ${c.args.join(' ')}`)
              .join('\n') +
            '\n' +
            (message.settings.mcpServers ?? [])
              .filter((server) => server.enabled)
              .map(
                (server) =>
                  `MCP ${server.name} : ${server.transport === 'stdio' ? [server.command, ...server.args].join(' ') : server.url} · outils : ${server.tools.join(', ')} · lectures automatiques : ${server.autoApproveReadOnly ? 'oui' : 'non'}`,
              )
              .join('\n');
          const choice = await host.showWarningMessage(
            'Autoriser ces commandes et connexions pour les prochaines sessions ?',
            {
              modal: true,
              detail: `${commands}\n\nLes commandes locales tournent sous ton compte. Les MCP sélectionnés pour une tentative peuvent accéder aux services de ton organisation. Une écriture MCP reste soumise à une autorisation par appel. Les hooks sont ignorés en lecture seule.`,
            },
            'Autoriser',
          );
          if (choice !== 'Autoriser') return;
        }
        await current.saveSettings(message.settings);
        notice('Réglages enregistrés.');
        return;
      }
      case 'migrateUserKit': {
        current.assertConfigurable();
        // Ensure relocated kit links have their shared resources; existing custom files are preserved.
        await current.registry.installKit();
        const migration = new RegistryMigration(current.registry);
        const plan = await migration.plan();
        const conflicts = plan.filter((entry) => entry.conflict);
        if (conflicts.length) {
          output.appendLine(
            `Migration : profils conservés dans le projet\n${conflicts.map((entry) => `${entry.label} : ${entry.conflict}`).join('\n')}`,
          );
          output.show(true);
        }
        const candidates = plan.filter((entry) => !entry.conflict);
        if (!candidates.length) {
          notice(
            conflicts.length
              ? 'Aucun profil migrable sans conflit. Voir la sortie Feature Studio.'
              : 'Aucun agent ou skill à migrer dans ce projet.',
          );
          return;
        }
        const selected = await host.choose(
          candidates.map((entry) => ({
            label: entry.label,
            description: entry.source,
            detail: `${entry.files.length} fichier(s) → ${current.registry.userPath}. Sauvegarde puis retrait de la copie du projet.`,
          })),
          {
            canPickMany: true,
            title: 'Migrer les agents et skills vers le compte utilisateur',
            placeHolder:
              'Sélectionner les profils à partager entre les projets. Les originaux seront sauvegardés puis retirés du projet.',
            ignoreFocusOut: true,
          },
        );
        if (!selected?.length) return;
        current.assertConfigurable();
        const result = await migration.migrate(selected.map((index) => candidates[index]));
        await current.refresh();
        notice(
          `${result.migrated.length} profil(s) migré(s), ${result.conflicts.length} conflit(s). Sauvegarde : ${result.backupDirectory}.`,
        );
        output.appendLine(`Migration utilisateur\n${JSON.stringify(result, null, 2)}`);
        if (result.conflicts.length) output.show(true);
        return;
      }
      case 'catalogueDeletePreview':
      case 'catalogueDeleteApply': {
        try {
          current.assertTrusted();
          const removal = deletionService(current);
          if (message.type === 'catalogueDeletePreview') {
            send({
              type: 'catalogueDeleteResult',
              requestId: message.requestId,
              preview: await removal.preview(message.target),
            });
          } else {
            const result = await current.withWorkspaceMutation('Suppression dans l’atelier', () =>
              removal.apply(message.token, current.workspacePath),
            );
            await hub.refreshProfiles();
            await discussions.refreshProfiles().catch(report);
            send({ type: 'catalogueDeleteResult', requestId: message.requestId, message: result });
            notice(result);
          }
        } catch (error) {
          send({
            type: 'catalogueDeleteResult',
            requestId: message.requestId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }
      case 'workshopHistory':
      case 'workshopExport':
      case 'workshopImport':
      case 'workshopRestorePreview':
      case 'workshopApply':
        return handleWorkshop(message, current, host, send, deletionService, async () => {
          await hub.refreshProfiles();
          await discussions.refreshProfiles().catch(report);
        });
      case 'kitCatalog':
      case 'kitPreview':
      case 'kitCompose':
      case 'kitImport':
      case 'kitExport':
      case 'kitInstall':
        return handleKit(message, current, host, send, quests);
      case 'installKit': {
        current.assertConfigurable();
        const result = await current.registry.installKit();
        await current.refresh();
        notice(
          `Kit utilisateur prêt dans ${result.directory} : ${result.installed.length} fichiers ajoutés, ${result.unchanged.length} identiques, ${result.conflicts.length} fichiers existants préservés.`,
        );
        if (result.conflicts.length) {
          output.appendLine(`Fichiers préservés :\n${result.conflicts.join('\n')}`);
          output.show(true);
        }
        return;
      }
      case 'openPersonalReviewReport': {
        const requested = await resolvePersonalReviewReport(
          current.registry.userPath,
          message.sessionId,
        );
        await host.openFile(requested);
        return;
      }
      case 'openFile': {
        const registryPaths = [...current.state.agents, ...current.state.skills].map(
          (item) => item.path,
        );
        const workflowPaths = current.state.workflows.map((item) => item.source).filter(Boolean);
        const location = await current.fileLocation(message.featureId, message.path);
        const requested =
          !message.featureId &&
          path.isAbsolute(message.path) &&
          [...registryPaths, ...workflowPaths].includes(message.path)
            ? message.path
            : await new PolicyEngine(location.root, 'read-only', []).resolve(location.path);
        await host.openFile(requested);
        return;
      }
      case 'readInlineDiff': {
        try {
          current.assertTrusted();
          const location = await current.fileLocation(message.featureId, message.path);
          const diff = await inlineFileDiff(location.root, location.path);
          send({ type: 'inlineDiffResult', requestId: message.requestId, ...diff });
        } catch (error) {
          send({
            type: 'inlineDiffResult',
            requestId: message.requestId,
            error: redact((error as Error).message),
          });
        }
        return;
      }
      case 'openDiff': {
        const location = await current.fileLocation(message.featureId, message.path);
        const root = location.root;
        const absolute = await new PolicyEngine(root, 'read-only', []).resolve(location.path);
        const relative = path.relative(root, absolute).split(path.sep).join('/');
        const old = await readHeadFile(root, absolute);
        await host.openDiff(
          { path: '/' + relative, text: old ?? '' },
          { path: absolute },
          `${relative} · HEAD ↔ workspace`,
        );
        return;
      }
      case 'exportFeature': {
        const feature = current.engine.getFeature(message.featureId);
        const destination = await host.showSaveDialog({
          defaultPath: path.join(
            current.workspacePath,
            `${feature.title.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80)}.md`,
          ),
          filters: { Markdown: ['md'] },
          title: 'Exporter la session Feature Studio',
        });
        if (!destination) return;
        await writeFile(destination, Buffer.from(sessionMarkdown(feature, current.workspacePath)));
        await recordQuest('export', feature.id);
        await host.openFile(destination);
        return;
      }
      case 'saveWorkflow': {
        current.assertConfigurable();
        message.workflow.steps = inheritTeamProfiles(message.workflow.steps, current.state.agents);
        if (
          configurationSteps(message.workflow.steps).some(
            (step) =>
              !current.state.agents.some((agent) => agent.id === step.agentId) ||
              step.skills.some((id) => !current.state.skills.some((skill) => skill.id === id)),
          )
        )
          throw new Error('Un agent ou une skill du parcours n’existe pas.');
        const isNew = !current.state.workflows.some(
          (workflow) => workflow.id === message.workflow.id,
        );
        await current.withWorkspaceMutation('Enregistrement de l’équipe', () =>
          current.registry.saveWorkflow(message.workflow),
        );
        await current.refresh();
        if (isNew) await recordQuest('workflowsCreated', message.workflow.id);
        notice(
          'Parcours enregistré au niveau utilisateur. Les sessions existantes conservent leur définition.',
        );
        return;
      }
      case 'deleteWorkflow': {
        try {
          current.assertConfigurable();
          const workflow = current.state.workflows.find((entry) => entry.id === message.workflowId);
          if (!workflow) throw new Error('Parcours inconnu.');
          const choice = await host.showWarningMessage(
            `Supprimer « ${workflow.name} » du catalogue ?`,
            {
              modal: true,
              detail:
                'Ce parcours sera retiré de votre catalogue pour tous vos projets. Les sessions existantes et les fichiers de définition seront conservés.',
            },
            'Supprimer',
          );
          if (choice !== 'Supprimer') {
            send({ type: 'workflowDeleteResult', requestId: message.requestId, cancelled: true });
            return;
          }
          current.assertConfigurable();
          await current.registry.deleteWorkflow(message.workflowId);
          await hub.refreshProfiles();
          send({ type: 'workflowDeleteResult', requestId: message.requestId });
          notice('Parcours supprimé du catalogue. Les sessions existantes sont conservées.');
        } catch (error) {
          send({
            type: 'workflowDeleteResult',
            requestId: message.requestId,
            error: redact((error as Error).message),
          });
        }
        return;
      }
      case 'saveAutopilot':
        try {
          await current.saveAutopilot(message.featureId, message.config);
          if (message.requestId) send({ type: 'autopilotSaved', requestId: message.requestId });
        } catch (error) {
          if (message.requestId)
            send({
              type: 'autopilotSaved',
              requestId: message.requestId,
              error: redact((error as Error).message),
            });
          else report(error);
        }
        return;
      case 'renewCorrectionLoop':
        try {
          await current.renewCorrectionLoop(
            message.featureId,
            message.expectedContractId,
            message.expectedStateKey,
          );
          send({ type: 'correctionLoopRenewed', requestId: message.requestId });
        } catch (error) {
          send({
            type: 'correctionLoopRenewed',
            requestId: message.requestId,
            error: redact((error as Error).message),
          });
        }
        return;
      case 'setAutopilotAnswers':
        try {
          await current.setAutopilotAnswers(message.featureId, message.enabled);
          send({ type: 'autopilotSaved', requestId: message.requestId });
        } catch (error) {
          send({
            type: 'autopilotSaved',
            requestId: message.requestId,
            error: redact((error as Error).message),
          });
        }
        return;
      case 'previewAutopilot':
        try {
          send({
            type: 'autopilotPreview',
            requestId: message.requestId,
            preview: await current.previewAutopilot(message.featureId),
          });
        } catch (error) {
          send({
            type: 'autopilotPreview',
            requestId: message.requestId,
            error: redact((error as Error).message),
          });
        }
        return;
      case 'resolveOptionalStep':
        void current
          .resolveOptionalStep(message)
          .then(() => {
            if (message.requestId)
              send({ type: 'optionalStepResult', requestId: message.requestId });
          })
          .catch((error) => {
            if (message.requestId)
              send({
                type: 'optionalStepResult',
                requestId: message.requestId,
                error: redact((error as Error).message),
              });
            report(error);
          });
        return;
      case 'startAutopilot':
        void current.startAutopilot(message.featureId).catch(report);
        return;
      case 'pauseAutopilot':
        current.assertTrusted();
        current.pauseAutopilot(message.featureId);
        await current.persist();
        return;
      case 'saveBudget':
        await current.saveBudget(message.featureId, message.budget);
        await recordQuest('budget', message.featureId);
        return;
      case 'saveCriteria':
        await current.saveCriteria(message.featureId, message.criteria);
        return;
      case 'addReviewComment':
        await current.addReviewComment(message.featureId, message.comment);
        return;
      case 'resolveReviewComment':
        await current.resolveReviewComment(message.featureId, message.commentId, message.resolved);
        return;
      case 'saveMemory':
        await current.saveMemory(message.entry);
        notice('Mémoire enregistrée localement, sans appel IA.');
        return;
      case 'deleteMemory':
        await current.deleteMemory(message.id);
        return;
      case 'createWorkflow': {
        current.assertTrusted();
        const name = await host.showInputBox({
          prompt: 'Identifiant du nouveau workflow',
          placeHolder: 'mon-workflow',
          validateInput: (value) =>
            /^[a-z][a-z0-9-]{0,60}$/.test(value)
              ? undefined
              : 'Utilise des minuscules, chiffres et tirets.',
        });
        if (!name) return;
        // Configuration directory is intentionally owned by this explicit UI action, not agent tools.
        const directory = path.join(current.workspacePath, '.feature-studio', 'workflows');
        const { lstat } = await import('node:fs/promises');
        for (const part of [path.dirname(directory), directory]) {
          try {
            if ((await lstat(part)).isSymbolicLink())
              throw new Error('Dossier de workflows symbolique refusé.');
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
        }
        await mkdir(directory, { recursive: true });
        const file = path.join(directory, `${name}.yaml`),
          example = structuredClone(current.state.workflows.find((w) => w.id === 'single')!);
        delete example.source;
        example.id = name;
        example.name = name;
        await writeFile(file, stringify(example), { flag: 'wx' });
        await current.refresh();
        await host.openFile(file);
        return;
      }
    }
  };

  const loadPage = (target: HostPanel) =>
    target.load({ theme: getTheme(), zoom: getZoom(), livingHq: getLivingHq() });
  const shutdownIfUnused = () => {
    updateDashboardVisibility();
    // Desktop owns the application lifetime; closing its last Mac window must not stop agents.
    if (options.multiplePanels || panel || dashboardPanel || shuttingDown) return;
    shuttingDown = (async () => {
      await initializing?.catch(() => {});
      await secondaryInitialization;
      await center.stop();
      await discussions.unload();
      await hub.dispose();
      await quests.flush();
      await rewards.flush();
      await lease?.release();
      lease = undefined;
    })().finally(() => {
      initialized = false;
      service = undefined;
      devops = undefined;
      shuttingDown = undefined;
    });
  };
  const controlActions = new Set([
    'dashboardVisible',
    'dashboardRefresh',
    'dashboardSave',
    'dashboardOpen',
    'dashboardFullscreen',
    'unlockDragonBall',
    'refreshSecretThemes',
  ]);
  const mount = async (target: HostPanel, surface: Surface) => {
    if (disposed) {
      target.dispose();
      return;
    }
    const control = surface === 'control';
    const currentPanel = () => (control ? dashboardPanel : panel);
    const existing = currentPanel();
    if (existing && (control || !options.multiplePanels)) {
      if (target !== existing) target.dispose();
      existing.reveal();
      return;
    }
    if (control) {
      dashboardPanel = target;
      dashboardReady = false;
    } else {
      cockpitPanels.add(target);
      panel ??= target;
      if (cockpitPanels.size === 1) webviewReady = false;
      startupDiagnostics.mark('panel.created');
    }
    updateDashboardVisibility();
    const listeners = [
      target.onMessage((raw) => {
        if (disposed || (control ? currentPanel() !== target : !cockpitPanels.has(target))) return;
        if (!control) {
          messageSource.run(target, () => {
            void dispatch(raw).catch(report);
          });
          return;
        }
        let message: ClientMessage;
        try {
          message = parseMessage(raw);
        } catch {
          return;
        }
        if (message.type === 'resyncState' || message.type === 'ready') {
          stateEncoders.delete(target);
          hub.publish();
          if (message.type === 'ready') {
            dashboardReady = true;
            sendTheme();
            sendRewards();
            sendSecrets();
            sendZoom();
            send({ type: 'dashboardState', state: dashboard.snapshot() });
            updateDashboardVisibility();
            void credits.refresh();
          }
        } else if (controlActions.has(message.type)) void dispatch(raw, surface).catch(report);
      }),
      target.onVisibility(updateDashboardVisibility),
      target.onClose(() => {
        for (const item of listeners) item.dispose();
        if (control && currentPanel() !== target) return;
        if (control) {
          dashboardPanel = undefined;
          dashboardReady = false;
        } else {
          focusedSessions.delete(target);
          presentations.close(target);
          cockpitPanels.delete(target);
          cockpitDashboards.delete(target);
          if (panel === target) panel = cockpitPanels.values().next().value;
          if (!cockpitPanels.size) {
            webviewReady = false;
            cockpitDashboardVisible = false;
          }
        }
        updateDashboardVisibility();
        if (options.releaseOnWindowClose && !disposed) shutdownIfUnused();
      }),
    ];
    try {
      if (control) await ensure();
      if (control ? currentPanel() !== target : !cockpitPanels.has(target)) return;
      await loadPage(target);
      if (!control) await options.focusCockpit?.();
    } catch (error) {
      target.dispose();
      throw error;
    }
  };
  const openDashboard = async () => {
    if (disposed) throw Error('Le cockpit est fermé.');
    if (dashboardPanel) {
      dashboardPanel.reveal();
      return;
    }
    const target = host.createPanel('control');
    await mount(target, 'control');
    try {
      target.reveal();
      await host.detach('control');
    } catch (error) {
      target.dispose();
      throw error;
    }
  };
  const open = async () => {
    if (disposed) return false;
    startupDiagnostics.mark('panel.open-request');
    try {
      if (panel) activePanel()?.reveal();
      else await mount(host.createPanel('cockpit'), 'cockpit');
      return true;
    } catch (error) {
      report(error);
      host.showErrorMessage((error as Error).message);
      return false;
    }
  };
  const analyzeSession = async () => {
    if (!(await open())) return;
    await ensure();
    const features = hub.snapshot()?.features ?? [];
    const chosen = await host.choose(
      features.map((feature) => ({
        label: feature.title,
        description: feature.workflowName + (feature.archived ? ' · archive' : ''),
      })),
      { placeHolder: 'Quelle session souhaitez-vous analyser ?' },
    );
    const feature = chosen?.length ? features[chosen[0]] : undefined;
    if (feature) {
      await ensure(feature.id);
      send({ type: 'navigate', view: 'observation', featureId: feature.id });
    }
  };
  subscriptions.push(
    host.onTrustChanged(() => {
      // Resuming an interrupted deletion may start the local CLI. Granting one
      // project must never authorize cleanup for a different imported repository.
      const resume = async () => {
        for (const entry of hub.entries.values()) {
          if (entry.service.deletionRecoveryPending && host.isTrusted(entry.project?.path)) {
            await entry.service
              .withWorkspaceMutation('Reprise du nettoyage des sessions', () =>
                entry.service.recoverSessionDeletions(),
              )
              .catch(report);
          }
        }
      };
      void resume().catch(report);
      hub.publish();
      void credits.refresh();
    }),
  );
  startupDiagnostics.mark('activation.ready');
  return {
    open,
    openDashboard,
    mount,
    analyzeSession,
    registerWorkspaceProjects,
    report,
    activateProject: async (id: string) => {
      await bootstrap();
      const entry = await hub.activateProject(id);
      service = entry.service;
      devops = entry.devops;
    },
    newFeature: async () => {
      if (await open()) send({ type: 'navigate', view: 'create' });
    },
    isBusy: () =>
      Boolean(
        initializing ||
          secondaryInitialization ||
          pendingCommands.size ||
          workstation.active ||
          sessionBatchRunning ||
          discussions.state.discussions.some((d) =>
            d.messages.some((m) => m.status === 'streaming'),
          ) ||
          [...hub.entries.values()].some(
            (e) => e.devops.getState().busy || e.service.hasActiveWork(),
          ),
      ),
    dispose: () => {
      if (disposal) return disposal;
      disposed = true;
      disposal = (async () => {
        for (const target of [...cockpitPanels]) target.dispose();
        dashboardPanel?.dispose();
        await workstation.dispose();
        await diagnostic.dispose();
        await shuttingDown;
        try {
          await disposeHub();
          await Promise.allSettled([...pendingCommands]);
        } finally {
          await lease?.release();
          lease = undefined;
          try {
            await quotaAdapter?.dispose();
          } finally {
            subscriptions.splice(0).forEach((item) => item.dispose());
          }
        }
      })();
      return disposal;
    },
    // Extension clients edit their own drafts before submitting them. Keep
    // immutable publications inside the hub and clone only on explicit API reads.
    getState: () => structuredClone(hub.snapshot()),
    getStartupDiagnostics: () => startupDiagnostics.snapshot(),
    ...(options.testMode
      ? {
          holdStartupForTest: () => {
            let release!: () => void;
            startupTestGate = new Promise<void>((resolve) => {
              release = resolve;
            });
            return () => {
              release();
              startupTestGate = undefined;
            };
          },
        }
      : {}),
    getUiReady: () => webviewReady,
    getTheme,
    getZoom,
    getLivingHq,
    getQuestState: () => quests.snapshot(),
    getRewardState: () => rewards.snapshot(),
    getDevOpsState: () => devops?.getState(),
    getDashboardState: () => dashboard.snapshot(),
    getDashboardReady: () => dashboardReady,
    dispatchDashboard: (message: ClientMessage) => {
      if (
        ![
          'dashboardVisible',
          'dashboardRefresh',
          'dashboardSave',
          'dashboardOpen',
          'dashboardFullscreen',
        ].includes(message.type)
      )
        throw new Error('La Tour de contrôle est une vue de suivi.');
      return dispatch(message, 'control');
    },
    dispatch: (message: ClientMessage) => dispatch(message),
  };
}
