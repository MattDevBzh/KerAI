import type {
  DevOpsInboxReceipt,
  DevOpsOperationsMessage,
  DevOpsOperationsState,
  ProductionProbe,
} from '../shared/devopsOperations';
import type { AzureDevOps } from './AzureDevOps';
import { applyInboxReceipts, collectDevOpsInbox } from './DevOpsInbox';
import { inspectPrReadiness } from './PrReadiness';
import { inspectProduction } from './ProductionProbe';

export interface OperationsPreferences {
  probes: ProductionProbe[];
  receipts: Record<string, DevOpsInboxReceipt>;
}
export async function handleDevOpsOperation(
  message: DevOpsOperationsMessage,
  state: DevOpsOperationsState,
  api: AzureDevOps,
  preferences: OperationsPreferences,
  http?: typeof fetch,
) {
  const ops = api.operations();
  switch (message.type) {
    case 'devopsOperationsPipelines': {
      const previous = state.pipelines;
      if (!message.continuation) state.pipelines = undefined;
      const page = await ops.pipelines(message.continuation);
      if (message.continuation && previous?.continuation === message.continuation)
        page.items = [
          ...previous.items,
          ...page.items.filter((p) => !previous.items.some((old) => old.id === p.id)),
        ].slice(-1000);
      state.pipelines = page;
      break;
    }
    case 'devopsOperationsBuilds': {
      const previous = state.builds;
      if (!message.continuation) state.builds = undefined;
      const page = await ops.builds(message.pipelineId, message.continuation);
      if (
        message.continuation &&
        previous &&
        previous.pipelineId === message.pipelineId &&
        previous.continuation === message.continuation
      )
        page.items = [
          ...previous.items,
          ...page.items.filter((p) => !previous.items.some((old) => old.id === p.id)),
        ].slice(-500);
      state.builds = { ...page, pipelineId: message.pipelineId };
      break;
    }
    case 'devopsOperationsBuild':
      state.build = undefined;
      state.log = undefined;
      state.build = await ops.detail(message.buildId);
      break;
    case 'devopsOperationsLog':
      state.log = undefined;
      state.log = await ops.log(message.buildId, message.logId, message.startLine);
      break;
    case 'devopsOperationsReadiness':
      state.readiness = undefined;
      state.readiness = await inspectPrReadiness(ops, message.prId);
      break;
    case 'devopsOperationsEnvironments': {
      const previous = state.environments;
      if (!message.continuation) state.environments = undefined;
      const page = await ops.environments(message.continuation);
      if (message.continuation && previous?.continuation === message.continuation)
        page.items = [
          ...previous.items,
          ...page.items.filter((p) => !previous.items.some((old) => old.id === p.id)),
        ].slice(-1000);
      state.environments = page;
      break;
    }
    case 'devopsOperationsDeployments': {
      const previous = state.deployments;
      if (!message.continuation) state.deployments = undefined;
      state.production = undefined;
      const page = await ops.deployments(message.environmentId, message.continuation);
      if (
        message.continuation &&
        previous?.environmentId === message.environmentId &&
        previous.continuation === message.continuation
      )
        page.items = [
          ...previous.items,
          ...page.items.filter((p) => !previous.items.some((old) => old.id === p.id)),
        ].slice(-500);
      state.deployments = { ...page, environmentId: message.environmentId };
      break;
    }
    case 'devopsOperationsTrace':
      state.trace = undefined;
      state.trace = await ops.trace(message.ticketId);
      break;
    case 'devopsOperationsSaveProbe': {
      await ops.read(`distributedtask/environments/${message.probe.environmentId}`);
      const existing = preferences.probes.filter(
        (p) => p.environmentId !== message.probe.environmentId,
      );
      if (existing.length >= 50)
        throw new Error('50 points de contrôle sont déjà configurés pour ce dépôt.');
      preferences.probes = [...existing, message.probe];
      state.probes = structuredClone(preferences.probes);
      state.production = undefined;
      break;
    }
    case 'devopsOperationsVerify': {
      state.production = undefined;
      const probe = preferences.probes.find((p) => p.environmentId === message.environmentId);
      if (!probe) throw new Error('Configure un point de contrôle pour cet environnement.');
      if (
        state.deployments?.environmentId !== message.environmentId ||
        !state.deployments.items.some((d) => d.build.id === message.buildId)
      )
        throw new Error(
          'Sélectionne un build dans les déploiements consultés de cet environnement.',
        );
      const build = await ops.build(message.buildId);
      state.production = await inspectProduction(probe, build.id, build.commit, http);
      break;
    }
    case 'devopsOperationsInbox': {
      const inbox = await collectDevOpsInbox(api);
      state.inbox = { ...inbox, items: applyInboxReceipts(inbox.items, preferences.receipts) };
      break;
    }
    case 'devopsOperationsReceipt': {
      const item = state.inbox?.items.find(
        (i) => i.id === message.id && i.revision === message.revision,
      );
      if (!item) throw new Error('Cette notification a changé. Actualise la boîte de réception.');
      preferences.receipts[item.id] = {
        revision: item.revision,
        read: message.action === 'read' ? true : message.action === 'unread' ? false : item.read,
        updatedAt: new Date().toISOString(),
        ...(message.action === 'snooze'
          ? { snoozedUntil: new Date(Date.now() + 60 * 60 * 1000).toISOString() }
          : {}),
      };
      preferences.receipts = Object.fromEntries(
        Object.entries(preferences.receipts)
          .sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt))
          .slice(0, 1000),
      );
      state.inbox!.items = applyInboxReceipts(state.inbox!.items, preferences.receipts);
      break;
    }
  }
}
