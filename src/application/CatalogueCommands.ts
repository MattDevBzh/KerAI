import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { HostServices } from '../platform/HostServices';
import type { HostMessage } from '../shared/types';
import type { WorkshopClientMessage } from '../shared/workshop';
import type { KitClientMessage } from '../shared/kits';
import type { StudioService } from '../host/StudioService';
import type { CatalogueDeletionService } from '../host/CatalogueDeletionService';
import { studioQuestFacts } from '../host/questFacts';
import type { QuestService } from '../host/QuestService';

type Publish = (message: HostMessage) => void;

export async function handleWorkshop(
  message: WorkshopClientMessage,
  current: StudioService,
  host: HostServices,
  send: Publish,
  deletionService: (owner: StudioService) => CatalogueDeletionService,
  refreshProfiles: () => Promise<void>,
) {
  try {
    current.assertTrusted();
    if (message.type === 'workshopHistory') {
      send({
        type: 'workshopResult',
        requestId: message.requestId,
        history: await current.workshop.history(),
      });
    } else if (message.type === 'workshopExport') {
      const destination = await host.showSaveDialog({
        defaultPath: path.join(current.workspacePath, 'kerai-atelier.zip'),
        filters: { 'Atelier KerAI lisible': ['zip'] },
        title: 'Exporter tout l’atelier pour une révision externe',
      });
      if (!destination)
        send({ type: 'workshopResult', requestId: message.requestId, cancelled: true });
      else {
        await current.withWorkspaceMutation('Export de l’atelier', async () => {
          const archive = await current.workshop.exportArchive();
          await writeFile(destination, archive);
        });
        send({
          type: 'workshopResult',
          requestId: message.requestId,
          message: `Atelier exporté : ${destination}. Le ZIP contient les fichiers lisibles et les consignes de révision.`,
        });
      }
    } else if (message.type === 'workshopImport') {
      const selected = await host.showOpenDialog({
        canSelectMany: false,
        canSelectFolders: false,
        filters: { 'Atelier KerAI révisé': ['zip'] },
        title: 'Comparer un atelier révisé',
      });
      if (!selected?.[0])
        send({ type: 'workshopResult', requestId: message.requestId, cancelled: true });
      else
        send({
          type: 'workshopResult',
          requestId: message.requestId,
          preview: await current.workshop.readArchive(selected[0]),
        });
    } else if (message.type === 'workshopRestorePreview') {
      send({
        type: 'workshopResult',
        requestId: message.requestId,
        preview: await current.workshop.previewRestore(message.id),
      });
    } else if (message.type === 'workshopApply') {
      const result = await current.withWorkspaceMutation('Mise à jour de l’atelier', () =>
        deletionService(current).withProtectedAgents(
          current.workshop.removedAgentIds(message.token),
          current.workspacePath,
          () => current.workshop.apply(message.token),
        ),
      );
      await refreshProfiles();
      send({
        type: 'workshopResult',
        requestId: message.requestId,
        message: result,
        history: await current.workshop.history(),
      });
    }
  } catch (error) {
    send({
      type: 'workshopResult',
      requestId: message.requestId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
export async function handleKit(
  message: KitClientMessage,
  current: StudioService,
  host: HostServices,
  send: Publish,
  quests: QuestService,
) {
  try {
    current.assertTrusted();
    if (message.type === 'kitCatalog') {
      send({
        type: 'kitResult',
        requestId: message.requestId,
        catalog: await current.kits.catalog(),
      });
    } else if (message.type === 'kitPreview' || message.type === 'kitCompose') {
      const bundle =
        message.type === 'kitCompose'
          ? await current.kits.compose(message.metadata, message.roots)
          : message.source === 'bundled'
            ? await current.kits.preset(message.kitId)
            : await current.kits.saved(message.kitId);
      send({
        type: 'kitResult',
        requestId: message.requestId,
        preview: await current.kits.preview(bundle),
      });
    } else if (message.type === 'kitImport') {
      const selected = await host.showOpenDialog({
        canSelectMany: false,
        canSelectFolders: false,
        filters: { 'Kit Feature Studio': ['json'] },
        title: 'Choisir un kit .fskit.json',
      });
      if (!selected?.[0])
        send({
          type: 'kitResult',
          requestId: message.requestId,
          cancelled: true,
        });
      else
        send({
          type: 'kitResult',
          requestId: message.requestId,
          preview: await current.kits.preview(await current.kits.readBundle(selected[0])),
        });
    } else if (message.type === 'kitExport') {
      const bundle = current.kits.bundle(message.token);
      const destination = await host.showSaveDialog({
        defaultPath: path.join(current.workspacePath, `${bundle.metadata.id}.fskit.json`),
        filters: { 'Kit Feature Studio': ['json'] },
        title: 'Exporter le kit',
      });
      if (!destination)
        send({
          type: 'kitResult',
          requestId: message.requestId,
          cancelled: true,
        });
      else {
        current.assertConfigurable();
        await writeFile(destination, JSON.stringify(bundle, null, 2) + '\n');
        await current.kits.remember(bundle);
        await quests.record([{ metric: 'kitExport', key: bundle.metadata.id }]);
        send({
          type: 'kitResult',
          requestId: message.requestId,
          message: `Kit exporté : ${destination}`,
          catalog: await current.kits.catalog(),
        });
      }
    } else {
      current.assertConfigurable();
      const result = await current.withWorkspaceMutation('Installation du kit', () =>
        current.kits.install(message.token),
      );
      await current.refresh();
      await quests.record([
        { metric: 'kitImport', key: current.kits.bundle(message.token).metadata.id },
      ]);
      await quests.record(studioQuestFacts(current.snapshot()));
      send({
        type: 'kitResult',
        requestId: message.requestId,
        message: result,
        preview: await current.kits.preview(current.kits.bundle(message.token)),
        catalog: await current.kits.catalog(),
      });
    }
  } catch (error) {
    send({
      type: 'kitResult',
      requestId: message.requestId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
